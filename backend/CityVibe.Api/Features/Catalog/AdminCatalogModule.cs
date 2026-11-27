using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Editing;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Formatters;

namespace CityVibe.Api.Features.Catalog;

internal static class AdminCatalogModule
{
    public static void AddAdminCatalog(this IServiceCollection services)
    {
        services.AddScoped<AdminCatalog>();
        services.AddOptions<MvcOptions>().Configure<ILoggerFactory>((mvc, loggerFactory) =>
            mvc.InputFormatters.Insert(0, new AdminCatalogJsonFormatter(loggerFactory)));
    }

    private sealed class AdminCatalogJsonFormatter(ILoggerFactory loggerFactory)
        : SystemTextJsonInputFormatter(InputOptions(), loggerFactory.CreateLogger<SystemTextJsonInputFormatter>())
    {
        protected override bool CanReadType(Type type)
            => type == typeof(CreatePlaceRequest) || type == typeof(CreateRevisionRequest) ||
               type == typeof(UpdatePlaceRevisionRequest);

        private static JsonOptions InputOptions()
        {
            var options = new JsonOptions();
            var json = options.JsonSerializerOptions;
            json.AllowDuplicateProperties = false;
            json.PropertyNameCaseInsensitive = false;
            json.RespectNullableAnnotations = true;
            json.NumberHandling = JsonNumberHandling.Strict;
            json.TypeInfoResolver = (json.TypeInfoResolver ?? new DefaultJsonTypeInfoResolver()).WithAddedModifier(type =>
            {
                if (type.Type != typeof(UpdatePlaceRevisionRequest))
                {
                    return;
                }

                // PUT uses the draft schema with every editable member required.
                foreach (var property in type.Properties)
                {
                    property.IsRequired = true;
                }
            });
            return options;
        }
    }
}
