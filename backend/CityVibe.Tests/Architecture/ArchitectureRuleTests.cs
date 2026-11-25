using ArchUnitNET.Loader;
using ArchUnitNET.xUnit;
using static CityVibe.Tests.Architecture.ArchitectureRules;

namespace CityVibe.Tests.Architecture;

public sealed class ArchitectureRuleTests
{
    private const string Samples = "CityVibe.Tests.Architecture.RuleSamples";
    private const string Allowed = Samples + ".Allowed";
    private const string Forbidden = Samples + ".Forbidden";

    private static readonly ArchUnitNET.Domain.Architecture SampleModel =
        new ArchLoader().LoadAssemblies(TestsAssembly).Build();

    [Fact]
    public void Deferred_common_rule_activates_when_both_areas_have_types()
    {
        Assert.Contains(
            Samples + ".Missing",
            RequiresApiNamespacesAttribute.MissingNamespaces(
                SampleModel, Samples + ".Missing", Forbidden + ".Features"));

        Assert.Empty(RequiresApiNamespacesAttribute.MissingNamespaces(
            SampleModel, Forbidden + ".Common", Forbidden + ".Features"));

        var rule = CommonMustNotDependOn(Forbidden + ".Common", Forbidden + ".Features");
        Assert.Throws<FailedArchRuleException>(() => rule.Check(SampleModel));
    }

    [Fact]
    public void Deferred_cycle_rule_activates_when_second_module_appears()
    {
        Assert.Equal(0, RequiresApiNamespacesAttribute.ModuleCount(
            SampleModel, Samples + ".Missing.Features"));
        Assert.Equal(1, RequiresApiNamespacesAttribute.ModuleCount(
            SampleModel, Forbidden + ".Features.First"));
        Assert.Equal(2, RequiresApiNamespacesAttribute.ModuleCount(
            SampleModel, Forbidden + ".Features"));

        var rule = FeatureModulesMustBeAcyclic(Forbidden + ".Features");
        Assert.Throws<FailedArchRuleException>(() => rule.Check(SampleModel));
    }

    [Theory]
    [InlineData("Features", "FirstModule")]
    [InlineData("Infrastructure", "Repository")]
    public void Common_rule_reports_a_dependency_on_a_forbidden_type(string area, string targetType)
    {
        var rule = CommonMustNotDependOn(Forbidden + ".Common", Forbidden + "." + area);

        var failure = Assert.Throws<FailedArchRuleException>(() => rule.Check(SampleModel));

        Assert.Contains("CoupledCommonType", failure.Message);
        Assert.Contains(targetType, failure.Message);
    }

    [Theory]
    [InlineData("Features")]
    [InlineData("Infrastructure")]
    public void Common_rule_allows_dependencies_that_point_toward_common(string area) =>
        CommonMustNotDependOn(Allowed + ".Common", Allowed + "." + area).Check(SampleModel);

    [Fact]
    public void Common_rule_ignores_a_sibling_namespace_with_a_similar_name() =>
        CommonMustNotDependOn(Allowed + ".Common", Allowed + ".Features").Check(SampleModel);

    [Fact]
    public void Module_boundary_rule_reports_a_type_outside_any_module()
    {
        var rule = FeaturesMustBelongToModules(Forbidden + ".Features");

        var failure = Assert.Throws<FailedArchRuleException>(() => rule.Check(SampleModel));

        Assert.Contains("IUnassignedFeature", failure.Message);
    }

    [Fact]
    public void Module_boundary_rule_allows_types_in_nested_module_namespaces() =>
        FeaturesMustBelongToModules(Allowed + ".Features").Check(SampleModel);

    [Fact]
    public void Module_rule_reports_a_cycle_across_subnamespaces_of_two_modules()
    {
        var rule = FeatureModulesMustBeAcyclic(Forbidden + ".Features");

        var failure = Assert.Throws<FailedArchRuleException>(() => rule.Check(SampleModel));

        Assert.Contains("First", failure.Message);
        Assert.Contains("Second", failure.Message);
    }

    [Fact]
    public void Module_rule_allows_a_one_way_dependency_between_modules()
    {
        var featuresNamespace = Allowed + ".Features";

        Assert.Equal(2, FeatureModules(featuresNamespace).GetObjects(SampleModel).Count());
        FeatureModulesMustBeAcyclic(featuresNamespace).Check(SampleModel);
    }

    [Fact]
    public void Assembly_rule_detects_a_known_reference_when_its_direction_is_forbidden()
    {
        var rule = AssemblyMustNotDependOn(TestsAssembly, ApiAssembly);

        var failure = Assert.Throws<FailedArchRuleException>(() => rule.Check(ApiAndTestsModel));

        Assert.Contains("HealthCheckTests", failure.Message);
        Assert.Contains("Program", failure.Message);
    }
}
