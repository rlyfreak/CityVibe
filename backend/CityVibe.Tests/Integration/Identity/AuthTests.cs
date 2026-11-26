using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using CityVibe.Api.Features.Identity.Contracts;
using CityVibe.Api.Features.Identity.Entities;
using CityVibe.Tests.Integration.Catalog;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;

namespace CityVibe.Tests.Integration.Identity;

[Trait("Category", "PostgreSql")]
public sealed class AuthTests(CatalogDatabaseFixture fixture)
    : IClassFixture<CatalogDatabaseFixture>
{
    private const string BaseUrl = "/api/v1/admin/auth";

    [Fact]
    public async Task AnonymousUser_CannotAccessSession()
    {
        using var client = CreateClient();

        await AssertProblemAsync(
            await client.GetAsync($"{BaseUrl}/me"),
            HttpStatusCode.Unauthorized,
            "AUTH_REQUIRED");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("invalid-token")]
    public async Task Login_RejectsInvalidCsrf(string? token)
    {
        using var client = CreateClient();

        await AssertProblemAsync(
            await PostAsync(client, "login", token, new
            {
                username = "test-user",
                password = "invalid"
            }),
            HttpStatusCode.Forbidden,
            "CSRF_INVALID");
    }

    [Theory]
    [InlineData("Editor")]
    [InlineData("Moderator")]
    [InlineData("Admin")]
    public async Task StaffSession_LoginAndLogout(string role)
    {
        var user = await CreateUserAsync(role);
        using var client = CreateClient();

        var anonymousToken = await GetCsrfAsync(client);

        using var login = await PostAsync(
            client, "login", anonymousToken, new
            {
                username = user.Username,
                password = user.Password
            });

        Assert.Equal(HttpStatusCode.OK, login.StatusCode);

        var cookie = Assert.Single(
            login.Headers.GetValues("Set-Cookie"),
                value => value.StartsWith(
                    "cityvibe_session=", StringComparison.Ordinal));

        Assert.Contains("httponly", cookie,
            StringComparison.OrdinalIgnoreCase);

        Assert.Contains("secure", cookie,
            StringComparison.OrdinalIgnoreCase);

        Assert.Contains("samesite=strict", cookie,
            StringComparison.OrdinalIgnoreCase);

        var me = await client.GetFromJsonAsync<CurrentUserDto>(
            $"{BaseUrl}/me");

        Assert.NotNull(me);
        Assert.Equal(user.Username, me.Username);
        Assert.Equal(new[] { role }, me.Roles);

        await AssertProblemAsync(
            await PostAsync(client, "logout"),
            HttpStatusCode.Forbidden,
            "CSRF_INVALID");

        await AssertProblemAsync(
            await PostAsync(client, "logout", anonymousToken),
            HttpStatusCode.Forbidden,
            "CSRF_INVALID");

        var token = await GetCsrfAsync(client);

        using var logout = await PostAsync(client, "logout", token);

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);

        await AssertProblemAsync(
            await client.GetAsync($"{BaseUrl}/me"),
            HttpStatusCode.Unauthorized,
            "AUTH_REQUIRED");

        // Проверяем, что старая cookie больше не работает.
        using var replay = CreateClient(handleCookies: false);

        using var request = new HttpRequestMessage(
            HttpMethod.Get, $"{BaseUrl}/me");

        request.Headers.TryAddWithoutValidation(
            "Cookie", cookie.Split(';')[0]);

        await AssertProblemAsync(
            await replay.SendAsync(request),
            HttpStatusCode.Unauthorized,
            "AUTH_REQUIRED");
    }

    [Fact]
    public async Task Login_LocksAccountAfterFiveFailures()
    {
        var user = await CreateUserAsync("Editor");
        using var client = CreateClient();

        var token = await GetCsrfAsync(client);

        for (var attempt = 0; attempt < 5; attempt++)
        {
            await AssertProblemAsync(
                await PostAsync(client, "login", token, new
                {
                    username = user.Username,
                    password = "wrong-password"
                }),
                HttpStatusCode.Unauthorized,
                "AUTH_REQUIRED");
        }

        await AssertProblemAsync(
            await PostAsync(client, "login", token, new
            {
                username = user.Username,
                password = user.Password
            }),
            HttpStatusCode.Unauthorized,
            "AUTH_REQUIRED");
    }

    private HttpClient CreateClient(bool handleCookies = true)
    {
        return fixture.CreateClient(
            new WebApplicationFactoryClientOptions
            {
                BaseAddress = new Uri("https://localhost"),
                AllowAutoRedirect = false,
                HandleCookies = handleCookies
            });
    }

    private async Task<(string Username, string Password)> CreateUserAsync(
        string role)
    {
        await using var scope =
            fixture.Server.Services.CreateAsyncScope();

        var users = scope.ServiceProvider
            .GetRequiredService<UserManager<ApplicationUser>>();

        var roles = scope.ServiceProvider
            .GetRequiredService<RoleManager<IdentityRole<Guid>>>();

        if (!await roles.RoleExistsAsync(role))
        {
            Assert.True((await roles.CreateAsync(
                new IdentityRole<Guid>(role))).Succeeded);
        }

        var username = $"test-{Guid.NewGuid():N}";

        var password =
            Convert.ToHexString(RandomNumberGenerator.GetBytes(16))
            + "aA!1";

        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            UserName = username,
            LockoutEnabled = true
        };

        Assert.True((await users.CreateAsync(user, password)).Succeeded);
        Assert.True((await users.AddToRoleAsync(user, role)).Succeeded);

        return (username, password);
    }

    private static async Task<string> GetCsrfAsync(HttpClient client)
    {
        using var response = await client.GetAsync($"{BaseUrl}/csrf");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var dto = await response.Content.ReadFromJsonAsync<CsrfDto>();

        Assert.NotNull(dto);
        Assert.False(string.IsNullOrWhiteSpace(dto.RequestToken));

        return dto.RequestToken;
    }

    private static async Task<HttpResponseMessage> PostAsync(
        HttpClient client,
        string path,
        string? token = null,
        object? body = null)
    {
        using var request = new HttpRequestMessage(
            HttpMethod.Post, $"{BaseUrl}/{path}");

        if (token is not null)
        {
            request.Headers.Add("X-CSRF-TOKEN", token);
        }

        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        return await client.SendAsync(request);
    }

    private static async Task AssertProblemAsync(
        HttpResponseMessage response,
        HttpStatusCode expectedStatus,
        string expectedCode)
    {
        using (response)
        {
            Assert.Equal(expectedStatus, response.StatusCode);

            Assert.Equal("application/problem+json",
                response.Content.Headers.ContentType?.MediaType);

            using var json = JsonDocument.Parse(
                await response.Content.ReadAsStringAsync());

            Assert.Equal(expectedCode,
                json.RootElement.GetProperty("code").GetString());
        }
    }
}
