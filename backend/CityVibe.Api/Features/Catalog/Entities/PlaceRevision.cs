namespace CityVibe.Api.Features.Catalog.Entities;

public sealed class PlaceRevision
{
    public Guid Id { get; set; }

    public Guid PlaceId { get; set; }

    public int RevisionNo { get; set; }

    public string? Name { get; set; }

    public string? Description { get; set; }

    public Guid? CategoryId { get; set; }

    public string? Address { get; set; }

    public PriceType PriceType { get; set; }
        = PriceType.Unknown;

    public long? PriceMinKopecks { get; set; }

    public long? PriceMaxKopecks { get; set; }

    public int? DurationMinMinutes { get; set; }

    public int? DurationMaxMinutes { get; set; }

    public string? OpeningHours { get; set; }

    public string? WebsiteUrl { get; set; }

    public string? MapUrl { get; set; }

    public string? AgeLabel { get; set; }

    public DateTimeOffset? CheckedAt { get; set; }

    public DateTimeOffset? ReviewDueAt { get; set; }

    public RevisionStatus Status { get; set; }
        = RevisionStatus.Draft;

    public Guid AuthorId { get; set; }

    public long Version { get; set; } = 1;
}
