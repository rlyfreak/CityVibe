using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Moderation;
using CityVibe.Api.Features.Identity;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CityVibe.Api.Features.Catalog.Controllers;

[ApiController]
[Authorize(Roles = StaffRoles.AnyStaff)]
[AdminCatalogProblems]
[Route("api/v1/admin")]
public sealed class AdminModerationController(
    AdminModeration moderation) : ControllerBase
{
    [HttpGet("moderation/queue")]
    [Authorize(Roles = StaffRoles.Moderator)]
    public Task<PagedResponse<ModerationQueueItemDto>> Queue(
        [FromQuery] ModerationQueueParameters parameters,
        CancellationToken ct)
        => moderation.QueueAsync(parameters, ct);

    [HttpGet("audit")]
    [Authorize(Roles = StaffRoles.Moderator + "," + StaffRoles.Admin)]
    public Task<PagedResponse<AuditLogDto>> Audit(
        [FromQuery] AuditLogParameters parameters,
        CancellationToken ct)
        => moderation.AuditAsync(parameters, ct);
}
