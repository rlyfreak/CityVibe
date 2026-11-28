using CityVibe.Api.Common.Errors;
using Microsoft.AspNetCore.Antiforgery;

namespace CityVibe.Api.Features.Identity;

internal sealed class AdminCsrfMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(
        HttpContext context,
        IAntiforgery antiforgery)
    {
        if (context.GetEndpoint() is null ||
            !context.Request.Path.StartsWithSegments(
                "/api/v1/admin",
                StringComparison.OrdinalIgnoreCase))
        {
            await next(context);
            return;
        }

        context.Response.Headers.CacheControl = "no-store";

        var method = context.Request.Method;

        if (HttpMethods.IsGet(method)
            || HttpMethods.IsHead(method)
            || HttpMethods.IsOptions(method))
        {
            await next(context);
            return;
        }

        if (!context.Request.Headers.TryGetValue(
                "X-CSRF-TOKEN", out var token)
            || token.Count != 1
            || string.IsNullOrWhiteSpace(token[0])
            || !await antiforgery.IsRequestValidAsync(context))
        {
            var problem = ApiProblems.Build(
                context,
                StatusCodes.Status403Forbidden,
                "CSRF_INVALID",
                "Invalid CSRF token");

            await Results.Json(
                problem,
                statusCode: StatusCodes.Status403Forbidden,
                contentType: "application/problem+json")
                .ExecuteAsync(context);

            return;
        }

        await next(context);
    }
}
