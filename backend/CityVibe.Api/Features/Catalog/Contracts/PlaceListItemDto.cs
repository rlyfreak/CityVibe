namespace CityVibe.Api.Features.Catalog.Contracts;

// System.Text.Json reads these generated properties when writing the response.
// ReSharper disable NotAccessedPositionalProperty.Global
public sealed record PlaceListItemDto(
    Guid Id,
    string Slug,
    string Name,
    string Category,
    string Address,
    string PriceType,
    long? PriceMinKopecks,
    long? PriceMaxKopecks,
    int? DurationMinMinutes,
    int? DurationMaxMinutes,
    DateTimeOffset CheckedAt,
    MediaDto[] Media);
// ReSharper restore NotAccessedPositionalProperty.Global
