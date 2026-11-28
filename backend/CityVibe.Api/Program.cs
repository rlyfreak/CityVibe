
using CityVibe.Api.Common.Errors;
using CityVibe.Api.Common.Http;
using CityVibe.Api.Features.Catalog;
using CityVibe.Api.Features.Identity;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.EntityFrameworkCore;

var provisionStaff = args.Length > 0
    && args[0] == "provision-staff";

var migrate = args is ["migrate"];
var builder = WebApplication.CreateBuilder(
    provisionStaff || migrate ? Array.Empty<string>() : args);

builder.WebHost.ConfigureKestrel(options => options.AddServerHeader = false);

builder.Services.AddControllers()
    .ConfigureApiBehaviorOptions(options =>
    {
        options.InvalidModelStateResponseFactory =
            ApiProblems.Validation;

        options.SuppressMapClientErrors = true;
    });

builder.Services.AddOpenApi();

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddPublicApiRateLimiting(builder.Configuration);

builder.Services.AddDbContext<AppDbContext>(options =>
{
    var connectionString = builder.Configuration
        .GetConnectionString("DefaultConnection")
        ?? throw new InvalidOperationException(
            "Database connection string is missing.");

    options.UseNpgsql(connectionString);
});

builder.Services
    .AddHealthChecks()
    .AddDbContextCheck<AppDbContext>(
        name: "postgresql",
        tags: ["ready"],
        customTestQuery: async (db, cancellationToken) =>
            await db.Database.CanConnectAsync(cancellationToken) &&
            !(await db.Database.GetPendingMigrationsAsync(cancellationToken)).Any());

builder.Services.AddCityVibeIdentity(builder.Environment);
builder.Services.AddAdminCatalog();
var app = builder.Build();
if (provisionStaff)
{
    Environment.ExitCode =
        await StaffProvisioning.RunAsync(app.Services, args);

    await app.DisposeAsync();
    return;
}

if (migrate)
{
    await using var host = app;
    await using var scope = host.Services.CreateAsyncScope();
    await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
    return;
}

app.UseTrustedForwarding();

app.UseExceptionHandler(errorApp =>
{
    errorApp.Run(async context =>
    {
        const int status = StatusCodes.Status500InternalServerError;

        var problem = ApiProblems.FromStatus(context, status);

        context.Response.Headers.CacheControl = "no-store";

        await Results.Json(
            problem,
            contentType: "application/problem+json",
            statusCode: status)
            .ExecuteAsync(context);
    });
});

app.UseStatusCodePages(async statusContext =>
{
    var context = statusContext.HttpContext;

    if (!context.Request.Path.StartsWithSegments("/api/v1"))
    {
        return;
    }

    var status = context.Response.StatusCode;
    var problem = ApiProblems.FromStatus(context, status);

    context.Response.Headers.CacheControl = "no-store";

    await Results.Json(
        problem,
        contentType: "application/problem+json",
        statusCode: status)
        .ExecuteAsync(context);
});

app.UseRouting();
app.UsePublicApiRateLimiting();
app.UseAuthentication();
app.UseAuthorization();
app.UseMiddleware<AdminCsrfMiddleware>();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.MapControllers();

app.MapHealthChecks("/api/health", new HealthCheckOptions
{
    Predicate = _ => false
});

app.MapHealthChecks("/api/ready", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("ready")
});

app.Run();

public partial class Program { }
