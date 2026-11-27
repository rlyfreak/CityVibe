namespace CityVibe.Api.Features.Catalog.Contracts;

public sealed record AdminCollectionDto(
    Guid Id,
    string Slug,
    string Status,
    Guid? PublishedRevisionId,
    Guid LatestRevisionId,
    string LatestRevisionStatus,
    string Etag);
