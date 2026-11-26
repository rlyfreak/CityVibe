using System.Net;
using System.Text.Json;
using CityVibe.Tests.Integration.Catalog;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace CityVibe.Tests.Integration;

public class ReadinessTests
{
    [Fact]
    [Trait("Category", "PostgreSql")]
    public async Task Readiness_EmptyDatabase_Returns503WithoutApplyingMigrations()
    {
        var fixture = new CatalogDatabaseFixture(prepareCatalog: false);
        await fixture.InitializeAsync();
        try
        {
            await AssertHealthAsync(fixture.Client, "/api/health", HttpStatusCode.OK, "Healthy");
            await AssertHealthAsync(fixture.Client, "/api/ready", HttpStatusCode.ServiceUnavailable, "Unhealthy");
            // A second probe must not make the database ready by changing its schema.
            await AssertHealthAsync(fixture.Client, "/api/ready", HttpStatusCode.ServiceUnavailable, "Unhealthy");
        }
        finally
        {
            await fixture.DisposeAsync();
        }
    }

    [Fact]
    [Trait("Category", "PostgreSql")]
    public async Task Readiness_PendingSeedMigration_Returns503UntilCatalogIsReady()
    {
        var fixture = new CatalogDatabaseFixture(prepareCatalog: false);
        await fixture.InitializeAsync();
        try
        {
            await fixture.ApplyMigrationsAsync("InitialCatalog");
            await AssertHealthAsync(fixture.Client, "/api/health", HttpStatusCode.OK, "Healthy");
            await AssertHealthAsync(fixture.Client, "/api/ready", HttpStatusCode.ServiceUnavailable, "Unhealthy");

            await fixture.ApplyMigrationsAsync();
            await AssertHealthAsync(fixture.Client, "/api/ready", HttpStatusCode.OK, "Healthy");

            using var config = await fixture.Client.GetAsync("/api/v1/config");
            Assert.Equal(HttpStatusCode.OK, config.StatusCode);

            using var response = await fixture.Client.GetAsync("/api/v1/places");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var catalog = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(0, catalog.RootElement.GetProperty("total").GetInt32());
            Assert.Empty(catalog.RootElement.GetProperty("items").EnumerateArray());
        }
        finally
        {
            await fixture.DisposeAsync();
        }
    }

    [Fact]
    public async Task Readiness_DatabaseUnavailable_Returns503()
    {
        const string connectionString =
            "Host=127.0.0.1;Port=1;Database=cityvibe;" +
            "Username=cityvibe;Password=test;" +
            "Timeout=2;Pooling=false";

        using var factory = CreateFactory(connectionString);
        using var client = factory.CreateClient();

        await AssertHealthAsync(client, "/api/ready", HttpStatusCode.ServiceUnavailable, "Unhealthy");
        await AssertHealthAsync(client, "/api/health", HttpStatusCode.OK, "Healthy");
    }

    private static async Task AssertHealthAsync(
        HttpClient client, string path, HttpStatusCode expectedStatus, string expectedBody)
    {
        using var response = await client.GetAsync(path);
        Assert.Equal(expectedStatus, response.StatusCode);
        Assert.Equal(expectedBody, await response.Content.ReadAsStringAsync());
    }

    private static WebApplicationFactory<Program> CreateFactory(
        string connectionString)
    {
        return new WebApplicationFactory<Program>()
            .WithWebHostBuilder(builder =>
            {
                builder.ConfigureAppConfiguration((_, config) =>
                {
                    config.AddInMemoryCollection(
                        new Dictionary<string, string?>
                        {
                            ["ConnectionStrings:DefaultConnection"] = connectionString
                        });
                });
            });
    }
}
