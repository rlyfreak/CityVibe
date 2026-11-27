using System.Net;
using System.Net.Http.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Tests.Integration.Catalog;

public sealed partial class AdminCatalogTests
{
    [Fact]
    public async Task CollectionRejectsEveryActionFromAnInvalidState()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));
        var allowed = new Dictionary<string, RevisionStatus>
        {
            ["submit"] = RevisionStatus.Draft,
            ["take"] = RevisionStatus.PendingReview,
            ["approve"] = RevisionStatus.UnderReview,
            ["reject"] = RevisionStatus.UnderReview,
            ["needs-info"] = RevisionStatus.UnderReview,
            ["publish"] = RevisionStatus.Approved
        };

        var collection = await CreateCollection(author);
        await using var scope = Scope();
        var db = Database(scope);
        var revisions = db.CollectionRevisions.Where(x => x.Id == collection.LatestRevisionId);
        foreach (var state in Enum.GetValues<RevisionStatus>())
        {
            await revisions.ExecuteUpdateAsync(set => set
                .SetProperty(x => x.Status, state)
                .SetProperty(x => x.Version, x => x.Version + 1));
            var revision = await GetCollectionRevision(author, collection.LatestRevisionId);
            foreach (var rule in allowed.Where(rule => rule.Value != state))
            {
                var client = rule.Key == "submit" ? author : moderator;
                await Problem(await CollectionAction(client, revision, rule.Key, "Decision"), 409, "INVALID_TRANSITION");
            }

            Assert.Equal(revision.ETag, (await GetCollectionRevision(author, revision.Dto.Id)).ETag);
        }

        Assert.False(await db.AuditLog.AnyAsync(x => x.EntityId == collection.Id));
    }

    [Fact]
    public async Task CollectionCannotPublishObsoleteOrUnavailableRevisionAndExpiresInBothPublicRoutes()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));
        using var visitor = NewClient();
        var place = await Create(author, ReadyDraft());
        var publishedPlace = await Publish(moderator, await ApproveDraft(author, moderator,
            await ReadRevision(author, place.LatestRevisionId)));

        var collection = await CreateCollection(author, CollectionDraft([new(place.Id, 0)]));
        var original = await ApproveCollection(author, moderator, await GetCollectionRevision(author, collection.LatestRevisionId));
        var row = await CollectionRow(author, collection.Slug);
        var fork = await ReadCollectionRevision(await ForkCollection(author, row, original.Dto.Id), HttpStatusCode.Created);
        var latest = await ApproveCollection(author, moderator, fork);
        await Problem(await CollectionAction(moderator, original, "publish", "Obsolete"), 409, "INVALID_TRANSITION");

        await using var scope = Scope();
        var db = Database(scope);
        var expiry = new DateTimeOffset(2026, 11, 24, 0, 0, 0, TimeSpan.Zero);
        await db.PlaceRevisions.Where(x => x.Id == publishedPlace.Dto.Id)
            .ExecuteUpdateAsync(x => x.SetProperty(r => r.ReviewDueAt, expiry));
        await Problem(await CollectionAction(moderator, latest, "publish", "Place expired"), 400, "VALIDATION_ERROR");
        Assert.Equal(latest.ETag, (await GetCollectionRevision(author, latest.Dto.Id)).ETag);
        Assert.Null((await CollectionRow(author, collection.Slug)).PublishedRevisionId);

        await db.PlaceRevisions.Where(x => x.Id == publishedPlace.Dto.Id)
            .ExecuteUpdateAsync(x => x.SetProperty(r => r.ReviewDueAt, publishedPlace.Dto.ReviewDueAt));
        await ChangeCollection(moderator, latest, "publish", "Current");
        var url = $"{PublicCollections}/{collection.Slug}";
        Assert.Equal(place.Id, Assert.Single((await ReadPublicCollection(visitor, url)).Places).Id);

        await db.CollectionRevisions.Where(x => x.Id == latest.Dto.Id)
            .ExecuteUpdateAsync(x => x.SetProperty(r => r.ReviewDueAt, expiry));
        await Problem(await visitor.GetAsync(url), 404, "NOT_FOUND");
        Assert.DoesNotContain((await visitor.GetFromJsonAsync<CollectionListItemDto[]>(PublicCollections))!,
            x => x.Id == collection.Id);
    }

    [Fact]
    public async Task ConcurrentCollectionForksAllocateOneRevisionAndCanRetry()
    {
        using var first = await Login(await Staff("Editor"));
        using var second = await Login(await Staff("Editor"));
        var collection = await CreateCollection(first);
        var draft = await GetCollectionRevision(first, collection.LatestRevisionId);
        await Problem(await Send(first, HttpMethod.Post, $"{Collections}/{collection.Id}/revisions",
            new { baseRevisionId = draft.Dto.Id }), 428, "PRECONDITION_REQUIRED");
        await Problem(await CollectionAction(first, draft, "submit"), 400, "VALIDATION_ERROR");

        await using var scope = Scope();
        var db = Database(scope);
        await using var rowLock = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT id FROM collections WHERE id = {collection.Id} FOR UPDATE");
        var firstWrite = ForkCollection(first, collection, draft.Dto.Id);
        var secondWrite = ForkCollection(second, collection, draft.Dto.Id);
        await WaitForTwoUpdates("collections");
        await rowLock.CommitAsync();

        var results = await Task.WhenAll(firstWrite, secondWrite);
        var winner = await ReadCollectionRevision(Assert.Single(results, x => x.IsSuccessStatusCode), HttpStatusCode.Created);
        await Problem(Assert.Single(results, x => !x.IsSuccessStatusCode), 412, "VERSION_CONFLICT");
        Assert.Equal(2, winner.Dto.RevisionNo);
        var current = await CollectionRow(second, collection.Slug);
        var retried = await ReadCollectionRevision(await ForkCollection(second, current, draft.Dto.Id), HttpStatusCode.Created);
        Assert.Equal(3, retried.Dto.RevisionNo);
        Assert.Equal(new[] { 1, 2, 3 }, await db.CollectionRevisions.Where(x => x.CollectionId == collection.Id)
            .OrderBy(x => x.RevisionNo).Select(x => x.RevisionNo).ToArrayAsync());
    }

    [Fact]
    public async Task ConcurrentCollectionPublishAndSuspendOnlyCommitOneAction()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));
        using var admin = await Login(await Staff("Admin"));
        using var visitor = NewClient();
        var collection = await CreateCollection(author, CollectionDraft([new(await PlaceId("test-museum"), 0)]));
        var approved = await ApproveCollection(author, moderator, await GetCollectionRevision(author, collection.LatestRevisionId));
        var current = await CollectionRow(admin, collection.Slug);

        await using var scope = Scope();
        var db = Database(scope);
        await using var rowLock = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT id FROM collections WHERE id = {collection.Id} FOR UPDATE");
        var publish = CollectionAction(moderator, approved, "publish", "Reviewed");
        var suspend = Send(admin, HttpMethod.Post, $"{Collections}/{collection.Id}/suspend",
            new { reason = "Emergency" }, current.Etag);
        await WaitForTwoUpdates("collections");
        await rowLock.CommitAsync();

        using var published = await publish;
        using var suspended = await suspend;
        var audit = await ReadAudit(moderator, $"entity_type=collection&entity_id={collection.Id}");
        var committed = Assert.Single(audit.Items, x => x.Action is "publish" or "suspend");
        var result = await CollectionRow(admin, collection.Slug);
        var publicUrl = $"{PublicCollections}/{collection.Slug}";
        if (published.IsSuccessStatusCode)
        {
            await Problem(suspended, 412, "VERSION_CONFLICT");
            Assert.Equal(("ACTIVE", approved.Dto.Id), (result.Status, result.PublishedRevisionId));
            Assert.Equal("publish", committed.Action);
            await ReadPublicCollection(visitor, publicUrl);
        }
        else
        {
            await Status(suspended, HttpStatusCode.OK);
            await Problem(published, 412, "VERSION_CONFLICT");
            Assert.Equal("SUSPENDED", result.Status);
            Assert.Null(result.PublishedRevisionId);
            Assert.Equal("suspend", committed.Action);
            Assert.Equal(approved.ETag, (await GetCollectionRevision(author, approved.Dto.Id)).ETag);
            await Problem(await visitor.GetAsync(publicUrl), 404, "NOT_FOUND");
        }
    }

    [Fact]
    public async Task OlderApprovedPlaceRevisionCannotReplaceNewerPublication()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));
        var place = await Create(author, ReadyDraft());
        var first = await ApproveDraft(author, moderator, await ReadRevision(author, place.LatestRevisionId));
        var current = Assert.Single((await List(author, $"q={place.Slug}")).Items);
        var newer = await ReadRevisionResponse(await Fork(author, current, first.Dto.Id), HttpStatusCode.Created);
        var published = await Publish(moderator, await ApproveDraft(author, moderator, newer));

        await Problem(await Moderate(moderator, first, "publish", "Obsolete"), 409, "INVALID_TRANSITION");
        Assert.Equal(published.Dto.Id, Assert.Single((await List(author, $"q={place.Slug}")).Items).PublishedRevisionId);
        Assert.Equal("APPROVED", (await ReadRevision(author, first.Dto.Id)).Dto.Status);
    }
}
