using System.Linq.Expressions;
using CityVibe.Api.Features.Catalog.Contracts;

namespace CityVibe.Api.Features.Catalog.Queries;

internal static class PublicPlaceSummary
{
    internal static Expression<Func<PublicPlaceRow, PlaceListItemDto>> Project { get; } =
        row => new PlaceListItemDto(
            row.Place.Id, row.Place.Slug, PublicPlaceQuery.Require(row.Revision.Name, nameof(row.Revision.Name)),
            row.Category.Slug, PublicPlaceQuery.Require(row.Revision.Address, nameof(row.Revision.Address)),
            row.Revision.PriceType.ToString().ToUpperInvariant(), row.Revision.PriceMinKopecks,
            row.Revision.PriceMaxKopecks, row.Revision.DurationMinMinutes, row.Revision.DurationMaxMinutes,
            PublicPlaceQuery.Require(row.Revision.CheckedAt, nameof(row.Revision.CheckedAt)), Array.Empty<MediaDto>());

    internal static Func<PublicPlaceRow, PlaceListItemDto> Describe { get; } = Project.Compile();
}
