using System.Text.Json;
using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CityVibe.Api.Features.Catalog.Configurations;

internal sealed class PlaceRevisionConfiguration
    : IEntityTypeConfiguration<PlaceRevision>
{
    public void Configure(EntityTypeBuilder<PlaceRevision> builder)
    {
        ConfigureTable(builder);

        builder.HasKey(x => x.Id);

        builder.HasAlternateKey(x => new { x.PlaceId, x.Id });

        builder.Property(x => x.Id).HasColumnName("id");
        builder.Property(x => x.PlaceId).HasColumnName("place_id");
        builder.Property(x => x.RevisionNo).HasColumnName("revision_no");

        builder.Property(x => x.Name)
            .HasColumnName("name").HasMaxLength(150);

        builder.Property(x => x.Description)
            .HasColumnName("description").HasMaxLength(2000);

        builder.Property(x => x.CategoryId)
            .HasColumnName("category_id");

        builder.Property(x => x.Address)
            .HasColumnName("address").HasMaxLength(300);

        builder.Property(x => x.PriceType)
            .HasColumnName("price_type")
            .HasMaxLength(16)
            .HasConversion(
                value => value.ToString().ToUpperInvariant(),
                value => Enum.Parse<PriceType>(value, true));

        builder.Property(x => x.PriceMinKopecks)
            .HasColumnName("price_min_kopecks");

        builder.Property(x => x.PriceMaxKopecks)
            .HasColumnName("price_max_kopecks");

        builder.Property(x => x.DurationMinMinutes)
            .HasColumnName("duration_min_minutes");

        builder.Property(x => x.DurationMaxMinutes)
            .HasColumnName("duration_max_minutes");

        builder.Property(x => x.OpeningHours)
            .HasColumnName("opening_hours");

        builder.Property(x => x.WebsiteUrl).HasColumnName("website_url");
        builder.Property(x => x.MapUrl).HasColumnName("map_url");
        builder.Property(x => x.AgeLabel).HasColumnName("age_label");

        builder.Property(x => x.CheckedAt)
            .HasColumnName("checked_at")
            .HasColumnType("timestamp with time zone");

        builder.Property(x => x.ReviewDueAt)
            .HasColumnName("review_due_at")
            .HasColumnType("timestamp with time zone");

        builder.Property(x => x.Status)
            .HasColumnName("status")
            .HasMaxLength(20)
            .HasConversion(
                value => JsonNamingPolicy.SnakeCaseUpper
                    .ConvertName(value.ToString()),
                value => Enum.Parse<RevisionStatus>(
                    value.Replace("_", ""), true));

        builder.Property(x => x.AuthorId).HasColumnName("author_id");

        builder.Property(x => x.Version)
            .HasColumnName("version")
            .IsConcurrencyToken();

        builder.HasIndex(x => new { x.PlaceId, x.RevisionNo })
            .IsUnique();

        builder.HasIndex(x => new { x.Status, x.ReviewDueAt });
        builder.HasIndex(x => x.PriceMaxKopecks);

        builder.HasOne<Place>().WithMany()
            .HasForeignKey(x => x.PlaceId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasOne<Category>().WithMany()
            .HasForeignKey(x => x.CategoryId)
            .OnDelete(DeleteBehavior.Restrict);
    }

    private static void ConfigureTable(
        EntityTypeBuilder<PlaceRevision> builder)
    {
        builder.ToTable("place_revisions", table =>
        {
            table.HasCheckConstraint(
                "ck_place_revisions_revision_no",
                "revision_no > 0");

            table.HasCheckConstraint(
                "ck_place_revisions_version",
                "version > 0");

            table.HasCheckConstraint(
                "ck_place_revisions_status",
                """
                status IN (
                    'DRAFT', 'PENDING_REVIEW', 'UNDER_REVIEW',
                    'APPROVED', 'NEEDS_INFO', 'REJECTED',
                    'PUBLISHED', 'SUPERSEDED'
                )
                """);

            ConfigurePriceConstraints(table);

            table.HasCheckConstraint(
                "ck_place_revisions_duration",
                """
                (
                    duration_min_minutes IS NULL
                    AND duration_max_minutes IS NULL
                ) OR (
                    duration_min_minutes IS NOT NULL
                    AND duration_max_minutes IS NOT NULL
                    AND duration_min_minutes > 0
                    AND duration_min_minutes <= duration_max_minutes
                )
                """);

            table.HasCheckConstraint(
                "ck_place_revisions_urls",
                """
                (website_url IS NULL OR website_url LIKE 'https://%')
                AND
                (map_url IS NULL OR map_url LIKE 'https://%')
                """);
        });
    }

    private static void ConfigurePriceConstraints(TableBuilder<PlaceRevision> table)
    {
        table.HasCheckConstraint(
            "ck_place_revisions_price",
            """
            (
                price_type = 'UNKNOWN'
                AND price_min_kopecks IS NULL
                AND price_max_kopecks IS NULL
            ) OR (
                price_type = 'FREE'
                AND price_min_kopecks IS NOT NULL
                AND price_max_kopecks IS NOT NULL
                AND price_min_kopecks = 0
                AND price_max_kopecks = 0
            ) OR (
                price_type = 'FIXED'
                AND price_min_kopecks IS NOT NULL
                AND price_max_kopecks IS NOT NULL
                AND price_min_kopecks >= 0
                AND price_min_kopecks = price_max_kopecks
            ) OR (
                price_type = 'RANGE'
                AND price_min_kopecks IS NOT NULL
                AND price_max_kopecks IS NOT NULL
                AND price_min_kopecks >= 0
                AND price_min_kopecks <= price_max_kopecks
            ) OR (
                price_type = 'FROM'
                AND price_min_kopecks IS NOT NULL
                AND price_min_kopecks >= 0
                AND price_max_kopecks IS NULL
            )
            """);

        table.HasCheckConstraint(
            "ck_place_revisions_price_limit",
            """
            (price_min_kopecks IS NULL
                OR price_min_kopecks <= 9007199254740991)
            AND
            (price_max_kopecks IS NULL
                OR price_max_kopecks <= 9007199254740991)
            """);
    }
}
