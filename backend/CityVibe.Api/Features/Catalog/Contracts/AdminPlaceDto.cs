namespace CityVibe.Api.Features.Catalog.Contracts;

public sealed record AdminPlaceDto(
    Guid Id,
    Guid CityId,
    string Slug,
    string Status,
    Guid? PublishedRevisionId,
    Guid LatestRevisionId,
    string LatestRevisionStatus,
    DateTimeOffset CreatedAt,
    string Etag);
