using System.Globalization;
using System.Net;
using System.Threading.RateLimiting;
using CityVibe.Api.Common.Errors;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace CityVibe.Api.Common.Http;

internal sealed class PublicApiRateLimiter : PartitionedRateLimiter<HttpContext>
{
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(1);
    private static readonly object RejectionKey = new();

    private readonly TimeProvider _clock;
    private readonly long _startedAt;
    private readonly ApiRateLimitOptions _options;
    private readonly ITimer _cleanupTimer;
    private readonly Dictionary<IPAddress, ClientQuotas> _clients = new();
    private ClientQuotas? _overflow;
    private long _activeWindow;
    private bool _disposed;

    public PublicApiRateLimiter(IOptions<ApiRateLimitOptions> options, TimeProvider clock)
    {
        _clock = clock;
        _startedAt = clock.GetTimestamp();
        _options = options.Value;
        _cleanupTimer = clock.CreateTimer(_ => ExpireWindow(), null, Window, Window);
    }

    public override RateLimiterStatistics? GetStatistics(HttpContext resource)
    {
        var address = GetAddress(resource);
        lock (_clients)
        {
            ObjectDisposedException.ThrowIf(_disposed, this);
            var quotas = address is null ? _overflow : _clients.GetValueOrDefault(address);
            return quotas?.General.GetStatistics();
        }
    }

    protected override RateLimitLease AttemptAcquireCore(HttpContext resource, int permitCount)
    {
        var address = GetAddress(resource);
        var search = HttpMethods.IsGet(resource.Request.Method) &&
            resource.GetEndpoint()?.Metadata.GetMetadata<IEndpointNameMetadata>()?.EndpointName ==
                ApiRateLimiting.SearchEndpointName;

        lock (_clients)
        {
            ObjectDisposedException.ThrowIf(_disposed, this);
            RotateWindow();
            var quotas = GetOrAdmit(address);
            var lease = quotas.General.AttemptAcquire(permitCount);

            if (lease.IsAcquired && search)
            {
                // Fixed-window permits are not refunded. Every API attempt uses one general permit.
                lease.Dispose();
                lease = quotas.Search.AttemptAcquire(permitCount);
            }

            if (!lease.IsAcquired)
            {
                resource.Items[RejectionKey] = new Rejection(lease, _activeWindow);
            }

            return lease;
        }
    }

    protected override ValueTask<RateLimitLease> AcquireAsyncCore(
        HttpContext resource,
        int permitCount,
        CancellationToken cancellationToken)
    {
        // ASP.NET Core retries a failed synchronous acquire via AcquireAsync.
        // There is no queue, so reuse the decision instead of charging the request twice.
        return resource.Items[RejectionKey] is Rejection rejected
            ? new(rejected.Lease)
            : new(AttemptAcquireCore(resource, permitCount));
    }

    internal ValueTask WriteRejectionAsync(OnRejectedContext rejected, CancellationToken cancellationToken)
    {
        var context = rejected.HttpContext;
        const int status = StatusCodes.Status429TooManyRequests;
        var elapsedTicks = _clock.GetElapsedTime(_startedAt).Ticks;
        var windowIndex = context.Items[RejectionKey] is Rejection rejectedAttempt
            ? rejectedAttempt.WindowIndex
            : elapsedTicks / Window.Ticks;
        var remainingTicks = (windowIndex + 1) * Window.Ticks - elapsedTicks;
        var retryAfter = Math.Max(1, Math.Ceiling((double)remainingTicks / TimeSpan.TicksPerSecond));

        context.Response.Headers.RetryAfter = retryAfter.ToString(CultureInfo.InvariantCulture);
        context.Response.Headers.CacheControl = "no-store";
        return new ValueTask(Results.Json(
            ApiProblems.FromStatus(context, status),
            contentType: "application/problem+json",
            statusCode: status).ExecuteAsync(context));
    }

    private static IPAddress? GetAddress(HttpContext context)
        => context.Connection.RemoteIpAddress is { IsIPv4MappedToIPv6: true } mapped
            ? mapped.MapToIPv4()
            : context.Connection.RemoteIpAddress;

    // Admission, quota consumption, and rollover share the same lock. An admitted
    // address is kept until rollover so exhaustion cannot free a slot or reset its quota.
    private ClientQuotas GetOrAdmit(IPAddress? address)
    {
        if (address is null)
        {
            return _overflow ??= CreateQuotas();
        }

        if (_clients.TryGetValue(address, out var quotas))
        {
            return quotas;
        }

        if (_clients.Count >= _options.MaxTrackedIps)
        {
            return _overflow ??= CreateQuotas();
        }

        quotas = CreateQuotas();
        _clients.Add(address, quotas);
        return quotas;
    }

    private void ExpireWindow()
    {
        lock (_clients)
        {
            if (!_disposed)
            {
                RotateWindow();
            }
        }
    }

    private void RotateWindow()
    {
        var window = _clock.GetElapsedTime(_startedAt).Ticks / Window.Ticks;
        if (window != _activeWindow)
        {
            ClearClients();
            _activeWindow = window;
        }
    }

    private void ClearClients()
    {
        foreach (var quotas in _clients.Values)
        {
            quotas.Dispose();
        }
        _clients.Clear();
        _overflow?.Dispose();
        _overflow = null;
    }

    private ClientQuotas CreateQuotas()
        => new(Create(_options.GeneralPermitLimit), Create(_options.SearchPermitLimit));

    // The whole set is replaced at the shared boundary. Individual timers could
    // otherwise replenish a bucket independently of the shared monotonic window.
    private static FixedWindowRateLimiter Create(int permits)
        => new(new FixedWindowRateLimiterOptions
        {
            PermitLimit = permits,
            QueueLimit = 0,
            Window = Window,
            AutoReplenishment = false
        });

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _cleanupTimer.Dispose();
            DisposeClients();
        }
    }

    protected override async ValueTask DisposeAsyncCore()
    {
        await _cleanupTimer.DisposeAsync();
        DisposeClients();
    }

    private void DisposeClients()
    {
        lock (_clients)
        {
            _disposed = true;
            ClearClients();
        }
    }

    private readonly record struct Rejection(RateLimitLease Lease, long WindowIndex);

    private sealed class ClientQuotas(FixedWindowRateLimiter general, FixedWindowRateLimiter search) : IDisposable
    {
        public FixedWindowRateLimiter General { get; } = general;
        public FixedWindowRateLimiter Search { get; } = search;

        public void Dispose()
        {
            General.Dispose();
            Search.Dispose();
        }
    }
}
