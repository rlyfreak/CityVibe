using System.Net;
using System.Net.Http.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Tests.Integration.Catalog;

public sealed partial class AdminCatalogTests
{
    [Fact]
    public async Task PublicationReplacesPreviousRevision()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));
        using var anonymous = NewClient();

        var place = await Create(author, ReadyDraft());

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        var approved = await ApproveDraft(
            author, moderator, draft);

        var published = await Publish(moderator, approved);

        Assert.Equal("PUBLISHED", published.Dto.Status);
        Assert.NotEqual(approved.ETag, published.ETag);

        var publicUrl = $"/api/v1/places/{place.Slug}";

        var details = await anonymous
            .GetFromJsonAsync<PlaceDetailsDto>(publicUrl);

        Assert.Equal(published.Dto.Name, details!.Name);

        var current = Assert.Single(
            (await List(author, $"q={place.Slug}")).Items);

        Assert.Equal(published.Dto.Id, current.PublishedRevisionId);

        var next = await ReadRevisionResponse(
            await Fork(author, current, published.Dto.Id),
            HttpStatusCode.Created);

        var input = ReadyDraft();
        input["name"] = "Updated published place";

        var edited = await ReadRevisionResponse(
            await Put(author, next, input),
            HttpStatusCode.OK);

        var nextApproved = await ApproveDraft(
            author, moderator, edited);

        details = await anonymous
            .GetFromJsonAsync<PlaceDetailsDto>(publicUrl);

        Assert.Equal(published.Dto.Name, details!.Name);

        var nextPublished = await Publish(
            moderator, nextApproved);

        var previous = await ReadRevision(
            moderator, published.Dto.Id);

        Assert.Equal("SUPERSEDED", previous.Dto.Status);
        Assert.NotEqual(published.ETag, previous.ETag);
        Assert.Equal("PUBLISHED", nextPublished.Dto.Status);

        details = await anonymous
            .GetFromJsonAsync<PlaceDetailsDto>(publicUrl);

        Assert.Equal("Updated published place", details!.Name);

        await using var scope = Scope();
        var db = Database(scope);

        var savedPlace = await db.Places
            .SingleAsync(x => x.Id == place.Id);

        Assert.Equal(nextPublished.Dto.Id,
            savedPlace.PublishedRevisionId);

        var activePublication = await db.PlaceRevisions
            .Where(x => x.PlaceId == place.Id &&
                        x.Status == RevisionStatus.Published)
            .SingleAsync();

        Assert.Equal(nextPublished.Dto.Id, activePublication.Id);

        var replaced = await db.AuditLog.SingleAsync(x =>
            x.RevisionId == published.Dto.Id &&
            x.Action == "supersede");

        var publication = await db.AuditLog.SingleAsync(x =>
            x.RevisionId == nextPublished.Dto.Id &&
            x.Action == "publish");

        Assert.Equal("PUBLISHED", replaced.BeforeState);
        Assert.Equal("SUPERSEDED", replaced.AfterState);
        Assert.Equal("APPROVED", publication.BeforeState);
        Assert.Equal("PUBLISHED", publication.AfterState);
        Assert.Equal(publication.RequestId, replaced.RequestId);
    }

    [Fact]
    public async Task PublicationRequiresModeratorNotAuthor()
    {
        using var author = await Login(
            await Staff("Editor", "Moderator"));

        using var moderator = await Login(
            await Staff("Moderator"));

        using var admin = await Login(await Staff("Admin"));

        var place = await Create(author, ReadyDraft());

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        var approved = await ApproveDraft(
            author, moderator, draft);

        await Problem(
            await Moderate(
                author, approved, "publish", "Self publication"),
            403, "ACCESS_DENIED");

        await Problem(
            await Moderate(
                admin, approved, "publish", "Admin override"),
            403, "ACCESS_DENIED");

        await Problem(
            await Moderate(
                moderator, draft, "publish", "Stale version"),
            412, "VERSION_CONFLICT");

        await Problem(
            await Moderate(moderator, approved, "publish"),
            400, "VALIDATION_ERROR");

        var published = await Publish(moderator, approved);

        Assert.Equal("PUBLISHED", published.Dto.Status);

        await using var scope = Scope();

        Assert.Single(await Database(scope).AuditLog
            .Where(x => x.RevisionId == approved.Dto.Id &&
                        x.Action == "publish")
            .ToListAsync());
    }

    [Theory]
    [InlineData(PlaceStatus.Suspended)]
    [InlineData(PlaceStatus.Archived)]
    public async Task PublicationCannotActivateHiddenPlace(
        PlaceStatus status)
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));

        var place = await Create(author, ReadyDraft());

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        var approved = await ApproveDraft(
            author, moderator, draft);

        await using var scope = Scope();
        var db = Database(scope);

        await db.Places.Where(x => x.Id == place.Id)
            .ExecuteUpdateAsync(set =>
                set.SetProperty(x => x.Status, status));

        await Problem(
            await Moderate(
                moderator, approved, "publish", "Verified"),
            409, "INVALID_TRANSITION");

        var saved = await db.Places
            .SingleAsync(x => x.Id == place.Id);

        Assert.Equal(status, saved.Status);
        Assert.Null(saved.PublishedRevisionId);

        var unchanged = await ReadRevision(
            moderator, approved.Dto.Id);

        Assert.Equal("APPROVED", unchanged.Dto.Status);
        Assert.Equal(approved.ETag, unchanged.ETag);

        Assert.False(await db.AuditLog.AnyAsync(x =>
            x.RevisionId == approved.Dto.Id &&
            x.Action == "publish"));
    }

    [Fact]
    public async Task PublicationRechecksSourceFreshness()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));

        var place = await Create(author, ReadyDraft());

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        var approved = await ApproveDraft(
            author, moderator, draft);

        await using var scope = Scope();
        var db = Database(scope);

        var expired = new DateTimeOffset(
            2026, 10, 24, 12, 0, 0, TimeSpan.Zero);

        await db.ContentSources
            .Where(x => x.RevisionId == approved.Dto.Id)
            .ExecuteUpdateAsync(set =>
                set.SetProperty(x => x.CheckedAt, expired));

        await Problem(
            await Moderate(
                moderator, approved, "publish", "Verified"),
            400, "VALIDATION_ERROR");

        var current = await ReadRevision(
            moderator, approved.Dto.Id);

        Assert.Equal("APPROVED", current.Dto.Status);
        Assert.Equal(approved.ETag, current.ETag);

        Assert.Null((await db.Places
            .SingleAsync(x => x.Id == place.Id))
            .PublishedRevisionId);

        Assert.False(await db.AuditLog.AnyAsync(x =>
            x.RevisionId == approved.Dto.Id &&
            x.Action == "publish"));
    }

    [Fact]
    public async Task ConcurrentPublicationsCommitOnlyOneRevision()
    {
        using var author = await Login(await Staff("Editor"));
        using var first = await Login(await Staff("Moderator"));
        using var second = await Login(await Staff("Moderator"));

        var place = await Create(author, ReadyDraft());

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        var firstApproved = await ApproveDraft(
            author, first, draft);

        var current = Assert.Single(
            (await List(author, $"q={place.Slug}")).Items);

        var next = await ReadRevisionResponse(
            await Fork(author, current, firstApproved.Dto.Id),
            HttpStatusCode.Created);

        var secondApproved = await ApproveDraft(
            author, second, next);

        await using var scope = Scope();
        var db = Database(scope);

        await using var rowLock =
            await db.Database.BeginTransactionAsync();

        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT id FROM places WHERE id = {place.Id} FOR UPDATE");

        var firstWrite = Moderate(
            first, firstApproved, "publish", "First");

        var secondWrite = Moderate(
            second, secondApproved, "publish", "Second");

        await WaitForTwoUpdates("places");
        await rowLock.CommitAsync();

        var results = await Task.WhenAll(
            firstWrite, secondWrite);

        var winner = await ReadRevisionResponse(
            Assert.Single(results, x => x.IsSuccessStatusCode),
            HttpStatusCode.OK);

        await Problem(
            Assert.Single(results, x => !x.IsSuccessStatusCode),
            412, "VERSION_CONFLICT");

        var savedPlace = await db.Places
            .SingleAsync(x => x.Id == place.Id);

        Assert.Equal(winner.Dto.Id, savedPlace.PublishedRevisionId);

        var published = await db.PlaceRevisions
            .Where(x => x.PlaceId == place.Id &&
                        x.Status == RevisionStatus.Published)
            .SingleAsync();

        Assert.Equal(winner.Dto.Id, published.Id);

        Assert.Single(await db.AuditLog
            .Where(x => x.EntityId == place.Id &&
                        x.Action == "publish")
            .ToListAsync());
    }

    [Fact]
    public async Task AuditFailureRollsBackPublicationReplacement()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));

        var place = await Create(author, ReadyDraft());

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        var firstApproved = await ApproveDraft(
            author, moderator, draft);

        var published = await Publish(moderator, firstApproved);

        var current = Assert.Single(
            (await List(author, $"q={place.Slug}")).Items);

        var next = await ReadRevisionResponse(
            await Fork(author, current, published.Dto.Id),
            HttpStatusCode.Created);

        var nextApproved = await ApproveDraft(
            author, moderator, next);

        var before = Assert.Single(
            (await List(author, $"q={place.Slug}")).Items);

        await fixture.ExecuteTestSqlAsync("""
            ALTER TABLE audit_log
            ADD CONSTRAINT test_publish_write_failure
            CHECK (action <> 'publish') NOT VALID
            """);

        try
        {
            await Problem(
                await Moderate(
                    moderator, nextApproved, "publish", "Verified"),
                500, "INTERNAL_ERROR");
        }
        finally
        {
            await fixture.ExecuteTestSqlAsync("""
                ALTER TABLE audit_log
                DROP CONSTRAINT test_publish_write_failure
                """);
        }

        var oldRevision = await ReadRevision(
            moderator, published.Dto.Id);

        var newRevision = await ReadRevision(
            moderator, nextApproved.Dto.Id);

        Assert.Equal("PUBLISHED", oldRevision.Dto.Status);
        Assert.Equal(published.ETag, oldRevision.ETag);

        Assert.Equal("APPROVED", newRevision.Dto.Status);
        Assert.Equal(nextApproved.ETag, newRevision.ETag);

        var after = Assert.Single(
            (await List(author, $"q={place.Slug}")).Items);

        Assert.Equal(before.Etag, after.Etag);
        Assert.Equal(published.Dto.Id, after.PublishedRevisionId);

        await using var scope = Scope();
        var db = Database(scope);

        Assert.False(await db.AuditLog.AnyAsync(x =>
            x.RevisionId == nextApproved.Dto.Id &&
            x.Action == "publish"));

        Assert.False(await db.AuditLog.AnyAsync(x =>
            x.RevisionId == published.Dto.Id &&
            x.Action == "supersede"));
    }

    private static async Task<(PlaceRevisionDto Dto, string ETag)>
        ApproveDraft(
            HttpClient author,
            HttpClient moderator,
            (PlaceRevisionDto Dto, string ETag) draft)
    {
        var submitted = await ReadRevisionResponse(
            await Moderate(author, draft, "submit"),
            HttpStatusCode.OK);

        var taken = await ReadRevisionResponse(
            await Moderate(moderator, submitted, "take"),
            HttpStatusCode.OK);

        return await ReadRevisionResponse(
            await Moderate(
                moderator, taken, "approve", "Verified"),
            HttpStatusCode.OK);
    }

    private static async Task<(PlaceRevisionDto Dto, string ETag)>
        Publish(
            HttpClient moderator,
            (PlaceRevisionDto Dto, string ETag) approved)
        => await ReadRevisionResponse(
            await Moderate(
                moderator, approved, "publish", "Verified"),
            HttpStatusCode.OK);
}
