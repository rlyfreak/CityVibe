namespace CityVibe.Api.Features.Catalog.Entities;

public sealed class CollectionRevision
{
    public Guid Id { get; set; }

    public Guid CollectionId { get; set; }

    public int RevisionNo { get; set; }

    public required string Title { get; set; }

    public string? Description { get; set; }

    public DateTimeOffset? ReviewDueAt { get; set; }

    public RevisionStatus Status { get; set; }
        = RevisionStatus.Draft;

    public Guid AuthorId { get; set; }

    public long Version { get; set; } = 1;
}
