using System.Net;
using System.Text.Json;
using CityVibe.Tests.Integration.Catalog;
using Microsoft.AspNetCore.Http;

namespace CityVibe.Tests.Integration.RateLimiting;

[Trait("Category", "PostgreSql")]
public sealed class PublicApiRateLimitingTests : IAsyncLifetime
{
    private const string Places = "/api/v1/places";
    private const string Categories = "/api/v1/categories";
    private const string Gallery = "/api/v1/places/test-gallery";
    private const string ClientIp = "192.0.2.10";
    private const string TrustedProxy = "192.0.2.90";
    private readonly ManualClock _clock = new();
    private readonly CatalogDatabaseFixture _fixture;

    public PublicApiRateLimitingTests()
    {
        _fixture = new CatalogDatabaseFixture(new Dictionary<string, string?>
        {
            ["RateLimiting:GeneralPermitLimit"] = "4",
            ["RateLimiting:SearchPermitLimit"] = "2",
            ["ReverseProxy:KnownProxies:0"] = TrustedProxy
        }, _clock);
    }

    public Task InitializeAsync() => _fixture.InitializeAsync();

    public Task DisposeAsync() => _fixture.DisposeAsync();

    [Fact]
    public async Task SearchRejectsAboveQuotaWithContractAndExecutesNoSql()
    {
        var initial = _fixture.SelectCount;
        await AssertStatusAsync(Places, StatusCodes.Status200OK);
        await AssertStatusAsync(Places, StatusCodes.Status200OK, query: "?q=Gallery");
        var before = _fixture.SelectCount;
        Assert.Equal(4, before - initial);

        var rejected = await SendAsync(Places);
        await using var body = rejected.Body;
        Assert.Equal(StatusCodes.Status429TooManyRequests, rejected.StatusCode);
        Assert.Equal("application/problem+json", rejected.ContentType?.Split(';')[0]);
        Assert.Equal("60", rejected.Headers.RetryAfter.ToString());
        Assert.Equal("no-store", rejected.Headers.CacheControl.ToString());
        using var json = await JsonDocument.ParseAsync(body);
        var problem = json.RootElement;
        Assert.Equal("about:blank", problem.GetProperty("type").GetString());
        Assert.Equal("Rate limit exceeded", problem.GetProperty("title").GetString());
        Assert.Equal(429, problem.GetProperty("status").GetInt32());
        Assert.Equal("RATE_LIMIT_EXCEEDED", problem.GetProperty("code").GetString());
        Assert.False(string.IsNullOrWhiteSpace(problem.GetProperty("traceId").GetString()));
        Assert.Equal(5, problem.EnumerateObject().Count());
        Assert.DoesNotContain(ClientIp, problem.GetRawText(), StringComparison.Ordinal);
        Assert.Equal(before, _fixture.SelectCount);
    }

    [Fact]
    public async Task SearchRejectionUsesOneGeneralPermitAndGeneralExhaustionBlocksEveryV1Endpoint()
    {
        await AssertStatusAsync(Places, StatusCodes.Status200OK);
        await AssertStatusAsync(Places + "/", StatusCodes.Status200OK);
        await AssertStatusAsync(Places, StatusCodes.Status429TooManyRequests);
        await AssertStatusAsync(Gallery, StatusCodes.Status200OK);
        var before = _fixture.SelectCount;
        await AssertStatusAsync(Categories, StatusCodes.Status429TooManyRequests);
        await AssertStatusAsync(Places, StatusCodes.Status429TooManyRequests);
        Assert.Equal(before, _fixture.SelectCount);
    }

    [Fact]
    public async Task DetailsAndDictionariesConsumeGeneralButNotSearchQuota()
    {
        await AssertStatusAsync(Gallery, StatusCodes.Status200OK);
        await AssertStatusAsync(Categories, StatusCodes.Status200OK);
        await AssertStatusAsync(Places, StatusCodes.Status200OK);
        await AssertStatusAsync(Places, StatusCodes.Status200OK);
        await AssertStatusAsync(Gallery, StatusCodes.Status429TooManyRequests);
    }

    [Fact]
    public async Task DifferentIpsHaveIndependentQuotasWhileNatUsersShareOne()
    {
        await AssertStatusAsync(Places, StatusCodes.Status200OK, cookie: "visitor=first");
        await AssertStatusAsync(Places, StatusCodes.Status200OK, cookie: "visitor=second");
        await AssertStatusAsync(Places, StatusCodes.Status429TooManyRequests, cookie: "visitor=third");
        await AssertStatusAsync(Places, StatusCodes.Status200OK, remoteIp: "192.0.2.11");
    }

    [Fact]
    public async Task UntrustedForwardedAddressesCannotChangeTheQuotaKey()
    {
        await AssertStatusAsync(Places, StatusCodes.Status200OK, forwardedFor: "198.51.100.1");
        await AssertStatusAsync(Places, StatusCodes.Status200OK, forwardedFor: "198.51.100.2");
        await AssertStatusAsync(Places, StatusCodes.Status429TooManyRequests, forwardedFor: "198.51.100.3");
    }

    [Fact]
    public async Task TrustedProxyUsesOnlyTheRightmostForwardedAddress()
    {
        const string first = "198.51.100.1";
        const string second = "198.51.100.2";
        await AssertStatusAsync(Places, StatusCodes.Status200OK, TrustedProxy, first);
        await AssertStatusAsync(Places, StatusCodes.Status200OK, "::ffff:" + TrustedProxy, $"203.0.113.1, {first}");
        await AssertStatusAsync(Places, StatusCodes.Status429TooManyRequests, TrustedProxy, $"203.0.113.2, {first}");
        await AssertStatusAsync(Places, StatusCodes.Status200OK, TrustedProxy, second);
    }

    [Fact]
    public async Task Ipv4AndMappedIpv6ShareQuota()
    {
        await AssertStatusAsync(Places, StatusCodes.Status200OK);
        await AssertStatusAsync(Places, StatusCodes.Status200OK, remoteIp: "::ffff:" + ClientIp);
        await AssertStatusAsync(Places, StatusCodes.Status429TooManyRequests);
    }

    [Fact]
    public async Task MissingPeerAddressUsesSharedFallbackAndIgnoresForwardedHeaders()
    {
        await AssertStatusAsync(Places, StatusCodes.Status200OK, remoteIp: null, forwardedFor: "198.51.100.1");
        await AssertStatusAsync(Places, StatusCodes.Status200OK, remoteIp: null, forwardedFor: "198.51.100.2");
        await AssertStatusAsync(Places, StatusCodes.Status429TooManyRequests, remoteIp: null, forwardedFor: "198.51.100.3");
        await AssertStatusAsync(Places, StatusCodes.Status200OK);
    }

    [Fact]
    public async Task HealthChecksNeitherConsumeQuotaNorGetRejectedWhenQuotaIsExhausted()
    {
        await AssertStatusAsync("/api/health", StatusCodes.Status200OK);
        await AssertStatusAsync("/api/ready", StatusCodes.Status200OK);
        for (var request = 0; request < 4; request++)
        {
            await AssertStatusAsync(Categories, StatusCodes.Status200OK);
        }
        await AssertStatusAsync(Categories, StatusCodes.Status429TooManyRequests);
        await AssertStatusAsync("/api/health", StatusCodes.Status200OK);
        await AssertStatusAsync("/api/ready", StatusCodes.Status200OK);
    }

    [Fact]
    public async Task RetryAfterFollowsRemainingWindowAndBothQuotasRecoverAtBoundary()
    {
        await AssertStatusAsync(Places, StatusCodes.Status200OK);
        await AssertStatusAsync(Places, StatusCodes.Status200OK);
        _clock.Advance(TimeSpan.FromSeconds(17.25));
        await AssertRetryAfterAsync("43");
        await AssertStatusAsync(Categories, StatusCodes.Status200OK);
        _clock.Advance(TimeSpan.FromSeconds(42));
        await AssertRetryAfterAsync("1");
        _clock.Advance(TimeSpan.FromMilliseconds(750));
        await AssertStatusAsync(Places, StatusCodes.Status200OK);
    }

    private async Task AssertRetryAfterAsync(string expected)
    {
        var response = await SendAsync(Places);
        await using var body = response.Body;
        Assert.Equal(StatusCodes.Status429TooManyRequests, response.StatusCode);
        Assert.Equal(expected, response.Headers.RetryAfter.ToString());
    }

    private async Task AssertStatusAsync(
        string path,
        int status,
        string? remoteIp = ClientIp,
        string? forwardedFor = null,
        string? query = null,
        string? cookie = null)
    {
        var response = await SendAsync(path, remoteIp, forwardedFor, query, cookie);
        await using var body = response.Body;
        Assert.Equal(status, response.StatusCode);
    }

    private async Task<HttpResponse> SendAsync(
        string path,
        string? remoteIp = ClientIp,
        string? forwardedFor = null,
        string? query = null,
        string? cookie = null)
    {
        var context = await _fixture.Server.SendAsync(context =>
        {
            context.Connection.RemoteIpAddress = remoteIp is null ? null : IPAddress.Parse(remoteIp);
            context.Request.Method = HttpMethods.Get;
            context.Request.Path = new PathString(path);
            context.Request.QueryString = new QueryString(query);
            if (forwardedFor is not null)
            {
                context.Request.Headers["X-Forwarded-For"] = forwardedFor;
            }
            if (cookie is not null)
            {
                context.Request.Headers.Cookie = cookie;
            }
        });
        return context.Response;
    }

    private sealed class ManualClock : TimeProvider
    {
        private long _ticks;

        public override long TimestampFrequency => TimeSpan.TicksPerSecond;

        public override long GetTimestamp() => Interlocked.Read(ref _ticks);

        public override DateTimeOffset GetUtcNow() => new(2026, 11, 25, 12, 0, 0, TimeSpan.Zero);

        public void Advance(TimeSpan elapsed) => Interlocked.Add(ref _ticks, elapsed.Ticks);
    }
}
