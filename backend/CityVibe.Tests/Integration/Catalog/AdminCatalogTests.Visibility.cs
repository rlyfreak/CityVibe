using System.Net;
using System.Net.Http.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Tests.Integration.Catalog;

public sealed partial class AdminCatalogTests
{
    [Theory]
    [InlineData("Moderator")]
    [InlineData("Admin")]
    public async Task SuspendRemovesPlaceFromPublicCatalog(string role)
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));

        var actor = await Staff(role);
        using var staff = await Login(actor);

        var (place, published) =
            await CreatePublishedPlace(author, moderator);

        await AssertPublicVisibility(
            place, published.Dto.Name, true);

        var suspended = await ReadPlaceResponse(
            await Suspend(staff, place));

        Assert.Equal("SUSPENDED", suspended.Status);
        Assert.NotEqual(place.Etag, suspended.Etag);
        Assert.Equal(
            published.Dto.Id, suspended.PublishedRevisionId);

        await AssertPublicVisibility(
            place, published.Dto.Name, false);

        var revision = await ReadRevision(
            staff, published.Dto.Id);

        Assert.Equal("PUBLISHED", revision.Dto.Status);
        Assert.Equal(published.ETag, revision.ETag);

        await using var scope = Scope();
        var db = Database(scope);

        var audit = await db.AuditLog.SingleAsync(x =>
            x.EntityId == place.Id && x.Action == "suspend");

        Assert.Equal(actor.Id, audit.ActorId);
        Assert.Equal("ACTIVE", audit.BeforeState);
        Assert.Equal("SUSPENDED", audit.AfterState);
        Assert.Equal("Source requires verification", audit.Reason);
    }

    [Fact]
    public async Task RestorePublishesNewApprovedRevision()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));

        var (place, published) =
            await CreatePublishedPlace(author, moderator);

        var suspended = await ReadPlaceResponse(
            await Suspend(moderator, place));

        await Problem(
            await Restore(moderator, suspended, published.Dto.Id),
            409, "INVALID_TRANSITION");

        var approved = await ForkApproved(
            author, moderator, suspended, published.Dto.Id);

        await Problem(
            await Moderate(
                moderator, approved, "publish", "Verified"),
            409, "INVALID_TRANSITION");

        var current = await ReadAdminPlace(author, place.Slug);

        await Problem(
            await Restore(moderator, suspended, approved.Dto.Id),
            412, "VERSION_CONFLICT");

        var restored = await ReadPlaceResponse(
            await Restore(moderator, current, approved.Dto.Id));

        Assert.Equal("ACTIVE", restored.Status);
        Assert.Equal(
            approved.Dto.Id, restored.PublishedRevisionId);
        Assert.NotEqual(current.Etag, restored.Etag);

        var previous = await ReadRevision(
            moderator, published.Dto.Id);

        var next = await ReadRevision(
            moderator, approved.Dto.Id);

        Assert.Equal("SUPERSEDED", previous.Dto.Status);
        Assert.Equal("PUBLISHED", next.Dto.Status);

        await AssertPublicVisibility(
            restored, next.Dto.Name, true);

        await using var scope = Scope();
        var db = Database(scope);

        var audit = await db.AuditLog.SingleAsync(x =>
            x.EntityId == place.Id && x.Action == "restore");

        var publication = await db.AuditLog.SingleAsync(x =>
            x.RevisionId == approved.Dto.Id &&
            x.Action == "publish");

        var replacement = await db.AuditLog.SingleAsync(x =>
            x.RevisionId == published.Dto.Id &&
            x.Action == "supersede");

        Assert.Equal("SUSPENDED", audit.BeforeState);
        Assert.Equal("ACTIVE", audit.AfterState);
        Assert.Equal(audit.RequestId, publication.RequestId);
        Assert.Equal(audit.RequestId, replacement.RequestId);
    }

    [Fact]
    public async Task VisibilityActionsEnforcePermissionsCsrfAndEtag()
    {
        using var author = await Login(
            await Staff("Editor", "Moderator"));

        using var editor = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));
        using var admin = await Login(await Staff("Admin"));

        var (place, published) =
            await CreatePublishedPlace(author, moderator);

        await Problem(
            await Suspend(editor, place),
            403, "ACCESS_DENIED");

        moderator.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");

        await Problem(
            await Suspend(moderator, place),
            403, "CSRF_INVALID");

        await RefreshCsrf(moderator);

        await Problem(
            await Send(
                moderator,
                HttpMethod.Post,
                $"{Places}/{place.Id}/suspend",
                new { reason = "Verification" }),
            428, "PRECONDITION_REQUIRED");

        await Problem(
            await Send(
                moderator,
                HttpMethod.Post,
                $"{Places}/{place.Id}/suspend",
                new { reason = "Verification" },
                published.ETag),
            412, "VERSION_CONFLICT");

        await Problem(
            await Suspend(moderator, place, "   "),
            400, "VALIDATION_ERROR");

        var suspended = await ReadPlaceResponse(
            await Suspend(admin, place));

        await Problem(
            await Suspend(moderator, suspended),
            409, "INVALID_TRANSITION");

        var approved = await ForkApproved(
            author, moderator, suspended, published.Dto.Id);

        var current = await ReadAdminPlace(author, place.Slug);

        await Problem(
            await Restore(admin, current, approved.Dto.Id),
            403, "ACCESS_DENIED");

        await Problem(
            await Restore(editor, current, approved.Dto.Id),
            403, "ACCESS_DENIED");

        await Problem(
            await Restore(author, current, approved.Dto.Id),
            403, "ACCESS_DENIED");

        await Problem(
            await Restore(moderator, current, Guid.NewGuid()),
            400, "VALIDATION_ERROR");

        await Problem(
            await Restore(moderator, current, approved.Dto.Id, ""),
            400, "VALIDATION_ERROR");

        var restored = await ReadPlaceResponse(
            await Restore(moderator, current, approved.Dto.Id));

        Assert.Equal("ACTIVE", restored.Status);
    }

    [Fact]
    public async Task RestoreCannotUseOlderApprovedRevision()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));

        var place = await Create(author, ReadyDraft());

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        var first = await ApproveDraft(
            author, moderator, draft);

        var current = await ReadAdminPlace(author, place.Slug);

        var second = await ForkApproved(
            author, moderator, current, first.Dto.Id);

        var published = await Publish(moderator, second);

        current = await ReadAdminPlace(author, place.Slug);

        var suspended = await ReadPlaceResponse(
            await Suspend(moderator, current));

        await Problem(
            await Restore(moderator, suspended, first.Dto.Id),
            409, "INVALID_TRANSITION");

        var unchanged = await ReadAdminPlace(author, place.Slug);

        Assert.Equal("SUSPENDED", unchanged.Status);
        Assert.Equal(
            published.Dto.Id, unchanged.PublishedRevisionId);
        Assert.Equal(suspended.Etag, unchanged.Etag);
    }

    [Fact]
    public async Task RestoreRechecksSourceFreshness()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));

        var (place, published) =
            await CreatePublishedPlace(author, moderator);

        var suspended = await ReadPlaceResponse(
            await Suspend(moderator, place));

        var approved = await ForkApproved(
            author, moderator, suspended, published.Dto.Id);

        var current = await ReadAdminPlace(author, place.Slug);

        await using var scope = Scope();
        var db = Database(scope);

        var expired = new DateTimeOffset(
            2026, 10, 24, 12, 0, 0, TimeSpan.Zero);

        await db.ContentSources
            .Where(x => x.RevisionId == approved.Dto.Id)
            .ExecuteUpdateAsync(set =>
                set.SetProperty(x => x.CheckedAt, expired));

        await Problem(
            await Restore(moderator, current, approved.Dto.Id),
            400, "VALIDATION_ERROR");

        var unchanged = await ReadAdminPlace(author, place.Slug);

        Assert.Equal("SUSPENDED", unchanged.Status);
        Assert.Equal(current.Etag, unchanged.Etag);
        Assert.Equal(
            published.Dto.Id, unchanged.PublishedRevisionId);

        Assert.False(await db.AuditLog.AnyAsync(x =>
            x.EntityId == place.Id && x.Action == "restore"));
    }

    [Fact]
    public async Task ConcurrentRestoreCommitsOnlyOnce()
    {
        using var author = await Login(await Staff("Editor"));
        using var first = await Login(await Staff("Moderator"));
        using var second = await Login(await Staff("Moderator"));

        var (place, published) =
            await CreatePublishedPlace(author, first);

        var suspended = await ReadPlaceResponse(
            await Suspend(first, place));

        var approved = await ForkApproved(
            author, first, suspended, published.Dto.Id);

        var current = await ReadAdminPlace(author, place.Slug);

        await using var scope = Scope();
        var db = Database(scope);

        await using var rowLock =
            await db.Database.BeginTransactionAsync();

        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT id FROM places WHERE id = {place.Id} FOR UPDATE");

        var firstWrite = Restore(first, current, approved.Dto.Id);
        var secondWrite = Restore(second, current, approved.Dto.Id);

        await WaitForTwoUpdates("places");
        await rowLock.CommitAsync();

        var results = await Task.WhenAll(firstWrite, secondWrite);

        var winner = await ReadPlaceResponse(
            Assert.Single(results, x => x.IsSuccessStatusCode));

        await Problem(
            Assert.Single(results, x => !x.IsSuccessStatusCode),
            412, "VERSION_CONFLICT");

        Assert.Equal("ACTIVE", winner.Status);
        Assert.Equal(
            approved.Dto.Id, winner.PublishedRevisionId);

        Assert.Single(await db.AuditLog
            .Where(x => x.EntityId == place.Id &&
                        x.Action == "restore")
            .ToListAsync());
    }

    [Fact]
    public async Task AuditFailureRollsBackRestore()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));

        var (place, published) =
            await CreatePublishedPlace(author, moderator);

        var suspended = await ReadPlaceResponse(
            await Suspend(moderator, place));

        var approved = await ForkApproved(
            author, moderator, suspended, published.Dto.Id);

        var current = await ReadAdminPlace(author, place.Slug);

        await fixture.ExecuteTestSqlAsync("""
            ALTER TABLE audit_log
            ADD CONSTRAINT test_restore_write_failure
            CHECK (action <> 'restore') NOT VALID
            """);

        try
        {
            await Problem(
                await Restore(moderator, current, approved.Dto.Id),
                500, "INTERNAL_ERROR");
        }
        finally
        {
            await fixture.ExecuteTestSqlAsync("""
                ALTER TABLE audit_log
                DROP CONSTRAINT test_restore_write_failure
                """);
        }

        var unchanged = await ReadAdminPlace(author, place.Slug);

        Assert.Equal("SUSPENDED", unchanged.Status);
        Assert.Equal(current.Etag, unchanged.Etag);
        Assert.Equal(
            published.Dto.Id, unchanged.PublishedRevisionId);

        var oldRevision = await ReadRevision(
            moderator, published.Dto.Id);

        var newRevision = await ReadRevision(
            moderator, approved.Dto.Id);

        Assert.Equal("PUBLISHED", oldRevision.Dto.Status);
        Assert.Equal(published.ETag, oldRevision.ETag);
        Assert.Equal("APPROVED", newRevision.Dto.Status);
        Assert.Equal(approved.ETag, newRevision.ETag);

        await AssertPublicVisibility(
            unchanged, published.Dto.Name, false);

        await using var scope = Scope();
        var db = Database(scope);

        Assert.False(await db.AuditLog.AnyAsync(x =>
            x.EntityId == place.Id && x.Action == "restore"));

        Assert.False(await db.AuditLog.AnyAsync(x =>
            x.RevisionId == approved.Dto.Id &&
            x.Action == "publish"));
    }

    private static async Task<(
        AdminPlaceDto Place,
        (PlaceRevisionDto Dto, string ETag) Revision)>
        CreatePublishedPlace(
            HttpClient author,
            HttpClient moderator)
    {
        var input = ReadyDraft();
        input["name"] = NewSlug();

        var place = await Create(author, input);

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        var approved = await ApproveDraft(
            author, moderator, draft);

        var published = await Publish(moderator, approved);

        return (
            await ReadAdminPlace(author, place.Slug),
            published);
    }

    private static async Task<(PlaceRevisionDto Dto, string ETag)>
        ForkApproved(
            HttpClient author,
            HttpClient moderator,
            AdminPlaceDto place,
            Guid baseId)
    {
        var draft = await ReadRevisionResponse(
            await Fork(author, place, baseId),
            HttpStatusCode.Created);

        return await ApproveDraft(author, moderator, draft);
    }

    private static async Task<AdminPlaceDto> ReadAdminPlace(
        HttpClient client, string slug)
        => Assert.Single(
            (await List(client, $"q={slug}")).Items);

    private static Task<HttpResponseMessage> Suspend(
        HttpClient client,
        AdminPlaceDto place,
        string reason = "Source requires verification")
        => Send(
            client,
            HttpMethod.Post,
            $"{Places}/{place.Id}/suspend",
            new { reason },
            place.Etag);

    private static Task<HttpResponseMessage> Restore(
        HttpClient client,
        AdminPlaceDto place,
        Guid revisionId,
        string reason = "Content verified again")
        => Send(
            client,
            HttpMethod.Post,
            $"{Places}/{place.Id}/restore",
            new { revisionId, reason },
            place.Etag);

    private static async Task<AdminPlaceDto> ReadPlaceResponse(
        HttpResponseMessage response)
    {
        using (response)
        {
            await Status(response, HttpStatusCode.OK);

            var place = (await response.Content
                .ReadFromJsonAsync<AdminPlaceDto>())!;

            AssertStrongTag(place.Etag);
            Assert.Equal(
                place.Etag, response.Headers.ETag?.Tag);

            return place;
        }
    }

    private async Task AssertPublicVisibility(
        AdminPlaceDto place,
        string name,
        bool visible)
    {
        using var anonymous = NewClient();

        var response = await anonymous.GetAsync(
            $"/api/v1/places/{place.Slug}");

        if (visible)
        {
            using (response)
            {
                await Status(response, HttpStatusCode.OK);
            }
        }
        else
        {
            await Problem(response, 404, "NOT_FOUND");
        }

        var page = await anonymous
            .GetFromJsonAsync<PagedResponse<PlaceListItemDto>>(
                $"/api/v1/places?q={Uri.EscapeDataString(name)}");

        Assert.Equal(visible,
            page!.Items.Any(x => x.Slug == place.Slug));
    }
}
