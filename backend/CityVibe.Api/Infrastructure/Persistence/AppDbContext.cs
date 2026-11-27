using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Features.Identity.Entities;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Infrastructure.Persistence;

public sealed class AppDbContext(
    DbContextOptions<AppDbContext> options)
    : IdentityDbContext<ApplicationUser, IdentityRole<Guid>, Guid>(options)
{
    public DbSet<City> Cities => Set<City>();

    public DbSet<Category> Categories => Set<Category>();

    public DbSet<Tag> Tags => Set<Tag>();

    public DbSet<Place> Places => Set<Place>();

    public DbSet<PlaceRevision> PlaceRevisions
        => Set<PlaceRevision>();

    public DbSet<PlaceRevisionTag> PlaceRevisionTags
        => Set<PlaceRevisionTag>();

    public DbSet<ContentSource> ContentSources
        => Set<ContentSource>();

    public DbSet<AuditLogEntry> AuditLog
    => Set<AuditLogEntry>();

    public DbSet<Collection> Collections
    => Set<Collection>();

    public DbSet<CollectionRevision> CollectionRevisions
        => Set<CollectionRevision>();

    public DbSet<CollectionRevisionItem> CollectionRevisionItems
        => Set<CollectionRevisionItem>();
    protected override void OnModelCreating(
        ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.ApplyConfigurationsFromAssembly(
            typeof(AppDbContext).Assembly);
    }
}
