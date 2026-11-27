using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc;

namespace CityVibe.Api.Features.Catalog.Contracts;

public sealed class AdminCatalogQueryParameters
{
    public string? Q { get; init; }

    [DisplayFormat(ConvertEmptyStringToNull = false)]
    public string? Status { get; init; }

    [Range(1, 1000)]
    public int Page { get; init; } = 1;

    [FromQuery(Name = "page_size")]
    [Range(1, 50)]
    public int PageSize { get; init; } = 20;
}
