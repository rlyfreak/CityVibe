namespace CityVibe.Api.Features.Catalog.Contracts;

// System.Text.Json reads these generated properties when writing the response.
// ReSharper disable NotAccessedPositionalProperty.Global
public sealed record ConfigDto(
    DictionaryItemDto City,
    FeatureFlagsDto Features);
// ReSharper restore NotAccessedPositionalProperty.Global
