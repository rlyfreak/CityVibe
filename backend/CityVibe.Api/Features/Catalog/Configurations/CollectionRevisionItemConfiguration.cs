using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CityVibe.Api.Features.Catalog.Configurations;

internal sealed class CollectionRevisionItemConfiguration
    : IEntityTypeConfiguration<CollectionRevisionItem>
{
    public void Configure(
        EntityTypeBuilder<CollectionRevisionItem> builder)
    {
        builder.ToTable("collection_revision_items", table =>
        {
            table.HasCheckConstraint(
                "ck_collection_revision_items_position",
                "position >= 0");
        });

        builder.HasKey(
            x => new { x.RevisionId, x.PlaceId });

        builder.Property(x => x.RevisionId)
            .HasColumnName("revision_id");

        builder.Property(x => x.PlaceId)
            .HasColumnName("place_id");

        builder.Property(x => x.Position)
            .HasColumnName("position");

        builder.HasIndex(
            x => new { x.RevisionId, x.Position })
            .IsUnique();

        builder.HasOne<CollectionRevision>()
            .WithMany()
            .HasForeignKey(x => x.RevisionId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasOne<Place>()
            .WithMany()
            .HasForeignKey(x => x.PlaceId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}
