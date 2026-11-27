using CityVibe.Api.Features.Identity.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Authentication.Cookies;

namespace CityVibe.Api.Features.Identity;

internal static class IdentityModule
{
    private static async Task ValidateSessionAsync(
    CookieValidatePrincipalContext context)
    {
        var signIn = context.HttpContext.RequestServices
            .GetRequiredService<SignInManager<ApplicationUser>>();

        var user = await signIn.ValidateSecurityStampAsync(
            context.Principal);

        if (user is null)
        {
            context.RejectPrincipal();
            await signIn.SignOutAsync();
            return;
        }

        context.ReplacePrincipal(
            await signIn.CreateUserPrincipalAsync(user));
    }
    public static void AddCityVibeIdentity(
        this IServiceCollection services,
        IWebHostEnvironment environment)
    {
        services
            .AddIdentity<ApplicationUser, IdentityRole<Guid>>(options =>
            {
                options.Password.RequiredLength = 12;
                options.Password.RequireDigit = true;
                options.Password.RequireUppercase = true;
                options.Password.RequireLowercase = true;
                options.Password.RequireNonAlphanumeric = true;

                options.Lockout.AllowedForNewUsers = true;
                options.Lockout.MaxFailedAccessAttempts = 5;
                options.Lockout.DefaultLockoutTimeSpan =
                    TimeSpan.FromMinutes(15);
            })
            .AddEntityFrameworkStores<AppDbContext>();

        services.ConfigureApplicationCookie(options =>
        {
            options.Events.OnValidatePrincipal = ValidateSessionAsync;
            options.Cookie.Name = "cityvibe_session";
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Strict;
            options.Cookie.SecurePolicy = environment.IsDevelopment()
                ? CookieSecurePolicy.SameAsRequest
                : CookieSecurePolicy.Always;

            options.ExpireTimeSpan = TimeSpan.FromHours(8);
            options.SlidingExpiration = false;

            options.Events.OnRedirectToLogin = context =>
            {
                context.Response.StatusCode =
                    StatusCodes.Status401Unauthorized;

                return Task.CompletedTask;
            };

            options.Events.OnRedirectToAccessDenied = context =>
            {
                context.Response.StatusCode =
                    StatusCodes.Status403Forbidden;

                return Task.CompletedTask;
            };
        });


        services.AddAntiforgery(options =>
            {
                options.HeaderName = "X-CSRF-TOKEN";
                options.Cookie.Name = "cityvibe_csrf";
                options.Cookie.HttpOnly = true;
                options.Cookie.SameSite = SameSiteMode.Strict;
                options.Cookie.SecurePolicy = environment.IsDevelopment()
                    ? CookieSecurePolicy.SameAsRequest
                    : CookieSecurePolicy.Always;
            });
        services.AddAuthorization();
    }
}
