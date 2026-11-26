using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Features.Identity.Entities;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CityVibe.Tests.Integration.Catalog;

[Trait("Category", "PostgreSql")]
public sealed partial class AdminCatalogTests(CatalogDatabaseFixture fixture)
    : IClassFixture<CatalogDatabaseFixture>
{
    private const string Places = "/api/v1/admin/places";
    private const string Auth = "/api/v1/admin/auth";
    private static readonly Guid City = Guid.Parse("10000000-0000-0000-0000-000000000001");
    private static readonly Guid Category = Guid.Parse("50000000-0000-4000-8000-000000000001");
    private static readonly Guid Quiet = Guid.Parse("51000000-0000-4000-8000-000000000001");
    private static readonly Guid Art = Guid.Parse("51000000-0000-4000-8000-000000000003");

    [Fact]
    public async Task AnonymousCannotUseAdminRoutesButCanReadPublicCatalog()
    {
        var id = Guid.NewGuid();
        using var client = NewClient();
        await Problem(await client.GetAsync(Places), 401, "AUTH_REQUIRED");
        await Problem(await Send(client, HttpMethod.Post, Places, PlaceInput(NewSlug())), 401, "AUTH_REQUIRED");
        await Problem(await Send(client, HttpMethod.Post, Revisions(id), new { baseRevisionId = id }), 401, "AUTH_REQUIRED");
        await Problem(await client.GetAsync(RevisionUrl(id)), 401, "AUTH_REQUIRED");
        await Problem(await Send(client, HttpMethod.Put, RevisionUrl(id), Draft()), 401, "AUTH_REQUIRED");
        using var response = await client.GetAsync("/api/v1/places/test-museum");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Theory]
    [InlineData("Moderator")]
    [InlineData("Admin")]
    public async Task NonEditorsCanReadButCannotWrite(string role)
    {
        var editor = await Staff("Editor");
        using var author = await Login(editor);
        var place = await Create(author);
        var revision = await ReadRevision(author, place.LatestRevisionId);
        using var staff = await Login(await Staff(role));
        Assert.Equal(place, Assert.Single((await List(staff, $"q={place.Slug}")).Items));
        Assert.Equal(revision.ETag, (await ReadRevision(staff, revision.Dto.Id)).ETag);

        var forbiddenSlug = NewSlug();
        await Problem(await Send(staff, HttpMethod.Post, Places, PlaceInput(forbiddenSlug)), 403, "ACCESS_DENIED");
        await Problem(await Fork(staff, place, revision.Dto.Id), 403, "ACCESS_DENIED");
        await Problem(await Put(staff, revision, Draft()), 403, "ACCESS_DENIED");
        await using var scope = Scope();
        var db = Database(scope);
        Assert.False(await db.Places.AnyAsync(x => x.Slug == forbiddenSlug));
        Assert.Equal(1, await db.PlaceRevisions.CountAsync(x => x.PlaceId == place.Id));
        Assert.Equal(1, (await db.PlaceRevisions.SingleAsync(x => x.Id == revision.Dto.Id)).Version);
    }

    [Fact]
    public async Task WritesRequireCsrfAndCurrentEditorRole()
    {
        var user = await Staff("Editor", "Moderator");
        using var client = await Login(user);
        using var other = await Login(await Staff("Editor"));
        var place = await Create(client);
        var original = await ReadRevision(client, place.LatestRevisionId);
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        await Problem(await Put(client, original, Draft()), 403, "CSRF_INVALID");

        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", other.DefaultRequestHeaders.GetValues("X-CSRF-TOKEN").Single());
        var slug = NewSlug();
        await Problem(await Send(client, HttpMethod.Post, Places, PlaceInput(slug)), 403, "CSRF_INVALID");
        await Problem(await Fork(client, place, original.Dto.Id), 403, "CSRF_INVALID");
        await RefreshCsrf(client);

        await using var scope = Scope();
        var manager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var currentUser = await manager.FindByIdAsync(user.Id.ToString());
        Assert.True((await manager.RemoveFromRoleAsync(currentUser!, "Editor")).Succeeded);
        await Problem(await Put(client, original, Draft()), 403, "ACCESS_DENIED");
        var db = Database(scope);
        Assert.False(await db.Places.AnyAsync(x => x.Slug == slug));
        Assert.Equal(1, await db.PlaceRevisions.CountAsync(x => x.PlaceId == place.Id));
        Assert.Equal(1, (await db.PlaceRevisions.SingleAsync(x => x.Id == original.Dto.Id)).Version);
    }

    [Fact]
    public async Task CreateMakesAnUnpublishedDraftAndAdminListPagesAndFilters()
    {
        var user = await Staff("Editor");
        using var client = await Login(user);
        var place = await Create(client);
        var revision = await ReadRevision(client, place.LatestRevisionId);
        Assert.Equal("ACTIVE", place.Status);
        Assert.Equal("DRAFT", place.LatestRevisionStatus);
        Assert.Null(place.PublishedRevisionId);
        AssertStrongTag(place.Etag);
        Assert.Null(revision.Dto.ReviewDueAt);
        Assert.Equal("UNKNOWN", revision.Dto.PriceType);
        Assert.Equal(user.Id, revision.Dto.AuthorId);
        Assert.Equal(place.Id, revision.Dto.PlaceId);
        Assert.Equal(1, revision.Dto.RevisionNo);

        var page = await List(client, $"status=ACTIVE&q={place.Slug.ToUpperInvariant()}&page_size=1");
        Assert.Equal(place, Assert.Single(page.Items));
        Assert.Equal((1, 1, 1), (page.Page, page.PageSize, page.Total));
        Assert.Empty((await List(client, $"q={place.Slug}&page_size=1&page=2")).Items);
        Assert.Empty((await List(client, $"q={place.Slug}&status=ARCHIVED")).Items);
        Assert.Contains((await List(client, "q=Hidden&status=SUSPENDED")).Items, x => x.Slug == "test-hidden");
        await Problem(await client.GetAsync($"{Places}?status=active"), 400, "VALIDATION_ERROR");
        await Problem(await client.GetAsync($"{Places}?status="), 400, "VALIDATION_ERROR");
        await Problem(await client.GetAsync($"{Places}?page_size=51"), 400, "VALIDATION_ERROR");

        using var anonymous = NewClient();
        await Problem(await anonymous.GetAsync($"/api/v1/places/{place.Slug}"), 404, "NOT_FOUND");
        var publicPage = await anonymous.GetFromJsonAsync<PagedResponse<PlaceListItemDto>>("/api/v1/places?q=New%20draft");
        Assert.DoesNotContain(publicPage!.Items, x => x.Slug == place.Slug);

        await using var scope = Scope();
        var db = Database(scope);
        var savedPlace = await db.Places.SingleAsync(x => x.Id == place.Id);
        var saved = await db.PlaceRevisions.SingleAsync(x => x.PlaceId == place.Id);
        Assert.Null(savedPlace.PublishedRevisionId);
        Assert.Equal(1, savedPlace.RowVersion);
        Assert.Equal((revision.Dto.Id, user.Id, RevisionStatus.Draft, 1, 1L),
            (saved.Id, saved.AuthorId, saved.Status, saved.RevisionNo, saved.Version));
    }

    [Fact]
    public async Task SlugConflictLeavesOnePlaceAndOneDraft()
    {
        using var client = await Login(await Staff("Editor"));
        var place = await Create(client);
        await Problem(await Send(client, HttpMethod.Post, Places, PlaceInput(place.Slug)), 409, "SLUG_CONFLICT");
        await using var scope = Scope();
        var db = Database(scope);
        Assert.Equal(1, await db.Places.CountAsync(x => x.Slug == place.Slug));
        Assert.Equal(1, await db.PlaceRevisions.CountAsync(x => x.PlaceId == place.Id));
    }

    [Theory]
    [InlineData("FREE", 0L, 0L)]
    [InlineData("FIXED", 9007199254740991L, 9007199254740991L)]
    [InlineData("RANGE", 100L, 200L)]
    [InlineData("FROM", 100L, null)]
    [InlineData("UNKNOWN", null, null)]
    public async Task ValidPriceShapesRoundTrip(string type, long? min, long? max)
    {
        using var client = await Login(await Staff("Editor"));
        var place = await Create(client, new
        {
            name = "Valid price",
            priceType = type,
            priceMinKopecks = min,
            priceMaxKopecks = max,
            durationMinMinutes = 20,
            durationMaxMinutes = 30
        });
        var (dto, _) = await ReadRevision(client, place.LatestRevisionId);
        Assert.Equal((type, min, max, 20, 30),
            (dto.PriceType, dto.PriceMinKopecks, dto.PriceMaxKopecks, dto.DurationMinMinutes, dto.DurationMaxMinutes));
    }

    public static TheoryData<string, string> InvalidDrafts => new()
    {
        { "name", "\"\"" },
        { "name", "null" },
        { "name", "\"bad\\u0000text\"" },
        { "name", JsonSerializer.Serialize(new string('x', 151)) },
        { "priceType", "\"RANGE\"" },
        { "priceType", "\"unknown\"" },
        { "priceMinKopecks", "9007199254740992" },
        { "priceMinKopecks", "\"0\"" },
        { "durationMinMinutes", "1" },
        { "categoryId", "\"50000000-0000-4000-8000-000000000099\"" },
        { "tagIds", "[\"51000000-0000-4000-8000-000000000099\"]" },
        { "tagIds", $"[\"{Quiet}\",\"{Quiet}\"]" },
        { "tagIds", "null" },
        { "websiteUrl", "\"http://example.com\"" },
        { "mapUrl", "\"https:///map\"" },
        { "checkedAt", "\"2026-11-25\"" },
        { "checkedAt", "\"9999-12-31T00:00:00Z\"" },
        { "sources", "[null]" },
        { "sources", "null" },
        { "sources", "[{\"sourceUrl\":\"https://example.com\",\"sourceType\":\"official\"}]" },
        { "sources", "[{\"sourceUrl\":\"http://example.com\",\"sourceType\":\"official\",\"checkedAt\":\"2026-11-25T00:00:00Z\"}]" },
        { "sources", "[{\"sourceUrl\":\"https://example.com\",\"sourceType\":\"official\",\"checkedAt\":\"2026-11-25T00:00:00Z\",\"id\":null}]" },
        { "media", $"[{{\"mediaId\":\"{Quiet}\",\"sortOrder\":0,\"altText\":\"example\"}}]" },
        { "media", "null" },
        { "authorId", "null" },
        { "Name", "\"Wrong casing\"" },
        { "reviewDueAt", "null" }
    };

    [Theory]
    [MemberData(nameof(InvalidDrafts))]
    public async Task InvalidDraftCannotBePersisted(string field, string value)
    {
        using var client = await Login(await Staff("Editor"));
        var slug = NewSlug();
        var draft = new Dictionary<string, JsonElement>
        {
            ["name"] = JsonSerializer.SerializeToElement("Invalid draft"),
            [field] = JsonSerializer.Deserialize<JsonElement>(value)
        };
        await Problem(await Send(client, HttpMethod.Post, Places, PlaceInput(slug, draft)), 400, "VALIDATION_ERROR");
        await using var scope = Scope();
        Assert.False(await Database(scope).Places.AnyAsync(x => x.Slug == slug));
    }

    [Fact]
    public async Task InvalidReferencesAndIncompletePutLeaveVersionsUntouched()
    {
        using var client = await Login(await Staff("Editor"));
        var place = await Create(client);
        var anotherPlace = await Create(client);
        var revision = await ReadRevision(client, place.LatestRevisionId);
        await Problem(await Send(client, HttpMethod.Post, Places,
            new { cityId = Guid.NewGuid(), slug = NewSlug(), revision = new { name = "Name" } }), 400, "VALIDATION_ERROR");
        await Problem(await Send(client, HttpMethod.Post, Places, PlaceInput("Invalid/Slug")), 400, "VALIDATION_ERROR");
        await Problem(await Fork(client, place, Guid.NewGuid()), 400, "VALIDATION_ERROR");
        await Problem(await Fork(client, place, anotherPlace.LatestRevisionId), 400, "VALIDATION_ERROR");
        await Problem(await Put(client, revision, new { name = "Partial update" }), 400, "VALIDATION_ERROR");
        foreach (var field in new[] { "id", "placeId", "authorId", "revisionNo", "status", "version", "publishedRevisionId" })
        {
            var invalid = Draft();
            invalid[field] = null;
            await Problem(await Put(client, revision, invalid), 400, "VALIDATION_ERROR");
        }

        Assert.Equal(revision.ETag, (await ReadRevision(client, revision.Dto.Id)).ETag);
        Assert.Equal(place, Assert.Single((await List(client, $"q={place.Slug}")).Items));
        await using var scope = Scope();
        var db = Database(scope);
        Assert.Equal(1, await db.PlaceRevisions.CountAsync(x => x.PlaceId == place.Id));
        Assert.Equal(1, (await db.Places.SingleAsync(x => x.Id == place.Id)).RowVersion);
    }

    [Fact]
    public async Task DuplicateJsonMembersAreRejectedWithoutWriting()
    {
        using var client = await Login(await Staff("Editor"));
        var slug = NewSlug();
        using var body = new StringContent(
            $$$"""{"cityId":"{{{City}}}","slug":"{{{slug}}}","revision":{"name":"First","name":"Second"}}""",
            Encoding.UTF8, "application/json");
        await Problem(await client.PostAsync(Places, body), 400, "VALIDATION_ERROR");
        await using var scope = Scope();
        Assert.False(await Database(scope).Places.AnyAsync(x => x.Slug == slug));
    }

    [Fact]
    public async Task PutReplacesAllFieldsAndLinksAndRejectsMissingOrStalePreconditions()
    {
        using var client = await Login(await Staff("Editor"));
        var place = await Create(client, Draft(tags: [Quiet]));
        var before = await ReadRevision(client, place.LatestRevisionId);
        await Problem(await Send(client, HttpMethod.Put, RevisionUrl(before.Dto.Id), Draft()), 428, "PRECONDITION_REQUIRED");
        await Problem(await Send(client, HttpMethod.Post, Revisions(place.Id),
            new { baseRevisionId = before.Dto.Id }), 428, "PRECONDITION_REQUIRED");
        await Problem(await Send(client, HttpMethod.Put, RevisionUrl(before.Dto.Id), Draft(), $"W/{before.ETag}"), 412, "VERSION_CONFLICT");
        await Problem(await Send(client, HttpMethod.Put, RevisionUrl(before.Dto.Id), Draft(), place.Etag), 412, "VERSION_CONFLICT");

        var updated = Draft("Replaced", [Art]);
        updated["description"] = null;
        updated["websiteUrl"] = "https://example.org/new";
        updated["priceType"] = "FIXED";
        updated["priceMinKopecks"] = updated["priceMaxKopecks"] = 42000L;
        var after = await ReadRevisionResponse(await Put(client, before, updated), HttpStatusCode.OK);
        Assert.NotEqual(before.ETag, after.ETag);
        Assert.Equal(new DateTimeOffset(2026, 11, 25, 9, 0, 0, TimeSpan.Zero), after.Dto.CheckedAt);
        Assert.Equal(after.Dto.CheckedAt?.AddDays(30), after.Dto.ReviewDueAt);
        Assert.Null(after.Dto.Description);
        Assert.Equal(new[] { Art }, after.Dto.TagIds);
        Assert.NotEqual(Assert.Single(before.Dto.Sources).Id, Assert.Single(after.Dto.Sources).Id);
        Assert.Equal(after.ETag, (await ReadRevision(client, after.Dto.Id)).ETag);
        await Problem(await Put(client, before, Draft()), 412, "VERSION_CONFLICT");
        await using var scope = Scope();
        var db = Database(scope);
        var saved = await db.PlaceRevisions.SingleAsync(x => x.Id == after.Dto.Id);
        Assert.Equal(("Replaced", 2L, 42000L, before.Dto.AuthorId), (saved.Name, saved.Version, saved.PriceMinKopecks, saved.AuthorId));
        Assert.Equal(Art, await db.PlaceRevisionTags.Where(x => x.RevisionId == saved.Id).Select(x => x.TagId).SingleAsync());
        Assert.Equal(Assert.Single(after.Dto.Sources).Id, (await db.ContentSources.SingleAsync(x => x.RevisionId == saved.Id)).Id);
    }

    [Theory]
    [InlineData(RevisionStatus.Approved)]
    [InlineData(RevisionStatus.Published)]
    public async Task CombinedRolesDoNotBypassAuthorOrImmutableStatus(RevisionStatus status)
    {
        using var author = await Login(await Staff("Editor", "Moderator"));
        using var other = await Login(await Staff("Editor", "Admin"));
        var place = await Create(author);
        var revision = await ReadRevision(other, place.LatestRevisionId);
        await Problem(await Put(other, revision, Draft()), 403, "ACCESS_DENIED");

        await using var scope = Scope();
        var db = Database(scope);
        await db.PlaceRevisions.Where(x => x.Id == revision.Dto.Id)
            .ExecuteUpdateAsync(set => set.SetProperty(x => x.Status, status).SetProperty(x => x.Version, 2));
        var immutable = await ReadRevision(author, revision.Dto.Id);
        await Problem(await Put(author, immutable, Draft()), 409, "INVALID_TRANSITION");
        var saved = await db.PlaceRevisions.SingleAsync(x => x.Id == revision.Dto.Id);
        Assert.Equal((status, 2L, revision.Dto.Name), (saved.Status, saved.Version, saved.Name));
    }

    [Fact]
    public async Task ForkOfPublishedRevisionCopiesContentWithoutChangingPublishedState()
    {
        var editor = await Staff("Editor");
        using var client = await Login(editor);
        var place = Assert.Single((await List(client, "q=test-museum")).Items);
        var source = await ReadRevision(client, place.PublishedRevisionId!.Value);
        var created = await ReadRevisionResponse(await Fork(client, place, source.Dto.Id), HttpStatusCode.Created);
        Assert.NotEqual(source.Dto.Id, created.Dto.Id);
        Assert.NotEqual(source.ETag, created.ETag);
        Assert.Equal((place.Id, 2, "DRAFT", editor.Id), (created.Dto.PlaceId, created.Dto.RevisionNo, created.Dto.Status, created.Dto.AuthorId));
        Assert.Equal(source.Dto.Name, created.Dto.Name);
        Assert.Equal(source.Dto.CheckedAt, created.Dto.CheckedAt);
        Assert.Equal(source.Dto.ReviewDueAt, created.Dto.ReviewDueAt);
        Assert.Equal(source.Dto.TagIds, created.Dto.TagIds);
        var originalSource = Assert.Single(source.Dto.Sources);
        var copiedSource = Assert.Single(created.Dto.Sources);
        Assert.NotEqual(originalSource.Id, copiedSource.Id);
        Assert.Equal(originalSource with { Id = copiedSource.Id }, copiedSource);

        await Problem(await Fork(client, place, source.Dto.Id), 412, "VERSION_CONFLICT");
        await using var scope = Scope();
        var db = Database(scope);
        var saved = await db.Places.SingleAsync(x => x.Id == place.Id);
        Assert.Equal(source.Dto.Id, saved.PublishedRevisionId);
        Assert.Equal(2, saved.RowVersion);
        Assert.Equal(1, (await db.PlaceRevisions.SingleAsync(x => x.Id == source.Dto.Id)).Version);
        Assert.Equal(2, await db.PlaceRevisions.CountAsync(x => x.PlaceId == place.Id));
        var latest = Assert.Single((await List(client, "q=test-museum")).Items);
        Assert.Equal(created.Dto.Id, latest.LatestRevisionId);
        Assert.NotEqual(place.Etag, latest.Etag);
        using var response = await fixture.Client.GetAsync("/api/v1/places/test-museum");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }
}
