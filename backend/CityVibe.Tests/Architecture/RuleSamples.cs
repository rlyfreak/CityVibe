namespace CityVibe.Tests.Architecture.RuleSamples.Allowed.Common.Contracts
{
    internal interface ISharedType : FeaturesExtra.ISiblingType;
}

namespace CityVibe.Tests.Architecture.RuleSamples.Allowed.FeaturesExtra
{
    internal interface ISiblingType;
}

namespace CityVibe.Tests.Architecture.RuleSamples.Allowed.Features.First.Services
{
    internal interface IFirstModule : Common.Contracts.ISharedType, Second.Contracts.ISecondModule;
}

namespace CityVibe.Tests.Architecture.RuleSamples.Allowed.Features.Second.Contracts
{
    internal interface ISecondModule;
}

namespace CityVibe.Tests.Architecture.RuleSamples.Allowed.Infrastructure.Persistence
{
    internal interface IRepository : Common.Contracts.ISharedType;
}

namespace CityVibe.Tests.Architecture.RuleSamples.Forbidden.Common.Contracts
{
    internal interface ICoupledCommonType : Features.First.IFirstModule, Infrastructure.Persistence.IRepository;
}

namespace CityVibe.Tests.Architecture.RuleSamples.Forbidden.Features
{
    internal interface IUnassignedFeature;
}

namespace CityVibe.Tests.Architecture.RuleSamples.Forbidden.Features.First
{
    internal interface IFirstModule;
}

namespace CityVibe.Tests.Architecture.RuleSamples.Forbidden.Features.First.Services
{
    internal interface IFirstService : Second.Contracts.ISecondModule;
}

namespace CityVibe.Tests.Architecture.RuleSamples.Forbidden.Features.Second.Contracts
{
    internal interface ISecondModule;
}

namespace CityVibe.Tests.Architecture.RuleSamples.Forbidden.Features.Second.Services
{
    internal interface ISecondService : First.IFirstModule;
}

namespace CityVibe.Tests.Architecture.RuleSamples.Forbidden.Infrastructure.Persistence
{
    internal interface IRepository;
}
