using CityVibe.Api.Features.Catalog.Editing;
using CityVibe.Api.Features.Catalog.Entities;
using CityVibe.Api.Features.Identity;

namespace CityVibe.Api.Features.Catalog.Moderation;

internal sealed record ModerationTransition(
    string Action,
    RevisionStatus From,
    RevisionStatus To,
    string RequiredRole,
    bool RequiresReason)
{
    public static ModerationTransition Resolve(string action)
        => action switch
        {
            "submit" => new(
                action,
                RevisionStatus.Draft,
                RevisionStatus.PendingReview,
                StaffRoles.Editor,
                false),

            "take" => new(
                action,
                RevisionStatus.PendingReview,
                RevisionStatus.UnderReview,
                StaffRoles.Moderator,
                false),

            "approve" => new(
                action,
                RevisionStatus.UnderReview,
                RevisionStatus.Approved,
                StaffRoles.Moderator,
                true),

            "reject" => new(
                action,
                RevisionStatus.UnderReview,
                RevisionStatus.Rejected,
                StaffRoles.Moderator,
                true),

            "needs-info" => new(
                action,
                RevisionStatus.UnderReview,
                RevisionStatus.NeedsInfo,
                StaffRoles.Moderator,
                true),

            "publish" => new(
                action,
                RevisionStatus.Approved,
                RevisionStatus.Published,
                StaffRoles.Moderator,
                true),

            _ => throw CatalogEditException.Invalid(
                "action", "Unsupported moderation action.")
        };

    public void ValidateAuthor(Guid actorId, Guid authorId)
    {
        if ((Action == "submit" && actorId != authorId) ||
            ((Action is "approve" or "publish") && actorId == authorId))
        {
            throw new CatalogEditException(
                CatalogEditError.AccessDenied);
        }
    }

    public void ValidateStatus(RevisionStatus status)
    {
        if (status != From)
        {
            throw new CatalogEditException(
                CatalogEditError.InvalidTransition);
        }
    }

    public string? NormalizeReason(string? reason)
        => NormalizeReason(reason, RequiresReason);

    internal static string RequireReason(string? reason)
        => NormalizeReason(reason, true) ?? throw new InvalidOperationException("A required decision reason was not validated.");

    internal static string? NormalizeReason(
        string? reason,
        bool requiresReason)
    {
        if (!DraftValidation.IsText(reason, 2000))
        {
            throw CatalogEditException.Invalid(
                "reason", "Invalid reason.");
        }

        reason = reason?.Trim();

        if (string.IsNullOrEmpty(reason))
        {
            if (requiresReason)
            {
                throw CatalogEditException.Invalid(
                    "reason", "Reason is required.");
            }

            return null;
        }

        return reason;
    }
}
