using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Xunit;


namespace CityVibe.Tests.Integration;

public class ReadinessTests
{
    [Fact]
    [Trait("Category", "PostgreSql")]
    public async Task Readiness_DatabaseAvailable_ReturnsOk()
    {
        var connectionString = Environment.GetEnvironmentVariable(
        "ConnectionStrings__DefaultConnection");

        Assert.False(
        string.IsNullOrWhiteSpace(connectionString),
        "Configure the database connection before running this test.");

        using var factory = CreateFactory(connectionString!);
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/api/ready");
        var content = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Healthy", content);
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

        var response = await client.GetAsync("/api/ready");
        var content = await response.Content.ReadAsStringAsync();

        Assert.Equal(
        HttpStatusCode.ServiceUnavailable,
        response.StatusCode);

        Assert.Equal("Unhealthy", content);

        var health = await client.GetAsync("/api/health");

        Assert.Equal(HttpStatusCode.OK, health.StatusCode);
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
    ["ConnectionStrings:DefaultConnection"] =
connectionString
});
    });
        });
    }
}
