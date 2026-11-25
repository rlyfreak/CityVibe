namespace CityVibe.Api.Features.Catalog.Entities;

public sealed class City
{
    public Guid Id { get; set; }

    public required string Slug { get; set; }

    public required string Name { get; set; }

    public bool IsActive { get; set; } = true;
}
