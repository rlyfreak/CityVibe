using System.Net;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Tests.Integration.Catalog;

public sealed partial class AdminCatalogTests
{
    [Fact]
    public async Task ConcurrentPutLosesExactlyOneWriterAtTheDatabase()
    {
        var editor = await Staff("Editor");
        using var first = await Login(editor);
        using var second = await Login(editor);
        var place = await Create(first);
        var revision = await ReadRevision(first, place.LatestRevisionId);

        await using var scope = Scope();
        var db = Database(scope);
        await using var rowLock = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT id FROM places WHERE id = {place.Id} FOR UPDATE");
        var firstWrite = Put(first, revision, Draft("First writer", [Quiet]));
        var secondWrite = Put(second, revision, Draft("Second writer", [Art]));
        await WaitForTwoUpdates("places");
        await rowLock.CommitAsync();

        var results = await Task.WhenAll(firstWrite, secondWrite);
        var winner = await ReadRevisionResponse(Assert.Single(results, x => x.IsSuccessStatusCode), HttpStatusCode.OK);
        await Problem(Assert.Single(results, x => !x.IsSuccessStatusCode), 412, "VERSION_CONFLICT");
        var saved = await db.PlaceRevisions.SingleAsync(x => x.Id == revision.Dto.Id);
        Assert.Equal((winner.Dto.Name, 2L), (saved.Name, saved.Version));
        Assert.Equal(winner.Dto.Name == "First writer" ? Quiet : Art,
            await db.PlaceRevisionTags.Where(x => x.RevisionId == saved.Id).Select(x => x.TagId).SingleAsync());
        Assert.Equal(Assert.Single(winner.Dto.Sources).Id, (await db.ContentSources.SingleAsync(x => x.RevisionId == saved.Id)).Id);
    }

    [Fact]
    public async Task PlaceForkWithStaleObjectETagCannotCopyAcrossConcurrentPut()
    {
        using var author = await Login(await Staff("Editor"));
        using var forker = await Login(await Staff("Editor"));
        var place = await Create(author, Draft("Before", [Quiet]));
        var draft = await ReadRevision(author, place.LatestRevisionId);

        await using var scope = Scope();
        var db = Database(scope);
        await using var rowLock = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT id FROM places WHERE id = {place.Id} FOR UPDATE");
        var put = Put(author, draft, Draft("After", [Art], "replacement"));
        await WaitForBlockedCommands("UPDATE places%", 1);
        var fork = Fork(forker, place, draft.Dto.Id);
        await WaitForTwoUpdates("places");
        await rowLock.CommitAsync();

        var saved = await ReadRevisionResponse(await put, HttpStatusCode.OK);
        await Problem(await fork, 412, "VERSION_CONFLICT");
        Assert.Equal(1, await db.PlaceRevisions.CountAsync(x => x.PlaceId == place.Id));

        var current = Assert.Single((await List(forker, $"q={place.Slug}")).Items);
        Assert.NotEqual(place.Etag, current.Etag);
        var copy = await ReadRevisionResponse(await Fork(forker, current, draft.Dto.Id), HttpStatusCode.Created);
        Assert.Equal(("After", 2), (copy.Dto.Name, copy.Dto.RevisionNo));
        Assert.Equal(saved.Dto.TagIds, copy.Dto.TagIds);
        var source = Assert.Single(saved.Dto.Sources);
        var copiedSource = Assert.Single(copy.Dto.Sources);
        Assert.NotEqual(source.Id, copiedSource.Id);
        Assert.Equal(source with { Id = copiedSource.Id }, copiedSource);
    }

    [Fact]
    public async Task ConcurrentForkAllocatesOneRevisionNumberAndCanBeRetriedWithFreshETag()
    {
        using var first = await Login(await Staff("Editor"));
        using var second = await Login(await Staff("Editor"));
        var place = await Create(first);
        await using var scope = Scope();
        var db = Database(scope);
        await using var rowLock = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT id FROM places WHERE id = {place.Id} FOR UPDATE");
        var firstWrite = Fork(first, place, place.LatestRevisionId);
        var secondWrite = Fork(second, place, place.LatestRevisionId);
        await WaitForTwoUpdates("places");
        await rowLock.CommitAsync();

        var results = await Task.WhenAll(firstWrite, secondWrite);
        var winner = await ReadRevisionResponse(Assert.Single(results, x => x.IsSuccessStatusCode), HttpStatusCode.Created);
        await Problem(Assert.Single(results, x => !x.IsSuccessStatusCode), 412, "VERSION_CONFLICT");
        Assert.Equal(2, winner.Dto.RevisionNo);
        var current = Assert.Single((await List(second, $"q={place.Slug}")).Items);
        var retry = await ReadRevisionResponse(await Fork(second, current, place.LatestRevisionId), HttpStatusCode.Created);
        Assert.Equal(3, retry.Dto.RevisionNo);
        Assert.Equal(new[] { 1, 2, 3 }, await db.PlaceRevisions.Where(x => x.PlaceId == place.Id)
            .OrderBy(x => x.RevisionNo).Select(x => x.RevisionNo).ToArrayAsync());
        Assert.Equal(3, (await db.Places.SingleAsync(x => x.Id == place.Id)).RowVersion);
    }

    [Fact]
    public async Task FailurePersistingSourcesRollsBackCreatePutAndFork()
    {
        using var client = await Login(await Staff("Editor"));
        var originalPlace = await Create(client, Draft(tags: [Quiet]));
        var original = await ReadRevision(client, originalPlace.LatestRevisionId);
        var forkBase = await Create(client, Draft(sourceType: "test-write-failure"));
        await fixture.ExecuteTestSqlAsync("""
            ALTER TABLE content_sources ADD CONSTRAINT test_source_write_failure
            CHECK (source_type <> 'test-write-failure') NOT VALID
            """);
        var slug = NewSlug();
        try
        {
            await Problem(await Send(client, HttpMethod.Post, Places,
                PlaceInput(slug, Draft(tags: [Art], sourceType: "test-write-failure"))), 500, "INTERNAL_ERROR");
            await Problem(await Put(client, original, Draft("Uncommitted", [Art], "test-write-failure")), 500, "INTERNAL_ERROR");
            await Problem(await Fork(client, forkBase, forkBase.LatestRevisionId), 500, "INTERNAL_ERROR");
        }
        finally
        {
            await fixture.ExecuteTestSqlAsync("ALTER TABLE content_sources DROP CONSTRAINT test_source_write_failure");
        }

        await using var scope = Scope();
        var db = Database(scope);
        Assert.False(await db.Places.AnyAsync(x => x.Slug == slug));
        var saved = await db.PlaceRevisions.SingleAsync(x => x.PlaceId == originalPlace.Id);
        Assert.Equal((original.Dto.Name, 1L), (saved.Name, saved.Version));
        Assert.Equal(1, (await db.Places.SingleAsync(x => x.Id == originalPlace.Id)).RowVersion);
        Assert.Equal(Quiet, (await db.PlaceRevisionTags.SingleAsync(x => x.RevisionId == saved.Id)).TagId);
        Assert.Equal(Assert.Single(original.Dto.Sources).Id, (await db.ContentSources.SingleAsync(x => x.RevisionId == saved.Id)).Id);
        Assert.Equal(1, await db.PlaceRevisions.CountAsync(x => x.PlaceId == forkBase.Id));
        Assert.Equal(1, (await db.Places.SingleAsync(x => x.Id == forkBase.Id)).RowVersion);
    }

    private Task WaitForTwoUpdates(string table)
        => WaitForBlockedCommands($"UPDATE {table}%", 2);

    private async Task WaitForBlockedCommands(string pattern, int count)
    {
        await using var scope = Scope();
        var db = Database(scope);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        while (!timeout.IsCancellationRequested)
        {
            var blocked = await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value"
                FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock'
                  AND query LIKE {pattern}
                """).SingleAsync(timeout.Token);
            if (blocked == count)
            {
                return;
            }

            await Task.Delay(25, timeout.Token);
        }

        throw new TimeoutException($"Expected {count} commands matching {pattern} to wait on a lock.");
    }
}
