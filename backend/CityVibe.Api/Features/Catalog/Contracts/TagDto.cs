using CityVibe.Api.Features.Catalog.Entities;

namespace CityVibe.Api.Features.Catalog.Contracts;

// System.Text.Json reads these generated properties when writing the response.
// ReSharper disable NotAccessedPositionalProperty.Global
public sealed record TagDto(
    Guid Id,
    string Slug,
    string Name,
    string Kind)
// ReSharper restore NotAccessedPositionalProperty.Global
{
    internal static TagDto From(Guid id, string slug, string name, TagKind kind)
    {
        return new TagDto(id, slug, name, kind switch
        {
            TagKind.Interest => "interest",
            TagKind.Company => "company",
            _ => throw new InvalidOperationException("Unsupported tag kind.")
        });
    }
}
