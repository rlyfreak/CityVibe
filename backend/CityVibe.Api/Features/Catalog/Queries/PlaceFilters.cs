
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Queries;

internal static class PlaceFilters
{
    public static IQueryable<PublicPlaceRow> Apply(
        IQueryable<PublicPlaceRow> query,
        AppDbContext db,
        PlaceQueryParameters parameters)
    {
        var search = parameters.Q?.Trim();

        if (!string.IsNullOrEmpty(search))
        {
            var pattern = $"%{EscapeLike(search)}%";

            query = query.Where(x =>
                (x.Revision.Name != null &&
                    EF.Functions.ILike(
                        x.Revision.Name, pattern, "\\")) ||
                (x.Revision.Description != null &&
                    EF.Functions.ILike(
                        x.Revision.Description, pattern, "\\")));
        }

        if (parameters.Categories.Length > 0)
        {
            var categories = parameters.Categories;

            query = query.Where(x =>
                categories.Contains(x.Category.Slug));
        }

        if (parameters.Companies.Length > 0)
        {
            query = FilterByTags(
                query,
                db,
                parameters.Companies,
                TagKind.Company);
        }

        if (parameters.Interests.Length > 0)
        {
            query = FilterByTags(
                query,
                db,
                parameters.Interests,
                TagKind.Interest);
        }

        if (parameters.BudgetMax is { } budget)
        {
            var budgetKopecks = budget * 100L;

            query = query.Where(x =>
                x.Revision.PriceType != PriceType.From &&
                x.Revision.PriceType != PriceType.Unknown &&
                x.Revision.PriceMaxKopecks != null &&
                x.Revision.PriceMaxKopecks <= budgetKopecks);
        }

        if (parameters.DurationMax is { } duration)
        {
            query = query.Where(x =>
                x.Revision.DurationMaxMinutes != null &&
                x.Revision.DurationMaxMinutes <= duration);
        }

        return query;
    }

    private static IQueryable<PublicPlaceRow> FilterByTags(
        IQueryable<PublicPlaceRow> query,
        AppDbContext db,
        string[] slugs,
        TagKind kind)
    {
        return query.Where(row =>
            db.PlaceRevisionTags.Any(link =>
                link.RevisionId == row.Revision.Id &&
                db.Tags.Any(tag =>
                    tag.Id == link.TagId &&
                    tag.IsActive &&
                    tag.Kind == kind &&
                    slugs.Contains(tag.Slug))));
    }

    internal static string EscapeLike(string value)
    {
        return value
            .Replace("\\", "\\\\")
            .Replace("%", "\\%")
            .Replace("_", "\\_");
    }
}
