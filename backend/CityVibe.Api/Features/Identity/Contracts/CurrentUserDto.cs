namespace CityVibe.Api.Features.Identity.Contracts;

public sealed record CurrentUserDto(
    Guid Id,
    string Username,
    string[] Roles);
