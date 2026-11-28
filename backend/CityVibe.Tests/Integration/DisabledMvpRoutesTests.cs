using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace CityVibe.Tests.Integration;

public sealed class DisabledMvpRoutesTests
{
    [Theory]
    [InlineData("GET", "/api/v1/media/00000000-0000-4000-8000-000000000001")]
    [InlineData("GET", "/api/v1/admin/media")]
    [InlineData("POST", "/api/v1/admin/media")]
    [InlineData("GET", "/api/v1/events")]
    [InlineData("POST", "/api/v1/analytics/events")]
    public async Task DisabledRoutesReturnUncacheableNotFound(string method, string path)
    {
        using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(
            builder => builder.UseEnvironment("Production")
                .UseSetting("ConnectionStrings:DefaultConnection", "Host=localhost;Database=unused"));
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(new HttpMethod(method), path);
        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        Assert.True(response.Headers.CacheControl?.NoStore);
        using var problem = JsonDocument.Parse(
            await response.Content.ReadAsStringAsync());
        Assert.Equal("NOT_FOUND", problem.RootElement.GetProperty("code").GetString());
    }
}
