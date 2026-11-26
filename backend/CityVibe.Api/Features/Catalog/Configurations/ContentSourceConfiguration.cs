using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CityVibe.Api.Features.Catalog.Configurations;

internal sealed class ContentSourceConfiguration
    : IEntityTypeConfiguration<ContentSource>
{
    public void Configure(
        EntityTypeBuilder<ContentSource> builder)
    {
        builder.ToTable("content_sources", table =>
        {
            table.HasCheckConstraint(
                "ck_content_sources_https",
                "source_url LIKE 'https://%'");
        });

        builder.HasKey(x => x.Id);

        builder.Property(x => x.Id)
            .HasColumnName("id");

        builder.Property(x => x.RevisionId)
            .HasColumnName("revision_id");

        builder.Property(x => x.SourceUrl)
            .HasColumnName("source_url")
            .IsRequired();

        builder.Property(x => x.SourceType)
            .HasColumnName("source_type")
            .IsRequired();

        builder.Property(x => x.CheckedAt)
            .HasColumnName("checked_at")
            .HasColumnType("timestamp with time zone");

        builder.Property(x => x.EvidenceNote)
            .HasColumnName("evidence_note");

        builder.HasOne<PlaceRevision>()
            .WithMany()
            .HasForeignKey(x => x.RevisionId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}
