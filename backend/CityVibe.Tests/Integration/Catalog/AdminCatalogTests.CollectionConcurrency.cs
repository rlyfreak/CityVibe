using System.Net;
using System.Net.Http.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Tests.Integration.Catalog;

public sealed partial class AdminCatalogTests
{
    [Fact]
    public async Task CollectionForkWithStaleObjectETagCannotCopyAcrossConcurrentPut()
    {
        using var author = await Login(await Staff("Editor"));
        using var forker = await Login(await Staff("Editor"));
        var museum = await PlaceId("test-museum");
        var park = await PlaceId("test-park");
        var collection = await CreateCollection(author, CollectionDraft([new(museum, 0)], "Before"));
        var draft = await GetCollectionRevision(author, collection.LatestRevisionId);

        await using var scope = Scope();
        var db = Database(scope);
        await using var rowLock = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT id FROM collections WHERE id = {collection.Id} FOR UPDATE");
        var put = Send(author, HttpMethod.Put, CollectionRevisionUrl(draft.Dto.Id),
            CollectionDraft([new(park, 0), new(museum, 1)], "After"), draft.ETag);
        await WaitForBlockedCommands("UPDATE collections%", 1);
        var fork = ForkCollection(forker, collection, draft.Dto.Id);
        await WaitForTwoUpdates("collections");
        await rowLock.CommitAsync();

        var saved = await ReadCollectionRevision(await put, HttpStatusCode.OK);
        await Problem(await fork, 412, "VERSION_CONFLICT");
        Assert.NotEqual(draft.ETag, saved.ETag);
        Assert.Equal(new[] { park, museum }, saved.Dto.Items.Select(x => x.PlaceId));
        Assert.Equal(1, await db.CollectionRevisions.CountAsync(x => x.CollectionId == collection.Id));
        var current = await CollectionRow(forker, collection.Slug);
        Assert.NotEqual(collection.Etag, current.Etag);
        var copy = await ReadCollectionRevision(await ForkCollection(forker, current, draft.Dto.Id), HttpStatusCode.Created);
        Assert.Equal(("After", 2), (copy.Dto.Title, copy.Dto.RevisionNo));
        Assert.Equal(saved.Dto.Items, copy.Dto.Items);
    }

    [Fact]
    public async Task CollectionPublishRechecksPlaceVisibilityAfterConcurrentSuspend()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));
        using var admin = await Login(await Staff("Admin"));
        using var visitor = NewClient();
        var place = await Create(author, ReadyDraft());
        var placeDraft = await ReadRevision(author, place.LatestRevisionId);
        await Publish(moderator, await ApproveDraft(author, moderator, placeDraft));
        var activePlace = Assert.Single((await List(admin, $"q={place.Slug}")).Items);

        var collection = await CreateCollection(author, CollectionDraft([new(place.Id, 0)]));
        var draft = await GetCollectionRevision(author, collection.LatestRevisionId);
        var approved = await ApproveCollection(author, moderator, draft);
        var activeCollection = await CollectionRow(author, collection.Slug);

        await using var scope = Scope();
        var db = Database(scope);
        await using var rowLock = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT id FROM places WHERE id = {place.Id} FOR UPDATE");
        var suspend = Send(admin, HttpMethod.Post, $"{Places}/{place.Id}/suspend",
            new { reason = "Temporarily unavailable" }, activePlace.Etag);
        await WaitForBlockedCommands("UPDATE places%", 1);
        var publish = CollectionAction(moderator, approved, "publish", "Ready for publication");
        await WaitForBlockedCommands("%FOR SHARE OF p%", 1);
        await rowLock.CommitAsync();

        using var suspended = await suspend;
        await Status(suspended, HttpStatusCode.OK);
        await Problem(await publish, 400, "VALIDATION_ERROR");
        Assert.Equal(activeCollection, await CollectionRow(author, collection.Slug));
        Assert.Equal(approved.ETag, (await GetCollectionRevision(author, approved.Dto.Id)).ETag);
        var audit = await ReadAudit(moderator, $"entity_type=collection&entity_id={collection.Id}&action=publish");
        Assert.Empty(audit.Items);
        await Problem(await visitor.GetAsync($"{PublicCollections}/{collection.Slug}"), 404, "NOT_FOUND");
    }

    [Fact]
    public async Task CollectionRestoreRollsBackPublicationAndAuditAndAllowsRetry()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));
        using var visitor = NewClient();
        var collection = await CreateCollection(author, CollectionDraft([new(await PlaceId("test-museum"), 0)]));
        var draft = await GetCollectionRevision(author, collection.LatestRevisionId);
        var approved = await ApproveCollection(author, moderator, draft);
        var published = await ChangeCollection(moderator, approved, "publish", "Initial publication");
        var current = await CollectionRow(moderator, collection.Slug);

        using var suspension = await Send(moderator, HttpMethod.Post, $"{Collections}/{collection.Id}/suspend",
            new { reason = "Temporarily unavailable" }, current.Etag);
        await Status(suspension, HttpStatusCode.OK);
        var suspended = await CollectionRow(author, collection.Slug);
        var fork = await ReadCollectionRevision(await ForkCollection(author, suspended, published.Dto.Id), HttpStatusCode.Created);
        var replacement = await ApproveCollection(author, moderator, fork);
        var ready = await CollectionRow(moderator, collection.Slug);
        var url = $"{Collections}/{collection.Id}/restore";
        var publicUrl = $"{PublicCollections}/{collection.Slug}";
        var auditQuery = $"entity_type=collection&entity_id={collection.Id}";
        var before = await ReadAudit(moderator, auditQuery);

        await fixture.ExecuteTestSqlAsync("""
            ALTER TABLE audit_log ADD CONSTRAINT test_collection_restore_audit_failure
            CHECK (action <> 'restore' OR reason <> 'collection restore test fault') NOT VALID
            """);
        try
        {
            await Problem(await Send(moderator, HttpMethod.Post, url,
                new { revisionId = replacement.Dto.Id, reason = "collection restore test fault" }, ready.Etag),
                500, "INTERNAL_ERROR");
        }
        finally
        {
            await fixture.ExecuteTestSqlAsync("ALTER TABLE audit_log DROP CONSTRAINT test_collection_restore_audit_failure");
        }

        Assert.Equal(ready, await CollectionRow(moderator, collection.Slug));
        Assert.Equal(published.ETag, (await GetCollectionRevision(author, published.Dto.Id)).ETag);
        Assert.Equal(replacement.ETag, (await GetCollectionRevision(author, replacement.Dto.Id)).ETag);
        Assert.Equal(before.Items, (await ReadAudit(moderator, auditQuery)).Items);
        await Problem(await visitor.GetAsync(publicUrl), 404, "NOT_FOUND");

        using var restored = await Send(moderator, HttpMethod.Post, url,
            new { revisionId = replacement.Dto.Id, reason = "Verified replacement" }, ready.Etag);
        await Status(restored, HttpStatusCode.OK);
        var result = await restored.Content.ReadFromJsonAsync<AdminCollectionDto>();
        Assert.NotNull(result);
        Assert.Equal(("ACTIVE", replacement.Dto.Id), (result.Status, result.PublishedRevisionId));
        Assert.NotEqual(ready.Etag, result.Etag);
        Assert.Equal("SUPERSEDED", (await GetCollectionRevision(author, published.Dto.Id)).Dto.Status);

        var events = (await ReadAudit(moderator, auditQuery)).Items;
        var restore = Assert.Single(events, x => x.Action == "restore");
        var supersede = Assert.Single(events, x => x.Action == "supersede");
        var publish = Assert.Single(events, x => x.Action == "publish" && x.RevisionId == replacement.Dto.Id);
        Assert.Equal(published.Dto.Id, supersede.RevisionId);
        Assert.Equal(restore.RequestId, supersede.RequestId);
        Assert.Equal(restore.RequestId, publish.RequestId);
        await ReadPublicCollection(visitor, publicUrl);
    }
}
