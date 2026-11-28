using System.Text.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Editing;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Features.Catalog.Queries;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Moderation;

public sealed class AdminModeration(
    AppDbContext db,
    TimeProvider clock)
{
    internal async Task<RevisionContent> TransitionAsync(
        Guid revisionId,
        ModerationTransition transition,
        Guid actorId,
        string? reason,
        string? expected,
        string requestId,
        CancellationToken ct)
    {
        var revision = await db.PlaceRevisions
            .SingleOrDefaultAsync(x => x.Id == revisionId, ct)
            ?? throw new CatalogEditException(
                CatalogEditError.NotFound);

        transition.ValidateAuthor(actorId, revision.AuthorId);

        CatalogVersion.RequireMatch(
            expected, revision.Id, revision.Version);

        transition.ValidateStatus(revision.Status);

        var normalizedReason = transition.NormalizeReason(reason);

        var place = await RequirePlaceAsync(revision.PlaceId, ct);

        await using var transaction =
            await db.Database.BeginTransactionAsync(ct);

        try
        {
            place.RowVersion++;
            await db.SaveChangesAsync(ct);

            var now = clock.GetUtcNow();

            if (transition.Action == "publish" &&
                place.Status != PlaceStatus.Active)
            {
                throw new CatalogEditException(
                    CatalogEditError.InvalidTransition);
            }

            if (transition.Action is "submit" or "approve" or "publish")
            {
                await RequireReadyAsync(revision, now, ct);
            }

            if (transition.Action == "publish")
            {
                var previous = await ReplacePublicationAsync(
                    place, revision, ct);

                if (previous is not null)
                {
                    RecordAudit(
                        previous,
                        RevisionStatus.Published,
                        "supersede",
                        actorId,
                        normalizedReason,
                        now,
                        requestId);
                }
            }

            var before = revision.Status;

            revision.Status = transition.To;
            revision.Version++;

            RecordAudit(
                revision,
                before,
                transition.Action,
                actorId,
                normalizedReason,
                now,
                requestId);

            await db.SaveChangesAsync(ct);

            var result = await RevisionContent.FindAsync(
                db, revision.Id, ct)
                ?? throw new InvalidOperationException(
                    "Updated revision was not found.");

            await transaction.CommitAsync(ct);

            return result;
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new CatalogEditException(
                CatalogEditError.VersionConflict);
        }
    }

    internal async Task<AdminPlaceDto> SuspendAsync(
        Guid placeId,
        Guid actorId,
        string reason,
        string? expected,
        string requestId,
        CancellationToken ct)
    {
        var place = await RequirePlaceAsync(placeId, ct);

        CatalogVersion.RequireMatch(
            expected, place.Id, place.RowVersion);

        if (place.Status != PlaceStatus.Active)
        {
            throw new CatalogEditException(
                CatalogEditError.InvalidTransition);
        }

        var normalizedReason =
            ModerationTransition.RequireReason(reason);

        await using var transaction =
            await db.Database.BeginTransactionAsync(ct);

        try
        {
            var before = place.Status;

            place.Status = PlaceStatus.Suspended;
            place.RowVersion++;

            RecordPlaceAudit(
                place,
                before,
                "suspend",
                actorId,
                place.PublishedRevisionId,
                normalizedReason,
                clock.GetUtcNow(),
                requestId);

            await db.SaveChangesAsync(ct);

            var result = await DescribePlaceAsync(place, ct);

            await transaction.CommitAsync(ct);

            return result;
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new CatalogEditException(
                CatalogEditError.VersionConflict);
        }
    }

    internal Task<PagedResponse<ModerationQueueItemDto>> QueueAsync(
    ModerationQueueParameters parameters,
    CancellationToken ct)
    => ModerationQueueQuery.ListAsync(db, parameters, ct);

    internal Task<PagedResponse<AuditLogDto>> AuditAsync(
        AuditLogParameters parameters,
        CancellationToken ct)
        => AuditLogQuery.ListAsync(db, parameters, ct);
    internal async Task<AdminPlaceDto> RestoreAsync(
        Guid placeId,
        RestoreRequest request,
        Guid actorId,
        string? expected,
        string requestId,
        CancellationToken ct)
    {
        var place = await RequirePlaceAsync(placeId, ct);

        CatalogVersion.RequireMatch(
            expected, place.Id, place.RowVersion);

        if (place.Status != PlaceStatus.Suspended)
        {
            throw new CatalogEditException(
                CatalogEditError.InvalidTransition);
        }

        var reason = ModerationTransition.RequireReason(request.Reason);

        await using var transaction =
            await db.Database.BeginTransactionAsync(ct);

        try
        {
            place.RowVersion++;
            await db.SaveChangesAsync(ct);

            var revision = await db.PlaceRevisions
                .SingleOrDefaultAsync(
                    x => x.Id == request.RevisionId &&
                         x.PlaceId == place.Id,
                    ct)
                ?? throw CatalogEditException.Invalid(
                    "revisionId",
                    "Revision must belong to this place.");

            if (revision.AuthorId == actorId)
            {
                throw new CatalogEditException(
                    CatalogEditError.AccessDenied);
            }

            if (revision.Status != RevisionStatus.Approved)
            {
                throw new CatalogEditException(
                    CatalogEditError.InvalidTransition);
            }

            var now = clock.GetUtcNow();

            await RequireReadyAsync(revision, now, ct);

            var previous = await ReplacePublicationAsync(place, revision, ct);

            if (previous is not null)
            {
                RecordAudit(
                    previous,
                    RevisionStatus.Published,
                    "supersede",
                    actorId,
                    reason,
                    now,
                    requestId);
            }

            revision.Status = RevisionStatus.Published;
            revision.Version++;

            var before = place.Status;
            place.Status = PlaceStatus.Active;

            RecordAudit(
                revision,
                RevisionStatus.Approved,
                "publish",
                actorId,
                reason,
                now,
                requestId);

            RecordPlaceAudit(
                place,
                before,
                "restore",
                actorId,
                revision.Id,
                reason,
                now,
                requestId);

            await db.SaveChangesAsync(ct);

            var result = await DescribePlaceAsync(place, ct);

            await transaction.CommitAsync(ct);

            return result;
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new CatalogEditException(
                CatalogEditError.VersionConflict);
        }
    }

    private async Task<PlaceRevision?> ReplacePublicationAsync(
        Place place,
        PlaceRevision revision,
        CancellationToken ct)
    {
        PlaceRevision? previous = null;

        if (place.PublishedRevisionId is { } previousId)
        {
            previous = await db.PlaceRevisions
                .SingleOrDefaultAsync(
                    x => x.Id == previousId &&
                         x.PlaceId == place.Id,
                    ct);

            if (previous is null ||
                previous.Id == revision.Id ||
                previous.Status != RevisionStatus.Published ||
                previous.RevisionNo >= revision.RevisionNo)
            {
                throw new CatalogEditException(
                    CatalogEditError.InvalidTransition);
            }

            previous.Status = RevisionStatus.Superseded;
            previous.Version++;
        }

        place.PublishedRevisionId = revision.Id;

        return previous;
    }

    private async Task RequireReadyAsync(
        PlaceRevision revision,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var ready = await PublicPlaceQuery
            .EligibleRevisions(db, now)
            .AnyAsync(row => row.Revision.Id == revision.Id, ct);

        if (!ready)
        {
            if (revision.MapUrl is null)
            {
                throw CatalogEditException.Invalid(
                    "mapUrl",
                    "Provide an HTTPS map URL before submitting or publishing.");
            }

            var hasFreshSource = await PublicSourceQuery.Create(db, now)
                .AnyAsync(source => source.RevisionId == revision.Id, ct);
            if (!hasFreshSource)
            {
                throw CatalogEditException.Invalid(
                    "sources",
                    "Verify an official source and enter its current check date.");
            }

            throw CatalogEditException.Invalid(
                "revision",
                "Revision is incomplete or its check date is outdated.");
        }
    }

    private async Task<Place> RequirePlaceAsync(
        Guid id,
        CancellationToken ct)
        => await db.Places
            .SingleOrDefaultAsync(x => x.Id == id, ct)
            ?? throw new CatalogEditException(
                CatalogEditError.NotFound);

    private async Task<AdminPlaceDto> DescribePlaceAsync(
        Place place,
        CancellationToken ct)
    {
        var latest = await db.PlaceRevisions
            .AsNoTracking()
            .Where(x => x.PlaceId == place.Id)
            .OrderByDescending(x => x.RevisionNo)
            .FirstAsync(ct);

        return AdminPlaceQuery.Describe(place, latest);
    }

    private void RecordAudit(
        PlaceRevision revision,
        RevisionStatus before,
        string action,
        Guid actorId,
        string? reason,
        DateTimeOffset now,
        string requestId)
    {
        db.AuditLog.Add(new AuditLogEntry
        {
            Id = Guid.NewGuid(),
            ActorId = actorId,
            Action = action,
            EntityType = "place",
            EntityId = revision.PlaceId,
            RevisionId = revision.Id,
            BeforeState = StateName(before),
            AfterState = StateName(revision.Status),
            Reason = reason,
            Timestamp = now,
            RequestId = requestId
        });
    }

    private void RecordPlaceAudit(
        Place place,
        PlaceStatus before,
        string action,
        Guid actorId,
        Guid? revisionId,
        string reason,
        DateTimeOffset now,
        string requestId)
    {
        db.AuditLog.Add(new AuditLogEntry
        {
            Id = Guid.NewGuid(),
            ActorId = actorId,
            Action = action,
            EntityType = "place",
            EntityId = place.Id,
            RevisionId = revisionId,
            BeforeState = before.ToString().ToUpperInvariant(),
            AfterState = place.Status.ToString().ToUpperInvariant(),
            Reason = reason,
            Timestamp = now,
            RequestId = requestId
        });
    }

    private static string StateName(RevisionStatus status)
        => JsonNamingPolicy.SnakeCaseUpper
            .ConvertName(status.ToString());
}
