namespace CityVibe.Api.Features.Catalog.Contracts;

public sealed record PlaceRevisionDto(
    Guid Id,
    Guid PlaceId,
    int RevisionNo,
    string Status,
    Guid AuthorId,
    string Name,
    string? Description,
    Guid? CategoryId,
    string? Address,
    string PriceType,
    long? PriceMinKopecks,
    long? PriceMaxKopecks,
    int? DurationMinMinutes,
    int? DurationMaxMinutes,
    string? OpeningHours,
    string? WebsiteUrl,
    string? MapUrl,
    string? AgeLabel,
    DateTimeOffset? CheckedAt,
    DateTimeOffset? ReviewDueAt,
    IReadOnlyList<Guid> TagIds,
    IReadOnlyList<ContentSourceDto> Sources,
    IReadOnlyList<RevisionMediaDto> Media);

public sealed record ContentSourceDto(
    Guid Id,
    string SourceUrl,
    string SourceType,
    DateTimeOffset CheckedAt,
    string? EvidenceNote);
