using CityVibe.Api.Features.Catalog.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CityVibe.Api.Features.Catalog.Configurations;

internal sealed class AuditLogEntryConfiguration
    : IEntityTypeConfiguration<AuditLogEntry>
{
    public void Configure(EntityTypeBuilder<AuditLogEntry> builder)
    {
        builder.ToTable("audit_log");

        builder.HasKey(x => x.Id);

        builder.Property(x => x.Id)
            .HasColumnName("id");

        builder.Property(x => x.ActorId)
            .HasColumnName("actor_id");

        builder.Property(x => x.Action)
            .HasColumnName("action")
            .HasMaxLength(100)
            .IsRequired();

        builder.Property(x => x.EntityType)
            .HasColumnName("entity_type")
            .HasMaxLength(50)
            .IsRequired();

        builder.Property(x => x.EntityId)
            .HasColumnName("entity_id");

        builder.Property(x => x.RevisionId)
            .HasColumnName("revision_id");

        builder.Property(x => x.BeforeState)
            .HasColumnName("before_state");

        builder.Property(x => x.AfterState)
            .HasColumnName("after_state");

        builder.Property(x => x.Reason)
            .HasColumnName("reason")
            .HasMaxLength(2000);

        builder.Property(x => x.Timestamp)
            .HasColumnName("timestamp")
            .HasColumnType("timestamp with time zone");

        builder.Property(x => x.RequestId)
            .HasColumnName("request_id")
            .IsRequired();

        builder.HasIndex(x => x.Timestamp);
        builder.HasIndex(x => new { x.ActorId, x.Timestamp });
        builder.HasIndex(x => new { x.EntityId, x.Timestamp });
        builder.HasIndex(x => new { x.Action, x.Timestamp });
        builder.HasIndex(x => new { x.RevisionId, x.Action });
    }
}
