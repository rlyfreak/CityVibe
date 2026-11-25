using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CityVibe.Api.Features.Catalog.Configurations;

internal sealed class PlaceRevisionTagConfiguration
    : IEntityTypeConfiguration<PlaceRevisionTag>
{
    public void Configure(
        EntityTypeBuilder<PlaceRevisionTag> builder)
    {
        builder.ToTable("place_revision_tags");

        builder.HasKey(x => new
        {
            x.RevisionId,
            x.TagId
        });

        builder.Property(x => x.RevisionId)
            .HasColumnName("revision_id");

        builder.Property(x => x.TagId)
            .HasColumnName("tag_id");

        builder.HasOne<PlaceRevision>()
            .WithMany()
            .HasForeignKey(x => x.RevisionId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasOne<Tag>()
            .WithMany()
            .HasForeignKey(x => x.TagId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}
