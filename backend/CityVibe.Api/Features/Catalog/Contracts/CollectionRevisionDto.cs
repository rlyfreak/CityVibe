using System.Text.Json.Serialization;
using CityVibe.Api.Features.Catalog.Editing;

namespace CityVibe.Api.Features.Catalog.Contracts;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CollectionItemDto(
    [property: JsonRequired] Guid PlaceId,
    [property: JsonRequired] int Position);

public sealed record CollectionRevisionDto(
    Guid Id,
    Guid CollectionId,
    int RevisionNo,
    string Status,
    Guid AuthorId,
    string Title,
    string? Description,
    [property: JsonConverter(typeof(CatalogTimestampConverter))] DateTimeOffset? ReviewDueAt,
    IReadOnlyList<CollectionItemDto> Items);
