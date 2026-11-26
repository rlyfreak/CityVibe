using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CityVibe.Api.Features.Catalog.Configurations;

internal sealed class TagConfiguration
    : IEntityTypeConfiguration<Tag>
{
    public void Configure(EntityTypeBuilder<Tag> builder)
    {
        builder.ToTable("tags", table =>
        {
            table.HasCheckConstraint(
                "ck_tags_kind",
                "kind IN ('interest', 'company')");
        });

        builder.HasKey(x => x.Id);

        builder.Property(x => x.Id)
            .HasColumnName("id");

        builder.Property(x => x.Slug)
            .HasColumnName("slug")
            .HasMaxLength(100)
            .IsRequired();

        builder.Property(x => x.Name)
            .HasColumnName("name")
            .HasMaxLength(150)
            .IsRequired();

        builder.Property(x => x.Kind)
            .HasColumnName("kind")
            .HasMaxLength(16)
            .HasConversion(
                value => value.ToString().ToLowerInvariant(),
                value => Enum.Parse<TagKind>(value, true));

        builder.Property(x => x.IsActive)
            .HasColumnName("is_active");

        builder.HasIndex(x => x.Slug)
            .IsUnique();

        SeedTags(builder);
    }

    private static void SeedTags(EntityTypeBuilder<Tag> builder)
    {
        builder.HasData(
            new Tag
            {
                Id = Guid.Parse("51000000-0000-4000-8000-000000000001"),
                Slug = "quiet",
                Name = "Спокойный отдых",
                Kind = TagKind.Interest,
                IsActive = true
            },
            new Tag
            {
                Id = Guid.Parse("51000000-0000-4000-8000-000000000002"),
                Slug = "active",
                Name = "Активный отдых",
                Kind = TagKind.Interest,
                IsActive = true
            },
            new Tag
            {
                Id = Guid.Parse("51000000-0000-4000-8000-000000000003"),
                Slug = "art",
                Name = "Искусство",
                Kind = TagKind.Interest,
                IsActive = true
            },
            new Tag
            {
                Id = Guid.Parse("51000000-0000-4000-8000-000000000004"),
                Slug = "social",
                Name = "Общение",
                Kind = TagKind.Interest,
                IsActive = true
            },
            new Tag
            {
                Id = Guid.Parse("51000000-0000-4000-8000-000000000005"),
                Slug = "new-experiences",
                Name = "Новые впечатления",
                Kind = TagKind.Interest,
                IsActive = true
            },
            new Tag
            {
                Id = Guid.Parse("51000000-0000-4000-8000-000000000006"),
                Slug = "photography",
                Name = "Фотография",
                Kind = TagKind.Interest,
                IsActive = true
            },
            new Tag
            {
                Id = Guid.Parse("51000000-0000-4000-8000-000000000007"),
                Slug = "solo",
                Name = "Один",
                Kind = TagKind.Company,
                IsActive = true
            },
            new Tag
            {
                Id = Guid.Parse("51000000-0000-4000-8000-000000000008"),
                Slug = "with-friend",
                Name = "С другом",
                Kind = TagKind.Company,
                IsActive = true
            },
            new Tag
            {
                Id = Guid.Parse("51000000-0000-4000-8000-000000000009"),
                Slug = "couple",
                Name = "Вдвоём",
                Kind = TagKind.Company,
                IsActive = true
            },
            new Tag
            {
                Id = Guid.Parse("51000000-0000-4000-8000-000000000010"),
                Slug = "friends",
                Name = "С друзьями",
                Kind = TagKind.Company,
                IsActive = true
            },
            new Tag
            {
                Id = Guid.Parse("51000000-0000-4000-8000-000000000011"),
                Slug = "family",
                Name = "С семьёй",
                Kind = TagKind.Company,
                IsActive = true
            });
    }
}
