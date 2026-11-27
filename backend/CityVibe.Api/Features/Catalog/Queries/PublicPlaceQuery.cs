using System.Text.RegularExpressions;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Queries;

internal static class PublicPlaceQuery
{
    public static IQueryable<PublicPlaceRow> Create(
        AppDbContext db,
        DateTimeOffset now)
    {
        return EligibleRevisions(db, now)
            .Where(row =>
                row.Place.Status == PlaceStatus.Active &&
                row.Place.PublishedRevisionId == row.Revision.Id &&
                row.Revision.Status == RevisionStatus.Published);
    }

    internal static IQueryable<PublicPlaceRow> EligibleRevisions(
        AppDbContext db,
        DateTimeOffset now)
    {
        var cutoff = now.AddDays(-CatalogFreshness.Days);
        var sources = PublicSourceQuery.Create(db, now);

        return
            from place in db.Places.AsNoTracking()
            join revision in db.PlaceRevisions.AsNoTracking()
                on place.Id equals revision.PlaceId
            join city in db.Cities
                on place.CityId equals city.Id
            join category in db.Categories
                on revision.CategoryId equals category.Id
            where
                city.IsActive &&
                city.Slug == "belgorod" &&
                category.IsActive &&
                !string.IsNullOrWhiteSpace(revision.Name) &&
                !string.IsNullOrWhiteSpace(revision.Description) &&
                !string.IsNullOrWhiteSpace(revision.Address) &&
                revision.MapUrl != null &&
                Regex.IsMatch(revision.MapUrl, PublicHttpsUrl.Pattern) &&
                revision.CheckedAt != null &&
                revision.CheckedAt <= now &&
                revision.CheckedAt >= cutoff &&
                revision.ReviewDueAt != null &&
                revision.ReviewDueAt > now &&
                sources.Any(source =>
                    source.RevisionId == revision.Id)
            select new PublicPlaceRow
            {
                Place = place,
                Revision = revision,
                Category = category
            };
    }

    public static string Require(string? value, string field)
        => value ?? throw MissingField(field);

    public static DateTimeOffset Require(
        DateTimeOffset? value, string field)
        => value ?? throw MissingField(field);

    private static InvalidOperationException MissingField(string field)
    {
        return new InvalidOperationException(
            $"Published place is missing required field: {field}.");
    }
}
