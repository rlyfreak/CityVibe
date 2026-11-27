using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Features.Catalog.Queries;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace CityVibe.Api.Features.Catalog.Editing;

public sealed partial class AdminCollections(AppDbContext db, TimeProvider clock)
{
    internal Task<PagedResponse<AdminCollectionDto>> ListAsync(
        AdminCatalogQueryParameters parameters, CancellationToken ct)
        => AdminCollectionQuery.ListAsync(db, parameters, ct);

    internal async Task<AdminCollectionDto> CreateAsync(
        CreateCollectionRequest request, Guid actorId, CancellationToken ct)
    {
        DraftValidation.ValidateSlug(request.Slug);
        var items = await ValidateDraftAsync(request.Revision, ct);
        var collection = new Collection
        {
            Id = Guid.NewGuid(),
            Slug = request.Slug,
            CreatedAt = clock.GetUtcNow()
        };
        var revision = NewDraft(collection.Id, actorId, 1);
        ApplyDraft(revision, request.Revision);

        db.Collections.Add(collection);
        db.CollectionRevisions.Add(revision);
        AddItems(revision.Id, items);
        await SaveAsync(ct);
        return AdminCollectionQuery.Describe(collection, revision);
    }

    internal async Task<(CollectionRevisionDto Dto, string ETag)> CreateRevisionAsync(
        Guid id, CreateRevisionRequest request, Guid actorId, string? expected, CancellationToken ct)
    {
        var collection = await RequireCollectionAsync(id, ct);
        CatalogVersion.RequireMatch(expected, id, collection.RowVersion);

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await AcquireWriterAsync(collection, ct);
        var source = await db.CollectionRevisions.AsNoTracking().SingleOrDefaultAsync(
            x => x.Id == request.BaseRevisionId && x.CollectionId == id, ct)
            ?? throw CatalogEditException.Invalid("baseRevisionId", "Base revision must belong to this collection.");

        var items = await GetItemsAsync(source.Id, ct);
        var latest = await LatestAsync(id, ct);
        var draft = NewDraft(id, actorId, latest.RevisionNo + 1);
        draft.Title = source.Title;
        draft.Description = source.Description;
        draft.ReviewDueAt = source.ReviewDueAt;

        db.CollectionRevisions.Add(draft);
        AddItems(draft.Id, items);
        await SaveAsync(ct);
        await transaction.CommitAsync(ct);
        return Describe(draft, items);
    }

    internal async Task<(CollectionRevisionDto Dto, string ETag)> GetAsync(Guid id, CancellationToken ct)
    {
        var snapshot = await db.CollectionRevisions.AsNoTracking()
            .Where(x => x.Id == id)
            .Select(revision => new
            {
                Revision = revision,
                Items = db.CollectionRevisionItems.Where(x => x.RevisionId == revision.Id)
                    .OrderBy(x => x.Position).Select(x => new CollectionItemDto(x.PlaceId, x.Position)).ToArray()
            })
            .SingleOrDefaultAsync(ct)
            ?? throw new CatalogEditException(CatalogEditError.NotFound);

        return Describe(snapshot.Revision, snapshot.Items);
    }

    internal async Task<(CollectionRevisionDto Dto, string ETag)> UpdateAsync(
        Guid id, UpdateCollectionRevisionRequest request, Guid actorId, string? expected, CancellationToken ct)
    {
        var revision = await RequireRevisionAsync(id, ct);
        if (revision.AuthorId != actorId)
        {
            throw new CatalogEditException(CatalogEditError.AccessDenied);
        }

        CatalogVersion.RequireMatch(expected, id, revision.Version);
        if (revision.Status != RevisionStatus.Draft)
        {
            throw new CatalogEditException(CatalogEditError.InvalidTransition);
        }

        var items = await ValidateDraftAsync(request, ct);
        var collection = await RequireCollectionAsync(revision.CollectionId, ct);
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await AcquireWriterAsync(collection, ct);

        ApplyDraft(revision, request);
        revision.Version++;
        await SaveAsync(ct);

        // Delete the old items before inserting replacements, including position swaps.
        await db.CollectionRevisionItems.Where(x => x.RevisionId == id).ExecuteDeleteAsync(ct);
        AddItems(id, items);
        await SaveAsync(ct);
        await transaction.CommitAsync(ct);
        return Describe(revision, items);
    }

    private async Task<CollectionItemDto[]> ValidateDraftAsync(CollectionDraftInput draft, CancellationToken ct)
    {
        if (draft.Title.Length == 0 || !DraftValidation.IsText(draft.Title, 150))
        {
            throw CatalogEditException.Invalid("title");
        }

        if (!DraftValidation.IsText(draft.Description, 2000))
        {
            throw CatalogEditException.Invalid("description");
        }

        var ids = new HashSet<Guid>();
        var positions = new HashSet<int>();
        var items = new List<CollectionItemDto>(draft.Items.Length);
        foreach (var item in draft.Items)
        {
            if (item is null || item.Position < 0 || !ids.Add(item.PlaceId) || !positions.Add(item.Position))
            {
                throw CatalogEditException.Invalid("items", "Places and non-negative positions must be unique.");
            }

            items.Add(item);
        }

        if (ids.Count > 0 && await db.Places.CountAsync(x => ids.Contains(x.Id), ct) != ids.Count)
        {
            throw CatalogEditException.Invalid("items", "One or more places do not exist.");
        }

        return items.OrderBy(x => x.Position).ToArray();
    }

    private static CollectionRevision NewDraft(Guid collectionId, Guid actorId, int number) => new()
    {
        Id = Guid.NewGuid(),
        CollectionId = collectionId,
        AuthorId = actorId,
        RevisionNo = number,
        Title = string.Empty
    };

    private static void ApplyDraft(CollectionRevision revision, CollectionDraftInput draft)
    {
        revision.Title = draft.Title;
        revision.Description = draft.Description;
        revision.ReviewDueAt = draft.ReviewDueAt;
    }

    private void AddItems(Guid revisionId, IEnumerable<CollectionItemDto> items)
        => db.CollectionRevisionItems.AddRange(items.Select(x => new CollectionRevisionItem
        {
            RevisionId = revisionId,
            PlaceId = x.PlaceId,
            Position = x.Position
        }));

    private Task<CollectionItemDto[]> GetItemsAsync(Guid id, CancellationToken ct)
        => db.CollectionRevisionItems.Where(x => x.RevisionId == id)
            .OrderBy(x => x.Position).Select(x => new CollectionItemDto(x.PlaceId, x.Position)).ToArrayAsync(ct);

    private async Task<Collection> RequireCollectionAsync(Guid id, CancellationToken ct)
        => await db.Collections.SingleOrDefaultAsync(x => x.Id == id, ct)
            ?? throw new CatalogEditException(CatalogEditError.NotFound);

    private async Task<CollectionRevision> RequireRevisionAsync(Guid id, CancellationToken ct)
        => await db.CollectionRevisions.SingleOrDefaultAsync(x => x.Id == id, ct)
            ?? throw new CatalogEditException(CatalogEditError.NotFound);

    private Task<CollectionRevision> LatestAsync(Guid id, CancellationToken ct)
        => db.CollectionRevisions.AsNoTracking().Where(x => x.CollectionId == id)
            .OrderByDescending(x => x.RevisionNo).FirstAsync(ct);

    private static (CollectionRevisionDto Dto, string ETag) Describe(
        CollectionRevision revision, IReadOnlyList<CollectionItemDto> items)
        => (new CollectionRevisionDto(revision.Id, revision.CollectionId, revision.RevisionNo,
            AdminCollectionQuery.StateName(revision.Status), revision.AuthorId,
            revision.Title, revision.Description, revision.ReviewDueAt, items),
            CatalogVersion.ETag(revision.Id, revision.Version));

    private async Task AcquireWriterAsync(Collection collection, CancellationToken ct)
    {
        // Every collection writer takes this row first, before writing revisions or reading their items.
        collection.RowVersion++;
        await SaveAsync(ct);
    }

    private async Task SaveAsync(CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new CatalogEditException(CatalogEditError.VersionConflict);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_collections_slug"
        })
        {
            throw new CatalogEditException(CatalogEditError.SlugConflict);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.ForeignKeyViolation, ConstraintName: "FK_collection_revision_items_places_place_id"
        })
        {
            throw CatalogEditException.Invalid("items", "One or more places do not exist.");
        }
    }
}
