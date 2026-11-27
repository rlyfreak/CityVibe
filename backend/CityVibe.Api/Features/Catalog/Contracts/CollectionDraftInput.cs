using System.Text.Json.Serialization;
using CityVibe.Api.Features.Catalog.Editing;

namespace CityVibe.Api.Features.Catalog.Contracts;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class CreateCollectionRequest
{
    public required string Slug { get; init; }
    public required CollectionDraftInput Revision { get; init; }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public class CollectionDraftInput
{
    public required string Title { get; init; }
    public string? Description { get; init; }
    [JsonConverter(typeof(CatalogTimestampConverter))]
    public DateTimeOffset? ReviewDueAt { get; init; }
    public CollectionItemDto?[] Items { get; init; } = [];
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class UpdateCollectionRevisionRequest : CollectionDraftInput;
