using CityVibe.Api.Common.Errors;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Queries;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc;

namespace CityVibe.Api.Features.Catalog.Controllers;

[ApiController]
[Route("api/v1/collections")]
[ResponseCache(NoStore = true)]
public sealed class CollectionsController(AppDbContext db, TimeProvider clock) : ControllerBase
{
    [HttpGet]
    public Task<CollectionListItemDto[]> List(CancellationToken ct)
        => PublicCollectionQuery.ListAsync(db, clock.GetUtcNow(), ct);

    [HttpGet("{slug}")]
    public async Task<ActionResult<CollectionDetailsDto>> Get(string slug, CancellationToken ct)
    {
        var result = await PublicCollectionQuery.FindAsync(db, clock.GetUtcNow(), slug, ct);
        if (result is null)
        {
            return ApiProblems.Create(HttpContext, StatusCodes.Status404NotFound, "NOT_FOUND", "Resource not found");
        }

        return result;
    }
}
