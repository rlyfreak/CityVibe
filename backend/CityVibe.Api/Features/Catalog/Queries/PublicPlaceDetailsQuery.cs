using System.Text.RegularExpressions;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using static CityVibe.Api.Features.Catalog.Queries.PublicPlaceQuery;

namespace CityVibe.Api.Features.Catalog.Queries;

internal static class PublicPlaceDetailsQuery
{
    public static Task<PlaceDetailsDto?> FindAsync(
        AppDbContext db,
        DateTimeOffset now,
        string slug,
        CancellationToken cancellationToken)
    {
        var sources = PublicSourceQuery.Create(db, now);

        return Create(db, now)
            .Where(x => x.Place.Slug == slug)
            .Select(x => new PlaceDetailsDto(
                x.Place.Id,
                x.Place.Slug,
                Require(x.Revision.Name, nameof(x.Revision.Name)),
                x.Category.Slug,
                Require(x.Revision.Address, nameof(x.Revision.Address)),
                x.Revision.PriceType.ToString().ToUpperInvariant(),
                x.Revision.PriceMinKopecks,
                x.Revision.PriceMaxKopecks,
                x.Revision.DurationMinMinutes,
                x.Revision.DurationMaxMinutes,
                Require(x.Revision.CheckedAt, nameof(x.Revision.CheckedAt)),
                Array.Empty<MediaDto>(),
                Require(x.Revision.Description, nameof(x.Revision.Description)),
                x.Revision.OpeningHours,
                (from link in db.PlaceRevisionTags
                 join tag in db.Tags on link.TagId equals tag.Id
                 where link.RevisionId == x.Revision.Id && tag.IsActive
                 orderby tag.Name, tag.Id
                 select TagDto.From(tag.Id, tag.Slug, tag.Name, tag.Kind)).ToArray(),
                x.Revision.AgeLabel,
                Require(sources
                    .Where(source => source.RevisionId == x.Revision.Id)
                    .OrderByDescending(source => source.CheckedAt)
                    .ThenBy(source => source.Id)
                    .Select(source => source.SourceUrl)
                    .FirstOrDefault(), nameof(PlaceDetailsDto.OfficialSourceUrl)),
                x.Revision.WebsiteUrl != null &&
                    Regex.IsMatch(x.Revision.WebsiteUrl, PublicHttpsUrl.Pattern)
                        ? x.Revision.WebsiteUrl
                        : null,
                Require(x.Revision.MapUrl, nameof(x.Revision.MapUrl))))
            .SingleOrDefaultAsync(cancellationToken);
    }
}
