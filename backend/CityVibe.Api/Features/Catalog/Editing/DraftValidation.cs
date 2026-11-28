using System.Diagnostics.CodeAnalysis;
using System.Text.RegularExpressions;
using CityVibe.Api.Features.Catalog.Contracts;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Catalog.Editing;

internal static partial class DraftValidation
{
    private const long MaxMoney = 9_007_199_254_740_991;
    private const string HttpsPrefix = "https://";

    [GeneratedRegex(@"\A[a-z0-9]+(?:-[a-z0-9]+)*\z", RegexOptions.NonBacktracking)]
    private static partial Regex SlugPattern();

    [GeneratedRegex(@"[^\x00-\x7F]+", RegexOptions.NonBacktracking)]
    private static partial Regex NonAsciiUrlText();

    public static void ValidateSlug(string slug)
    {
        Require(slug.Length <= 100 && SlugPattern().IsMatch(slug), "slug");
    }

    public static async Task<PriceType> ValidateAsync(
        AppDbContext db, PlaceDraftInput draft, CancellationToken cancellationToken)
    {
        Require(draft.Name is { Length: > 0 } && IsText(draft.Name, 150), "name");
        Require(IsText(draft.Description, 2000), "description");
        Require(IsText(draft.Address, 300), "address");
        Require(IsText(draft.OpeningHours, 500), "openingHours");
        Require(IsText(draft.AgeLabel, 10), "ageLabel");
        Require(draft.WebsiteUrl is null || IsHttpsUrl(draft.WebsiteUrl), "websiteUrl");
        Require(draft.MapUrl is null || IsHttpsUrl(draft.MapUrl), "mapUrl");
        Require(ValidDuration(draft), "durationMinMinutes", "Provide both durations in ascending order, or neither.");
        var priceType = ValidatePrice(draft);
        ValidateSources(draft.Sources);
        Require(draft.Media.Length == 0, "media", "Only an empty media array is supported.");
        await ValidateReferencesAsync(db, draft, cancellationToken);
        return priceType;
    }

    internal static bool IsText(string? text, int maxLength)
        => text is null || (!text.Contains('\0') && text.EnumerateRunes().Take(maxLength + 1).Count() <= maxLength);

    public static DateTimeOffset? ReviewDeadline(DateTimeOffset? checkedAt)
    {
        Require(checkedAt is null || checkedAt <= DateTimeOffset.MaxValue.AddDays(-CatalogFreshness.Days),
            "checkedAt", "The review deadline is outside the supported date-time range.");
        return checkedAt?.AddDays(CatalogFreshness.Days);
    }

    private static bool IsHttpsUrl(string value)
        => value.StartsWith(HttpsPrefix, StringComparison.Ordinal) &&
           Uri.IsWellFormedUriString(value, UriKind.Absolute) &&
           Uri.TryCreate(value, UriKind.Absolute, out var uri) &&
           uri.Host.Length > 0 && !value.Any(char.IsWhiteSpace) && !value.Contains('\0');

    [return: NotNullIfNotNull(nameof(value))]
    public static string? EscapeHttpsUrlText(string? value)
    {
        if (value is null || !value.StartsWith(HttpsPrefix, StringComparison.Ordinal))
        {
            return value;
        }

        var authorityEnd = value.IndexOfAny(['/', '?', '#'], HttpsPrefix.Length);
        if (authorityEnd < 0 || !value.AsSpan(authorityEnd).ContainsAnyExceptInRange('\0', '\x7F') ||
            !IsHttpsUrl(value))
        {
            return value;
        }

        // Keep the original authority and escapes. Only encode IRI text in the path, query and fragment.
        return value[..authorityEnd] + NonAsciiUrlText().Replace(
            value[authorityEnd..], match => Uri.EscapeDataString(match.Value));
    }

    private static bool ValidDuration(PlaceDraftInput draft)
        => (draft.DurationMinMinutes, draft.DurationMaxMinutes) switch
        {
            (null, null) => true,
            ({ } min, { } max) => min > 0 && max >= min,
            _ => false
        };

    private static PriceType ValidatePrice(PlaceDraftInput draft)
    {
        var min = draft.PriceMinKopecks;
        var max = draft.PriceMaxKopecks;
        Require(min is null or (>= 0 and <= MaxMoney), "priceMinKopecks");
        Require(max is null or (>= 0 and <= MaxMoney), "priceMaxKopecks");

        return draft.PriceType switch
        {
            "UNKNOWN" when min is null && max is null => PriceType.Unknown,
            "FREE" when min == 0 && max == 0 => PriceType.Free,
            "FIXED" when min is not null && min == max => PriceType.Fixed,
            "RANGE" when min is not null && max is not null && min <= max => PriceType.Range,
            "FROM" when min is not null && max is null => PriceType.From,
            _ => throw CatalogEditException.Invalid("priceType", "The amounts must match the selected price type.")
        };
    }

    private static void ValidateSources(IReadOnlyList<ContentSourceInput?> sources)
    {
        for (var i = 0; i < sources.Count; i++)
        {
            var source = sources[i];
            if (source is null)
            {
                throw CatalogEditException.Invalid($"sources[{i}]");
            }

            Require(IsHttpsUrl(source.SourceUrl), $"sources[{i}].sourceUrl");
            Require(IsText(source.SourceType, 50), $"sources[{i}].sourceType");
            Require(IsText(source.EvidenceNote, 2000), $"sources[{i}].evidenceNote");
        }
    }

    private static async Task ValidateReferencesAsync(
        AppDbContext db, PlaceDraftInput draft, CancellationToken cancellationToken)
    {
        var tagIds = draft.TagIds;
        Require(tagIds.Distinct().Count() == tagIds.Length, "tagIds");
        if (draft.CategoryId is { } categoryId &&
            !await db.Categories.AnyAsync(x => x.Id == categoryId, cancellationToken))
        {
            throw CatalogEditException.Invalid("categoryId", "Category does not exist.");
        }

        if (tagIds.Length != 0 &&
            await db.Tags.CountAsync(x => tagIds.Contains(x.Id), cancellationToken) != tagIds.Length)
        {
            throw CatalogEditException.Invalid("tagIds", "One or more tags do not exist.");
        }
    }

    private static void Require(bool condition, string field, string message = "Invalid value")
    {
        if (!condition)
        {
            throw CatalogEditException.Invalid(field, message);
        }
    }
}
