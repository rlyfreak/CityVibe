using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CityVibe.Api.Features.Catalog.Configurations;

internal sealed class CategoryConfiguration
    : IEntityTypeConfiguration<Category>
{
    public void Configure(EntityTypeBuilder<Category> builder)
    {
        builder.ToTable("categories");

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

        builder.Property(x => x.IsActive)
            .HasColumnName("is_active");

        builder.HasIndex(x => x.Slug)
            .IsUnique();

        builder.HasData(
    new Category
    {
        Id = Guid.Parse("50000000-0000-4000-8000-000000000001"),
        Slug = "culture",
        Name = "Культура",
        IsActive = true
    },
    new Category
    {
        Id = Guid.Parse("50000000-0000-4000-8000-000000000002"),
        Slug = "food",
        Name = "Кафе и рестораны",
        IsActive = true
    },
    new Category
    {
        Id = Guid.Parse("50000000-0000-4000-8000-000000000003"),
        Slug = "entertainment",
        Name = "Развлечения",
        IsActive = true
    },
    new Category
    {
        Id = Guid.Parse("50000000-0000-4000-8000-000000000004"),
        Slug = "outdoors",
        Name = "Парки и прогулки",
        IsActive = true
    },
    new Category
    {
        Id = Guid.Parse("50000000-0000-4000-8000-000000000005"),
        Slug = "sport",
        Name = "Активный отдых",
        IsActive = true
    },
    new Category
    {
        Id = Guid.Parse("50000000-0000-4000-8000-000000000006"),
        Slug = "creative",
        Name = "Творчество",
        IsActive = true
    });
    }
}
