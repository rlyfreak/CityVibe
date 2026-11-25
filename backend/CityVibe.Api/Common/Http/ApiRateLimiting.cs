using Microsoft.AspNetCore.RateLimiting;

namespace CityVibe.Api.Common.Http;

internal static class ApiRateLimiting
{
    public const string SearchEndpointName = "getPlaces";

    public static void UsePublicApiRateLimiting(this WebApplication app)
        => app.UseWhen(
            context => context.Request.Path.StartsWithSegments("/api/v1"),
            branch => branch.UseRateLimiter());

    public static void AddPublicApiRateLimiting(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        services.AddOptions<ApiRateLimitOptions>()
            .Bind(configuration.GetSection("RateLimiting"), binder => binder.ErrorOnUnknownConfiguration = true)
            .Validate(
                options => options.GeneralPermitLimit is > 0 and <= 120 &&
                    options.SearchPermitLimit is > 0 and <= 60 &&
                    options.SearchPermitLimit <= options.GeneralPermitLimit,
                "Rate limits must be positive, stay within 120 general and 60 search permits, " +
                "and the search limit must not exceed the general limit.")
            .Validate(
                options => options.MaxTrackedIps is > 0 and <= ApiRateLimitOptions.TrackedIpLimit,
                "RateLimiting:MaxTrackedIps must be between 1 and 16384.")
            .ValidateOnStart();

        services.AddSingleton<PublicApiRateLimiter>();
        services.AddRateLimiter(options => options.RejectionStatusCode = StatusCodes.Status429TooManyRequests);
        services.AddOptions<RateLimiterOptions>().Configure<PublicApiRateLimiter>((options, limiter) =>
        {
            options.GlobalLimiter = limiter;
            options.OnRejected = limiter.WriteRejectionAsync;
        });
    }
}

internal sealed class ApiRateLimitOptions
{
    internal const int TrackedIpLimit = 16_384;
    public int GeneralPermitLimit { get; set; } = 120;
    public int SearchPermitLimit { get; set; } = 60;
    public int MaxTrackedIps { get; set; } = TrackedIpLimit;
}
