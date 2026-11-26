namespace CityVibe.Api.Features.Catalog.Entities;

public sealed class Place
{
    public Guid Id { get; set; }

    public Guid CityId { get; set; }

    public required string Slug { get; set; }

    public Guid? PublishedRevisionId { get; set; }

    public PlaceStatus Status { get; set; }
        = PlaceStatus.Active;

    public DateTimeOffset CreatedAt { get; set; }

    public long RowVersion { get; set; } = 1;
}
