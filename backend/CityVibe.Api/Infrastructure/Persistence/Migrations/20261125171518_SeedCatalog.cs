using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace CityVibe.Api.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class SeedCatalog : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.InsertData(
                table: "categories",
                columns: new[] { "id", "is_active", "name", "slug" },
                values: new object[,]
                {
                    { new Guid("50000000-0000-4000-8000-000000000001"), true, "Культура", "culture" },
                    { new Guid("50000000-0000-4000-8000-000000000002"), true, "Кафе и рестораны", "food" },
                    { new Guid("50000000-0000-4000-8000-000000000003"), true, "Развлечения", "entertainment" },
                    { new Guid("50000000-0000-4000-8000-000000000004"), true, "Парки и прогулки", "outdoors" },
                    { new Guid("50000000-0000-4000-8000-000000000005"), true, "Активный отдых", "sport" },
                    { new Guid("50000000-0000-4000-8000-000000000006"), true, "Творчество", "creative" }
                });

            migrationBuilder.InsertData(
                table: "cities",
                columns: new[] { "id", "is_active", "name", "slug" },
                values: new object[] { new Guid("10000000-0000-0000-0000-000000000001"), true, "Белгород", "belgorod" });

            migrationBuilder.InsertData(
                table: "tags",
                columns: new[] { "id", "is_active", "kind", "name", "slug" },
                values: new object[,]
                {
                    { new Guid("51000000-0000-4000-8000-000000000001"), true, "interest", "Спокойный отдых", "quiet" },
                    { new Guid("51000000-0000-4000-8000-000000000002"), true, "interest", "Активный отдых", "active" },
                    { new Guid("51000000-0000-4000-8000-000000000003"), true, "interest", "Искусство", "art" },
                    { new Guid("51000000-0000-4000-8000-000000000004"), true, "interest", "Общение", "social" },
                    { new Guid("51000000-0000-4000-8000-000000000005"), true, "interest", "Новые впечатления", "new-experiences" },
                    { new Guid("51000000-0000-4000-8000-000000000006"), true, "interest", "Фотография", "photography" },
                    { new Guid("51000000-0000-4000-8000-000000000007"), true, "company", "Один", "solo" },
                    { new Guid("51000000-0000-4000-8000-000000000008"), true, "company", "С другом", "with-friend" },
                    { new Guid("51000000-0000-4000-8000-000000000009"), true, "company", "Вдвоём", "couple" },
                    { new Guid("51000000-0000-4000-8000-000000000010"), true, "company", "С друзьями", "friends" },
                    { new Guid("51000000-0000-4000-8000-000000000011"), true, "company", "С семьёй", "family" }
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DeleteData(
                table: "categories",
                keyColumn: "id",
                keyValue: new Guid("50000000-0000-4000-8000-000000000001"));

            migrationBuilder.DeleteData(
                table: "categories",
                keyColumn: "id",
                keyValue: new Guid("50000000-0000-4000-8000-000000000002"));

            migrationBuilder.DeleteData(
                table: "categories",
                keyColumn: "id",
                keyValue: new Guid("50000000-0000-4000-8000-000000000003"));

            migrationBuilder.DeleteData(
                table: "categories",
                keyColumn: "id",
                keyValue: new Guid("50000000-0000-4000-8000-000000000004"));

            migrationBuilder.DeleteData(
                table: "categories",
                keyColumn: "id",
                keyValue: new Guid("50000000-0000-4000-8000-000000000005"));

            migrationBuilder.DeleteData(
                table: "categories",
                keyColumn: "id",
                keyValue: new Guid("50000000-0000-4000-8000-000000000006"));

            migrationBuilder.DeleteData(
                table: "cities",
                keyColumn: "id",
                keyValue: new Guid("10000000-0000-0000-0000-000000000001"));

            migrationBuilder.DeleteData(
                table: "tags",
                keyColumn: "id",
                keyValue: new Guid("51000000-0000-4000-8000-000000000001"));

            migrationBuilder.DeleteData(
                table: "tags",
                keyColumn: "id",
                keyValue: new Guid("51000000-0000-4000-8000-000000000002"));

            migrationBuilder.DeleteData(
                table: "tags",
                keyColumn: "id",
                keyValue: new Guid("51000000-0000-4000-8000-000000000003"));

            migrationBuilder.DeleteData(
                table: "tags",
                keyColumn: "id",
                keyValue: new Guid("51000000-0000-4000-8000-000000000004"));

            migrationBuilder.DeleteData(
                table: "tags",
                keyColumn: "id",
                keyValue: new Guid("51000000-0000-4000-8000-000000000005"));

            migrationBuilder.DeleteData(
                table: "tags",
                keyColumn: "id",
                keyValue: new Guid("51000000-0000-4000-8000-000000000006"));

            migrationBuilder.DeleteData(
                table: "tags",
                keyColumn: "id",
                keyValue: new Guid("51000000-0000-4000-8000-000000000007"));

            migrationBuilder.DeleteData(
                table: "tags",
                keyColumn: "id",
                keyValue: new Guid("51000000-0000-4000-8000-000000000008"));

            migrationBuilder.DeleteData(
                table: "tags",
                keyColumn: "id",
                keyValue: new Guid("51000000-0000-4000-8000-000000000009"));

            migrationBuilder.DeleteData(
                table: "tags",
                keyColumn: "id",
                keyValue: new Guid("51000000-0000-4000-8000-000000000010"));

            migrationBuilder.DeleteData(
                table: "tags",
                keyColumn: "id",
                keyValue: new Guid("51000000-0000-4000-8000-000000000011"));
        }
    }
}
