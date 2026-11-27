using System.Text.Json;
using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CityVibe.Api.Features.Catalog.Configurations;

internal sealed class CollectionRevisionConfiguration
    : IEntityTypeConfiguration<CollectionRevision>
{
    public void Configure(
        EntityTypeBuilder<CollectionRevision> builder)
    {
        builder.ToTable("collection_revisions", table =>
        {
            table.HasCheckConstraint(
                "ck_collection_revisions_revision_no",
                "revision_no > 0");

            table.HasCheckConstraint(
                "ck_collection_revisions_version",
                "version > 0");

            table.HasCheckConstraint(
                "ck_collection_revisions_status",
                """
                status IN (
                    'DRAFT', 'PENDING_REVIEW', 'UNDER_REVIEW',
                    'APPROVED', 'NEEDS_INFO', 'REJECTED',
                    'PUBLISHED', 'SUPERSEDED'
                )
                """);
        });

        builder.HasKey(x => x.Id);

        builder.HasAlternateKey(
            x => new { x.CollectionId, x.Id });

        builder.Property(x => x.Id)
            .HasColumnName("id");

        builder.Property(x => x.CollectionId)
            .HasColumnName("collection_id");

        builder.Property(x => x.RevisionNo)
            .HasColumnName("revision_no");

        builder.Property(x => x.Title)
            .HasColumnName("title")
            .HasMaxLength(150)
            .IsRequired();

        builder.Property(x => x.Description)
            .HasColumnName("description")
            .HasMaxLength(2000);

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

        builder.Property(x => x.AuthorId)
            .HasColumnName("author_id");

        builder.Property(x => x.Version)
            .HasColumnName("version")
            .IsConcurrencyToken();

        builder.HasIndex(
            x => new { x.CollectionId, x.RevisionNo })
            .IsUnique();

        builder.HasIndex(
            x => new { x.Status, x.ReviewDueAt });

        builder.HasOne<Collection>()
            .WithMany()
            .HasForeignKey(x => x.CollectionId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}
