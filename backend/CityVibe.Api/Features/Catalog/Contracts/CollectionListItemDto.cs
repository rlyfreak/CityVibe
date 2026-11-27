namespace CityVibe.Api.Features.Catalog.Contracts;

public sealed record CollectionListItemDto(Guid Id, string Slug, string Title, string Description, int PlaceCount);

public sealed record CollectionDetailsDto(
    Guid Id, string Slug, string Title, string Description, int PlaceCount, IReadOnlyList<PlaceListItemDto> Places);
