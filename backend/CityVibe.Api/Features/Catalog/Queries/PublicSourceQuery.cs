
using System.Text.RegularExpressions;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Queries;

internal static class PublicSourceQuery
{
    public static IQueryable<ContentSource> Create(
        AppDbContext db,
        DateTimeOffset now)
    {
        var cutoff = now.AddDays(-CatalogFreshness.Days);

        return db.ContentSources
            .AsNoTracking()
            .Where(source =>
                source.SourceType == "official" &&
                Regex.IsMatch(source.SourceUrl, PublicHttpsUrl.Pattern) &&
                source.CheckedAt >= cutoff &&
                source.CheckedAt <= now);
    }
}
