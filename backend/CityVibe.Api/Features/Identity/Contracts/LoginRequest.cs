using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace CityVibe.Api.Features.Identity.Contracts;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class LoginRequest
{
    [Required]
    [StringLength(256, MinimumLength = 1)]
    public string Username { get; init; } = string.Empty;

    [Required]
    [StringLength(256, MinimumLength = 1)]
    public string Password { get; init; } = string.Empty;
}
