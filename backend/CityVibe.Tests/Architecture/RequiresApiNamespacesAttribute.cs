using ArchModel = ArchUnitNET.Domain.Architecture;

namespace CityVibe.Tests.Architecture;

[AttributeUsage(AttributeTargets.Method)]
internal sealed class RequiresApiNamespacesAttribute : FactAttribute
{
    public RequiresApiNamespacesAttribute(params string[] requiredNamespaces)
    {
        var missing = MissingNamespaces(ArchitectureRules.ApiModel, requiredNamespaces);

        if (missing.Length > 0)
        {
            Skip = $"No CityVibe.Api types found in: {string.Join(", ", missing)}.";
        }
    }

    public RequiresApiNamespacesAttribute(string featuresNamespace, int minimumModules)
    {
        var moduleCount = ModuleCount(ArchitectureRules.ApiModel, featuresNamespace);

        if (moduleCount < minimumModules)
        {
            Skip = $"Expected at least {minimumModules} implemented feature modules under {featuresNamespace}; found {moduleCount}.";
        }
    }

    internal static string[] MissingNamespaces(ArchModel architecture, params string[] requiredNamespaces) =>
        requiredNamespaces
            .Where(ns => !ArchitectureRules.TypesInNamespace(ns).GetObjects(architecture).Any())
            .ToArray();

    internal static int ModuleCount(ArchModel architecture, string featuresNamespace) =>
        ArchitectureRules.FeatureModules(featuresNamespace).GetObjects(architecture).Count();
}
