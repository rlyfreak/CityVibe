using System.Text.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Editing;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Queries;

internal static class ModerationQueueQuery
{
    public static async Task<PagedResponse<ModerationQueueItemDto>>
        ListAsync(
            AppDbContext db,
            ModerationQueueParameters parameters,
            CancellationToken ct)
    {
        if (parameters.EntityType is not
            (null or "place" or "collection"))
        {
            throw CatalogEditException.Invalid("entity_type");
        }

        var status = ParseStatus(parameters.Status);

        var places = db.PlaceRevisions.AsNoTracking().Select(revision => new
        {
            EntityType = "place",
            EntityId = revision.PlaceId,
            RevisionId = revision.Id,
            revision.RevisionNo,
            Title = revision.Name ?? string.Empty,
            revision.Status,
            revision.AuthorId
        });
        var collections = db.CollectionRevisions.AsNoTracking().Select(revision => new
        {
            EntityType = "collection",
            EntityId = revision.CollectionId,
            RevisionId = revision.Id,
            revision.RevisionNo,
            revision.Title,
            revision.Status,
            revision.AuthorId
        });
        var revisions = parameters.EntityType switch
        {
            "place" => places,
            "collection" => collections,
            _ => places.Concat(collections)
        };
        var submissions = db.AuditLog.AsNoTracking().Where(x => x.Action == "submit");

        var query =
            from revision in revisions
            join submission in submissions
                on new
                {
                    revision.EntityType,
                    EntityId = (Guid?)revision.EntityId,
                    RevisionId = (Guid?)revision.RevisionId
                }
                equals new
                {
                    submission.EntityType,
                    submission.EntityId,
                    submission.RevisionId
                }
            where
                revision.Status == RevisionStatus.PendingReview ||
                revision.Status == RevisionStatus.UnderReview ||
                revision.Status == RevisionStatus.Approved
            select new
            {
                revision.EntityType,
                revision.EntityId,
                revision.RevisionId,
                revision.RevisionNo,
                revision.Title,
                revision.Status,
                revision.AuthorId,
                SubmittedAt = submission.Timestamp
            };

        if (status is { } filter)
        {
            query = query.Where(x => x.Status == filter);
        }

        var total = await query.CountAsync(ct);

        var rows = await query
            .OrderBy(x => x.SubmittedAt)
            .ThenBy(x => x.EntityType)
            .ThenBy(x => x.RevisionId)
            .Skip((parameters.Page - 1) * parameters.PageSize)
            .Take(parameters.PageSize)
            .ToArrayAsync(ct);

        var items = rows.Select(x => new ModerationQueueItemDto(
            x.EntityType,
            x.EntityId,
            x.RevisionId,
            x.RevisionNo,
            x.Title,
            StateName(x.Status),
            x.AuthorId,
            x.SubmittedAt)).ToArray();

        return new PagedResponse<ModerationQueueItemDto>(
            items,
            parameters.Page,
            parameters.PageSize,
            total);
    }

    private static RevisionStatus? ParseStatus(string? value)
        => value switch
        {
            null => null,
            "DRAFT" => RevisionStatus.Draft,
            "PENDING_REVIEW" => RevisionStatus.PendingReview,
            "UNDER_REVIEW" => RevisionStatus.UnderReview,
            "APPROVED" => RevisionStatus.Approved,
            "NEEDS_INFO" => RevisionStatus.NeedsInfo,
            "REJECTED" => RevisionStatus.Rejected,
            "PUBLISHED" => RevisionStatus.Published,
            "SUPERSEDED" => RevisionStatus.Superseded,
            _ => throw CatalogEditException.Invalid("status")
        };

    private static string StateName(RevisionStatus status)
        => JsonNamingPolicy.SnakeCaseUpper
            .ConvertName(status.ToString());
}
