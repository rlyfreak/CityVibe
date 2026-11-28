using System.Text.Json;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Editing;

internal sealed record RevisionContent(PlaceRevision Revision, Guid[] Tags, ContentSource[] Sources)
{
    public static Task<RevisionContent?> FindAsync(AppDbContext db, Guid id, CancellationToken cancellationToken)
        => db.PlaceRevisions.AsNoTracking()
            .Where(x => x.Id == id)
            .Select(x => new RevisionContent(x,
                db.PlaceRevisionTags.Where(tag => tag.RevisionId == x.Id).OrderBy(tag => tag.TagId)
                    .Select(tag => tag.TagId).ToArray(),
                db.ContentSources.Where(source => source.RevisionId == x.Id).OrderBy(source => source.Id).ToArray()))
            .AsSingleQuery()
            .SingleOrDefaultAsync(cancellationToken);

    public static RevisionContent Apply(PlaceRevision revision, PlaceDraftInput draft, PriceType priceType)
    {
        revision.Name = draft.Name;
        revision.Description = draft.Description;
        revision.CategoryId = draft.CategoryId;
        revision.Address = draft.Address;
        revision.PriceType = priceType;
        revision.PriceMinKopecks = draft.PriceMinKopecks;
        revision.PriceMaxKopecks = draft.PriceMaxKopecks;
        revision.DurationMinMinutes = draft.DurationMinMinutes;
        revision.DurationMaxMinutes = draft.DurationMaxMinutes;
        revision.OpeningHours = draft.OpeningHours;
        revision.WebsiteUrl = DraftValidation.EscapeHttpsUrlText(draft.WebsiteUrl);
        revision.MapUrl = DraftValidation.EscapeHttpsUrlText(draft.MapUrl);
        revision.AgeLabel = draft.AgeLabel;
        revision.CheckedAt = draft.CheckedAt;
        revision.ReviewDueAt = DraftValidation.ReviewDeadline(draft.CheckedAt);

        var sources = draft.Sources.Select(source => new ContentSource
        {
            Id = Guid.NewGuid(),
            RevisionId = revision.Id,
            SourceUrl = DraftValidation.EscapeHttpsUrlText(source.SourceUrl),
            SourceType = source.SourceType,
            CheckedAt = source.CheckedAt,
            EvidenceNote = source.EvidenceNote
        }).OrderBy(source => source.Id).ToArray();

        return new RevisionContent(revision, draft.TagIds.Order().ToArray(), sources);
    }

    public RevisionContent CopyTo(PlaceRevision target)
    {
        var draft = new PlaceDraftInput
        {
            Name = Revision.Name,
            Description = Revision.Description,
            CategoryId = Revision.CategoryId,
            Address = Revision.Address,
            PriceMinKopecks = Revision.PriceMinKopecks,
            PriceMaxKopecks = Revision.PriceMaxKopecks,
            DurationMinMinutes = Revision.DurationMinMinutes,
            DurationMaxMinutes = Revision.DurationMaxMinutes,
            OpeningHours = Revision.OpeningHours,
            WebsiteUrl = Revision.WebsiteUrl,
            MapUrl = Revision.MapUrl,
            AgeLabel = Revision.AgeLabel,
            CheckedAt = Revision.CheckedAt,
            TagIds = Tags,
            Sources = Sources.Select(source => new ContentSourceInput
            {
                SourceUrl = source.SourceUrl,
                SourceType = source.SourceType,
                CheckedAt = source.CheckedAt,
                EvidenceNote = source.EvidenceNote
            }).ToArray()
        };

        return Apply(target, draft, Revision.PriceType);
    }

    public void AddLinks(AppDbContext db)
    {
        db.PlaceRevisionTags.AddRange(Tags.Select(id => new PlaceRevisionTag
        {
            RevisionId = Revision.Id,
            TagId = id
        }));
        db.ContentSources.AddRange(Sources);
    }

    public PlaceRevisionDto Describe() => new(
        Revision.Id, Revision.PlaceId, Revision.RevisionNo, JsonNamingPolicy.SnakeCaseUpper.ConvertName(Revision.Status.ToString()),
        Revision.AuthorId, Revision.Name ?? string.Empty, Revision.Description, Revision.CategoryId, Revision.Address,
        Revision.PriceType.ToString().ToUpperInvariant(), Revision.PriceMinKopecks, Revision.PriceMaxKopecks,
        Revision.DurationMinMinutes, Revision.DurationMaxMinutes, Revision.OpeningHours, Revision.WebsiteUrl,
        Revision.MapUrl, Revision.AgeLabel, Revision.CheckedAt, Revision.ReviewDueAt, Tags,
        Sources.Select(source => new ContentSourceDto(
            source.Id, source.SourceUrl, source.SourceType, source.CheckedAt, source.EvidenceNote)).ToArray(), []);

    public string ETag => CatalogVersion.ETag(Revision.Id, Revision.Version);
}
