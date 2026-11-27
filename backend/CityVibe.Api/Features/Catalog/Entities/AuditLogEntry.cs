namespace CityVibe.Api.Features.Catalog.Entities;

public sealed class AuditLogEntry
{
    public Guid Id { get; init; }

    public Guid? ActorId { get; init; }

    public required string Action { get; init; }

    public required string EntityType { get; init; }

    public Guid? EntityId { get; init; }

    public Guid? RevisionId { get; init; }

    public string? BeforeState { get; init; }

    public string? AfterState { get; init; }

    public string? Reason { get; init; }

    public DateTimeOffset Timestamp { get; init; }

    public required string RequestId { get; init; }
}
