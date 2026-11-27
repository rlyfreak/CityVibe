using System.Text.Json.Serialization;

namespace CityVibe.Api.Features.Catalog.Contracts;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class ModerationRequest
{
    public string? Reason { get; init; }
}
