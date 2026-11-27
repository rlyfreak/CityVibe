
using System.Data.Common;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;

namespace CityVibe.Tests.Integration.Catalog;

public sealed class CatalogDatabaseFixture : IAsyncLifetime
{
    private readonly string _databaseName = $"cityvibe_test_{Guid.NewGuid():N}";
    private readonly SelectCounter _selectCounter = new();
    private readonly IReadOnlyDictionary<string, string?>? _rateLimitConfiguration;
    private readonly TimeProvider _clock = new FixedTimeProvider();
    private readonly bool _prepareCatalog = true;
    private string? _adminConnectionString;
    private string? _testConnectionString;
    private bool _databaseCreated;
    private CatalogApplication? _factory;
    private HttpClient? _client;

    public CatalogDatabaseFixture()
    {
    }

    internal CatalogDatabaseFixture(bool prepareCatalog)
    {
        _prepareCatalog = prepareCatalog;
    }

    internal CatalogDatabaseFixture(IReadOnlyDictionary<string, string?> rateLimitConfiguration, TimeProvider clock)
    {
        _rateLimitConfiguration = rateLimitConfiguration;
        _clock = clock;
    }

    public HttpClient Client => _client ?? throw new InvalidOperationException(
        "Test client is not initialized.");

    internal int SelectCount => _selectCounter.Count;
    internal TestServer Server => _factory?.Server ?? throw new InvalidOperationException(
        "Test server is not initialized.");

    public async Task InitializeAsync()
    {
        var connectionString = Environment.GetEnvironmentVariable(
            "ConnectionStrings__DefaultConnection");

        if (string.IsNullOrWhiteSpace(connectionString))
        {
            throw new InvalidOperationException(
                "Configure the database connection before running tests.");
        }

        var builder = new NpgsqlConnectionStringBuilder(connectionString)
        {
            Database = "postgres",
            Pooling = false
        };
        _adminConnectionString = builder.ConnectionString;
        builder.Database = _databaseName;
        // Reuse application connections so repeated requests do not exhaust local TCP ports.
        builder.Pooling = true;
        builder.MinPoolSize = 0;
        builder.MaxPoolSize = 16;
        _testConnectionString = builder.ConnectionString;

        try
        {
            await ExecuteAdminAsync($"CREATE DATABASE \"{_databaseName}\"");
            _databaseCreated = true;
            _factory = new CatalogApplication(_testConnectionString, _selectCounter, _rateLimitConfiguration, _clock);

            if (_prepareCatalog)
            {
                await ApplyMigrationsAsync(seedCatalog: true);
            }

            _client = _factory.CreateClient();
        }
        catch (Exception initializationError)
        {
            try
            {
                await DisposeAsync();
            }
            catch (Exception cleanupError)
            {
                throw new AggregateException(initializationError, cleanupError);
            }

            throw;
        }
    }

    internal async Task ApplyMigrationsAsync(string? targetMigration = null, bool seedCatalog = false)
    {
        var factory = _factory ?? throw new InvalidOperationException(
            "Test application is not initialized.");
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await db.Database.OpenConnectionAsync();
        await VerifyDatabaseAsync(db.Database.GetDbConnection());
        await db.Database.MigrateAsync(targetMigration);

        if (seedCatalog)
        {
            await using var transaction = await db.Database.BeginTransactionAsync();
            await db.Database.ExecuteSqlRawAsync(SeedSql);
            await transaction.CommitAsync();
        }
    }

    internal async Task ExecuteTestSqlAsync(string sql, params NpgsqlParameter[] parameters)
    {
        var connectionString = _testConnectionString ?? throw new InvalidOperationException(
            "Test database is not initialized.");
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await VerifyDatabaseAsync(connection);
        await using var command = new NpgsqlCommand(sql, connection);
        command.Parameters.AddRange(parameters);
        await command.ExecuteNonQueryAsync();
    }
    internal HttpClient CreateClient(
    WebApplicationFactoryClientOptions options)
    {
        var factory = _factory ?? throw new InvalidOperationException(
            "Test application is not initialized.");

        return factory.CreateClient(options);
    }

    private async Task VerifyDatabaseAsync(DbConnection connection)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT current_database()";
        var actualDatabase = await command.ExecuteScalarAsync() as string;
        if (!string.Equals(actualDatabase, _databaseName, StringComparison.Ordinal))
        {
            throw new InvalidOperationException("Test database isolation check failed.");
        }
    }

    private async Task ExecuteAdminAsync(string sql)
    {
        var connectionString = _adminConnectionString ?? throw new InvalidOperationException(
            "Test database administration is not initialized.");
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync();
    }

    public async Task DisposeAsync()
    {
        try
        {
            var client = _client;
            _client = null;
            client?.Dispose();
        }
        finally
        {
            try
            {
                var factory = _factory;
                _factory = null;
                if (factory is not null)
                {
                    await factory.DisposeAsync();
                }
            }
            finally
            {
                if (_databaseCreated)
                {
                    ClearTestConnectionPool();
                    await ExecuteAdminAsync($"DROP DATABASE \"{_databaseName}\"");
                    _databaseCreated = false;
                }
            }
        }
    }

    private void ClearTestConnectionPool()
    {
        if (_testConnectionString is { } connectionString)
        {
            using var connection = new NpgsqlConnection(connectionString);
            NpgsqlConnection.ClearPool(connection);
        }
    }

    private sealed class CatalogApplication(
        string connectionString,
        SelectCounter selectCounter,
        IReadOnlyDictionary<string, string?>? rateLimitConfiguration,
        TimeProvider clock) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureAppConfiguration((_, config) =>
            {
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["ConnectionStrings:DefaultConnection"] = connectionString
                });
                if (rateLimitConfiguration is not null)
                {
                    config.AddInMemoryCollection(rateLimitConfiguration);
                }
            });

            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton(clock);
                services.ConfigureDbContext<AppDbContext>(
                    options => options.AddInterceptors(selectCounter));
                if (rateLimitConfiguration is null)
                {
                    services.PostConfigure<RateLimiterOptions>(options => options.GlobalLimiter = null);
                }
            });
        }
    }

    private sealed class SelectCounter : DbCommandInterceptor
    {
        private int _count;

        public int Count => Volatile.Read(ref _count);

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            if (command.CommandText.StartsWith("SELECT", StringComparison.OrdinalIgnoreCase))
            {
                Interlocked.Increment(ref _count);
            }

            return new(result);
        }
    }

    private sealed class FixedTimeProvider : TimeProvider
    {
        public override DateTimeOffset GetUtcNow()
            => new(2026, 11, 25, 12, 0, 0, TimeSpan.Zero);
    }

    private const string SeedSql = """
        CREATE TEMP TABLE catalog_test_data
        ON COMMIT DROP AS
        SELECT *
        FROM (VALUES
            ('test-gallery', 'A Gallery', 'culture',
             'FIXED', 50000, 50000, 40, 60,
             'ACTIVE', 'PUBLISHED', 1, true,
             'Галерея 100%_'),

            ('test-museum', 'B Museum', 'culture',
             'RANGE', 30000, 60000, 60, 90,
             'ACTIVE', 'PUBLISHED', 1, true,
             'Museum description'),

            ('test-park', 'C Park', 'outdoors',
             'FREE', 0, 0, 30, 120,
             'ACTIVE', 'PUBLISHED', 1, true,
             'Park description'),

            ('test-cafe', 'D Cafe', 'food',
             'FROM', 70000, NULL, 30, 90,
             'ACTIVE', 'PUBLISHED', 1, true,
             'Cafe description'),

            ('test-studio', 'E Studio', 'creative',
             'UNKNOWN', NULL, NULL, NULL, NULL,
             'ACTIVE', 'PUBLISHED', 1, true,
             'Studio description'),

            ('test-hidden', 'Hidden', 'culture',
             'FREE', 0, 0, 30, 60,
             'SUSPENDED', 'PUBLISHED', 1, true,
             'Hidden description'),

            ('test-archived', 'Archived', 'culture',
             'FREE', 0, 0, 30, 60,
             'ARCHIVED', 'PUBLISHED', 1, true,
             'Archived description'),

            ('test-draft', 'Draft', 'culture',
             'FREE', 0, 0, 30, 60,
             'ACTIVE', 'DRAFT', 1, true,
             'Draft description'),

            ('test-expired', 'Expired', 'culture',
             'FREE', 0, 0, 30, 60,
             'ACTIVE', 'PUBLISHED', 31, true,
             'Expired description'),

            ('test-no-source', 'No source', 'culture',
             'FREE', 0, 0, 30, 60,
             'ACTIVE', 'PUBLISHED', 1, false,
             'No source description'),

            ('test-incomplete', 'Incomplete', 'culture',
             'FREE', 0, 0, 30, 60,
             'ACTIVE', 'PUBLISHED', 1, true,
             NULL)

        ) AS data(
            slug, name, category_slug,
            price_type, price_min, price_max,
            duration_min, duration_max,
            entity_status, revision_status,
            age_days, has_source, description
        );

        INSERT INTO places (
            id, city_id, slug, status,
            created_at, row_version
        )
        SELECT
            gen_random_uuid(),
            c.id,
            d.slug,
            d.entity_status,
            TIMESTAMPTZ '2026-11-25 12:00:00+00',
            1
        FROM catalog_test_data d
        CROSS JOIN cities c
        WHERE c.slug = 'belgorod';

        INSERT INTO place_revisions (
            id, place_id, revision_no,
            name, description, category_id, address,
            price_type, price_min_kopecks, price_max_kopecks,
            duration_min_minutes, duration_max_minutes,
            opening_hours, map_url,
            checked_at, review_due_at,
            status, author_id, version
        )
        SELECT
            gen_random_uuid(),
            p.id,
            1,
            d.name,
            d.description,
            c.id,
            'Test address',
            d.price_type,
            d.price_min,
            d.price_max,
            d.duration_min,
            d.duration_max,
            '10:00-18:00',
            'https://example.com/map',
            TIMESTAMPTZ '2026-11-25 12:00:00+00'
                - make_interval(days => d.age_days),
            TIMESTAMPTZ '2026-11-25 12:00:00+00'
                + make_interval(days => 30 - d.age_days),
            d.revision_status,
            gen_random_uuid(),
            1
        FROM catalog_test_data d
        JOIN places p ON p.slug = d.slug
        JOIN categories c ON c.slug = d.category_slug;

        UPDATE places p
        SET published_revision_id = r.id
        FROM place_revisions r
        WHERE r.place_id = p.id
          AND r.revision_no = 1;

        INSERT INTO content_sources (
            id, revision_id, source_url,
            source_type, checked_at
        )
        SELECT
            gen_random_uuid(),
            r.id,
            'https://example.com/source/' || p.slug,
            'official',
            r.checked_at
        FROM places p
        JOIN place_revisions r ON r.place_id = p.id
        JOIN catalog_test_data d ON d.slug = p.slug
        WHERE d.has_source;

        INSERT INTO place_revision_tags (
            revision_id, tag_id
        )
        SELECT r.id, t.id
        FROM (VALUES
            ('test-gallery', 'quiet'),
            ('test-gallery', 'solo'),
            ('test-museum', 'art'),
            ('test-museum', 'solo'),
            ('test-park', 'quiet'),
            ('test-park', 'friends'),
            ('test-cafe', 'social'),
            ('test-cafe', 'with-friend'),
            ('test-studio', 'art'),
            ('test-studio', 'solo')
        ) AS data(place_slug, tag_slug)
        JOIN places p ON p.slug = data.place_slug
        JOIN place_revisions r ON r.place_id = p.id
        JOIN tags t ON t.slug = data.tag_slug;
        """;
}
