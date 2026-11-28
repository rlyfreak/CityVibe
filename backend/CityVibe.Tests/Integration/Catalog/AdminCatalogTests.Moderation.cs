using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Tests.Integration.Catalog;

public sealed partial class AdminCatalogTests
{
    [Fact]
    public async Task ModerationChangesStatusVersionsAndAudit()
    {
        var editor = await Staff("Editor");
        var moderator = await Staff("Moderator");

        using var author = await Login(editor);
        using var reviewer = await Login(moderator);

        var place = await Create(author, ReadyDraft());
        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        var submitted = await ReadRevisionResponse(
            await Moderate(author, draft, "submit"),
            HttpStatusCode.OK);

        Assert.Equal("PENDING_REVIEW", submitted.Dto.Status);
        Assert.NotEqual(draft.ETag, submitted.ETag);

        var taken = await ReadRevisionResponse(
            await Moderate(reviewer, submitted, "take"),
            HttpStatusCode.OK);

        Assert.Equal("UNDER_REVIEW", taken.Dto.Status);
        Assert.NotEqual(submitted.ETag, taken.ETag);

        var approved = await ReadRevisionResponse(
            await Moderate(
                reviewer, taken, "approve", "Sources verified"),
            HttpStatusCode.OK);

        Assert.Equal("APPROVED", approved.Dto.Status);
        Assert.NotEqual(taken.ETag, approved.ETag);

        var current = Assert.Single(
            (await List(reviewer, $"q={place.Slug}")).Items);

        Assert.NotEqual(place.Etag, current.Etag);
        Assert.Equal("APPROVED", current.LatestRevisionStatus);
        Assert.Null(current.PublishedRevisionId);

        await using var scope = Scope();
        var db = Database(scope);

        var saved = await db.PlaceRevisions
            .SingleAsync(x => x.Id == draft.Dto.Id);

        var savedPlace = await db.Places
            .SingleAsync(x => x.Id == place.Id);

        Assert.Equal(RevisionStatus.Approved, saved.Status);
        Assert.Equal(4L, saved.Version);
        Assert.Equal(4L, savedPlace.RowVersion);

        var logs = await db.AuditLog
            .Where(x => x.RevisionId == draft.Dto.Id)
            .ToDictionaryAsync(x => x.Action);

        Assert.Equal(3, logs.Count);

        Assert.Equal(editor.Id, logs["submit"].ActorId);
        Assert.Equal(moderator.Id, logs["take"].ActorId);
        Assert.Equal(moderator.Id, logs["approve"].ActorId);

        Assert.Equal("DRAFT", logs["submit"].BeforeState);
        Assert.Equal(
            "PENDING_REVIEW", logs["submit"].AfterState);

        Assert.Equal(
            "PENDING_REVIEW", logs["take"].BeforeState);
        Assert.Equal("UNDER_REVIEW", logs["take"].AfterState);

        Assert.Equal(
            "UNDER_REVIEW", logs["approve"].BeforeState);
        Assert.Equal("APPROVED", logs["approve"].AfterState);

        Assert.Equal(
            "Sources verified", logs["approve"].Reason);

        Assert.All(logs.Values, entry =>
        {
            Assert.Equal("place", entry.EntityType);
            Assert.Equal(place.Id, entry.EntityId);
            Assert.False(
                string.IsNullOrWhiteSpace(entry.RequestId));
        });

        using var anonymous = NewClient();

        await Problem(
            await anonymous.GetAsync(
                $"/api/v1/places/{place.Slug}"),
            404, "NOT_FOUND");
    }

    [Fact]
    public async Task ModerationRequiresCorrectRoleAuthorAndCsrf()
    {
        using var author = await Login(
            await Staff("Editor", "Moderator"));

        using var otherEditor = await Login(
            await Staff("Editor"));

        using var moderator = await Login(
            await Staff("Moderator"));

        using var admin = await Login(await Staff("Admin"));
        using var anonymous = NewClient();

        var place = await Create(author, ReadyDraft());
        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        await Problem(
            await Moderate(anonymous, draft, "submit"),
            401, "AUTH_REQUIRED");

        await Problem(
            await Moderate(otherEditor, draft, "submit"),
            403, "ACCESS_DENIED");

        await Problem(
            await Moderate(moderator, draft, "submit"),
            403, "ACCESS_DENIED");

        await Problem(
            await Moderate(admin, draft, "submit"),
            403, "ACCESS_DENIED");

        author.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");

        await Problem(
            await Moderate(author, draft, "submit"),
            403, "CSRF_INVALID");

        await RefreshCsrf(author);

        var submitted = await ReadRevisionResponse(
            await Moderate(author, draft, "submit"),
            HttpStatusCode.OK);

        await Problem(
            await Moderate(otherEditor, submitted, "take"),
            403, "ACCESS_DENIED");

        await Problem(
            await Moderate(admin, submitted, "take"),
            403, "ACCESS_DENIED");

        var taken = await ReadRevisionResponse(
            await Moderate(moderator, submitted, "take"),
            HttpStatusCode.OK);

        await Problem(
            await Moderate(
                author, taken, "approve", "Self approval"),
            403, "ACCESS_DENIED");

        await Problem(
            await Moderate(
                admin, taken, "approve", "Admin override"),
            403, "ACCESS_DENIED");

        var approved = await ReadRevisionResponse(
            await Moderate(
                moderator, taken, "approve", "Verified"),
            HttpStatusCode.OK);

        Assert.Equal("APPROVED", approved.Dto.Status);

        await using var scope = Scope();

        Assert.Equal(3, await Database(scope).AuditLog
            .CountAsync(x => x.RevisionId == draft.Dto.Id));
    }

    [Fact]
    public async Task ModerationRejectsMissingStaleAndInvalidTransitions()
    {
        using var author = await Login(await Staff("Editor"));

        var place = await Create(author, ReadyDraft());
        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        await Problem(
            await Send(
                author,
                HttpMethod.Post,
                ModerationUrl(draft.Dto.Id, "submit"),
                new { }),
            428, "PRECONDITION_REQUIRED");

        await Problem(
            await Send(
                author,
                HttpMethod.Post,
                ModerationUrl(draft.Dto.Id, "submit"),
                new { },
                place.Etag),
            412, "VERSION_CONFLICT");

        var submitted = await ReadRevisionResponse(
            await Moderate(author, draft, "submit"),
            HttpStatusCode.OK);

        await Problem(
            await Moderate(author, draft, "submit"),
            412, "VERSION_CONFLICT");

        await Problem(
            await Moderate(author, submitted, "submit"),
            409, "INVALID_TRANSITION");

        await using var scope = Scope();
        var db = Database(scope);

        Assert.Equal(2L, (await db.PlaceRevisions
            .SingleAsync(x => x.Id == draft.Dto.Id)).Version);

        Assert.Single(await db.AuditLog
            .Where(x => x.RevisionId == draft.Dto.Id)
            .ToListAsync());
    }

    [Theory]
    [InlineData("reject", "REJECTED")]
    [InlineData("needs-info", "NEEDS_INFO")]
    [InlineData("approve", "APPROVED")]
    public async Task ModerationDecisionRequiresReason(
        string action,
        string expectedStatus)
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(
            await Staff("Moderator"));

        var place = await Create(author, ReadyDraft());

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        var submitted = await ReadRevisionResponse(
            await Moderate(author, draft, "submit"),
            HttpStatusCode.OK);

        var taken = await ReadRevisionResponse(
            await Moderate(moderator, submitted, "take"),
            HttpStatusCode.OK);

        await Problem(
            await Moderate(moderator, taken, action),
            400, "VALIDATION_ERROR");

        await Problem(
            await Moderate(moderator, taken, action, "   "),
            400, "VALIDATION_ERROR");

        await Problem(
            await Moderate(
                moderator, taken, action, new string('x', 2001)),
            400, "VALIDATION_ERROR");

        var decided = await ReadRevisionResponse(
            await Moderate(
                moderator, taken, action, "Review completed"),
            HttpStatusCode.OK);

        Assert.Equal(expectedStatus, decided.Dto.Status);

        await using var scope = Scope();
        var db = Database(scope);

        var audit = await db.AuditLog
            .Where(x => x.RevisionId == taken.Dto.Id)
            .ToListAsync();

        Assert.Equal(3, audit.Count);

        var decision = Assert.Single(
            audit, x => x.Action == action);

        Assert.Equal(
            "Review completed", decision.Reason);
    }

    [Theory]
    [InlineData("address")]
    [InlineData("description")]
    [InlineData("categoryId")]
    [InlineData("mapUrl")]
    [InlineData("checkedAt")]
    [InlineData("sources")]
    public async Task IncompleteDraftCannotBeSubmitted(
        string field)
    {
        using var author = await Login(await Staff("Editor"));

        var input = ReadyDraft();

        if (field == "sources")
        {
            input[field] = Array.Empty<object>();
        }
        else
        {
            input[field] = null;
        }

        var place = await Create(author, input);

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        await Problem(
            await Moderate(author, draft, "submit"),
            400, "VALIDATION_ERROR");

        var current = await ReadRevision(
            author, draft.Dto.Id);

        Assert.Equal("DRAFT", current.Dto.Status);
        Assert.Equal(draft.ETag, current.ETag);

        await using var scope = Scope();
        var db = Database(scope);

        Assert.Equal(1L, (await db.Places
            .SingleAsync(x => x.Id == place.Id)).RowVersion);

        Assert.False(await db.AuditLog.AnyAsync(
            x => x.RevisionId == draft.Dto.Id));
    }

    [Fact]
    public async Task MissingMapUrlReturnsFieldErrorAndCanBeCorrected()
    {
        using var author = await Login(await Staff("Editor"));
        var input = ReadyDraft();
        input["mapUrl"] = null;

        var place = await Create(author, input);
        var draft = await ReadRevision(author, place.LatestRevisionId);
        Assert.Null(draft.Dto.MapUrl);

        using var response = await Moderate(author, draft, "submit");
        await Status(response, HttpStatusCode.BadRequest);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("VALIDATION_ERROR", problem.GetProperty("code").GetString());
        Assert.False(string.IsNullOrWhiteSpace(
            problem.GetProperty("errors").GetProperty("mapUrl")[0].GetString()));

        var current = await ReadRevision(author, draft.Dto.Id);
        Assert.Equal("DRAFT", current.Dto.Status);
        Assert.Equal(draft.ETag, current.ETag);

        input["mapUrl"] = "https://example.com/map";
        var corrected = await ReadRevisionResponse(
            await Put(author, current, input), HttpStatusCode.OK);
        Assert.Equal("https://example.com/map", corrected.Dto.MapUrl);
        var submitted = await ReadRevisionResponse(
            await Moderate(author, corrected, "submit"), HttpStatusCode.OK);

        Assert.Equal("PENDING_REVIEW", submitted.Dto.Status);
    }

    [Fact]
    public async Task HttpsLinksWithUnicodePathQueryAndFragmentCanBePublished()
    {
        using var author = await Login(await Staff("Editor"));
        using var moderator = await Login(await Staff("Moderator"));
        using var visitor = NewClient();
        var place = await Create(author, ReadyDraft());
        var draft = await ReadRevision(author, place.LatestRevisionId);

        const string original = "https://example.com/афиша/%7E?q=парк#вход";
        var escaped = $"https://example.com/{Uri.EscapeDataString("афиша")}/%7E" +
            $"?q={Uri.EscapeDataString("парк")}#{Uri.EscapeDataString("вход")}";
        var input = ReadyDraft();
        input["mapUrl"] = original;
        input["websiteUrl"] = original;
        input["sources"] = new[]
        {
            new { sourceUrl = original, sourceType = "official", checkedAt = "2026-11-25T09:00:00Z" }
        };

        var saved = await ReadRevisionResponse(await Put(author, draft, input), HttpStatusCode.OK);
        Assert.Equal(escaped, saved.Dto.MapUrl);
        Assert.Equal(escaped, saved.Dto.WebsiteUrl);
        Assert.Equal(escaped, Assert.Single(saved.Dto.Sources).SourceUrl);

        var approved = await ApproveDraft(author, moderator, saved);
        await Publish(moderator, approved);
        var publicPlace = await visitor.GetFromJsonAsync<PlaceDetailsDto>($"/api/v1/places/{place.Slug}");
        Assert.NotNull(publicPlace);
        Assert.Equal(escaped, publicPlace.MapUrl);
        Assert.Equal(escaped, publicPlace.WebsiteUrl);
        Assert.Equal(escaped, publicPlace.OfficialSourceUrl);
    }

    [Fact]
    public async Task RecheckedPlaceWithStaleSourceRequiresIndependentSourceRecheck()
    {
        using var author = await Login(await Staff("Editor"));
        var input = ReadyDraft();
        input["sources"] = new[]
        {
            new
            {
                sourceUrl = "https://example.com/source",
                sourceType = "official",
                checkedAt = "2021-09-10T12:00:00Z"
            }
        };

        var place = await Create(author, input);
        var draft = await ReadRevision(author, place.LatestRevisionId);

        using var stale = await Moderate(author, draft, "submit");
        await Status(stale, HttpStatusCode.BadRequest);
        var problem = await stale.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("VALIDATION_ERROR", problem.GetProperty("code").GetString());
        Assert.False(string.IsNullOrWhiteSpace(
            problem.GetProperty("errors").GetProperty("sources")[0].GetString()));
        var current = await ReadRevision(author, draft.Dto.Id);
        Assert.Equal("DRAFT", current.Dto.Status);
        Assert.Equal(draft.ETag, current.ETag);

        input["sources"] = new[]
        {
            new
            {
                sourceUrl = "https://example.com/source",
                sourceType = "official",
                checkedAt = "2026-11-25T09:00:00Z"
            }
        };
        var corrected = await ReadRevisionResponse(
            await Put(author, current, input), HttpStatusCode.OK);
        Assert.Equal(current.Dto.CheckedAt, corrected.Dto.CheckedAt);
        var submitted = await ReadRevisionResponse(
            await Moderate(author, corrected, "submit"), HttpStatusCode.OK);

        Assert.Equal("PENDING_REVIEW", submitted.Dto.Status);
    }

    [Fact]
    public async Task ConcurrentModerationCommitsOnlyOneTransition()
    {
        var editor = await Staff("Editor");

        using var first = await Login(editor);
        using var second = await Login(editor);

        var place = await Create(first, ReadyDraft());

        var draft = await ReadRevision(
            first, place.LatestRevisionId);

        await using var scope = Scope();
        var db = Database(scope);

        await using var rowLock =
            await db.Database.BeginTransactionAsync();

        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT id FROM places WHERE id = {place.Id} FOR UPDATE");

        var firstWrite = Moderate(first, draft, "submit");
        var secondWrite = Moderate(second, draft, "submit");

        await WaitForTwoUpdates("places");
        await rowLock.CommitAsync();

        var results = await Task.WhenAll(firstWrite, secondWrite);

        var winner = await ReadRevisionResponse(
            Assert.Single(results, x => x.IsSuccessStatusCode),
            HttpStatusCode.OK);

        await Problem(
            Assert.Single(results, x => !x.IsSuccessStatusCode),
            412, "VERSION_CONFLICT");

        Assert.Equal("PENDING_REVIEW", winner.Dto.Status);

        var saved = await db.PlaceRevisions
            .SingleAsync(x => x.Id == draft.Dto.Id);

        Assert.Equal(2L, saved.Version);

        Assert.Equal(2L, (await db.Places
            .SingleAsync(x => x.Id == place.Id)).RowVersion);

        Assert.Single(await db.AuditLog
            .Where(x => x.RevisionId == draft.Dto.Id)
            .ToListAsync());
    }

    [Fact]
    public async Task AuditWriteFailureRollsBackModeration()
    {
        using var author = await Login(await Staff("Editor"));

        var place = await Create(author, ReadyDraft());

        var draft = await ReadRevision(
            author, place.LatestRevisionId);

        await fixture.ExecuteTestSqlAsync("""
            ALTER TABLE audit_log
            ADD CONSTRAINT test_audit_write_failure
            CHECK (action <> 'submit') NOT VALID
            """);

        try
        {
            await Problem(
                await Moderate(author, draft, "submit"),
                500, "INTERNAL_ERROR");
        }
        finally
        {
            await fixture.ExecuteTestSqlAsync("""
                ALTER TABLE audit_log
                DROP CONSTRAINT test_audit_write_failure
                """);
        }

        await using var scope = Scope();
        var db = Database(scope);

        var saved = await db.PlaceRevisions
            .SingleAsync(x => x.Id == draft.Dto.Id);

        Assert.Equal(RevisionStatus.Draft, saved.Status);
        Assert.Equal(1L, saved.Version);

        Assert.Equal(1L, (await db.Places
            .SingleAsync(x => x.Id == place.Id)).RowVersion);

        Assert.False(await db.AuditLog.AnyAsync(
            x => x.RevisionId == draft.Dto.Id));
    }

    private static Dictionary<string, object?> ReadyDraft()
    {
        var draft = Draft();

        draft["address"] = "Test address";
        draft["mapUrl"] = "https://example.com/map";

        return draft;
    }

    private static string ModerationUrl(Guid id, string action)
        => $"{RevisionUrl(id)}/{action}";

    private static Task<HttpResponseMessage> Moderate(
        HttpClient client,
        (PlaceRevisionDto Dto, string ETag) revision,
        string action,
        string? reason = null)
        => Send(
            client,
            HttpMethod.Post,
            ModerationUrl(revision.Dto.Id, action),
            new { reason },
            revision.ETag);
}
