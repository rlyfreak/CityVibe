
namespace CityVibe.Api.Features.Catalog.Queries;

internal static class PlaceSorting
{
    public static IOrderedQueryable<PublicPlaceRow> Apply(
        IQueryable<PublicPlaceRow> query,
        string sort)
    {
        return sort switch
        {
            "price_asc" => query
                .OrderBy(x => x.Revision.PriceMaxKopecks == null)
                .ThenBy(x => x.Revision.PriceMaxKopecks)
                .ThenBy(x => x.Revision.Name)
                .ThenBy(x => x.Place.Id),

            "name_asc" => query
                .OrderBy(x => x.Revision.Name)
                .ThenBy(x => x.Place.Id),

            _ => throw new ArgumentOutOfRangeException(
                nameof(sort))
        };
    }
}
