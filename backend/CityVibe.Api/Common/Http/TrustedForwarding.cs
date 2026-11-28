using System.Net;
using Microsoft.AspNetCore.HttpOverrides;

namespace CityVibe.Api.Common.Http;

internal static class TrustedForwarding
{
    public static void UseTrustedForwarding(this WebApplication app)
    {
        if (app.Configuration.GetValue<bool>("ForwardedHeaders_Enabled") ||
            string.Equals(Environment.GetEnvironmentVariable("ASPNETCORE_FORWARDEDHEADERS_ENABLED"),
                "true", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(Environment.GetEnvironmentVariable("DOTNET_FORWARDEDHEADERS_ENABLED"),
                "true", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException(
                "Automatic forwarded headers are unsafe. Configure ReverseProxy:KnownProxies instead.");
        }

        var proxies = app.Configuration.GetSection("ReverseProxy:KnownProxies").Get<string[]>() ?? [];
        var options = new ForwardedHeadersOptions
        {
            ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto,
            ForwardLimit = 1
        };
        options.KnownIPNetworks.Clear();
        options.KnownProxies.Clear();

        foreach (var value in proxies)
        {
            if (!IPAddress.TryParse(value, out var proxy) ||
                IPAddress.Any.Equals(proxy) || IPAddress.IPv6Any.Equals(proxy) ||
                IPAddress.Any.MapToIPv6().Equals(proxy))
            {
                throw new InvalidOperationException("Each known proxy must be an explicit peer IP address.");
            }

            options.KnownProxies.Add(proxy.IsIPv4MappedToIPv6 ? proxy.MapToIPv4() : proxy);
        }

        if (options.KnownProxies.Count > 0)
        {
            app.UseWhen(
                context => context.Connection.RemoteIpAddress is not null,
                branch => branch.UseForwardedHeaders(options));
        }
    }
}
