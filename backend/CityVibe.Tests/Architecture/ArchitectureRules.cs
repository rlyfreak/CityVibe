using ArchUnitNET.Domain;
using ArchUnitNET.Fluent;
using ArchUnitNET.Fluent.Slices;
using ArchUnitNET.Loader;
using ArchModel = ArchUnitNET.Domain.Architecture;
using Assembly = System.Reflection.Assembly;
using static ArchUnitNET.Fluent.ArchRuleDefinition;

namespace CityVibe.Tests.Architecture;

internal static class ArchitectureRules
{
    internal const string Common = "CityVibe.Api.Common";
    internal const string Features = "CityVibe.Api.Features";
    internal const string Infrastructure = "CityVibe.Api.Infrastructure";

    internal static readonly Assembly ApiAssembly = typeof(Program).Assembly;
    internal static readonly Assembly TestsAssembly = typeof(ApiArchitectureTests).Assembly;

    internal static ArchModel ApiModel { get; } =
        new ArchLoader().LoadAssemblies(ApiAssembly).Build();

    internal static ArchModel ApiAndTestsModel { get; } =
        new ArchLoader().LoadAssemblies(ApiAssembly, TestsAssembly).Build();

    internal static IObjectProvider<IType> TypesInNamespace(string rootNamespace) =>
        Types().That().ResideInNamespaceOrBelow(rootNamespace)
            .As($"{rootNamespace} and its subnamespaces");

    internal static IArchRule CommonMustNotDependOn(string commonNamespace, string forbiddenNamespace) =>
        Types().That().Are(TypesInNamespace(commonNamespace))
            .Should().NotDependOnAny(TypesInNamespace(forbiddenNamespace))
            .Because("Common contains shared code and must stay independent of features and infrastructure");

    internal static IArchRule FeaturesMustBelongToModules(string featuresNamespace) =>
        Types().That().Are(TypesInNamespace(featuresNamespace))
            .Should().NotResideInNamespace(featuresNamespace)
            .Because($"each feature type belongs under {featuresNamespace}.<Module>");

    internal static GivenSlices FeatureModules(string featuresNamespace)
    {
        var prefix = featuresNamespace + ".";
        var creator = new SliceRuleCreator();
        creator.SetSliceAssignment(new SliceAssignment(
            type =>
            {
                var typeNamespace = type.Namespace.FullName;
                if (!typeNamespace.StartsWith(prefix, StringComparison.Ordinal))
                {
                    return SliceIdentifier.Ignore();
                }

                var module = typeNamespace[prefix.Length..].Split('.', 2)[0];
                return SliceIdentifier.Of(module);
            },
            $"feature modules under {featuresNamespace}"));

        return new GivenSlices(creator);
    }

    internal static IArchRule FeatureModulesMustBeAcyclic(string featuresNamespace) =>
        FeatureModules(featuresNamespace).Should().BeFreeOfCycles();

    internal static IArchRule AssemblyMustNotDependOn(Assembly source, Assembly forbidden) =>
        Types().That().ResideInAssembly(source.GetName().FullName)
            .Should().NotDependOnAny(Types().That().ResideInAssembly(forbidden.GetName().FullName))
            .Because("project dependencies must respect the production-to-test boundary");
}
