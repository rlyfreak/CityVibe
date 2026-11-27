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

        var items = await PlaceSorting
            .Apply(query, parameters.Sort)
            .Skip((parameters.Page - 1) * parameters.PageSize)
            .Take(parameters.PageSize)
            .Select(PublicPlaceSummary.Project)
            .ToArrayAsync(cancellationToken);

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
