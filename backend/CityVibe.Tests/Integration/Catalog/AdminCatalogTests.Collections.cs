using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Tests.Integration.Catalog;

public sealed partial class AdminCatalogTests
{
    private const string Collections = "/api/v1/admin/collections";
    private const string PublicCollections = "/api/v1/collections";

    [Fact]
    public async Task CollectionDraftCanBeReplacedAndForkedWithOrderedItems()
    {
        using var author = await Login(await Staff("Editor"));
        var second = await Staff("Editor");
        using var other = await Login(second);
        using var visitor = NewClient();

        var collection = await CreateCollection(author);
        var draft = await GetCollectionRevision(author, collection.LatestRevisionId);
        Assert.Equal(("ACTIVE", "DRAFT", 1), (collection.Status, draft.Dto.Status, draft.Dto.RevisionNo));
        AssertStrongTag(collection.Etag);
        Assert.Null(collection.PublishedRevisionId);
        Assert.Null(draft.Dto.ReviewDueAt);
        Assert.Null(draft.Dto.Description);
        Assert.Empty(draft.Dto.Items);
        await Problem(await visitor.GetAsync(Collections), 401, "AUTH_REQUIRED");
        await Problem(await visitor.GetAsync($"{PublicCollections}/{collection.Slug}"), 404, "NOT_FOUND");
        await Problem(await Send(author, HttpMethod.Post, Collections,
            new { slug = collection.Slug, revision = new { title = "Duplicate" } }), 409, "SLUG_CONFLICT");

        var museum = await PlaceId("test-museum");
        var park = await PlaceId("test-park");
        var update = CollectionDraft([new(museum, 4), new(park, 0)]);
        var url = CollectionRevisionUrl(draft.Dto.Id);
        await Problem(await Send(other, HttpMethod.Put, url, update, draft.ETag), 403, "ACCESS_DENIED");
        await Problem(await Send(author, HttpMethod.Put, url, update), 428, "PRECONDITION_REQUIRED");
        await Problem(await Send(author, HttpMethod.Put, url, update, collection.Etag), 412, "VERSION_CONFLICT");
        await Problem(await Send(author, HttpMethod.Put, url, new { title = "Partial" }, draft.ETag), 400, "VALIDATION_ERROR");
        var first = await ReadCollectionRevision(
            await Send(author, HttpMethod.Put, url, update, draft.ETag), HttpStatusCode.OK);
        Assert.Equal(new[] { park, museum }, first.Dto.Items.Select(x => x.PlaceId));
        Assert.Equal(TimeSpan.Zero, first.Dto.ReviewDueAt!.Value.Offset);

        var swap = CollectionDraft([new(museum, 0), new(park, 4)]);
        var updated = await ReadCollectionRevision(
            await Send(author, HttpMethod.Put, url, swap, first.ETag), HttpStatusCode.OK);
        Assert.Equal(new[] { museum, park }, updated.Dto.Items.Select(x => x.PlaceId));
        await Problem(await Send(author, HttpMethod.Put, url, update, first.ETag), 412, "VERSION_CONFLICT");

        var current = await CollectionRow(other, collection.Slug);
        Assert.Equal(collection.Id, current.Id);
        await Problem(await ForkCollection(other, current with { Etag = collection.Etag }, updated.Dto.Id), 412, "VERSION_CONFLICT");
        var another = await CreateCollection(other);
        await Problem(await ForkCollection(other, current, another.LatestRevisionId), 400, "VALIDATION_ERROR");
        var copy = await ReadCollectionRevision(await ForkCollection(other, current, updated.Dto.Id), HttpStatusCode.Created);
        Assert.Equal((collection.Id, second.Id, 2, "DRAFT"), (copy.Dto.CollectionId, copy.Dto.AuthorId, copy.Dto.RevisionNo, copy.Dto.Status));
        Assert.Equal(updated.Dto.Items, copy.Dto.Items);
        Assert.Equal(updated.Dto.Title, copy.Dto.Title);
        Assert.Equal(updated.Dto.Description, copy.Dto.Description);
        Assert.Equal(updated.Dto.ReviewDueAt, copy.Dto.ReviewDueAt);
        Assert.Equal(updated.ETag, (await GetCollectionRevision(author, updated.Dto.Id)).ETag);
        await Problem(await ForkCollection(other, current, updated.Dto.Id), 412, "VERSION_CONFLICT");

        var found = await CollectionRow(other, collection.Slug.ToUpperInvariant());
        Assert.Equal(copy.Dto.Id, found.LatestRevisionId);
        using var next = await other.GetAsync($"{Collections}?q={collection.Slug}&page_size=1&page=2");
        await Status(next, HttpStatusCode.OK);
        var page = (await next.Content.ReadFromJsonAsync<PagedResponse<AdminCollectionDto>>())!;
        Assert.Equal((2, 1, 1), (page.Page, page.PageSize, page.Total));
        Assert.Empty(page.Items);
        await Problem(await other.GetAsync($"{Collections}?status=active"), 400, "VALIDATION_ERROR");
    }

    [Theory]
    [InlineData("{}", "valid-slug")]
    [InlineData("{", "valid-slug")]
    [InlineData("""{"title":""}""", "valid-slug")]
    [InlineData("""{"Title":"Case"}""", "valid-slug")]
    [InlineData("""{"title":null}""", "valid-slug")]
    [InlineData("""{"title":1}""", "valid-slug")]
    [InlineData("""{"title":"One","title":"Two"}""", "valid-slug")]
    [InlineData("""{"title":"Draft","items":null}""", "valid-slug")]
    [InlineData("""{"title":"Draft","items":[null]}""", "valid-slug")]
    [InlineData("""{"title":"Draft","authorId":null}""", "valid-slug")]
    [InlineData("""{"title":"Draft","reviewDueAt":"2026-12-30T00:00:00"}""", "valid-slug")]
    [InlineData("""{"title":"Draft"}""", "not--a-slug")]
    public async Task CollectionRejectsInvalidDraftJson(string revision, string slug)
    {
        using var author = await Login(await Staff("Editor"));
        using var content = new StringContent(
            $$$"""{"slug":"{{{slug}}}","revision":{{{revision}}}}""", Encoding.UTF8, "application/json");
        await Problem(await author.PostAsync(Collections, content), 400, "VALIDATION_ERROR");
    }

    [Fact]
    public async Task CollectionRejectsMalformedItemsAndRequiresCsrfForWrites()
    {
        using var author = await Login(await Staff("Editor"));
        using var other = await Login(await Staff("Editor"));
        var museum = await PlaceId("test-museum");
        var park = await PlaceId("test-park");
        foreach (var items in new CollectionItemDto[][]
        {
            [new(museum, 0), new(museum, 1)],
            [new(museum, 0), new(park, 0)],
            [new(museum, -1)],
            [new(Guid.NewGuid(), 0)]
        })
        {
            await Problem(await Send(author, HttpMethod.Post, Collections,
                new { slug = NewSlug(), revision = CollectionDraft(items) }), 400, "VALIDATION_ERROR");
        }

        foreach (var revision in new object[]
        {
            new { title = new string('x', 151) },
            new { title = "Draft", description = new string('x', 2001) }
        })
        {
            await Problem(await Send(author, HttpMethod.Post, Collections, new { slug = NewSlug(), revision }),
                400, "VALIDATION_ERROR");
        }

        var collection = await CreateCollection(author);
        var draft = await GetCollectionRevision(author, collection.LatestRevisionId);
        var url = CollectionRevisionUrl(draft.Dto.Id);
        var complete = CollectionDraft([new(museum, 0)]);
        foreach (var item in new[]
        {
            $$$"""{"placeId":"{{{museum}}}"}""",
            $$$"""{"placeId":"{{{museum}}}","position":"0"}""",
            $$$"""{"placeId":"{{{museum}}}","position":0,"position":1}""",
            $$$"""{"placeId":"{{{museum}}}","position":0,"revisionId":null}"""
        })
        {
            using var request = new HttpRequestMessage(HttpMethod.Put, url)
            {
                Content = new StringContent(
                    $$$"""{"title":"Draft","description":null,"reviewDueAt":null,"items":[{{{item}}}]}""",
                    Encoding.UTF8, "application/json")
            };
            request.Headers.TryAddWithoutValidation("If-Match", draft.ETag);
            await Problem(await author.SendAsync(request), 400, "VALIDATION_ERROR");
        }

        author.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        await Problem(await Send(author, HttpMethod.Put, url, complete, draft.ETag), 403, "CSRF_INVALID");
        author.DefaultRequestHeaders.Add("X-CSRF-TOKEN", other.DefaultRequestHeaders.GetValues("X-CSRF-TOKEN").Single());
        await Problem(await ForkCollection(author, collection, draft.Dto.Id), 403, "CSRF_INVALID");
        Assert.Equal(draft.ETag, (await GetCollectionRevision(author, draft.Dto.Id)).ETag);
    }

    [Theory]
    [InlineData("reject", "REJECTED")]
    [InlineData("needs-info", "NEEDS_INFO")]
    public async Task CollectionDecisionRequiresReasonAndTerminalRevisionRemainsImmutable(string action, string state)
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));
        var collection = await CreateCollection(author, CollectionDraft([new(await PlaceId("test-museum"), 0)]));
        var draft = await GetCollectionRevision(author, collection.LatestRevisionId);
        var submitted = await ChangeCollection(author, draft, "submit");
        var taken = await ChangeCollection(moderator, submitted, "take");
        await Problem(await CollectionAction(moderator, taken, action, " "), 400, "VALIDATION_ERROR");
        var decided = await ChangeCollection(moderator, taken, action, "Verified decision");
        Assert.Equal(state, decided.Dto.Status);
        await Problem(await CollectionAction(moderator, decided, "approve", "Denied"), 409, "INVALID_TRANSITION");
        await Problem(await Send(author, HttpMethod.Put, CollectionRevisionUrl(decided.Dto.Id), CollectionDraft([]), decided.ETag),
            409, "INVALID_TRANSITION");
    }

    [Fact]
    public async Task CollectionLifecycleCombinesQueueAuditAndDynamicPublicPlaceVisibility()
    {
        var reviewer = await Staff("Moderator");
        using var author = await Login(await Staff("Editor", "Moderator"));
        using var moderator = await Login(reviewer);
        using var admin = await Login(await Staff("Admin"));
        using var visitor = NewClient();

        var park = await PlaceId("test-park");
        var hidden = await PlaceId("test-hidden");
        var expired = await PlaceId("test-expired");
        var place = await Create(author, ReadyDraft());
        var placeDraft = await ReadRevision(author, place.LatestRevisionId);
        var placed = await Publish(moderator, await ApproveDraft(author, moderator, placeDraft));
        var collection = await CreateCollection(author,
            CollectionDraft([new(park, 3), new(place.Id, 0), new(hidden, 1), new(expired, 2)]));
        var draft = await GetCollectionRevision(author, collection.LatestRevisionId);
        await Problem(await CollectionAction(moderator, draft, "publish", "Direct call"), 409, "INVALID_TRANSITION");
        await Problem(await CollectionAction(admin, draft, "publish", "Admin cannot publish"), 403, "ACCESS_DENIED");
        var placeQueue = await Create(author, ReadyDraft());
        await ReadRevisionResponse(await Moderate(author, await ReadRevision(author, placeQueue.LatestRevisionId), "submit"), HttpStatusCode.OK);
        var submitted = await ChangeCollection(author, draft, "submit");
        var both = await QueueItems(moderator, "status=PENDING_REVIEW");
        Assert.Contains(both, x => x.RevisionId == placeQueue.LatestRevisionId && x.EntityType == "place");
        Assert.Contains(both, x => x.RevisionId == draft.Dto.Id && x.EntityType == "collection");
        var queued = await QueueItems(moderator, "entity_type=collection&status=PENDING_REVIEW");
        Assert.Contains(queued, x => x.RevisionId == draft.Dto.Id);
        Assert.All(queued, x => Assert.Equal("collection", x.EntityType));

        var taken = await ChangeCollection(moderator, submitted, "take");
        await Problem(await CollectionAction(author, taken, "approve", "Self approval"), 403, "ACCESS_DENIED");
        var approved = await ChangeCollection(moderator, taken, "approve", "Verified");
        await Problem(await CollectionAction(author, approved, "publish", "Self publication"), 403, "ACCESS_DENIED");
        await Problem(await Send(author, HttpMethod.Put, CollectionRevisionUrl(approved.Dto.Id), CollectionDraft([]), approved.ETag),
            409, "INVALID_TRANSITION");
        var published = await ChangeCollection(moderator, approved, "publish", "Release");
        Assert.Equal("PUBLISHED", published.Dto.Status);
        var audit = await ReadAudit(admin, $"entity_type=collection&entity_id={collection.Id}&action=publish&actor_id={reviewer.Id}");
        var entry = Assert.Single(audit.Items);
        Assert.Equal((reviewer.Id, "collection", "APPROVED", "PUBLISHED", "Release"),
            (entry.ActorId, entry.EntityType, entry.BeforeState, entry.AfterState, entry.Reason));
        Assert.Equal(published.Dto.Id, entry.RevisionId);
        Assert.False(string.IsNullOrWhiteSpace(entry.RequestId));

        var publicUrl = $"{PublicCollections}/{collection.Slug}";
        var before = await ReadPublicCollection(visitor, publicUrl);
        Assert.Equal(new[] { place.Id, park }, before.Places.Select(x => x.Id));
        Assert.Equal(2, before.PlaceCount);
        using var list = await visitor.GetAsync(PublicCollections);
        await Status(list, HttpStatusCode.OK);
        var listing = await list.Content.ReadFromJsonAsync<CollectionListItemDto[]>();
        Assert.Equal(2, Assert.Single(listing!, x => x.Id == collection.Id).PlaceCount);

        using var placeHidden = await Send(admin, HttpMethod.Post, $"{Places}/{place.Id}/suspend",
            new { reason = "Emergency" }, (await List(admin, $"q={place.Slug}")).Items.Single().Etag);
        await Status(placeHidden, HttpStatusCode.OK);
        Assert.Equal(park, Assert.Single((await ReadPublicCollection(visitor, publicUrl)).Places).Id);
        Assert.Equal("PUBLISHED", placed.Dto.Status);

        var current = await CollectionRow(admin, collection.Slug);
        await Problem(await Send(admin, HttpMethod.Post, $"{Collections}/{collection.Id}/suspend",
            new { reason = "Emergency" }), 428, "PRECONDITION_REQUIRED");
        using var suspendedResponse = await Send(admin, HttpMethod.Post, $"{Collections}/{collection.Id}/suspend",
            new { reason = "Emergency" }, current.Etag);
        await Status(suspendedResponse, HttpStatusCode.OK);
        await Problem(await visitor.GetAsync(publicUrl), 404, "NOT_FOUND");
        var suspended = (await suspendedResponse.Content.ReadFromJsonAsync<AdminCollectionDto>())!;
        Assert.Equal(suspended.Etag, suspendedResponse.Headers.ETag!.Tag);
        Assert.Equal("SUSPENDED", suspended.Status);

        var fork = await ReadCollectionRevision(await ForkCollection(author, suspended, published.Dto.Id), HttpStatusCode.Created);
        var replacement = await ApproveCollection(author, moderator, fork);
        await Problem(await CollectionAction(moderator, replacement, "publish", "Blocked while suspended"), 409, "INVALID_TRANSITION");
        var forRestore = await CollectionRow(moderator, collection.Slug);
        var restoreUrl = $"{Collections}/{collection.Id}/restore";
        var restore = new { revisionId = replacement.Dto.Id, reason = "Rechecked" };
        await Problem(await Send(admin, HttpMethod.Post, restoreUrl, restore, forRestore.Etag), 403, "ACCESS_DENIED");
        await Problem(await Send(moderator, HttpMethod.Post, restoreUrl, restore, suspended.Etag), 412, "VERSION_CONFLICT");
        using var restoredResponse = await Send(moderator, HttpMethod.Post, restoreUrl, restore, forRestore.Etag);
        await Status(restoredResponse, HttpStatusCode.OK);
        var restored = (await restoredResponse.Content.ReadFromJsonAsync<AdminCollectionDto>())!;
        Assert.Equal(("ACTIVE", replacement.Dto.Id), (restored.Status, restored.PublishedRevisionId));
        Assert.Equal("SUPERSEDED", (await GetCollectionRevision(author, published.Dto.Id)).Dto.Status);
        Assert.Equal(park, Assert.Single((await ReadPublicCollection(visitor, publicUrl)).Places).Id);

        await using var scope = Scope();
        var db = Database(scope);
        await db.PlaceRevisions.Where(x => x.Id == db.Places.Where(p => p.Id == park).Select(p => p.PublishedRevisionId).Single())
            .ExecuteUpdateAsync(x => x.SetProperty(r => r.ReviewDueAt, new DateTimeOffset(2026, 11, 24, 0, 0, 0, TimeSpan.Zero)));
        try
        {
            await Problem(await visitor.GetAsync(publicUrl), 404, "NOT_FOUND");
            var publicItems = await visitor.GetFromJsonAsync<CollectionListItemDto[]>(PublicCollections);
            Assert.DoesNotContain(publicItems!, x => x.Id == collection.Id);
        }
        finally
        {
            await db.PlaceRevisions.Where(x => x.PlaceId == park && x.Status == RevisionStatus.Published)
                .ExecuteUpdateAsync(x => x.SetProperty(r => r.ReviewDueAt, r => r.CheckedAt!.Value.AddDays(30)));
        }
    }

    [Fact]
    public async Task CollectionPublishRollsBackOnAuditErrorAndConcurrentRetryCommitsOnce()
    {
        using var author = await Login(await Staff("Editor"));
        var reviewer = await Staff("Moderator");
        using var first = await Login(reviewer);
        using var second = await Login(reviewer);
        var museum = await PlaceId("test-museum");
        var collection = await CreateCollection(author, CollectionDraft([new(museum, 0)]));
        var initial = await ApproveCollection(author, first, await GetCollectionRevision(author, collection.LatestRevisionId));
        var published = await ChangeCollection(first, initial, "publish", "Initial");
        var current = await CollectionRow(author, collection.Slug);
        var fork = await ReadCollectionRevision(await ForkCollection(author, current, published.Dto.Id), HttpStatusCode.Created);
        var approved = await ApproveCollection(author, first, fork);
        await fixture.ExecuteTestSqlAsync("""
            ALTER TABLE audit_log ADD CONSTRAINT test_collection_audit_failure
            CHECK (reason <> 'collection audit fault') NOT VALID
            """);
        try
        {
            await Problem(await CollectionAction(first, approved, "publish", "collection audit fault"), 500, "INTERNAL_ERROR");
        }
        finally
        {
            await fixture.ExecuteTestSqlAsync("ALTER TABLE audit_log DROP CONSTRAINT test_collection_audit_failure");
        }

        Assert.Equal(approved.ETag, (await GetCollectionRevision(author, approved.Dto.Id)).ETag);
        Assert.Equal(published.ETag, (await GetCollectionRevision(author, published.Dto.Id)).ETag);
        Assert.Equal(published.Dto.Id, (await CollectionRow(author, collection.Slug)).PublishedRevisionId);
        Assert.Empty((await ReadAudit(first, $"entity_type=collection&entity_id={collection.Id}&action=supersede")).Items);

        await using var scope = Scope();
        var db = Database(scope);
        await using var rowLock = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT id FROM collections WHERE id = {collection.Id} FOR UPDATE");
        var firstWrite = CollectionAction(first, approved, "publish", "Concurrent first");
        var secondWrite = CollectionAction(second, approved, "publish", "Concurrent second");
        await WaitForTwoUpdates("collections");
        await rowLock.CommitAsync();

        var results = await Task.WhenAll(firstWrite, secondWrite);
        var winner = await ReadCollectionRevision(Assert.Single(results, x => x.IsSuccessStatusCode), HttpStatusCode.OK);
        await Problem(Assert.Single(results, x => !x.IsSuccessStatusCode), 412, "VERSION_CONFLICT");
        Assert.Equal(winner.Dto.Id, (await CollectionRow(author, collection.Slug)).PublishedRevisionId);
        Assert.Equal("SUPERSEDED", (await GetCollectionRevision(author, published.Dto.Id)).Dto.Status);
        var events = (await ReadAudit(first, $"entity_type=collection&entity_id={collection.Id}")).Items;
        Assert.Single(events, x => x.Action == "publish" && x.RevisionId == winner.Dto.Id);
        Assert.Single(events, x => x.Action == "supersede");
    }

    private async Task<Guid> PlaceId(string slug)
    {
        await using var scope = Scope();
        return await Database(scope).Places.Where(x => x.Slug == slug).Select(x => x.Id).SingleAsync();
    }

    private static object CollectionDraft(CollectionItemDto[] items, string title = "Curated list")
        => new { title, description = "A reviewed selection", reviewDueAt = "2026-12-20T13:00:00+03:00", items };

    private static async Task<AdminCollectionDto> CreateCollection(HttpClient client, object? draft = null)
    {
        using var response = await Send(client, HttpMethod.Post, Collections,
            new { slug = NewSlug(), revision = draft ?? new { title = "Incomplete" } });
        await Status(response, HttpStatusCode.Created);
        var row = (await response.Content.ReadFromJsonAsync<AdminCollectionDto>())!;
        Assert.EndsWith(CollectionRevisionUrl(row.LatestRevisionId), response.Headers.Location!.ToString());
        return row;
    }

    private static async Task<AdminCollectionDto> CollectionRow(HttpClient client, string slug)
    {
        using var response = await client.GetAsync($"{Collections}?q={slug}");
        await Status(response, HttpStatusCode.OK);
        return Assert.Single((await response.Content.ReadFromJsonAsync<PagedResponse<AdminCollectionDto>>())!.Items);
    }

    private static Task<HttpResponseMessage> ForkCollection(HttpClient client, AdminCollectionDto row, Guid baseId)
        => Send(client, HttpMethod.Post, $"{Collections}/{row.Id}/revisions", new { baseRevisionId = baseId }, row.Etag);

    private static string CollectionRevisionUrl(Guid id) => $"/api/v1/admin/collection-revisions/{id}";

    private static async Task<(CollectionRevisionDto Dto, string ETag)> GetCollectionRevision(HttpClient client, Guid id)
        => await ReadCollectionRevision(await client.GetAsync(CollectionRevisionUrl(id)), HttpStatusCode.OK);

    private static async Task<(CollectionRevisionDto Dto, string ETag)> ReadCollectionRevision(
        HttpResponseMessage response, HttpStatusCode status)
    {
        using (response)
        {
            await Status(response, status);
            var etag = response.Headers.ETag!;
            Assert.False(etag.IsWeak);
            AssertStrongTag(etag.Tag);
            var dto = (await response.Content.ReadFromJsonAsync<CollectionRevisionDto>())!;
            if (status == HttpStatusCode.Created)
            {
                Assert.EndsWith(CollectionRevisionUrl(dto.Id), response.Headers.Location!.ToString());
            }

            return (dto, etag.Tag);
        }
    }

    private static Task<HttpResponseMessage> CollectionAction(HttpClient client, (CollectionRevisionDto Dto, string ETag) revision,
        string action, string? reason = null)
        => Send(client, HttpMethod.Post, $"{CollectionRevisionUrl(revision.Dto.Id)}/{action}", new { reason }, revision.ETag);

    private static async Task<(CollectionRevisionDto Dto, string ETag)> ChangeCollection(
        HttpClient client, (CollectionRevisionDto Dto, string ETag) revision, string action, string? reason = null)
        => await ReadCollectionRevision(await CollectionAction(client, revision, action, reason), HttpStatusCode.OK);

    private static async Task<(CollectionRevisionDto Dto, string ETag)> ApproveCollection(
        HttpClient author, HttpClient moderator, (CollectionRevisionDto Dto, string ETag) draft)
    {
        var submitted = await ChangeCollection(author, draft, "submit");
        var taken = await ChangeCollection(moderator, submitted, "take");
        return await ChangeCollection(moderator, taken, "approve", "Verified");
    }

    private static async Task<CollectionDetailsDto> ReadPublicCollection(HttpClient client, string url)
    {
        using var response = await client.GetAsync(url);
        await Status(response, HttpStatusCode.OK);
        Assert.Equal("no-store", response.Headers.CacheControl?.ToString());
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(new[] { "description", "id", "placeCount", "places", "slug", "title" },
            body.EnumerateObject().Select(x => x.Name).Order(StringComparer.Ordinal));
        return body.Deserialize<CollectionDetailsDto>(JsonSerializerOptions.Web)
            ?? throw new InvalidOperationException("The public collection has no body.");
    }
}
