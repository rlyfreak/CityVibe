using System.Security.Claims;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Editing;
using CityVibe.Api.Features.Catalog.Moderation;
using CityVibe.Api.Features.Identity;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CityVibe.Api.Features.Catalog.Controllers;

[ApiController]
[Authorize(Roles = StaffRoles.AnyStaff)]
[AdminCatalogProblems]
[Route("api/v1/admin")]
public sealed class AdminCollectionsController(AdminCollections collections) : ControllerBase
{
    [HttpGet("collections")]
    public Task<PagedResponse<AdminCollectionDto>> List(
        [FromQuery] AdminCatalogQueryParameters parameters, CancellationToken ct)
        => collections.ListAsync(parameters, ct);

    [HttpPost("collections")]
    [Authorize(Roles = StaffRoles.Editor)]
    public async Task<ActionResult<AdminCollectionDto>> Create(CreateCollectionRequest request, CancellationToken ct)
    {
        var result = await collections.CreateAsync(request, ActorId, ct);
        return CreatedAtAction(nameof(GetRevision), new { id = result.LatestRevisionId }, result);
    }

    [HttpPost("collections/{id}/revisions")]
    [Authorize(Roles = StaffRoles.Editor)]
    public async Task<ActionResult<CollectionRevisionDto>> CreateRevision(
        Guid id, CreateRevisionRequest request, CancellationToken ct)
    {
        var result = await collections.CreateRevisionAsync(id, request, ActorId, IfMatch, ct);
        Response.Headers.ETag = result.ETag;
        return CreatedAtAction(nameof(GetRevision), new { id = result.Dto.Id }, result.Dto);
    }

    [HttpGet("collection-revisions/{id}")]
    public async Task<ActionResult<CollectionRevisionDto>> GetRevision(Guid id, CancellationToken ct)
    {
        var result = await collections.GetAsync(id, ct);
        Response.Headers.ETag = result.ETag;
        return result.Dto;
    }

    [HttpPut("collection-revisions/{id}")]
    [Authorize(Roles = StaffRoles.Editor)]
    public async Task<ActionResult<CollectionRevisionDto>> UpdateRevision(
        Guid id, UpdateCollectionRevisionRequest request, CancellationToken ct)
    {
        var result = await collections.UpdateAsync(id, request, ActorId, IfMatch, ct);
        Response.Headers.ETag = result.ETag;
        return result.Dto;
    }

    [HttpPost("collection-revisions/{id}/{operation}")]
    public async Task<ActionResult<CollectionRevisionDto>> Transition(
        Guid id, string operation, ModerationRequest request, CancellationToken ct)
    {
        var transition = ModerationTransition.Resolve(operation);
        if (!User.IsInRole(transition.RequiredRole))
        {
            throw new CatalogEditException(CatalogEditError.AccessDenied);
        }

        var result = await collections.TransitionAsync(
            id, transition, ActorId, request.Reason, IfMatch, HttpContext.TraceIdentifier, ct);
        Response.Headers.ETag = result.ETag;
        return result.Dto;
    }

    [HttpPost("collections/{id}/suspend")]
    [Authorize(Roles = StaffRoles.Moderator + "," + StaffRoles.Admin)]
    public async Task<ActionResult<AdminCollectionDto>> Suspend(Guid id, SuspendRequest request, CancellationToken ct)
    {
        var result = await collections.SuspendAsync(id, ActorId, request, IfMatch, HttpContext.TraceIdentifier, ct);
        Response.Headers.ETag = result.Etag;
        return result;
    }

    [HttpPost("collections/{id}/restore")]
    [Authorize(Roles = StaffRoles.Moderator)]
    public async Task<ActionResult<AdminCollectionDto>> Restore(Guid id, RestoreRequest request, CancellationToken ct)
    {
        var result = await collections.RestoreAsync(id, ActorId, request, IfMatch, HttpContext.TraceIdentifier, ct);
        Response.Headers.ETag = result.Etag;
        return result;
    }

    private Guid ActorId => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
        ? id
        : throw new CatalogEditException(CatalogEditError.AccessDenied);

    private string? IfMatch => Request.Headers.TryGetValue("If-Match", out var value) ? value.ToString() : null;
}
