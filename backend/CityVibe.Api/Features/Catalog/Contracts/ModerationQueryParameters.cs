using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc;

namespace CityVibe.Api.Features.Catalog.Contracts;

public sealed class ModerationQueueParameters
{
    [FromQuery(Name = "entity_type")]
    [DisplayFormat(ConvertEmptyStringToNull = false)]
    public string? EntityType { get; init; }

    [DisplayFormat(ConvertEmptyStringToNull = false)]
    public string? Status { get; init; }

    [Range(1, 1000)]
    public int Page { get; init; } = 1;

    [FromQuery(Name = "page_size")]
    [Range(1, 50)]
    public int PageSize { get; init; } = 20;
}

public sealed class AuditLogParameters
{
    [FromQuery(Name = "entity_type")]
    public string? EntityType { get; init; }

    [FromQuery(Name = "entity_id")]
    public Guid? EntityId { get; init; }

    [FromQuery(Name = "actor_id")]
    public Guid? ActorId { get; init; }

    public string? Action { get; init; }

    [Range(1, 1000)]
    public int Page { get; init; } = 1;

    [FromQuery(Name = "page_size")]
    [Range(1, 50)]
    public int PageSize { get; init; } = 20;
}
