using System.Text.Json.Serialization;

namespace CityVibe.Api.Features.Catalog.Contracts;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class SuspendRequest
{
    public required string Reason { get; init; }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class RestoreRequest
{
    [JsonRequired]
    public Guid RevisionId { get; init; }

    public required string Reason { get; init; }
}
