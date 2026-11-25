using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace CityVibe.Tests.Integration.RateLimiting;

public sealed class RateLimitingConfigurationTests
{
    [Fact]
    public async Task ProductionDefaultsEnforceSixtySearchAndOneHundredTwentyGeneralAttempts()
    {
        using var factory = new ConfiguredApp();
        var server = factory.Server;
        for (var request = 0; request < 60; request++)
        {
            await AssertStatusAsync(server, "/api/v1/places", "?page=0", StatusCodes.Status400BadRequest);
        }
        await AssertStatusAsync(server, "/api/v1/places", "?page=0", StatusCodes.Status429TooManyRequests);

        for (var request = 0; request < 59; request++)
        {
            await AssertStatusAsync(server, "/api/v1/not-mapped", "", StatusCodes.Status404NotFound);
        }
        await AssertStatusAsync(server, "/api/v1/not-mapped", "", StatusCodes.Status429TooManyRequests);
    }

    [Theory]
    [InlineData("RateLimiting:GeneralPermitLimit", "0")]
    [InlineData("RateLimiting:GeneralPermitLimit", "121")]
    [InlineData("RateLimiting:GeneralPermitLimit", "59")]
    [InlineData("RateLimiting:SearchPermitLimit", "61")]
    [InlineData("RateLimiting:MaxTrackedIps", "0")]
    [InlineData("RateLimiting:MaxTrackedIps", "16385")]
    public void InvalidQuotaFailsAtStartup(string key, string value)
    {
        using var factory = new ConfiguredApp(key, value);
        Assert.Throws<OptionsValidationException>(() => factory.CreateClient());
    }

    [Theory]
    [InlineData("Production")]
    [InlineData("Testing")]
    public void ConfigurationCannotDisableLimiterEvenWithTestingEnvironmentLabel(string environment)
    {
        using var factory = new ConfiguredApp("RateLimiting:Enabled", "false", environment);
        var error = Assert.Throws<InvalidOperationException>(() => factory.CreateClient());
        Assert.Contains("Enabled", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("ForwardedHeaders_Enabled", "true", "Automatic forwarded headers are unsafe")]
    [InlineData("ReverseProxy:KnownProxies:0", "0.0.0.0", "explicit peer IP address")]
    [InlineData("ReverseProxy:KnownProxies:0", "192.0.2.0/24", "explicit peer IP address")]
    public void UnsafeProxyConfigurationFailsAtStartup(string key, string value, string message)
    {
        using var factory = new ConfiguredApp(key, value);
        var error = Assert.Throws<InvalidOperationException>(() => factory.CreateClient());
        Assert.Contains(message, error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ParallelRequestsCannotExceedEitherQuotaOrConsumeGeneralTwice()
    {
        using var factory = new ConfiguredApp();
        var server = factory.Server;
        var search = await SendInParallelAsync(server, 96, "/api/v1/places", "?page=0");
        Assert.Equal(60, search.Count(status => status == StatusCodes.Status400BadRequest));
        Assert.Equal(36, search.Count(status => status == StatusCodes.Status429TooManyRequests));

        var other = await SendInParallelAsync(server, 64, "/api/v1/not-mapped", "");
        Assert.Equal(24, other.Count(status => status == StatusCodes.Status404NotFound));
        Assert.Equal(40, other.Count(status => status == StatusCodes.Status429TooManyRequests));
    }

    [Fact]
    public async Task ExcessAddressesShareBoundedQuotaAndIdleRolloverDropsTrackedAddresses()
    {
        var clock = new WindowClock();
        using var factory = new ConfiguredApp(new Dictionary<string, string?>
        {
            ["RateLimiting:GeneralPermitLimit"] = "2",
            ["RateLimiting:SearchPermitLimit"] = "1",
            ["RateLimiting:MaxTrackedIps"] = "2"
        }, clock: clock);
        var server = factory.Server;
        var first = IPAddress.Parse("192.0.2.1");
        var second = IPAddress.Parse("192.0.2.2");
        var overflow = IPAddress.Parse("192.0.2.3");
        const string path = "/api/v1/not-mapped";

        Assert.Equal(404, await SendStatusAsync(server, path, "", first));
        Assert.Equal(404, await SendStatusAsync(server, path, "", second));
        Assert.Equal(404, await SendStatusAsync(server, path, "", overflow));
        Assert.Equal(404, await SendStatusAsync(server, path, "", IPAddress.Parse("192.0.2.4")));
        Assert.Equal(429, await SendStatusAsync(server, path, "", IPAddress.Parse("192.0.2.5")));
        Assert.Equal(404, await SendStatusAsync(server, path, "", first));
        Assert.Equal(429, await SendStatusAsync(server, path, "", first));

        var limiter = factory.Services.GetRequiredService<IOptions<RateLimiterOptions>>().Value.GlobalLimiter
            ?? throw new InvalidOperationException("Expected an enabled global limiter.");
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = first;
        Assert.NotNull(limiter.GetStatistics(context));
        context.Connection.RemoteIpAddress = overflow;
        Assert.Null(limiter.GetStatistics(context));

        clock.AdvanceWindow();
        context.Connection.RemoteIpAddress = first;
        Assert.Null(limiter.GetStatistics(context));
        context.Connection.RemoteIpAddress = second;
        Assert.Null(limiter.GetStatistics(context));
        Assert.Equal(404, await SendStatusAsync(server, path, "", overflow));
        context.Connection.RemoteIpAddress = overflow;
        Assert.NotNull(limiter.GetStatistics(context));
    }

    private static async Task<int[]> SendInParallelAsync(TestServer server, int count, string path, string query)
    {
        var start = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var requests = Enumerable.Range(0, count).Select(async _ =>
        {
            await start.Task;
            return await SendStatusAsync(server, path, query);
        }).ToArray();
        start.SetResult();
        return await Task.WhenAll(requests);
    }

    private static async Task AssertStatusAsync(TestServer server, string path, string query, int expected)
        => Assert.Equal(expected, await SendStatusAsync(server, path, query));

    private static async Task<int> SendStatusAsync(
        TestServer server,
        string path,
        string query,
        IPAddress? address = null)
    {
        address ??= IPAddress.Loopback;
        var context = await server.SendAsync(context =>
        {
            context.Connection.RemoteIpAddress = address;
            context.Request.Headers["X-Forwarded-For"] = "198.51.100.10";
            context.Request.Method = HttpMethods.Get;
            context.Request.Path = new PathString(path);
            context.Request.QueryString = new QueryString(query);
        });
        await using var body = context.Response.Body;
        Assert.Equal(address, context.Connection.RemoteIpAddress);
        return context.Response.StatusCode;
    }

    private sealed class ConfiguredApp(
        IReadOnlyDictionary<string, string?>? overrides = null,
        string environment = "Production",
        TimeProvider? clock = null) : WebApplicationFactory<Program>
    {
        public ConfiguredApp(string key, string value, string environment = "Production")
            : this(new Dictionary<string, string?> { [key] = value }, environment)
        {
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment(environment);
            var settings = new Dictionary<string, string?>
            {
                ["ConnectionStrings:DefaultConnection"] =
                    "Host=127.0.0.1;Port=1;Database=unused;Username=unused;Timeout=1;Pooling=false"
            };
            builder.ConfigureAppConfiguration((_, configuration) =>
            {
                configuration.AddInMemoryCollection(settings);
                if (overrides is not null)
                {
                    configuration.AddInMemoryCollection(overrides);
                }
            });
            builder.ConfigureTestServices(services => services.AddSingleton(clock ?? new FrozenClock()));
        }
    }

    private sealed class FrozenClock : TimeProvider
    {
        public override long GetTimestamp() => 0;
    }

    private sealed class WindowClock : TimeProvider
    {
        private long _ticks;
        private Action? _tick;

        public override long TimestampFrequency => TimeSpan.TicksPerSecond;

        public override long GetTimestamp() => _ticks;

        public override ITimer CreateTimer(
            TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
        {
            Assert.Equal(TimeSpan.FromMinutes(1), dueTime);
            Assert.Equal(TimeSpan.FromMinutes(1), period);
            _tick = () => callback(state);
            return base.CreateTimer(callback, state, Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
        }

        public void AdvanceWindow()
        {
            _ticks += TimeSpan.TicksPerMinute;
            var tick = _tick ?? throw new InvalidOperationException("Expected a registered cleanup timer.");
            tick();
        }
    }
}
