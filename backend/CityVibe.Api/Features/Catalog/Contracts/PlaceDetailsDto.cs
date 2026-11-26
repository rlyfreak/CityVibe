
namespace CityVibe.Api.Features.Catalog.Contracts;

// System.Text.Json reads these generated properties when writing the response.
// ReSharper disable NotAccessedPositionalProperty.Global
public sealed record PlaceDetailsDto(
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
    MediaDto[] Media,
    string Description,
    string? OpeningHours,
    TagDto[] Tags,
    string? AgeLabel,
    string OfficialSourceUrl,
    string? WebsiteUrl,
    string MapUrl);
// ReSharper restore NotAccessedPositionalProperty.Global
