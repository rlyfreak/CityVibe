
using Microsoft.AspNetCore.Mvc;

namespace CityVibe.Api.Common.Errors;

internal static class ApiProblems
{
    public static ProblemDetails Build(
        HttpContext context,
        int status,
        string code,
        string title)
    {
        var problem = new ProblemDetails
        {
            Type = "about:blank",
            Title = title,
            Status = status
        };

        problem.Extensions["code"] = code;
        problem.Extensions["traceId"] = context.TraceIdentifier;

        return problem;
    }

    public static ObjectResult Create(
        HttpContext context,
        int status,
        string code,
        string title)
    {
        return ToResult(Build(context, status, code, title));
    }

    public static ObjectResult Validation(ActionContext context)
    {
        context.HttpContext.Response.Headers.CacheControl = "no-store";

        var errors = context.ModelState
            .Where(x => x.Value?.Errors.Count > 0)
            .ToDictionary(
                x => x.Key,
                _ => new[] { "Invalid value" });

        var problem = Build(
            context.HttpContext,
            StatusCodes.Status400BadRequest,
            "VALIDATION_ERROR",
            "Validation failed");

        problem.Extensions["errors"] = errors;

        return ToResult(problem);
    }

    public static ProblemDetails FromStatus(
        HttpContext context,
        int status)
    {
        var (code, title) = status switch
        {
            400 => ("VALIDATION_ERROR", "Validation failed"),
            401 => ("AUTH_REQUIRED", "Authentication required"),
            403 => ("ACCESS_DENIED", "Access denied"),
            404 => ("NOT_FOUND", "Resource not found"),
            409 => ("INVALID_TRANSITION", "Conflict"),
            412 => ("VERSION_CONFLICT", "Version conflict"),
            413 => ("PAYLOAD_TOO_LARGE", "Payload too large"),
            415 => ("UNSUPPORTED_MEDIA_TYPE", "Unsupported media type"),
            428 => ("PRECONDITION_REQUIRED", "Precondition required"),
            429 => ("RATE_LIMIT_EXCEEDED", "Rate limit exceeded"),
            500 => ("INTERNAL_ERROR", "Internal server error"),
            503 => ("SERVICE_UNAVAILABLE", "Service unavailable"),
            _ => ("HTTP_ERROR", "Request failed")
        };

        return Build(context, status, code, title);
    }

    internal static ObjectResult ToResult(ProblemDetails problem)
    {
        var result = new ObjectResult(problem)
        {
            StatusCode = problem.Status
        };

        result.ContentTypes.Add("application/problem+json");

        return result;
    }
}
