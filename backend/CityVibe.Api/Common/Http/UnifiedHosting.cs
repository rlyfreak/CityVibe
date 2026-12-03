using System.Net;
using CityVibe.Api.Common.Errors;

namespace CityVibe.Api.Common.Http;

internal static class UnifiedHosting
{
    internal static void Configure(WebApplicationBuilder builder)
    {
        if (!builder.Configuration.GetValue<bool>("Hosting:RenderFreeEdge"))
        {
            return;
        }

        // Free Render web services have no private inbound traffic. Do not enable this
        // mode on a paid service, a self-hosted server, or a directly reachable port.
        if (!builder.Environment.IsProduction()
            || !builder.Configuration.GetValue<bool>("Hosting:ServeFrontend")
            || builder.Configuration["RENDER"] != "true"
            || builder.Configuration["RENDER_SERVICE_TYPE"] != "web"
            || builder.Configuration.GetSection("ReverseProxy:KnownProxies").GetChildren().Any()
            || builder.Configuration["RENDER_EXTERNAL_HOSTNAME"] is not { Length: > 0 } host
            || !host.EndsWith(".onrender.com", StringComparison.OrdinalIgnoreCase)
            || Uri.CheckHostName(host) != UriHostNameType.Dns
            || !int.TryParse(builder.Configuration["PORT"], out var port)
            || port is < 1 or > 65535)
        {
            throw new InvalidOperationException("Invalid Render Free Demo configuration.");
        }

        builder.Configuration["AllowedHosts"] = host;
        builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
    }

    internal static void UseRenderFreeEdge(this WebApplication app)
    {
        if (!app.Configuration.GetValue<bool>("Hosting:RenderFreeEdge"))
        {
            return;
        }

        app.Use(async (context, next) =>
        {
            // Render terminates TLS and redirects public HTTP to HTTPS. Cloudflare
            // overwrites CF-Connecting-IP; never use caller-controlled X-Forwarded-For.
            // Health probes can reach the app without public-edge headers.
            if (context.Request.Headers.TryGetValue("CF-Connecting-IP", out var value)
                && value.Count == 1
                && IPAddress.TryParse(value[0], out var address))
            {
                context.Connection.RemoteIpAddress = address;
                context.Request.Scheme = "https";
            }
            else if (context.Request.Path != "/api/health" && context.Request.Path != "/api/ready")
            {
                context.Response.StatusCode = StatusCodes.Status400BadRequest;
                return;
            }

            await next(context);
        });
    }

    internal static void UseUnifiedFrontend(this WebApplication app)
    {
        if (!app.Configuration.GetValue<bool>("Hosting:ServeFrontend"))
        {
            return;
        }

        var files = app.Environment.WebRootFileProvider;
        var index = files.GetFileInfo("index.html");
        if (!index.Exists)
        {
            throw new InvalidOperationException("Production frontend build is missing.");
        }

        app.Use(async (context, next) =>
        {
            context.Response.OnStarting(() =>
            {
                var headers = context.Response.Headers;
                headers["Referrer-Policy"] = "no-referrer";
                headers["X-Content-Type-Options"] = "nosniff";
                headers["X-Frame-Options"] = "DENY";
                headers["Content-Security-Policy"] = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
                return Task.CompletedTask;
            });
            if (context.Request.Path.StartsWithSegments("/api")
                && context.Request.ContentLength > 1024 * 1024)
            {
                context.Response.Headers.CacheControl = "no-store";
                await Results.Json(ApiProblems.FromStatus(context, 413),
                    contentType: "application/problem+json", statusCode: 413).ExecuteAsync(context);
                return;
            }
            await next(context);
        });

        // Never let an unknown API route, disabled asset, or missing static file
        // return the React index with HTTP 200.
        app.MapWhen(context => !context.Request.Path.StartsWithSegments("/api"), frontend =>
        {
            frontend.Use(async (context, next) =>
            {
                var path = context.Request.Path;
                if (path.StartsWithSegments("/fixtures") || path.StartsWithSegments("/swagger")
                    || path.StartsWithSegments("/openapi"))
                {
                    context.Response.StatusCode = StatusCodes.Status404NotFound;
                    return;
                }
                await next(context);
            });
            frontend.UseStaticFiles();
            frontend.Run(async context =>
            {
                var path = context.Request.Path;
                if ((!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method))
                    || Path.HasExtension(path.Value)
                    || path.StartsWithSegments("/assets") || path.StartsWithSegments("/brand"))
                {
                    context.Response.StatusCode = StatusCodes.Status404NotFound;
                    return;
                }

                context.Response.ContentType = "text/html; charset=utf-8";
                context.Response.Headers.CacheControl = "no-cache";
                context.Response.ContentLength = index.Length;
                if (!HttpMethods.IsHead(context.Request.Method))
                {
                    await context.Response.SendFileAsync(index, context.RequestAborted);
                }
            });
        });
    }
}
