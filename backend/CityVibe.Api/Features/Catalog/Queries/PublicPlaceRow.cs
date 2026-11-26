
using CityVibe.Api.Features.Catalog.Entities;

namespace CityVibe.Api.Features.Catalog.Queries;

internal sealed class PublicPlaceRow
{
    public required Place Place { get; init; }

    public required PlaceRevision Revision { get; init; }

    public required Category Category { get; init; }
}
