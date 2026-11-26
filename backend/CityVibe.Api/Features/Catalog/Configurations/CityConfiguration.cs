
using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CityVibe.Api.Features.Catalog.Configurations;

internal sealed class CityConfiguration
    : IEntityTypeConfiguration<City>
{
    public void Configure(EntityTypeBuilder<City> builder)
    {
        builder.ToTable("cities");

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

        builder.HasData(new City
        {
            Id = Guid.Parse("10000000-0000-0000-0000-000000000001"),
            Slug = "belgorod",
            Name = "Белгород",
            IsActive = true
        });
    }
}
