namespace CityVibe.Api.Features.Catalog.Entities;

public sealed class CollectionRevisionItem
{
    public Guid RevisionId { get; set; }

    public Guid PlaceId { get; set; }

    public int Position { get; set; }
}
