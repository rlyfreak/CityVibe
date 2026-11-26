using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace CityVibe.Api.Features.Catalog.Editing;

internal static class CatalogVersion
{
    public static string ETag(Guid id, long version)
    {
        var value = string.Create(CultureInfo.InvariantCulture, $"{id:N}:{version}");
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(value));
        return $"\"{Convert.ToHexString(hash)}\"";
    }

    public static void RequireMatch(string? expected, Guid id, long version)
    {
        if (expected is null)
        {
            throw new CatalogEditException(CatalogEditError.PreconditionRequired);
        }

        if (!string.Equals(expected.Trim(), ETag(id, version), StringComparison.Ordinal))
        {
            throw new CatalogEditException(CatalogEditError.VersionConflict);
        }
    }
}
