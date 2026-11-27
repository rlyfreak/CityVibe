namespace CityVibe.Api.Features.Catalog.Editing;

internal enum CatalogEditError
{
    InvalidInput,
    NotFound,
    AccessDenied,
    SlugConflict,
    InvalidTransition,
    VersionConflict,
    PreconditionRequired
}

internal sealed class CatalogEditException(
    CatalogEditError error, string? field = null, string message = "Invalid value") : Exception(message)
{
    public CatalogEditError Error { get; } = error;
    public string? Field { get; } = field;

    public static CatalogEditException Invalid(string field, string message = "Invalid value")
        => new(CatalogEditError.InvalidInput, field, message);
}
