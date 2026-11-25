using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Npgsql;

namespace CityVibe.Tests.Integration.Catalog;

[Trait("Category", "PostgreSql")]
public sealed class CatalogVisibilityTests : IAsyncLifetime
{
    private const string Places = "/api/v1/places";
    private const string Gallery = "test-gallery";
    private readonly CatalogDatabaseFixture _fixture = new();

    public Task InitializeAsync() => _fixture.InitializeAsync();

    public Task DisposeAsync() => _fixture.DisposeAsync();

    [Theory]
    [InlineData("UPDATE cities SET is_active = false WHERE slug = 'belgorod'")]
    [InlineData("UPDATE categories SET is_active = false WHERE slug = 'culture'")]
    [InlineData("UPDATE places SET published_revision_id = NULL WHERE slug = 'test-gallery'")]
    [InlineData("UPDATE content_sources SET source_type = 'unofficial'")]
    public async Task PlaceUnavailableInListAndBySlug(string change)
    {
        await _fixture.ExecuteTestSqlAsync(change);
        await AssertGalleryVisibilityAsync(false);
    }

    [Fact]
    public async Task InactiveTagIsAbsentFromDictionaryDetailsAndFilter()
    {
        await _fixture.ExecuteTestSqlAsync(
            "UPDATE tags SET is_active = false WHERE slug = 'quiet'");

        var tags = await GetJsonAsync("/api/v1/tags");
        var details = await GetJsonAsync($"{Places}/{Gallery}");
        Assert.DoesNotContain(tags.EnumerateArray(), IsQuiet);
        Assert.DoesNotContain(details.GetProperty("tags").EnumerateArray(), IsQuiet);

        var page = await GetJsonAsync($"{Places}?interest=quiet");
        Assert.Empty(page.GetProperty("items").EnumerateArray());
        Assert.Equal(0, page.GetProperty("total").GetInt32());
    }

    [Theory]
    [InlineData("2026-10-26T11:59:59.999999Z", false)]
    [InlineData("2026-10-26T12:00:00Z", true)]
    [InlineData("2026-11-25T12:00:00Z", true)]
    [InlineData("2026-11-25T12:00:00.000001Z", false)]
    public async Task OfficialSourceCheckHasInclusiveThirtyDayWindow(string checkedAt, bool visible)
    {
        await _fixture.ExecuteTestSqlAsync("""
            UPDATE content_sources
            SET checked_at = @checked_at
            WHERE source_url = 'https://example.com/source/test-gallery'
            """, Timestamp("checked_at", checkedAt));

        await AssertGalleryVisibilityAsync(visible);
    }

    [Theory]
    [InlineData("2026-10-26T11:59:59.999999Z", "2026-11-26T12:00:00Z", false)]
    [InlineData("2026-10-26T12:00:00Z", "2026-11-26T12:00:00Z", true)]
    [InlineData("2026-11-25T12:00:00Z", "2026-11-25T12:00:00Z", false)]
    [InlineData("2026-11-25T12:00:00Z", "2026-11-25T12:00:00.000001Z", true)]
    [InlineData("2026-11-25T12:00:00.000001Z", "2026-11-26T12:00:00Z", false)]
    public async Task RevisionCheckIsInclusiveButReviewDueAtIsExclusive(
        string checkedAt, string reviewDueAt, bool visible)
    {
        await _fixture.ExecuteTestSqlAsync("""
            UPDATE place_revisions
            SET checked_at = @checked_at, review_due_at = @review_due_at
            WHERE id = (SELECT published_revision_id FROM places WHERE slug = 'test-gallery')
            """, Timestamp("checked_at", checkedAt), Timestamp("review_due_at", reviewDueAt));

        await AssertGalleryVisibilityAsync(visible);
    }

    [Theory]
    [InlineData("https://")]
    [InlineData("https:///example.com")]
    [InlineData("https://bad host.example/path")]
    [InlineData("https://example.com:65536/path")]
    [InlineData("https://example.com/%xz")]
    [InlineData("https://user:secret@example.com")]
    [InlineData("https://example.com\\unsafe")]
    public async Task MalformedOfficialSourceCannotMakePlacePublic(string url)
    {
        await _fixture.ExecuteTestSqlAsync("""
            UPDATE content_sources SET source_url = @url
            WHERE source_url = 'https://example.com/source/test-gallery'
            """, new NpgsqlParameter("url", url));

        await AssertGalleryVisibilityAsync(false);
    }

    [Fact]
    public async Task DetailsSelectValidOfficialSourceAndOmitMalformedOptionalWebsite()
    {
        await _fixture.ExecuteTestSqlAsync("""
            INSERT INTO content_sources (id, revision_id, source_url, source_type, checked_at)
            SELECT gen_random_uuid(), published_revision_id, 'https://', 'official',
                   TIMESTAMPTZ '2026-11-25 12:00:00+00'
            FROM places WHERE slug = 'test-gallery';
            UPDATE place_revisions SET website_url = 'https:///broken'
            WHERE id = (SELECT published_revision_id FROM places WHERE slug = 'test-gallery');
            """);

        var details = await GetJsonAsync($"{Places}/{Gallery}");
        Assert.Equal("https://example.com/source/test-gallery",
            details.GetProperty("officialSourceUrl").GetString());
        Assert.Equal(JsonValueKind.Null, details.GetProperty("websiteUrl").ValueKind);
    }

    [Theory]
    [InlineData("https://docs.example.com:8443/path%20with%20space?view=a/b#hours")]
    [InlineData("https://127.0.0.1/path")]
    [InlineData("https://[2001:db8::1]/path")]
    [InlineData("https://[2001:db8::192.0.2.1]/path")]
    [InlineData("https://пример.рф/map?q=%D0%BF%D0%B0%D1%80%D0%BA#hours")]
    [InlineData("https://xn--e1afmkfd.xn--p1ai/%D0%BA?q=1%2B2#map%20link")]
    public async Task WellFormedHttpsSourceIsPreserved(string url)
    {
        await _fixture.ExecuteTestSqlAsync("""
            UPDATE content_sources SET source_url = @url
            WHERE source_url = 'https://example.com/source/test-gallery'
            """, new NpgsqlParameter("url", url));

        var details = await GetJsonAsync($"{Places}/{Gallery}");
        Assert.Equal(url, details.GetProperty("officialSourceUrl").GetString());
    }

    [Fact]
    public async Task CatalogUsesTwoSelectsForPageAndOneForDetailsIncludingTags()
    {
        var before = _fixture.SelectCount;
        var page = await GetJsonAsync(Places);
        Assert.Equal(5, page.GetProperty("items").GetArrayLength());
        Assert.Equal(2, _fixture.SelectCount - before);

        before = _fixture.SelectCount;
        var details = await GetJsonAsync($"{Places}/{Gallery}");
        Assert.Equal(2, details.GetProperty("tags").GetArrayLength());
        Assert.Equal(1, _fixture.SelectCount - before);
    }

    [Fact]
    public async Task MalformedRequiredMapExcludesPlace()
    {
        await _fixture.ExecuteTestSqlAsync("""
            UPDATE place_revisions SET map_url = 'https://?q=map'
            WHERE id = (SELECT published_revision_id FROM places WHERE slug = 'test-gallery')
            """);

        await AssertGalleryVisibilityAsync(false);
    }

    [Fact]
    public async Task SearchTreatsBackslashAsLiteral()
    {
        await _fixture.ExecuteTestSqlAsync("""
            UPDATE place_revisions SET description = @description
            WHERE id = (SELECT published_revision_id FROM places WHERE slug = 'test-museum')
            """, new NpgsqlParameter("description", @"Exhibition section A\B"));

        var page = await GetJsonAsync($"{Places}?q=%5C");
        var item = Assert.Single(page.GetProperty("items").EnumerateArray());
        Assert.Equal("test-museum", item.GetProperty("slug").GetString());
        Assert.Equal(1, page.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task SearchValidatesBeforeTrimmingAndTrimsBeforeMatching()
    {
        const string term = "A Gallery";
        var accepted = Uri.EscapeDataString(term.PadLeft(100));
        var page = await GetJsonAsync($"{Places}?q={accepted}");
        Assert.Equal(Gallery, Assert.Single(page.GetProperty("items").EnumerateArray())
            .GetProperty("slug").GetString());

        var rejected = Uri.EscapeDataString(term.PadLeft(101));
        using var response = await _fixture.Client.GetAsync($"{Places}?q={rejected}");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData("name_asc")]
    [InlineData("price_asc")]
    public async Task EqualNameAndPriceUseIdAsStableTieBreaker(string sort)
    {
        await _fixture.ExecuteTestSqlAsync("""
            UPDATE place_revisions
            SET name = 'A Gallery', price_type = 'FIXED',
                price_min_kopecks = 50000, price_max_kopecks = 50000
            WHERE id = (SELECT published_revision_id FROM places WHERE slug = 'test-museum')
            """);

        var gallery = await GetJsonAsync($"{Places}/{Gallery}");
        var museum = await GetJsonAsync($"{Places}/test-museum");
        var expected = new[] { gallery, museum }
            .Select(place => place.GetProperty("id").GetGuid().ToString("N"))
            .Order(StringComparer.Ordinal)
            .ToArray();

        for (var pageNumber = 1; pageNumber <= expected.Length; pageNumber++)
        {
            var page = await GetJsonAsync($"{Places}?q=A%20Gallery&sort={sort}&page_size=1&page={pageNumber}");
            var item = Assert.Single(page.GetProperty("items").EnumerateArray());
            Assert.Equal(expected[pageNumber - 1], item.GetProperty("id").GetGuid().ToString("N"));
            Assert.Equal(2, page.GetProperty("total").GetInt32());
        }
    }

    [Theory]
    [InlineData("UPDATE places SET published_revision_id = (SELECT published_revision_id FROM places WHERE slug = 'test-museum') WHERE slug = 'test-gallery'",
        PostgresErrorCodes.ForeignKeyViolation, "FK_places_place_revisions_id_published_revision_id")]
    [InlineData("UPDATE place_revisions SET price_max_kopecks = NULL WHERE price_type = 'FIXED'",
        PostgresErrorCodes.CheckViolation, "ck_place_revisions_price")]
    [InlineData("UPDATE place_revisions SET duration_max_minutes = duration_min_minutes - 1 WHERE duration_min_minutes IS NOT NULL",
        PostgresErrorCodes.CheckViolation, "ck_place_revisions_duration")]
    [InlineData("UPDATE content_sources SET source_url = 'http://example.com'",
        PostgresErrorCodes.CheckViolation, "ck_content_sources_https")]
    public async Task PostgreSqlEnforcesCatalogIntegrity(string sql, string sqlState, string constraint)
    {
        var error = await Assert.ThrowsAsync<PostgresException>(() => _fixture.ExecuteTestSqlAsync(sql));
        Assert.Equal(sqlState, error.SqlState);
        Assert.Equal(constraint, error.ConstraintName);
    }

    [Fact]
    public async Task QueryValidationRunsEvenWhenCatalogIsEmpty()
    {
        await _fixture.ExecuteTestSqlAsync("UPDATE cities SET is_active = false");
        var page = await GetJsonAsync(Places);
        Assert.Equal(0, page.GetProperty("total").GetInt32());
        using var invalid = await _fixture.Client.GetAsync($"{Places}?budget_max=invalid");
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal("application/problem+json", invalid.Content.Headers.ContentType?.MediaType);
        Assert.True(invalid.Headers.CacheControl?.NoStore == true);
        var problem = await invalid.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(problem.GetProperty("errors").TryGetProperty("budget_max", out _));
    }

    [Theory]
    [InlineData("q")]
    [InlineData("category")]
    [InlineData("company")]
    [InlineData("interest")]
    public async Task NullCharactersAreRejectedBeforeQueryingPostgreSql(string parameter)
    {
        var before = _fixture.SelectCount;
        using var response = await _fixture.Client.GetAsync($"{Places}?{parameter}=abc%00def");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(problem.GetProperty("errors").TryGetProperty(parameter, out _));
        Assert.Equal(before, _fixture.SelectCount);
    }

    [Theory]
    [InlineData(100, HttpStatusCode.OK)]
    [InlineData(101, HttpStatusCode.BadRequest)]
    public async Task SearchLengthIsMeasuredInUnicodeCharacters(int length, HttpStatusCode expected)
    {
        var search = Uri.EscapeDataString(string.Concat(Enumerable.Repeat("🎨", length)));
        using var response = await _fixture.Client.GetAsync($"{Places}?q={search}");
        Assert.Equal(expected, response.StatusCode);
    }

    private async Task AssertGalleryVisibilityAsync(bool expected)
    {
        var page = await GetJsonAsync($"{Places}?q=A%20Gallery");
        Assert.Equal(expected ? 1 : 0, page.GetProperty("total").GetInt32());
        Assert.Equal(expected ? 1 : 0, page.GetProperty("items").GetArrayLength());

        using var response = await _fixture.Client.GetAsync($"{Places}/{Gallery}");
        Assert.Equal(expected ? HttpStatusCode.OK : HttpStatusCode.NotFound, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore == true);
    }

    private async Task<JsonElement> GetJsonAsync(string url)
    {
        using var response = await _fixture.Client.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static bool IsQuiet(JsonElement tag) => tag.GetProperty("slug").GetString() == "quiet";

    private static NpgsqlParameter Timestamp(string name, string value)
        => new(name, DateTimeOffset.Parse(value, System.Globalization.CultureInfo.InvariantCulture).ToUniversalTime());
}
