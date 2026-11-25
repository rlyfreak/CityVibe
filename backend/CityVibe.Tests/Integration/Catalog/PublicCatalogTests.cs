
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace CityVibe.Tests.Integration.Catalog;

[Trait("Category", "PostgreSql")]
public sealed class PublicCatalogTests(
    CatalogDatabaseFixture fixture)
    : IClassFixture<CatalogDatabaseFixture>
{
    private HttpClient Client => fixture.Client;

    private const string CatalogUrl = "/api/v1/places";

    [Fact]
    public async Task Catalog_ReturnsOnlyPublicPlaces()
    {
        var page = await GetPageAsync();

        Assert.Equal(5, page.GetProperty("total").GetInt32());

        Assert.Equal(
            new[]
            {
                "test-gallery",
                "test-museum",
                "test-park",
                "test-cafe",
                "test-studio"
            },
            Slugs(page));
    }

    [Theory]
    [InlineData(0, "test-park")]
    [InlineData(500, "test-gallery,test-park")]
    [InlineData(600, "test-gallery,test-museum,test-park")]
    [InlineData(1000000, "test-gallery,test-museum,test-park")]
    public async Task Budget_UsesUpperPriceLimit(
        int budget,
        string expected)
    {
        var page = await GetPageAsync(
            $"?budget_max={budget}");

        Assert.Equal(
            expected.Split(','),
            Slugs(page));
    }

    [Theory]
    [InlineData(60, "test-gallery")]
    [InlineData(90, "test-gallery,test-museum,test-cafe")]
    [InlineData(120, "test-gallery,test-museum,test-park,test-cafe")]
    public async Task Duration_UsesUpperLimit(
        int duration,
        string expected)
    {
        var page = await GetPageAsync(
            $"?duration_max={duration}");

        Assert.Equal(
            expected.Split(','),
            Slugs(page));
    }

    [Theory]
    [InlineData("gallery")]
    [InlineData("GALLERY")]
    [InlineData("ГАЛЕРЕЯ")]
    [InlineData("%")]
    [InlineData("_")]
    public async Task Search_ReturnsLiteralMatches(string search)
    {
        var encoded = Uri.EscapeDataString(search);

        var page = await GetPageAsync($"?q={encoded}");

        Assert.Equal(
            new[] { "test-gallery" },
            Slugs(page));
    }

    [Fact]
    public async Task Categories_UseOrWithinGroup()
    {
        var page = await GetPageAsync(
            "?category=culture&category=food");

        Assert.Equal(
            new[]
            {
                "test-gallery",
                "test-museum",
                "test-cafe"
            },
            Slugs(page));
    }

    [Fact]
    public async Task Tags_UseAndBetweenGroups()
    {
        var page = await GetPageAsync(
            "?interest=quiet&interest=art&company=solo");

        Assert.Equal(
            new[]
            {
                "test-gallery",
                "test-museum",
                "test-studio"
            },
            Slugs(page));
    }

    [Fact]
    public async Task Tags_RespectTagKind()
    {
        var page = await GetPageAsync("?company=quiet");

        Assert.Empty(Slugs(page));
    }

    [Fact]
    public async Task Filters_CombineCorrectly()
    {
        var page = await GetPageAsync(
            "?category=culture&interest=quiet" +
            "&company=solo&budget_max=500&duration_max=60");

        Assert.Equal(
            new[] { "test-gallery" },
            Slugs(page));
    }

    [Fact]
    public async Task PriceSorting_UnknownUpperPriceGoesLast()
    {
        var page = await GetPageAsync("?sort=price_asc");

        Assert.Equal(
            new[]
            {
                "test-park",
                "test-gallery",
                "test-museum",
                "test-cafe",
                "test-studio"
            },
            Slugs(page));
    }

    [Fact]
    public async Task Pagination_ReturnsCorrectPageAndTotal()
    {
        var page = await GetPageAsync(
            "?page=2&page_size=2");

        Assert.Equal(
            2,
            page.GetProperty("page").GetInt32());

        Assert.Equal(
            2,
            page.GetProperty("pageSize").GetInt32());

        Assert.Equal(
            5,
            page.GetProperty("total").GetInt32());

        Assert.Equal(
            new[] { "test-park", "test-cafe" },
            Slugs(page));
    }

    [Fact]
    public async Task Pagination_ReturnsEmptyItemsBeyondLastPage()
    {
        var page = await GetPageAsync("?page=4&page_size=2");
        Assert.Equal(4, page.GetProperty("page").GetInt32());
        Assert.Equal(2, page.GetProperty("pageSize").GetInt32());
        Assert.Equal(5, page.GetProperty("total").GetInt32());
        Assert.Empty(Slugs(page));
    }

    [Theory]
    [InlineData("?category=unknown-category")]
    [InlineData("?company=unknown-company")]
    [InlineData("?interest=unknown-interest")]
    public async Task UnknownFilterSlug_ReturnsEmptyPage(string query)
    {
        var page = await GetPageAsync(query);
        Assert.Equal(0, page.GetProperty("total").GetInt32());
        Assert.Empty(Slugs(page));
    }

    [Fact]
    public async Task EmptySearch_ReturnsEmptyItems()
    {
        var page = await GetPageAsync(
            "?q=nonexistent-place");

        Assert.Empty(Slugs(page));

        Assert.Equal(
            0,
            page.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task Details_ReturnsPublicFields()
    {
        using var response = await Client.GetAsync(
            $"{CatalogUrl}/test-gallery");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore == true);

        var place = await response.Content
            .ReadFromJsonAsync<JsonElement>();

        Assert.Equal(
            "test-gallery",
            place.GetProperty("slug").GetString());

        Assert.Equal(
            "A Gallery",
            place.GetProperty("name").GetString());

        Assert.Equal(
            "FIXED",
            place.GetProperty("priceType").GetString());

        Assert.Equal(
            50000L,
            place.GetProperty("priceMaxKopecks").GetInt64());

        Assert.Equal(
            "Галерея 100%_",
            place.GetProperty("description").GetString());

        Assert.Equal(
            "https://example.com/source/test-gallery",
            place.GetProperty("officialSourceUrl").GetString());

        Assert.Equal(
            2,
            place.GetProperty("tags").GetArrayLength());

        Assert.Equal(
            0,
            place.GetProperty("media").GetArrayLength());

        Assert.False(place.TryGetProperty("authorId", out _));
        Assert.False(place.TryGetProperty("reviewDueAt", out _));
        Assert.False(place.TryGetProperty("publishedRevisionId", out _));
    }

    [Fact]
    public async Task UnknownPrice_RemainsNull()
    {
        using var response = await Client.GetAsync(
            $"{CatalogUrl}/test-studio");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var place = await response.Content
            .ReadFromJsonAsync<JsonElement>();

        Assert.Equal(
            "UNKNOWN",
            place.GetProperty("priceType").GetString());

        Assert.Equal(
            JsonValueKind.Null,
            place.GetProperty("priceMinKopecks").ValueKind);

        Assert.Equal(
            JsonValueKind.Null,
            place.GetProperty("priceMaxKopecks").ValueKind);
    }

    [Theory]
    [InlineData("test-hidden")]
    [InlineData("test-archived")]
    [InlineData("test-draft")]
    [InlineData("test-expired")]
    [InlineData("test-no-source")]
    [InlineData("test-incomplete")]
    [InlineData("nonexistent")]
    public async Task NonPublicPlace_ReturnsNotFound(
        string slug)
    {
        using var response = await Client.GetAsync(
            $"{CatalogUrl}/{slug}");

        await AssertProblemAsync(
            response,
            HttpStatusCode.NotFound,
            "NOT_FOUND");
    }

    [Theory]
    [InlineData("?budget_max=-1")]
    [InlineData("?budget_max=abc")]
    [InlineData("?budget_max=1000001")]
    [InlineData("?duration_max=0")]
    [InlineData("?duration_max=1441")]
    [InlineData("?page=0")]
    [InlineData("?page=1001")]
    [InlineData("?page_size=0")]
    [InlineData("?page_size=51")]
    [InlineData("?sort=invalid")]
    public async Task InvalidParameters_ReturnBadRequest(
        string query)
    {
        using var response = await Client.GetAsync(
            CatalogUrl + query);

        await AssertProblemAsync(
            response,
            HttpStatusCode.BadRequest,
            "VALIDATION_ERROR");
    }

    [Theory]
    [InlineData('a')]
    [InlineData(' ')]
    public async Task LongSearch_ReturnsBadRequest(char character)
    {
        var search = Uri.EscapeDataString(new string(character, 101));

        using var response = await Client.GetAsync(
            $"{CatalogUrl}?q={search}");

        await AssertProblemAsync(
            response,
            HttpStatusCode.BadRequest,
            "VALIDATION_ERROR");
    }

    private async Task<JsonElement> GetPageAsync(
        string query = "")
    {
        using var response = await Client.GetAsync(
            CatalogUrl + query);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        Assert.True(
            response.Headers.CacheControl?.NoStore == true);

        return await response.Content
            .ReadFromJsonAsync<JsonElement>();
    }

    private static string[] Slugs(JsonElement page)
    {
        return page
            .GetProperty("items")
            .EnumerateArray()
            .Select(item =>
                item.GetProperty("slug").GetString()
                    ?? throw new JsonException("Place slug must be a string."))
            .ToArray();
    }

    private static async Task AssertProblemAsync(
        HttpResponseMessage response,
        HttpStatusCode expectedStatus,
        string expectedCode)
    {
        Assert.Equal(expectedStatus, response.StatusCode);

        Assert.Equal(
            "application/problem+json",
            response.Content.Headers.ContentType?.MediaType);

        var problem = await response.Content
            .ReadFromJsonAsync<JsonElement>();

        Assert.Equal(
            (int)expectedStatus,
            problem.GetProperty("status").GetInt32());

        Assert.Equal(
            expectedCode,
            problem.GetProperty("code").GetString());

        Assert.False(
            string.IsNullOrWhiteSpace(
                problem.GetProperty("traceId").GetString()));

        Assert.False(problem.TryGetProperty("stackTrace", out _));
    }
}
