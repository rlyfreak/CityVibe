namespace CityVibe.Api.Features.Catalog.Entities;

public sealed class Tag
{
    public Guid Id { get; set; }

    public required string Slug { get; set; }

    public required string Name { get; set; }

    public required TagKind Kind { get; set; }

    public bool IsActive { get; set; } = true;
}
