using System.Text;
using CityVibe.Api.Features.Identity.Entities;
using CityVibe.Api.Infrastructure.Persistence;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace CityVibe.Api.Features.Identity;

internal static class StaffProvisioning
{
    public static async Task<int> RunAsync(
        IServiceProvider services,
        string[] args)
    {
        if (args.Length != 3 || !StaffRoles.All.Contains(args[2]))
        {
            Console.Error.WriteLine(
                "Usage: provision-staff <username> <Editor|Moderator|Admin>");

            return 1;
        }

        if (Console.IsInputRedirected)
        {
            Console.Error.WriteLine("Interactive terminal required.");
            return 1;
        }

        var username = args[1];
        var role = args[2];

        await using var scope = services.CreateAsyncScope();

        var db = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();

        var users = scope.ServiceProvider
            .GetRequiredService<UserManager<ApplicationUser>>();

        var roles = scope.ServiceProvider
            .GetRequiredService<RoleManager<IdentityRole<Guid>>>();

        if ((await db.Database.GetPendingMigrationsAsync()).Any())
        {
            Console.Error.WriteLine("Apply pending migrations first.");
            return 1;
        }

        if (await users.FindByNameAsync(username) is not null)
        {
            Console.Error.WriteLine("User already exists.");
            return 1;
        }

        var password = ReadPassword("Password: ");
        var confirmation = ReadPassword("Confirm password: ");

        if (password != confirmation)
        {
            Console.Error.WriteLine("Passwords do not match.");
            return 1;
        }

        await using var transaction =
            await db.Database.BeginTransactionAsync();

        var roleCreation = await EnsureRolesAsync(roles);

        if (!roleCreation.Succeeded)
        {
            return Fail(roleCreation);
        }

        var creation = await CreateStaffUserAsync(
            users, username, password, role);

        if (!creation.Succeeded)
        {
            return Fail(creation);
        }

        await transaction.CommitAsync();

        Console.WriteLine($"Created user '{username}' with role '{role}'.");
        return 0;
    }

    private static async Task<IdentityResult> EnsureRolesAsync(
        RoleManager<IdentityRole<Guid>> roles)
    {
        foreach (var role in StaffRoles.All)
        {
            if (await roles.RoleExistsAsync(role))
            {
                continue;
            }

            var result = await roles.CreateAsync(
                new IdentityRole<Guid>(role));

            if (!result.Succeeded)
            {
                return result;
            }
        }

        return IdentityResult.Success;
    }

    private static async Task<IdentityResult> CreateStaffUserAsync(
        UserManager<ApplicationUser> users,
        string username,
        string password,
        string role)
    {
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            UserName = username,
            LockoutEnabled = true
        };

        var creation = await users.CreateAsync(user, password);

        if (!creation.Succeeded)
        {
            return creation;
        }

        return await users.AddToRoleAsync(user, role);
    }

    private static int Fail(IdentityResult result)
    {
        foreach (var error in result.Errors)
        {
            Console.Error.WriteLine(error.Code);
        }

        return 1;
    }

    private static string ReadPassword(string prompt)
    {
        Console.Write(prompt);

        var password = new StringBuilder();

        while (true)
        {
            var key = Console.ReadKey(intercept: true);

            if (key.Key == ConsoleKey.Enter)
            {
                Console.WriteLine();
                return password.ToString();
            }

            if (key.Key == ConsoleKey.Backspace)
            {
                if (password.Length > 0)
                {
                    password.Length--;
                }
            }
            else if (!char.IsControl(key.KeyChar))
            {
                password.Append(key.KeyChar);
            }
        }
    }
}
