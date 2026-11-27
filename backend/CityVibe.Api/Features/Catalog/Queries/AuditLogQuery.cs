using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Editing;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Queries;

internal static class AuditLogQuery
{
    public static async Task<PagedResponse<AuditLogDto>> ListAsync(
        AppDbContext db,
        AuditLogParameters parameters,
        CancellationToken ct)
    {
        if (!DraftValidation.IsText(parameters.EntityType, 50))
        {
            throw CatalogEditException.Invalid("entity_type");
        }

        if (!DraftValidation.IsText(parameters.Action, 100))
        {
            throw CatalogEditException.Invalid("action");
        }

        var query = db.AuditLog.AsNoTracking();

        if (parameters.EntityType is { } entityType)
        {
            query = query.Where(x => x.EntityType == entityType);
        }

        if (parameters.EntityId is { } entityId)
        {
            query = query.Where(x => x.EntityId == entityId);
        }

        if (parameters.ActorId is { } actorId)
        {
            query = query.Where(x => x.ActorId == actorId);
        }

        if (parameters.Action is { } action)
        {
            query = query.Where(x => x.Action == action);
        }

        var total = await query.CountAsync(ct);

        var items = await query
            .OrderByDescending(x => x.Timestamp)
            .ThenByDescending(x => x.Id)
            .Skip((parameters.Page - 1) * parameters.PageSize)
            .Take(parameters.PageSize)
            .Select(x => new AuditLogDto(
                x.Id,
                x.ActorId,
                x.Action,
                x.EntityType,
                x.EntityId,
                x.RevisionId,
                x.BeforeState,
                x.AfterState,
                x.Reason,
                x.Timestamp,
                x.RequestId))
            .ToArrayAsync(ct);

        return new PagedResponse<AuditLogDto>(
            items,
            parameters.Page,
            parameters.PageSize,
            total);
    }
}
