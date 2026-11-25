using ArchUnitNET.xUnit;
using CityVibe.Api.Infrastructure.Persistence;
using static ArchUnitNET.Fluent.ArchRuleDefinition;
using static CityVibe.Tests.Architecture.ArchitectureRules;

namespace CityVibe.Tests.Architecture;

public sealed class ApiArchitectureTests
{
    [Fact]
    public void Architecture_model_contains_the_CityVibe_Api_application_and_persistence_types()
    {
        Assert.Equal("CityVibe.Api", ApiAssembly.GetName().Name);
        var apiTypes = Types().That().ResideInAssembly(ApiAssembly.GetName().FullName)
            .GetObjects(ApiModel).ToArray();

        Assert.Contains(apiTypes, type => type.FullName == typeof(Program).FullName);
        Assert.Contains(apiTypes, type => type.FullName == typeof(AppDbContext).FullName);
    }

    [Fact]
    public void Production_code_does_not_depend_on_the_test_project()
    {
        var apiName = ApiAssembly.GetName().Name;
        var testsName = TestsAssembly.GetName().Name;

        AssemblyMustNotDependOn(ApiAssembly, TestsAssembly).Check(ApiAndTestsModel);

        Assert.False(
            ApiAssembly.GetReferencedAssemblies().Any(reference => reference.Name == testsName),
            $"{apiName} has a compiled assembly reference to {testsName}. Only tests may reference production.");
    }

    [RequiresApiNamespaces(Common, Features)]
    public void Common_does_not_depend_on_features() =>
        CommonMustNotDependOn(Common, Features).Check(ApiModel);

    [RequiresApiNamespaces(Common, Infrastructure)]
    public void Common_does_not_depend_on_infrastructure() =>
        CommonMustNotDependOn(Common, Infrastructure).Check(ApiModel);

    [RequiresApiNamespaces(Features)]
    public void Feature_types_belong_to_a_named_module() =>
        FeaturesMustBelongToModules(Features).Check(ApiModel);

    [RequiresApiNamespaces(Features, 2)]
    public void Functional_modules_do_not_have_cyclic_dependencies() =>
        FeatureModulesMustBeAcyclic(Features).Check(ApiModel);
}
