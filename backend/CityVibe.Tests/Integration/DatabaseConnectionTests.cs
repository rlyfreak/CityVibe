using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace CityVibe.Tests.Integration;

public sealed class DatabaseConnectionTests
{
    [Fact]
    public void Render_uri_is_decoded_and_requires_tls()
    {
        var connection = Resolve(new Dictionary<string, string?>
        {
            ["ConnectionStrings:DefaultConnection"] = "",
            ["DATABASE_URL"] = "postgresql://demo%40user:p%3Ba%3Ass@db-internal:5432/cityvibe"
        });

        Assert.Equal("db-internal", connection.Host);
        Assert.Equal(5432, connection.Port);
        Assert.Equal("cityvibe", connection.Database);
        Assert.Equal("demo@user", connection.Username);
        Assert.Equal("p;a:ss", connection.Password);
        Assert.Equal(SslMode.Require, connection.SslMode);
    }

    [Fact]
    public void Explicit_connection_string_keeps_precedence()
    {
        var connection = Resolve(new Dictionary<string, string?>
        {
            ["ConnectionStrings:DefaultConnection"] = "Host=existing;Database=original;Username=demo;Password=test",
            ["DATABASE_URL"] = "invalid"
        });

        Assert.Equal("existing", connection.Host);
        Assert.Equal("original", connection.Database);
    }

    [Fact]
    public void Compose_credentials_are_not_interpreted_as_connection_parameters()
    {
        var connection = Resolve(new Dictionary<string, string?>
        {
            ["ConnectionStrings:DefaultConnection"] = "",
            ["DATABASE_URL"] = "",
            ["Database:Host"] = "postgres",
            ["Database:Name"] = "cityvibe",
            ["Database:User"] = "demo",
            ["Database:Password"] = "p;Host=other;Password=other"
        });

        Assert.Equal("postgres", connection.Host);
        Assert.Equal("p;Host=other;Password=other", connection.Password);
    }

    private static NpgsqlConnectionStringBuilder Resolve(Dictionary<string, string?> settings)
    {
        using var root = new WebApplicationFactory<Program>();
        using var factory = root.WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(settings)));
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return new NpgsqlConnectionStringBuilder(db.Database.GetConnectionString());
    }
}
