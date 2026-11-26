
using CityVibe.Api.Common.Errors;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Controllers;

[ApiController]
[Route("api/v1")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class CatalogController(AppDbContext db) : ControllerBase
{
    [HttpGet("config")]
    public async Task<ActionResult<ConfigDto>> GetConfig(
        CancellationToken cancellationToken)
    {
        var city = await db.Cities
            .AsNoTracking()
            .Where(x => x.IsActive && x.Slug == "belgorod")
            .Select(x => new DictionaryItemDto(
                x.Id,
                x.Slug,
                x.Name))
            .SingleOrDefaultAsync(cancellationToken);

        if (city is null)
        {
            return ApiProblems.Create(
                HttpContext,
                StatusCodes.Status503ServiceUnavailable,
                "SERVICE_UNAVAILABLE",
                "Service unavailable");
        }

        return Ok(new ConfigDto(
            city,
            new FeatureFlagsDto(Events: false)));
    }

    [HttpGet("categories")]
    public async Task<ActionResult<DictionaryItemDto[]>> GetCategories(
        CancellationToken cancellationToken)
    {
        var categories = await db.Categories
            .AsNoTracking()
            .Where(x => x.IsActive)
            .OrderBy(x => x.Name)
            .ThenBy(x => x.Id)
            .Select(x => new DictionaryItemDto(
                x.Id,
                x.Slug,
                x.Name))
            .ToArrayAsync(cancellationToken);

        return Ok(categories);
    }

    [HttpGet("tags")]
    public async Task<ActionResult<TagDto[]>> GetTags(
        CancellationToken cancellationToken)
    {
        var tags = await db.Tags
            .AsNoTracking()
            .Where(x => x.IsActive)
            .OrderBy(x => x.Name)
            .ThenBy(x => x.Id)
            .Select(x => TagDto.From(x.Id, x.Slug, x.Name, x.Kind))
            .ToArrayAsync(cancellationToken);

        return Ok(tags);
    }
}
