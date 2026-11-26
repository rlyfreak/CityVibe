using CityVibe.Api.Common.Errors;
using CityVibe.Api.Features.Catalog.Editing;
using Microsoft.AspNetCore.Mvc.Filters;

namespace CityVibe.Api.Features.Catalog.Controllers;

internal sealed class AdminCatalogProblemsAttribute : ExceptionFilterAttribute
{
    public override void OnException(ExceptionContext context)
    {
        if (context.Exception is not CatalogEditException error)
        {
            return;
        }

        var status = error.Error switch
        {
            CatalogEditError.InvalidInput => StatusCodes.Status400BadRequest,
            CatalogEditError.NotFound => StatusCodes.Status404NotFound,
            CatalogEditError.AccessDenied => StatusCodes.Status403Forbidden,
            CatalogEditError.SlugConflict or CatalogEditError.InvalidTransition => StatusCodes.Status409Conflict,
            CatalogEditError.VersionConflict => StatusCodes.Status412PreconditionFailed,
            CatalogEditError.PreconditionRequired => StatusCodes.Status428PreconditionRequired,
            _ => throw new InvalidOperationException("Unknown catalog error.")
        };

        var problem = error.Error == CatalogEditError.SlugConflict
            ? ApiProblems.Build(context.HttpContext, status, "SLUG_CONFLICT", "Slug already exists")
            : ApiProblems.FromStatus(context.HttpContext, status);

        if (error.Field is { } field)
        {
            problem.Extensions["errors"] = new Dictionary<string, string[]> { [field] = [error.Message] };
        }

        context.Result = ApiProblems.ToResult(problem);
    }
}
