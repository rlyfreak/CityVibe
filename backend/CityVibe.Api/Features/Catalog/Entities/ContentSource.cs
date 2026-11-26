namespace CityVibe.Api.Features.Catalog.Entities;

public sealed class ContentSource
{
    public Guid Id { get; set; }

    public Guid RevisionId { get; set; }

    public required string SourceUrl { get; set; }

    public required string SourceType { get; set; }

    public DateTimeOffset CheckedAt { get; set; }

    public string? EvidenceNote { get; set; }
}
