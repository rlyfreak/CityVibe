namespace CityVibe.Api.Features.Catalog.Contracts;

// System.Text.Json reads these generated properties when writing the response.
// ReSharper disable NotAccessedPositionalProperty.Global
public sealed record PagedResponse<T>(
    IReadOnlyList<T> Items,
    int Page,
    int PageSize,
    int Total);
// ReSharper restore NotAccessedPositionalProperty.Global
