namespace CityVibe.Api.Features.Identity;

internal static class StaffRoles
{
    public const string Editor = "Editor";
    public const string Moderator = "Moderator";
    public const string Admin = "Admin";

    public static IReadOnlyList<string> All { get; } =
        [Editor, Moderator, Admin];

    public const string AnyStaff = Editor + "," + Moderator + "," + Admin;
}
