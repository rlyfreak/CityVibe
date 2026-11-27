using System.Text.Json.Serialization;
using CityVibe.Api.Features.Catalog.Editing;

namespace CityVibe.Api.Features.Catalog.Contracts;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class CreatePlaceRequest
{
    [JsonRequired]
    public Guid CityId { get; init; }
    public required string Slug { get; init; }
    public required PlaceDraftInput Revision { get; init; }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class CreateRevisionRequest
{
    [JsonRequired]
    public Guid BaseRevisionId { get; init; }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public class PlaceDraftInput
{
    public required string? Name { get; init; }
    public string? Description { get; init; }
    public Guid? CategoryId { get; init; }
    public string? Address { get; init; }
    public string PriceType { get; init; } = "UNKNOWN";
    public long? PriceMinKopecks { get; init; }
    public long? PriceMaxKopecks { get; init; }
    public int? DurationMinMinutes { get; init; }
    public int? DurationMaxMinutes { get; init; }
    public string? OpeningHours { get; init; }
    public string? WebsiteUrl { get; init; }
    public string? MapUrl { get; init; }
    public string? AgeLabel { get; init; }
    [JsonConverter(typeof(CatalogTimestampConverter))]
    public DateTimeOffset? CheckedAt { get; init; }
    public Guid[] TagIds { get; init; } = [];
    public ContentSourceInput[] Sources { get; init; } = [];
    public RevisionMediaDto[] Media { get; init; } = [];
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class UpdatePlaceRevisionRequest : PlaceDraftInput;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class ContentSourceInput
{
    public required string SourceUrl { get; init; }
    public required string SourceType { get; init; }
    [JsonRequired]
    [JsonConverter(typeof(CatalogTimestampConverter))]
    public DateTimeOffset CheckedAt { get; init; }
    public string? EvidenceNote { get; init; }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RevisionMediaDto(
    [property: JsonRequired] Guid MediaId,
    [property: JsonRequired] int SortOrder,
    [property: JsonRequired] string AltText);
