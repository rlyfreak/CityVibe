namespace CityVibe.Api.Features.Catalog.Contracts;

// System.Text.Json reads these generated properties when writing the response.
// ReSharper disable NotAccessedPositionalProperty.Global
public sealed record MediaDto(
    Guid Id,
    string Url,
    string AltText);
// ReSharper restore NotAccessedPositionalProperty.Global
