using System.Text.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Editing;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Queries;

internal static class AdminCollectionQuery
{
    public static async Task<PagedResponse<AdminCollectionDto>> ListAsync(
        AppDbContext db, AdminCatalogQueryParameters parameters, CancellationToken ct)
    {
        var status = parameters.Status switch
        {
            null => (CollectionStatus?)null,
            "ACTIVE" => CollectionStatus.Active,
            "SUSPENDED" => CollectionStatus.Suspended,
            "ARCHIVED" => CollectionStatus.Archived,
            _ => throw CatalogEditException.Invalid("status")
        };

        if (!DraftValidation.IsText(parameters.Q, 100))
        {
            throw CatalogEditException.Invalid("q");
        }

        var query =
            from collection in db.Collections.AsNoTracking()
            from latest in db.CollectionRevisions.Where(x => x.CollectionId == collection.Id)
                .OrderByDescending(x => x.RevisionNo).Take(1)
            select new { Collection = collection, Latest = latest };

        if (status is { } filter)
        {
            query = query.Where(x => x.Collection.Status == filter);
        }

        if (parameters.Q?.Trim() is { Length: > 0 } search)
        {
            var pattern = $"%{PlaceFilters.EscapeLike(search)}%";
            query = query.Where(x => EF.Functions.ILike(x.Collection.Slug, pattern, "\\") ||
                EF.Functions.ILike(x.Latest.Title, pattern, "\\"));
        }

        var total = await query.CountAsync(ct);
        var rows = await query.OrderByDescending(x => x.Collection.CreatedAt).ThenBy(x => x.Collection.Id)
            .Skip((parameters.Page - 1) * parameters.PageSize).Take(parameters.PageSize).ToArrayAsync(ct);
        return new PagedResponse<AdminCollectionDto>(
            rows.Select(x => Describe(x.Collection, x.Latest)).ToArray(), parameters.Page, parameters.PageSize, total);
    }

    public static AdminCollectionDto Describe(Collection collection, CollectionRevision latest) => new(
        collection.Id, collection.Slug, collection.Status.ToString().ToUpperInvariant(),
        collection.PublishedRevisionId, latest.Id, StateName(latest.Status),
        CatalogVersion.ETag(collection.Id, collection.RowVersion));

    internal static string StateName(RevisionStatus status)
        => JsonNamingPolicy.SnakeCaseUpper.ConvertName(status.ToString());
}
