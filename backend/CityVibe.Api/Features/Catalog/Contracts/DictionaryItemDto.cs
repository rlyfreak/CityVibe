namespace CityVibe.Api.Features.Catalog.Contracts;

// System.Text.Json reads these generated properties when writing the response.
// ReSharper disable NotAccessedPositionalProperty.Global
public sealed record DictionaryItemDto(
    Guid Id,
    string Slug,
    string Name);
// ReSharper restore NotAccessedPositionalProperty.Global
