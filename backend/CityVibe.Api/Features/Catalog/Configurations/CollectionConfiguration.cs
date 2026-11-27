using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CityVibe.Api.Features.Catalog.Configurations;

internal sealed class CollectionConfiguration
    : IEntityTypeConfiguration<Collection>
{
    public void Configure(EntityTypeBuilder<Collection> builder)
    {
        builder.ToTable("collections", table =>
        {
            table.HasCheckConstraint(
                "ck_collections_status",
                "status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')");

            table.HasCheckConstraint(
                "ck_collections_row_version",
                "row_version > 0");
        });

        builder.HasKey(x => x.Id);

        builder.Property(x => x.Id)
            .HasColumnName("id");

        builder.Property(x => x.Slug)
            .HasColumnName("slug")
            .HasMaxLength(100)
            .IsRequired();

        builder.Property(x => x.Status)
            .HasColumnName("status")
            .HasMaxLength(16)
            .HasConversion(
                value => value.ToString().ToUpperInvariant(),
                value => Enum.Parse<CollectionStatus>(value, true));

        builder.Property(x => x.PublishedRevisionId)
            .HasColumnName("published_revision_id");

        builder.Property(x => x.CreatedAt)
            .HasColumnName("created_at")
            .HasColumnType("timestamp with time zone");

        builder.Property(x => x.RowVersion)
            .HasColumnName("row_version")
            .IsConcurrencyToken();

        builder.HasIndex(x => x.Slug)
            .IsUnique();

        builder.HasIndex(x => x.Status);

        builder.HasOne<CollectionRevision>()
            .WithMany()
            .HasForeignKey(x => new
            {
                x.Id,
                x.PublishedRevisionId
            })
            .HasPrincipalKey(x => new
            {
                x.CollectionId,
                x.Id
            })
            .OnDelete(DeleteBehavior.Restrict);
    }
}
