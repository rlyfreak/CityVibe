
using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc;

namespace CityVibe.Api.Features.Catalog.Contracts;

public sealed class PlaceQueryParameters : IValidatableObject
{
    [FromQuery(Name = "q")]
    [DisplayFormat(ConvertEmptyStringToNull = false)]
    // ReSharper disable once UnusedAutoPropertyAccessor.Global — assigned by ASP.NET Core model binding.
    public string? Q { get; set; }

    [FromQuery(Name = "category")]
    public string[] Categories { get; set; } = [];

    [FromQuery(Name = "company")]
    public string[] Companies { get; set; } = [];

    [FromQuery(Name = "interest")]
    public string[] Interests { get; set; } = [];

    [FromQuery(Name = "budget_max")]
    [Range(0, 1_000_000)]
    // ReSharper disable once UnusedAutoPropertyAccessor.Global — assigned by ASP.NET Core model binding.
    public int? BudgetMax { get; set; }

    [FromQuery(Name = "duration_max")]
    [Range(1, 1440)]
    // ReSharper disable once UnusedAutoPropertyAccessor.Global — assigned by ASP.NET Core model binding.
    public int? DurationMax { get; set; }

    [FromQuery(Name = "sort")]
    [Required]
    [RegularExpression("^(name_asc|price_asc)$")]
    public string Sort { get; set; } = "name_asc";

    [FromQuery(Name = "page")]
    [Range(1, 1000)]
    public int Page { get; set; } = 1;

    [FromQuery(Name = "page_size")]
    [Range(1, 50)]
    public int PageSize { get; set; } = 20;

    public IEnumerable<ValidationResult> Validate(
        ValidationContext validationContext)
    {
        if (Q is { } search)
        {
            if (search.EnumerateRunes().Take(101).Count() > 100)
            {
                yield return new ValidationResult("Search query is too long.", ["q"]);
            }
            else if (search.Contains('\0'))
            {
                yield return new ValidationResult("Invalid search query.", ["q"]);
            }
        }

        if (Categories.Any(IsInvalidSlug))
        {
            yield return new ValidationResult(
                "Invalid category.",
                ["category"]);
        }

        if (Companies.Any(IsInvalidSlug))
        {
            yield return new ValidationResult(
                "Invalid company.",
                ["company"]);
        }

        if (Interests.Any(IsInvalidSlug))
        {
            yield return new ValidationResult(
                "Invalid interest.",
                ["interest"]);
        }
    }

    private static bool IsInvalidSlug(string? slug)
        => string.IsNullOrWhiteSpace(slug) || slug.Contains('\0');
}
