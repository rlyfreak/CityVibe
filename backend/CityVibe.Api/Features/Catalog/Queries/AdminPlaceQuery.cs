using System.Text.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Editing;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Queries;

internal static class AdminPlaceQuery
{
    public static async Task<PagedResponse<AdminPlaceDto>> ListAsync(
        AppDbContext db, AdminCatalogQueryParameters parameters, CancellationToken ct)
    {
        var status = parameters.Status switch
        {
            null => (PlaceStatus?)null,
            "ACTIVE" => PlaceStatus.Active,
            "SUSPENDED" => PlaceStatus.Suspended,
            "ARCHIVED" => PlaceStatus.Archived,
            _ => throw CatalogEditException.Invalid("status")
        };

        if (!DraftValidation.IsText(parameters.Q, 100))
        {
            throw CatalogEditException.Invalid("q");
        }

        var query =
            from place in db.Places.AsNoTracking()
            from latest in db.PlaceRevisions.Where(x => x.PlaceId == place.Id)
                .OrderByDescending(x => x.RevisionNo).Take(1)
            select new { Place = place, Latest = latest };

        if (status is { } filter)
        {
            query = query.Where(x => x.Place.Status == filter);
        }

        if (parameters.Q?.Trim() is { Length: > 0 } search)
        {
            var pattern = $"%{PlaceFilters.EscapeLike(search)}%";
            query = query.Where(x =>
                EF.Functions.ILike(x.Place.Slug, pattern, "\\") ||
                (x.Latest.Name != null && EF.Functions.ILike(x.Latest.Name, pattern, "\\")));
        }

        var total = await query.CountAsync(ct);
        var rows = await query.OrderByDescending(x => x.Place.CreatedAt).ThenBy(x => x.Place.Id)
            .Skip((parameters.Page - 1) * parameters.PageSize).Take(parameters.PageSize).ToArrayAsync(ct);
        return new PagedResponse<AdminPlaceDto>(
            rows.Select(x => Describe(x.Place, x.Latest)).ToArray(), parameters.Page, parameters.PageSize, total);
    }

    public static AdminPlaceDto Describe(Place place, PlaceRevision latest) => new(
        place.Id, place.CityId, place.Slug, place.Status.ToString().ToUpperInvariant(),
        place.PublishedRevisionId, latest.Id, JsonNamingPolicy.SnakeCaseUpper.ConvertName(latest.Status.ToString()),
        place.CreatedAt, CatalogVersion.ETag(place.Id, place.RowVersion));
}
