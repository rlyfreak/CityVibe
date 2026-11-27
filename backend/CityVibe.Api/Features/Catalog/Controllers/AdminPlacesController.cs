using System.Security.Claims;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Moderation;
using CityVibe.Api.Features.Catalog.Editing;
using CityVibe.Api.Features.Identity;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CityVibe.Api.Features.Catalog.Controllers;

[ApiController]
[Authorize(Roles = StaffRoles.AnyStaff)]
[AdminCatalogProblems]
[Route("api/v1/admin")]
public sealed class AdminPlacesController(AdminCatalog catalog, AdminModeration moderation) : ControllerBase
{
    [HttpGet("places")]
    public Task<PagedResponse<AdminPlaceDto>> List(
        [FromQuery] AdminCatalogQueryParameters parameters, CancellationToken ct)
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

    [HttpPost("place-revisions/{id}/{operation}")]
    public async Task<ActionResult<PlaceRevisionDto>> TransitionRevision(
    Guid id,
    string operation,
    ModerationRequest request,
    CancellationToken ct)
    {
        var transition = ModerationTransition.Resolve(operation);

        if (!User.IsInRole(transition.RequiredRole))
        {
            throw new CatalogEditException(
                CatalogEditError.AccessDenied);
        }

        var revision = await moderation.TransitionAsync(
            id,
            transition,
            AuthorId,
            request.Reason,
            IfMatch,
            HttpContext.TraceIdentifier,
            ct);

        Response.Headers.ETag = revision.ETag;

        return revision.Describe();
    }

    [HttpPost("places/{id}/suspend")]
    [Authorize(Roles = StaffRoles.Moderator + "," + StaffRoles.Admin)]
    public async Task<ActionResult<AdminPlaceDto>> Suspend(
    Guid id,
    SuspendRequest request,
    CancellationToken ct)
    {
        var place = await moderation.SuspendAsync(
            id,
            AuthorId,
            request.Reason,
            IfMatch,
            HttpContext.TraceIdentifier,
            ct);

        Response.Headers.ETag = place.Etag;

        return place;
    }

    [HttpPost("places/{id}/restore")]
    [Authorize(Roles = StaffRoles.Moderator)]
    public async Task<ActionResult<AdminPlaceDto>> Restore(
        Guid id,
        RestoreRequest request,
        CancellationToken ct)
    {
        var place = await moderation.RestoreAsync(
            id,
            request,
            AuthorId,
            IfMatch,
            HttpContext.TraceIdentifier,
            ct);

        Response.Headers.ETag = place.Etag;

        return place;
    }

    private Guid AuthorId => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
        ? id
        : throw new CatalogEditException(CatalogEditError.AccessDenied);

    private string? IfMatch => Request.Headers.TryGetValue("If-Match", out var value) ? value.ToString() : null;
    private string RevisionLocation(Guid id) => Url.Action(nameof(GetRevision), new { id })
        ?? throw new InvalidOperationException("The revision endpoint could not be resolved.");
}
