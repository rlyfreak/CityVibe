using CityVibe.Api.Common.Errors;
using CityVibe.Api.Features.Identity.Contracts;
using CityVibe.Api.Features.Identity.Entities;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;

namespace CityVibe.Api.Features.Identity.Controllers;

[ApiController]
[Route("api/v1/admin/auth")]
[Authorize(Roles = StaffRoles.AnyStaff)]
public sealed class AuthController(
    IAntiforgery antiforgery,
    UserManager<ApplicationUser> users,
    SignInManager<ApplicationUser> signIn)
    : ControllerBase
{
    [AllowAnonymous]
    [HttpGet("csrf")]
    public ActionResult<CsrfDto> Csrf()
    {
        var token = antiforgery.GetAndStoreTokens(HttpContext).RequestToken
            ?? throw new InvalidOperationException(
                "Antiforgery request token was not generated.");

        return Ok(new CsrfDto(token));
    }

    [AllowAnonymous]
    [HttpPost("login")]
    public async Task<ActionResult<CurrentUserDto>> Login(
        LoginRequest request)
    {
        var user = await users.FindByNameAsync(request.Username);

        if (user is null)
        {
            return AuthenticationFailed();
        }

        var current = await DescribeUserAsync(user);

        if (current.Roles.Length == 0)
        {
            return AuthenticationFailed();
        }

        var result = await signIn.PasswordSignInAsync(
            user,
            request.Password,
            isPersistent: false,
            lockoutOnFailure: true);

        if (!result.Succeeded)
        {
            return AuthenticationFailed();
        }

        return Ok(current);
    }

    [HttpGet("me")]
    public async Task<ActionResult<CurrentUserDto>> Me()
    {
        var user = await users.GetUserAsync(User);

        if (user is null)
        {
            return AuthenticationFailed();
        }

        return Ok(await DescribeUserAsync(user));
    }

    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        var user = await users.GetUserAsync(User);

        if (user is not null)
        {
            var result = await users.UpdateSecurityStampAsync(user);

            if (!result.Succeeded)
            {
                await signIn.SignOutAsync();

                return ApiProblems.Create(
                    HttpContext,
                    StatusCodes.Status500InternalServerError,
                    "INTERNAL_ERROR",
                    "Internal server error");
            }
        }

        await signIn.SignOutAsync();

        return NoContent();
    }
    private async Task<CurrentUserDto> DescribeUserAsync(
    ApplicationUser user)
    {
        var roles = await users.GetRolesAsync(user);

        return new CurrentUserDto(
            user.Id,
            user.UserName ?? throw new InvalidOperationException(
                "Staff account has no username."),
            roles.Where(StaffRoles.All.Contains).ToArray());
    }

    private ObjectResult AuthenticationFailed()
    {
        return ApiProblems.Create(
            HttpContext,
            StatusCodes.Status401Unauthorized,
            "AUTH_REQUIRED",
            "Authentication required");
    }
}
