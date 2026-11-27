namespace CityVibe.Api.Features.Catalog.Entities;

public sealed class Collection
{
    public Guid Id { get; set; }

    public required string Slug { get; set; }

    public CollectionStatus Status { get; set; }
        = CollectionStatus.Active;

    public Guid? PublishedRevisionId { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    public long RowVersion { get; set; } = 1;
}
