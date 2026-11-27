using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Features.Catalog.Moderation;
using CityVibe.Api.Features.Catalog.Queries;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Editing;

public sealed partial class AdminCollections
{
    internal async Task<(CollectionRevisionDto Dto, string ETag)> TransitionAsync(
        Guid id, ModerationTransition transition, Guid actorId, string? reason, string? expected,
        string requestId, CancellationToken ct)
    {
        var revision = await RequireRevisionAsync(id, ct);
        transition.ValidateAuthor(actorId, revision.AuthorId);
        CatalogVersion.RequireMatch(expected, id, revision.Version);
        transition.ValidateStatus(revision.Status);
        var decision = transition.NormalizeReason(reason);
        var collection = await RequireCollectionAsync(revision.CollectionId, ct);

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await AcquireWriterAsync(collection, ct);
        // The revision may have changed before we read its parent.
        await db.Entry(revision).ReloadAsync(ct);
        CatalogVersion.RequireMatch(expected, id, revision.Version);

        var items = await GetItemsAsync(id, ct);
        if (transition.To == RevisionStatus.Published)
        {
            if (collection.Status != CollectionStatus.Active)
            {
                throw new CatalogEditException(CatalogEditError.InvalidTransition);
            }

            await PublishAsync(collection, revision, actorId, decision, requestId, ct);
        }
        else
        {
            var now = clock.GetUtcNow();
            if (transition.To is RevisionStatus.PendingReview or RevisionStatus.Approved)
            {
                RequireComplete(revision, items.Length, now);
            }

            RecordTransition(revision, transition.To, transition.Action, new Decision(actorId, decision, now, requestId));
        }

        await SaveAsync(ct);
        await transaction.CommitAsync(ct);
        return Describe(revision, items);
    }

    internal async Task<AdminCollectionDto> SuspendAsync(
        Guid id, Guid actorId, SuspendRequest request, string? expected, string requestId, CancellationToken ct)
    {
        var collection = await RequireCollectionAsync(id, ct);
        CatalogVersion.RequireMatch(expected, id, collection.RowVersion);
        if (collection.Status != CollectionStatus.Active)
        {
            throw new CatalogEditException(CatalogEditError.InvalidTransition);
        }

        var reason = ModerationTransition.RequireReason(request.Reason);
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await AcquireWriterAsync(collection, ct);
        collection.Status = CollectionStatus.Suspended;
        RecordAudit(id, collection.PublishedRevisionId, "suspend",
            "ACTIVE", "SUSPENDED", new Decision(actorId, reason, clock.GetUtcNow(), requestId));

        await SaveAsync(ct);
        var result = AdminCollectionQuery.Describe(collection, await LatestAsync(id, ct));
        await transaction.CommitAsync(ct);
        return result;
    }

    internal async Task<AdminCollectionDto> RestoreAsync(
        Guid id, Guid actorId, RestoreRequest request, string? expected, string requestId, CancellationToken ct)
    {
        var collection = await RequireCollectionAsync(id, ct);
        CatalogVersion.RequireMatch(expected, id, collection.RowVersion);
        if (collection.Status != CollectionStatus.Suspended)
        {
            throw new CatalogEditException(CatalogEditError.InvalidTransition);
        }

        var reason = ModerationTransition.RequireReason(request.Reason);
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await AcquireWriterAsync(collection, ct);
        var revision = await db.CollectionRevisions.SingleOrDefaultAsync(
            x => x.Id == request.RevisionId && x.CollectionId == id, ct)
            ?? throw CatalogEditException.Invalid("revisionId", "Revision must belong to this collection.");

        var transition = ModerationTransition.Resolve("publish");
        transition.ValidateAuthor(actorId, revision.AuthorId);
        transition.ValidateStatus(revision.Status);
        var decision = await PublishAsync(collection, revision, actorId, reason, requestId, ct);
        collection.Status = CollectionStatus.Active;
        RecordAudit(id, revision.Id, "restore", "SUSPENDED", "ACTIVE", decision);

        await SaveAsync(ct);
        var result = AdminCollectionQuery.Describe(collection, revision);
        await transaction.CommitAsync(ct);
        return result;
    }

    private async Task<Decision> PublishAsync(
        Collection collection, CollectionRevision revision, Guid actorId, string? reason,
        string requestId, CancellationToken ct)
    {
        if ((await LatestAsync(collection.Id, ct)).Id != revision.Id)
        {
            throw new CatalogEditException(CatalogEditError.InvalidTransition);
        }

        // Place visibility writers update these rows. Hold them through the eligibility check and commit.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            SELECT p.id
            FROM places p
            JOIN collection_revision_items i ON i.place_id = p.id
            WHERE i.revision_id = {revision.Id}
            ORDER BY p.id
            FOR SHARE OF p
            """, ct);

        var items = db.CollectionRevisionItems.Where(x => x.RevisionId == revision.Id);
        var now = clock.GetUtcNow();
        var decision = new Decision(actorId, reason, now, requestId);
        RequireComplete(revision, await items.CountAsync(ct), now);
        if (!await PublicPlaceQuery.Create(db, now)
            .AnyAsync(place => items.Any(item => item.PlaceId == place.Place.Id), ct))
        {
            throw CatalogEditException.Invalid("items", "At least one current published place is required.");
        }

        if (collection.PublishedRevisionId is { } previousId)
        {
            var previous = await RequireRevisionAsync(previousId, ct);
            if (previous.Status != RevisionStatus.Published || previous.RevisionNo >= revision.RevisionNo)
            {
                throw new CatalogEditException(CatalogEditError.InvalidTransition);
            }

            RecordTransition(previous, RevisionStatus.Superseded, "supersede", decision);
        }

        collection.PublishedRevisionId = revision.Id;
        RecordTransition(revision, RevisionStatus.Published, "publish", decision);
        return decision;
    }

    private static void RequireComplete(CollectionRevision revision, int itemCount, DateTimeOffset now)
    {
        if (string.IsNullOrWhiteSpace(revision.Title) || string.IsNullOrWhiteSpace(revision.Description) ||
            revision.ReviewDueAt is null || revision.ReviewDueAt <= now || itemCount == 0)
        {
            throw CatalogEditException.Invalid("revision", "A title, description, future review deadline and places are required.");
        }
    }

    private void RecordTransition(CollectionRevision revision, RevisionStatus next, string action, Decision decision)
    {
        RecordAudit(revision.CollectionId, revision.Id, action, AdminCollectionQuery.StateName(revision.Status),
            AdminCollectionQuery.StateName(next), decision);
        revision.Status = next;
        revision.Version++;
    }

    private void RecordAudit(Guid id, Guid? revisionId, string action, string before, string after, Decision decision)
        => db.AuditLog.Add(new AuditLogEntry
        {
            Id = Guid.NewGuid(),
            EntityType = "collection",
            EntityId = id,
            RevisionId = revisionId,
            Action = action,
            ActorId = decision.ActorId,
            BeforeState = before,
            AfterState = after,
            Reason = decision.Reason,
            Timestamp = decision.Timestamp,
            RequestId = decision.RequestId
        });

    private readonly record struct Decision(Guid ActorId, string? Reason, DateTimeOffset Timestamp, string RequestId);
}
