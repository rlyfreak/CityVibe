using System.Net;
using System.Net.Http.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Tests.Integration.Catalog;

public sealed partial class AdminCatalogTests
{
    private const string QueueUrl =
        "/api/v1/admin/moderation/queue";

    private const string AuditUrl =
        "/api/v1/admin/audit";

    [Fact]
    public async Task QueueReflectsRevisionLifecycle()
    {
        var editor = await Staff("Editor");

        using var author = await Login(editor);
        using var moderator = await Login(await Staff("Moderator"));

        var place = await Create(author, ReadyDraft());

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        Assert.DoesNotContain(
            await QueueItems(moderator),
            x => x.RevisionId == draft.Dto.Id);

        var submitted = await ReadRevisionResponse(
            await Moderate(author, draft, "submit"),
            HttpStatusCode.OK);

        var queued = Assert.Single(
            await QueueItems(
                moderator,
                "entity_type=place&status=PENDING_REVIEW"),
            x => x.RevisionId == draft.Dto.Id);

        Assert.Equal(place.Id, queued.EntityId);
        Assert.Equal(editor.Id, queued.AuthorId);
        Assert.Equal(submitted.Dto.Name, queued.Title);
        Assert.Equal("place", queued.EntityType);
        Assert.Equal("PENDING_REVIEW", queued.Status);
        Assert.Equal(1, queued.RevisionNo);

        await using var scope = Scope();
        var db = Database(scope);

        var submission = await db.AuditLog.SingleAsync(x =>
            x.RevisionId == draft.Dto.Id &&
            x.Action == "submit");

        Assert.Equal(submission.Timestamp, queued.SubmittedAt);

        var taken = await ReadRevisionResponse(
            await Moderate(moderator, submitted, "take"),
            HttpStatusCode.OK);

        Assert.DoesNotContain(
            await QueueItems(
                moderator, "status=PENDING_REVIEW"),
            x => x.RevisionId == draft.Dto.Id);

        Assert.Contains(
            await QueueItems(
                moderator, "status=UNDER_REVIEW"),
            x => x.RevisionId == draft.Dto.Id);

        var approved = await ReadRevisionResponse(
            await Moderate(
                moderator, taken, "approve", "Verified"),
            HttpStatusCode.OK);

        Assert.Contains(
            await QueueItems(
                moderator, "status=APPROVED"),
            x => x.RevisionId == draft.Dto.Id);

        Assert.DoesNotContain(
            await QueueItems(
                moderator, "entity_type=collection"),
            x => x.RevisionId == draft.Dto.Id);

        await Publish(moderator, approved);

        Assert.DoesNotContain(
            await QueueItems(moderator),
            x => x.RevisionId == draft.Dto.Id);
    }

    [Fact]
    public async Task QueueUsesStablePagination()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(
            await Staff("Moderator"));

        for (var i = 0; i < 2; i++)
        {
            var place = await Create(author, ReadyDraft());

            var draft = await ReadRevision(
                author, place.LatestRevisionId);

            await ReadRevisionResponse(
                await Moderate(author, draft, "submit"),
                HttpStatusCode.OK);
        }

        const string filter =
            "entity_type=place&status=PENDING_REVIEW&page_size=1";

        var first = await ReadQueue(
            moderator, $"{filter}&page=1");

        var second = await ReadQueue(
            moderator, $"{filter}&page=2");

        Assert.True(first.Total >= 2);
        Assert.Equal(first.Total, second.Total);
        Assert.Equal(1, first.Page);
        Assert.Equal(2, second.Page);
        Assert.Equal(1, first.PageSize);

        var firstItem = Assert.Single(first.Items);
        var secondItem = Assert.Single(second.Items);

        Assert.NotEqual(
            firstItem.RevisionId, secondItem.RevisionId);

        Assert.Equal(firstItem, Assert.Single(
            (await ReadQueue(
                moderator, $"{filter}&page=1")).Items));
    }

    [Fact]
    public async Task ModerationQueriesEnforceRolePermissions()
    {
        using var anonymous = NewClient();
        using var editor = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));
        using var admin = await Login(await Staff("Admin"));

        await Problem(
            await anonymous.GetAsync(QueueUrl),
            401, "AUTH_REQUIRED");

        await Problem(
            await anonymous.GetAsync(AuditUrl),
            401, "AUTH_REQUIRED");

        await Problem(
            await editor.GetAsync(QueueUrl),
            403, "ACCESS_DENIED");

        await Problem(
            await editor.GetAsync(AuditUrl),
            403, "ACCESS_DENIED");

        await Problem(
            await admin.GetAsync(QueueUrl),
            403, "ACCESS_DENIED");

        await ReadQueue(moderator, "page=1");
        await ReadAudit(moderator, "page=1");
        await ReadAudit(admin, "page=1");

        using var update = await Send(
            admin, HttpMethod.Put, AuditUrl, new { });

        Assert.Equal(
            HttpStatusCode.MethodNotAllowed,
            update.StatusCode);

        using var delete = await Send(
            admin, HttpMethod.Delete, AuditUrl, new { });

        Assert.Equal(
            HttpStatusCode.MethodNotAllowed,
            delete.StatusCode);
    }

    [Fact]
    public async Task AuditSupportsFiltersAndPagination()
    {
        var editor = await Staff("Editor");
        var reviewer = await Staff("Moderator");

        using var author = await Login(editor);
        using var moderator = await Login(reviewer);
        using var admin = await Login(await Staff("Admin"));

        var place = await Create(author, ReadyDraft());

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        await ApproveDraft(author, moderator, draft);

        var result = await ReadAudit(
            admin,
            $"entity_type=place&entity_id={place.Id}" +
            $"&actor_id={reviewer.Id}&action=approve");

        var entry = Assert.Single(result.Items);

        Assert.Equal(1, result.Total);
        Assert.Equal(reviewer.Id, entry.ActorId);
        Assert.Equal(place.Id, entry.EntityId);
        Assert.Equal(draft.Dto.Id, entry.RevisionId);
        Assert.Equal("approve", entry.Action);
        Assert.Equal("UNDER_REVIEW", entry.BeforeState);
        Assert.Equal("APPROVED", entry.AfterState);
        Assert.Equal("Verified", entry.Reason);

        Assert.False(
            string.IsNullOrWhiteSpace(entry.RequestId));

        var empty = await ReadAudit(
            admin,
            $"entity_id={place.Id}" +
            $"&actor_id={editor.Id}&action=approve");

        Assert.Empty(empty.Items);
        Assert.Equal(0, empty.Total);

        var first = await ReadAudit(
            admin,
            $"entity_id={place.Id}&page_size=1&page=1");

        var second = await ReadAudit(
            admin,
            $"entity_id={place.Id}&page_size=1&page=2");

        Assert.True(first.Total >= 3);
        Assert.Equal(first.Total, second.Total);

        Assert.NotEqual(
            Assert.Single(first.Items).Id,
            Assert.Single(second.Items).Id);
    }

    [Fact]
    public async Task ModerationQueriesRejectInvalidParameters()
    {
        using var moderator = await Login(
            await Staff("Moderator"));

        foreach (var query in new[]
        {
            "entity_type=unknown",
            "status=invalid",
            "status=pending_review",
            "status=",
            "page=0",
            "page_size=51"
        })
        {
            await Problem(
                await moderator.GetAsync($"{QueueUrl}?{query}"),
                400, "VALIDATION_ERROR");
        }

        foreach (var query in new[]
        {
            "entity_id=invalid",
            "actor_id=invalid",
            "page=1001",
            "page_size=0",
            $"entity_type={new string('x', 51)}",
            $"action={new string('x', 101)}"
        })
        {
            await Problem(
                await moderator.GetAsync($"{AuditUrl}?{query}"),
                400, "VALIDATION_ERROR");
        }
    }

    private static async Task<PagedResponse<ModerationQueueItemDto>>
        ReadQueue(HttpClient client, string query)
    {
        using var response = await client.GetAsync(
            $"{QueueUrl}?{query}");

        await Status(response, HttpStatusCode.OK);

        return (await response.Content.ReadFromJsonAsync<
            PagedResponse<ModerationQueueItemDto>>())!;
    }

    private static async Task<PagedResponse<AuditLogDto>>
        ReadAudit(HttpClient client, string query)
    {
        using var response = await client.GetAsync(
            $"{AuditUrl}?{query}");

        await Status(response, HttpStatusCode.OK);

        return (await response.Content.ReadFromJsonAsync<
            PagedResponse<AuditLogDto>>())!;
    }

    private static async Task<List<ModerationQueueItemDto>>
        QueueItems(HttpClient client, string filter = "")
    {
        var items = new List<ModerationQueueItemDto>();

        var prefix = string.IsNullOrEmpty(filter)
            ? ""
            : $"{filter}&";

        for (var page = 1; ; page++)
        {
            var result = await ReadQueue(
                client,
                $"{prefix}page={page}&page_size=50");

            items.AddRange(result.Items);

            if (page * result.PageSize >= result.Total)
            {
                return items;
            }
        }
    }
}
