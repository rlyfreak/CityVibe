using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CityVibe.Api.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialCatalog : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "categories",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    slug = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    name = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: false),
                    is_active = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_categories", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "cities",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    slug = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    name = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: false),
                    is_active = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_cities", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "tags",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    slug = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    name = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: false),
                    kind = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    is_active = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_tags", x => x.id);
                    table.CheckConstraint("ck_tags_kind", "kind IN ('interest', 'company')");
                });

            migrationBuilder.CreateTable(
                name: "content_sources",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    revision_id = table.Column<Guid>(type: "uuid", nullable: false),
                    source_url = table.Column<string>(type: "text", nullable: false),
                    source_type = table.Column<string>(type: "text", nullable: false),
                    checked_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    evidence_note = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_content_sources", x => x.id);
                    table.CheckConstraint("ck_content_sources_https", "source_url LIKE 'https://%'");
                });

            migrationBuilder.CreateTable(
                name: "place_revision_tags",
                columns: table => new
                {
                    revision_id = table.Column<Guid>(type: "uuid", nullable: false),
                    tag_id = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_place_revision_tags", x => new { x.revision_id, x.tag_id });
                    table.ForeignKey(
                        name: "FK_place_revision_tags_tags_tag_id",
                        column: x => x.tag_id,
                        principalTable: "tags",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "place_revisions",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    place_id = table.Column<Guid>(type: "uuid", nullable: false),
                    revision_no = table.Column<int>(type: "integer", nullable: false),
                    name = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: true),
                    description = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    category_id = table.Column<Guid>(type: "uuid", nullable: true),
                    address = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    price_type = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    price_min_kopecks = table.Column<long>(type: "bigint", nullable: true),
                    price_max_kopecks = table.Column<long>(type: "bigint", nullable: true),
                    duration_min_minutes = table.Column<int>(type: "integer", nullable: true),
                    duration_max_minutes = table.Column<int>(type: "integer", nullable: true),
                    opening_hours = table.Column<string>(type: "text", nullable: true),
                    website_url = table.Column<string>(type: "text", nullable: true),
                    map_url = table.Column<string>(type: "text", nullable: true),
                    age_label = table.Column<string>(type: "text", nullable: true),
                    checked_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    review_due_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    author_id = table.Column<Guid>(type: "uuid", nullable: false),
                    version = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_place_revisions", x => x.id);
                    table.UniqueConstraint("AK_place_revisions_place_id_id", x => new { x.place_id, x.id });
                    table.CheckConstraint("ck_place_revisions_duration", "(\r\n    duration_min_minutes IS NULL\r\n    AND duration_max_minutes IS NULL\r\n) OR (\r\n    duration_min_minutes IS NOT NULL\r\n    AND duration_max_minutes IS NOT NULL\r\n    AND duration_min_minutes > 0\r\n    AND duration_min_minutes <= duration_max_minutes\r\n)");
                    table.CheckConstraint("ck_place_revisions_price", "(\r\n    price_type = 'UNKNOWN'\r\n    AND price_min_kopecks IS NULL\r\n    AND price_max_kopecks IS NULL\r\n) OR (\r\n    price_type = 'FREE'\r\n    AND price_min_kopecks IS NOT NULL\r\n    AND price_max_kopecks IS NOT NULL\r\n    AND price_min_kopecks = 0\r\n    AND price_max_kopecks = 0\r\n) OR (\r\n    price_type = 'FIXED'\r\n    AND price_min_kopecks IS NOT NULL\r\n    AND price_max_kopecks IS NOT NULL\r\n    AND price_min_kopecks >= 0\r\n    AND price_min_kopecks = price_max_kopecks\r\n) OR (\r\n    price_type = 'RANGE'\r\n    AND price_min_kopecks IS NOT NULL\r\n    AND price_max_kopecks IS NOT NULL\r\n    AND price_min_kopecks >= 0\r\n    AND price_min_kopecks <= price_max_kopecks\r\n) OR (\r\n    price_type = 'FROM'\r\n    AND price_min_kopecks IS NOT NULL\r\n    AND price_min_kopecks >= 0\r\n    AND price_max_kopecks IS NULL\r\n)");
                    table.CheckConstraint("ck_place_revisions_price_limit", "(price_min_kopecks IS NULL\r\n    OR price_min_kopecks <= 9007199254740991)\r\nAND\r\n(price_max_kopecks IS NULL\r\n    OR price_max_kopecks <= 9007199254740991)");
                    table.CheckConstraint("ck_place_revisions_revision_no", "revision_no > 0");
                    table.CheckConstraint("ck_place_revisions_status", "status IN (\r\n    'DRAFT', 'PENDING_REVIEW', 'UNDER_REVIEW',\r\n    'APPROVED', 'NEEDS_INFO', 'REJECTED',\r\n    'PUBLISHED', 'SUPERSEDED'\r\n)");
                    table.CheckConstraint("ck_place_revisions_urls", "(website_url IS NULL OR website_url LIKE 'https://%')\r\nAND\r\n(map_url IS NULL OR map_url LIKE 'https://%')");
                    table.CheckConstraint("ck_place_revisions_version", "version > 0");
                    table.ForeignKey(
                        name: "FK_place_revisions_categories_category_id",
                        column: x => x.category_id,
                        principalTable: "categories",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "places",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    city_id = table.Column<Guid>(type: "uuid", nullable: false),
                    slug = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    published_revision_id = table.Column<Guid>(type: "uuid", nullable: true),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    row_version = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_places", x => x.id);
                    table.CheckConstraint("ck_places_row_version", "row_version > 0");
                    table.CheckConstraint("ck_places_status", "status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')");
                    table.ForeignKey(
                        name: "FK_places_cities_city_id",
                        column: x => x.city_id,
                        principalTable: "cities",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_places_place_revisions_id_published_revision_id",
                        columns: x => new { x.id, x.published_revision_id },
                        principalTable: "place_revisions",
                        principalColumns: new[] { "place_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_categories_slug",
                table: "categories",
                column: "slug",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_cities_slug",
                table: "cities",
                column: "slug",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_content_sources_revision_id",
                table: "content_sources",
                column: "revision_id");

            migrationBuilder.CreateIndex(
                name: "IX_place_revision_tags_tag_id",
                table: "place_revision_tags",
                column: "tag_id");

            migrationBuilder.CreateIndex(
                name: "IX_place_revisions_category_id",
                table: "place_revisions",
                column: "category_id");

            migrationBuilder.CreateIndex(
                name: "IX_place_revisions_place_id_revision_no",
                table: "place_revisions",
                columns: new[] { "place_id", "revision_no" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_place_revisions_price_max_kopecks",
                table: "place_revisions",
                column: "price_max_kopecks");

            migrationBuilder.CreateIndex(
                name: "IX_place_revisions_status_review_due_at",
                table: "place_revisions",
                columns: new[] { "status", "review_due_at" });

            migrationBuilder.CreateIndex(
                name: "IX_places_city_id_slug",
                table: "places",
                columns: new[] { "city_id", "slug" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_places_city_id_status",
                table: "places",
                columns: new[] { "city_id", "status" });

            migrationBuilder.CreateIndex(
                name: "IX_places_id_published_revision_id",
                table: "places",
                columns: new[] { "id", "published_revision_id" });

            migrationBuilder.CreateIndex(
                name: "IX_tags_slug",
                table: "tags",
                column: "slug",
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_content_sources_place_revisions_revision_id",
                table: "content_sources",
                column: "revision_id",
                principalTable: "place_revisions",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_place_revision_tags_place_revisions_revision_id",
                table: "place_revision_tags",
                column: "revision_id",
                principalTable: "place_revisions",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_place_revisions_places_place_id",
                table: "place_revisions",
                column: "place_id",
                principalTable: "places",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_places_place_revisions_id_published_revision_id",
                table: "places");

            migrationBuilder.DropTable(
                name: "content_sources");

            migrationBuilder.DropTable(
                name: "place_revision_tags");

            migrationBuilder.DropTable(
                name: "tags");

            migrationBuilder.DropTable(
                name: "place_revisions");

            migrationBuilder.DropTable(
                name: "categories");

            migrationBuilder.DropTable(
                name: "places");

            migrationBuilder.DropTable(
                name: "cities");
        }
    }
}
