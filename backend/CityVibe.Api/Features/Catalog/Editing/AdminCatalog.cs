using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Features.Catalog.Queries;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace CityVibe.Api.Features.Catalog.Editing;

public sealed class AdminCatalog(AppDbContext db, TimeProvider clock)
{
    internal Task<PagedResponse<AdminPlaceDto>> ListAsync(AdminCatalogQueryParameters parameters, CancellationToken ct)
        => AdminPlaceQuery.ListAsync(db, parameters, ct);

    internal async Task<AdminPlaceDto> CreatePlaceAsync(CreatePlaceRequest request, Guid authorId, CancellationToken ct)
    {
        DraftValidation.ValidateSlug(request.Slug);
        if (!await db.Cities.AnyAsync(x => x.Id == request.CityId, ct))
        {
            throw CatalogEditException.Invalid("cityId", "City does not exist.");
        }

        var priceType = await DraftValidation.ValidateAsync(db, request.Revision, ct);
        var place = new Place
        {
            Id = Guid.NewGuid(),
            CityId = request.CityId,
            Slug = request.Slug,
            CreatedAt = clock.GetUtcNow()
        };
        var revision = NewDraft(place.Id, authorId, 1);
        var content = RevisionContent.Apply(revision, request.Revision, priceType);

        db.Places.Add(place);
        db.PlaceRevisions.Add(revision);
        content.AddLinks(db);
        await SaveAsync(ct);

        return AdminPlaceQuery.Describe(place, revision);
    }

    internal async Task<RevisionContent> GetRevisionAsync(Guid id, CancellationToken ct)
        => await RevisionContent.FindAsync(db, id, ct)
            ?? throw new CatalogEditException(CatalogEditError.NotFound);

    internal async Task<RevisionContent> CreateRevisionAsync(
        Guid id, CreateRevisionRequest request, Guid authorId, string? expected, CancellationToken ct)
    {
        var place = await db.Places.SingleOrDefaultAsync(x => x.Id == id, ct)
            ?? throw new CatalogEditException(CatalogEditError.NotFound);
        CatalogVersion.RequireMatch(expected, place.Id, place.RowVersion);

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await AcquireWriterAsync(place, ct);

        // The versioned parent row protects the base content and the next revision number.
        var source = await RevisionContent.FindAsync(db, request.BaseRevisionId, ct);
        if (source is null || source.Revision.PlaceId != id)
        {
            throw CatalogEditException.Invalid("baseRevisionId", "Base revision must belong to this place.");
        }

        var lastNumber = await db.PlaceRevisions.Where(x => x.PlaceId == id).MaxAsync(x => x.RevisionNo, ct);
        var draft = NewDraft(id, authorId, lastNumber + 1);
        var content = source.CopyTo(draft);
        db.PlaceRevisions.Add(draft);
        content.AddLinks(db);
        await SaveAsync(ct);
        await transaction.CommitAsync(ct);
        return content;
    }

    internal async Task<RevisionContent> UpdateRevisionAsync(
        Guid id, UpdatePlaceRevisionRequest request, Guid authorId, string? expected, CancellationToken ct)
    {
        var revision = await db.PlaceRevisions.SingleOrDefaultAsync(x => x.Id == id, ct)
            ?? throw new CatalogEditException(CatalogEditError.NotFound);

        if (revision.AuthorId != authorId)
        {
            throw new CatalogEditException(CatalogEditError.AccessDenied);
        }

        CatalogVersion.RequireMatch(expected, revision.Id, revision.Version);
        if (revision.Status != RevisionStatus.Draft)
        {
            throw new CatalogEditException(CatalogEditError.InvalidTransition);
        }

        var priceType = await DraftValidation.ValidateAsync(db, request, ct);
        var place = await db.Places.SingleAsync(x => x.Id == revision.PlaceId, ct);

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await AcquireWriterAsync(place, ct);
        var content = RevisionContent.Apply(revision, request, priceType);
        revision.Version++;
        await SaveAsync(ct);

        await db.PlaceRevisionTags.Where(x => x.RevisionId == id).ExecuteDeleteAsync(ct);
        await db.ContentSources.Where(x => x.RevisionId == id).ExecuteDeleteAsync(ct);
        content.AddLinks(db);
        await SaveAsync(ct);
        await transaction.CommitAsync(ct);
        return content;
    }

    private static PlaceRevision NewDraft(Guid placeId, Guid authorId, int number) => new()
    {
        Id = Guid.NewGuid(),
        PlaceId = placeId,
        AuthorId = authorId,
        RevisionNo = number
    };

    private async Task AcquireWriterAsync(Place place, CancellationToken ct)
    {
        place.RowVersion++;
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
        { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_places_city_id_slug" })
        {
            throw new CatalogEditException(CatalogEditError.SlugConflict);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException
        { SqlState: PostgresErrorCodes.ForeignKeyViolation } failure &&
            ReferenceField(failure.ConstraintName) is { } field)
        {
            // The reference can disappear between validation and the write.
            throw CatalogEditException.Invalid(field);
        }
    }

    private static string? ReferenceField(string? constraint) => constraint switch
    {
        "FK_places_cities_city_id" => "cityId",
        "FK_place_revisions_categories_category_id" => "categoryId",
        "FK_place_revision_tags_tags_tag_id" => "tagIds",
        _ => null
    };
}
