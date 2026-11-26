using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Identity.Contracts;
using CityVibe.Api.Features.Identity.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;

namespace CityVibe.Tests.Integration.Catalog;

public sealed partial class AdminCatalogTests
{
    private AsyncServiceScope Scope() => fixture.Server.Services.CreateAsyncScope();

    private static AppDbContext Database(AsyncServiceScope scope)
        => scope.ServiceProvider.GetRequiredService<AppDbContext>();

    private HttpClient NewClient() => fixture.CreateClient(new WebApplicationFactoryClientOptions
    {
        BaseAddress = new Uri("https://localhost"),
        AllowAutoRedirect = false
    });

    private async Task<ApplicationUser> Staff(params string[] roles)
    {
        await using var scope = Scope();
        var manager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var roleManager = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<Guid>>>();
        foreach (var role in roles)
        {
            if (!await roleManager.RoleExistsAsync(role))
            {
                Assert.True((await roleManager.CreateAsync(new IdentityRole<Guid>(role))).Succeeded);
            }
        }

        var user = new ApplicationUser { UserName = NewSlug() };
        Assert.True((await manager.CreateAsync(user, Password)).Succeeded);
        Assert.True((await manager.AddToRolesAsync(user, roles)).Succeeded);
        return user;
    }

    private async Task<HttpClient> Login(ApplicationUser user)
    {
        var client = NewClient();
        await RefreshCsrf(client);
        using var response = await Send(client, HttpMethod.Post, $"{Auth}/login", new { username = user.UserName, password = Password });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await RefreshCsrf(client);
        return client;
    }

    private static readonly string Password = $"Cv1!{Convert.ToHexString(RandomNumberGenerator.GetBytes(16))}";

    private static async Task RefreshCsrf(HttpClient client)
    {
        var token = await client.GetFromJsonAsync<CsrfDto>($"{Auth}/csrf");
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", token!.RequestToken);
    }

    private static string NewSlug() => $"admin-{Guid.NewGuid():N}";
    private static string Revisions(Guid id) => $"{Places}/{id}/revisions";
    private static string RevisionUrl(Guid id) => $"/api/v1/admin/place-revisions/{id}";

    private static object PlaceInput(string slug, object? draft = null)
        => new { cityId = City, slug, revision = draft ?? new { name = "New draft" } };

    private static Dictionary<string, object?> Draft(string name = "Edited draft", Guid[]? tags = null, string sourceType = "official")
        => new()
        {
            ["name"] = name,
            ["description"] = "Description",
            ["categoryId"] = Category,
            ["address"] = null,
            ["priceType"] = "UNKNOWN",
            ["priceMinKopecks"] = null,
            ["priceMaxKopecks"] = null,
            ["durationMinMinutes"] = null,
            ["durationMaxMinutes"] = null,
            ["openingHours"] = null,
            ["websiteUrl"] = null,
            ["mapUrl"] = null,
            ["ageLabel"] = null,
            ["checkedAt"] = "2026-11-25T12:00:00+03:00",
            ["tagIds"] = tags ?? [],
            ["sources"] = new[] { new { sourceUrl = "https://example.com/source", sourceType, checkedAt = "2026-11-25T09:00:00Z" } },
            ["media"] = Array.Empty<object>()
        };

    private static async Task<AdminPlaceDto> Create(HttpClient client, object? draft = null)
    {
        using var response = await Send(client, HttpMethod.Post, Places, PlaceInput(NewSlug(), draft));
        await Status(response, HttpStatusCode.Created);
        var place = (await response.Content.ReadFromJsonAsync<AdminPlaceDto>())!;
        Assert.EndsWith(RevisionUrl(place.LatestRevisionId), response.Headers.Location!.ToString());
        return place;
    }

    private static async Task<PagedResponse<AdminPlaceDto>> List(HttpClient client, string query)
    {
        using var response = await client.GetAsync($"{Places}?{query}");
        await Status(response, HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<PagedResponse<AdminPlaceDto>>())!;
    }

    private static async Task<(PlaceRevisionDto Dto, string ETag)> ReadRevision(HttpClient client, Guid id)
        => await ReadRevisionResponse(await client.GetAsync(RevisionUrl(id)), HttpStatusCode.OK);

    private static async Task<(PlaceRevisionDto Dto, string ETag)> ReadRevisionResponse(HttpResponseMessage response, HttpStatusCode status)
    {
        using (response)
        {
            await Status(response, status);
            var etag = response.Headers.ETag!;
            Assert.False(etag.IsWeak);
            AssertStrongTag(etag.Tag);
            var revision = (await response.Content.ReadFromJsonAsync<PlaceRevisionDto>())!;
            if (status == HttpStatusCode.Created)
            {
                Assert.EndsWith(RevisionUrl(revision.Id), response.Headers.Location!.ToString());
            }

            return (revision, etag.Tag);
        }
    }

    private static Task<HttpResponseMessage> Put(HttpClient client, (PlaceRevisionDto Dto, string ETag) revision, object draft)
        => Send(client, HttpMethod.Put, RevisionUrl(revision.Dto.Id), draft, revision.ETag);

    private static Task<HttpResponseMessage> Fork(HttpClient client, AdminPlaceDto place, Guid baseId)
        => Send(client, HttpMethod.Post, Revisions(place.Id), new { baseRevisionId = baseId }, place.Etag);

    private static async Task<HttpResponseMessage> Send(HttpClient client, HttpMethod method, string url, object body, string? etag = null)
    {
        using var request = new HttpRequestMessage(method, url);
        request.Content = JsonContent.Create(body);
        if (etag is not null)
        {
            request.Headers.TryAddWithoutValidation("If-Match", etag);
        }

        return await client.SendAsync(request);
    }

    private static void AssertStrongTag(string value) => Assert.Matches("""^"[^"]+"$""", value);

    private static async Task Status(HttpResponseMessage response, HttpStatusCode status)
    {
        Assert.True(response.StatusCode == status, $"Expected {status}, got {response.StatusCode}: {await response.Content.ReadAsStringAsync()}");
        Assert.True(response.Headers.CacheControl?.NoStore);
    }

    private static async Task Problem(HttpResponseMessage response, int status, string code)
    {
        using (response)
        {
            await Status(response, (HttpStatusCode)status);
            Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
            var body = await response.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal(code, body.GetProperty("code").GetString());
        }
    }
}
