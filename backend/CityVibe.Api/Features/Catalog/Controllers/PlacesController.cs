using CityVibe.Api.Common.Errors;
using CityVibe.Api.Common.Http;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Queries;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Controllers;

[ApiController]
[Route("api/v1/places")]
[ResponseCache(
    NoStore = true,
    Location = ResponseCacheLocation.None)]
public sealed class PlacesController(
    AppDbContext db,
    TimeProvider timeProvider) : ControllerBase
{
    [HttpGet(Name = ApiRateLimiting.SearchEndpointName)]
    public async Task<ActionResult<PagedResponse<PlaceListItemDto>>>
        GetPlaces(
            [FromQuery] PlaceQueryParameters parameters,
            CancellationToken cancellationToken)
    {
        var now = timeProvider.GetUtcNow();

        var query = PublicPlaceQuery.Create(db, now);

        query = PlaceFilters.Apply(
            query,
            db,
            parameters);

        var total = await query.CountAsync(cancellationToken);

        var rows = await PlaceSorting
            .Apply(query, parameters.Sort)
            .Skip((parameters.Page - 1) * parameters.PageSize)
            .Take(parameters.PageSize)
            .Select(x => new
            {
                x.Place.Id,
                x.Place.Slug,
                x.Revision.Name,
                Category = x.Category.Slug,
                x.Revision.Address,
                x.Revision.PriceType,
                x.Revision.PriceMinKopecks,
                x.Revision.PriceMaxKopecks,
                x.Revision.DurationMinMinutes,
                x.Revision.DurationMaxMinutes,
                x.Revision.CheckedAt
            })
            .ToArrayAsync(cancellationToken);

        var items = rows.Select(x => new PlaceListItemDto(
            x.Id,
            x.Slug,
            PublicPlaceQuery.Require(x.Name, nameof(x.Name)),
            x.Category,
            PublicPlaceQuery.Require(x.Address, nameof(x.Address)),
            x.PriceType.ToString().ToUpperInvariant(),
            x.PriceMinKopecks,
            x.PriceMaxKopecks,
            x.DurationMinMinutes,
            x.DurationMaxMinutes,
            PublicPlaceQuery.Require(x.CheckedAt, nameof(x.CheckedAt)),
            Array.Empty<MediaDto>()))
            .ToArray();

        return Ok(new PagedResponse<PlaceListItemDto>(
            items,
            parameters.Page,
            parameters.PageSize,
            total));
    }

    [HttpGet("{slug}")]
    public async Task<ActionResult<PlaceDetailsDto>> GetPlaceBySlug(
        string slug,
        CancellationToken cancellationToken)
    {
        var place = await PublicPlaceDetailsQuery.FindAsync(
            db, timeProvider.GetUtcNow(), slug, cancellationToken);

        if (place is null)
        {
            return ApiProblems.Create(
                HttpContext,
                StatusCodes.Status404NotFound,
                "NOT_FOUND",
                "Resource not found");
        }

        return Ok(place);
    }
}
