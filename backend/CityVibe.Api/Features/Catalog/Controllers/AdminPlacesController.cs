using System.Security.Claims;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Editing;
using CityVibe.Api.Features.Identity;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CityVibe.Api.Features.Catalog.Controllers;

[ApiController]
[Authorize(Roles = StaffRoles.AnyStaff)]
[AdminCatalogProblems]
[Route("api/v1/admin")]
public sealed class AdminPlacesController(AdminCatalog catalog) : ControllerBase
{
    [HttpGet("places")]
    public Task<PagedResponse<AdminPlaceDto>> List(
        [FromQuery] AdminPlaceQueryParameters parameters, CancellationToken ct)
        => catalog.ListAsync(parameters, ct);

    [HttpPost("places")]
    [Authorize(Roles = StaffRoles.Editor)]
    public async Task<ActionResult<AdminPlaceDto>> CreatePlace(CreatePlaceRequest request, CancellationToken ct)
    {
        var place = await catalog.CreatePlaceAsync(request, AuthorId, ct);
        return Created(RevisionLocation(place.LatestRevisionId), place);
    }

    [HttpPost("places/{id}/revisions")]
    [Authorize(Roles = StaffRoles.Editor)]
    public async Task<ActionResult<PlaceRevisionDto>> CreateRevision(Guid id, CreateRevisionRequest request, CancellationToken ct)
    {
        var revision = await catalog.CreateRevisionAsync(id, request, AuthorId, IfMatch, ct);
        Response.Headers.ETag = revision.ETag;
        return Created(RevisionLocation(revision.Revision.Id), revision.Describe());
    }

    [HttpGet("place-revisions/{id}")]
    public async Task<ActionResult<PlaceRevisionDto>> GetRevision(Guid id, CancellationToken ct)
    {
        var revision = await catalog.GetRevisionAsync(id, ct);
        Response.Headers.ETag = revision.ETag;
        return revision.Describe();
    }

    [HttpPut("place-revisions/{id}")]
    [Authorize(Roles = StaffRoles.Editor)]
    public async Task<ActionResult<PlaceRevisionDto>> UpdateRevision(Guid id, UpdatePlaceRevisionRequest request, CancellationToken ct)
    {
        var revision = await catalog.UpdateRevisionAsync(id, request, AuthorId, IfMatch, ct);
        Response.Headers.ETag = revision.ETag;
        return revision.Describe();
    }

    private Guid AuthorId => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
        ? id
        : throw new CatalogEditException(CatalogEditError.AccessDenied);

    private string? IfMatch => Request.Headers.TryGetValue("If-Match", out var value) ? value.ToString() : null;
    private string RevisionLocation(Guid id) => Url.Action(nameof(GetRevision), new { id })
        ?? throw new InvalidOperationException("The revision endpoint could not be resolved.");
}
