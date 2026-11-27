using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Queries;

internal static class PublicCollectionQuery
{
    internal static Task<CollectionListItemDto[]> ListAsync(AppDbContext db, DateTimeOffset now, CancellationToken ct)
    {
        var places = PublicPlaceQuery.Create(db, now);
        return Create(db, now)
            .Select(x => new
            {
                Row = x,
                Count = db.CollectionRevisionItems.Count(item => item.RevisionId == x.RevisionId &&
                    places.Any(place => place.Place.Id == item.PlaceId))
            })
            .Where(x => x.Count > 0)
            .OrderBy(x => x.Row.Slug)
            .Select(x => new CollectionListItemDto(x.Row.Id, x.Row.Slug, x.Row.Title, x.Row.Description, x.Count))
            .ToArrayAsync(ct);
    }

    internal static async Task<CollectionDetailsDto?> FindAsync(
        AppDbContext db, DateTimeOffset now, string slug, CancellationToken ct)
    {
        var rows = await (
            from collection in Create(db, now)
            where collection.Slug == slug
            join item in db.CollectionRevisionItems on collection.RevisionId equals item.RevisionId
            join place in PublicPlaceQuery.Create(db, now) on item.PlaceId equals place.Place.Id
            orderby item.Position
            select new { Collection = collection, Place = place })
            .ToArrayAsync(ct);

        if (rows.Length == 0)
        {
            return null;
        }

        var header = rows[0].Collection;
        var places = rows.Select(row => PublicPlaceSummary.Describe(row.Place)).ToArray();
        return new CollectionDetailsDto(header.Id, header.Slug, header.Title, header.Description, places.Length, places);
    }

    private static IQueryable<CollectionRow> Create(AppDbContext db, DateTimeOffset now)
        => from collection in db.Collections.AsNoTracking()
           join revision in db.CollectionRevisions.AsNoTracking()
               on new { collection.Id, collection.PublishedRevisionId }
               equals new { Id = revision.CollectionId, PublishedRevisionId = (Guid?)revision.Id }
           where collection.Status == CollectionStatus.Active && revision.Status == RevisionStatus.Published &&
               revision.ReviewDueAt > now && !string.IsNullOrWhiteSpace(revision.Title) &&
               !string.IsNullOrWhiteSpace(revision.Description)
           select new CollectionRow
           {
               Id = collection.Id,
               Slug = collection.Slug,
               RevisionId = revision.Id,
               Title = revision.Title,
               Description = revision.Description ?? string.Empty
           };

    private sealed class CollectionRow
    {
        public Guid Id { get; init; }
        public required string Slug { get; init; }
        public Guid RevisionId { get; init; }
        public required string Title { get; init; }
        public required string Description { get; init; }
    }
}
