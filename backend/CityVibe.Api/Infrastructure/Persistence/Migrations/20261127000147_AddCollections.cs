using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CityVibe.Api.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddCollections : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "collection_revision_items",
                columns: table => new
                {
                    revision_id = table.Column<Guid>(type: "uuid", nullable: false),
                    place_id = table.Column<Guid>(type: "uuid", nullable: false),
                    position = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_collection_revision_items", x => new { x.revision_id, x.place_id });
                    table.CheckConstraint("ck_collection_revision_items_position", "position >= 0");
                    table.ForeignKey(
                        name: "FK_collection_revision_items_places_place_id",
                        column: x => x.place_id,
                        principalTable: "places",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "collection_revisions",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    collection_id = table.Column<Guid>(type: "uuid", nullable: false),
                    revision_no = table.Column<int>(type: "integer", nullable: false),
                    title = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: false),
                    description = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    review_due_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    author_id = table.Column<Guid>(type: "uuid", nullable: false),
                    version = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_collection_revisions", x => x.id);
                    table.UniqueConstraint("AK_collection_revisions_collection_id_id", x => new { x.collection_id, x.id });
                    table.CheckConstraint("ck_collection_revisions_revision_no", "revision_no > 0");
                    table.CheckConstraint("ck_collection_revisions_status", "status IN (\r\n    'DRAFT', 'PENDING_REVIEW', 'UNDER_REVIEW',\r\n    'APPROVED', 'NEEDS_INFO', 'REJECTED',\r\n    'PUBLISHED', 'SUPERSEDED'\r\n)");
                    table.CheckConstraint("ck_collection_revisions_version", "version > 0");
                });

            migrationBuilder.CreateTable(
                name: "collections",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    slug = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    published_revision_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    row_version = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_collections", x => x.id);
                    table.CheckConstraint("ck_collections_row_version", "row_version > 0");
                    table.CheckConstraint("ck_collections_status", "status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')");
                    table.ForeignKey(
                        name: "FK_collections_collection_revisions_id_published_revision_id",
                        columns: x => new { x.id, x.published_revision_id },
                        principalTable: "collection_revisions",
                        principalColumns: new[] { "collection_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_collection_revision_items_place_id",
                table: "collection_revision_items",
                column: "place_id");

            migrationBuilder.CreateIndex(
                name: "IX_collection_revision_items_revision_id_position",
                table: "collection_revision_items",
                columns: new[] { "revision_id", "position" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_collection_revisions_collection_id_revision_no",
                table: "collection_revisions",
                columns: new[] { "collection_id", "revision_no" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_collection_revisions_status_review_due_at",
                table: "collection_revisions",
                columns: new[] { "status", "review_due_at" });

            migrationBuilder.CreateIndex(
                name: "IX_collections_id_published_revision_id",
                table: "collections",
                columns: new[] { "id", "published_revision_id" });

            migrationBuilder.CreateIndex(
                name: "IX_collections_slug",
                table: "collections",
                column: "slug",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_collections_status",
                table: "collections",
                column: "status");

            migrationBuilder.AddForeignKey(
                name: "FK_collection_revision_items_collection_revisions_revision_id",
                table: "collection_revision_items",
                column: "revision_id",
                principalTable: "collection_revisions",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_collection_revisions_collections_collection_id",
                table: "collection_revisions",
                column: "collection_id",
                principalTable: "collections",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_collections_collection_revisions_id_published_revision_id",
                table: "collections");

            migrationBuilder.DropTable(
                name: "collection_revision_items");

            migrationBuilder.DropTable(
                name: "collection_revisions");

            migrationBuilder.DropTable(
                name: "collections");
        }
    }
}
