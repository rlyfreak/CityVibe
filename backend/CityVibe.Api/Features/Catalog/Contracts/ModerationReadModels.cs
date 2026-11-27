namespace CityVibe.Api.Features.Catalog.Contracts;

public sealed record ModerationQueueItemDto(
    string EntityType,
    Guid EntityId,
    Guid RevisionId,
    int RevisionNo,
    string Title,
    string Status,
    Guid AuthorId,
    DateTimeOffset SubmittedAt);

public sealed record AuditLogDto(
    Guid Id,
    Guid? ActorId,
    string Action,
    string EntityType,
    Guid? EntityId,
    Guid? RevisionId,
    string? BeforeState,
    string? AfterState,
    string? Reason,
    DateTimeOffset Timestamp,
    string RequestId);
