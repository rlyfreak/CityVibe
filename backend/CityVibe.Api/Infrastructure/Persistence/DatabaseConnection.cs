using Npgsql;

namespace CityVibe.Api.Infrastructure.Persistence;

internal static class DatabaseConnection
{
    internal static string Resolve(IConfiguration configuration)
    {
        if (configuration.GetConnectionString("DefaultConnection") is { Length: > 0 } connection)
        {
            return connection;
        }

        if (configuration["DATABASE_URL"] is { Length: > 0 } url)
        {
            // Render's Blueprint supplies an internal PostgreSQL URI, not an Npgsql connection string.
            if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)
                || uri.Scheme is not ("postgresql" or "postgres")
                || string.IsNullOrEmpty(uri.Host)
                || uri.Query.Length != 0 || uri.Fragment.Length != 0
                || uri.AbsolutePath.Length < 2)
            {
                throw new InvalidOperationException("Invalid PostgreSQL DATABASE_URL.");
            }

            var credentials = uri.UserInfo.Split(':', 2);
            if (credentials.Length != 2 || credentials.Any(string.IsNullOrEmpty))
            {
                throw new InvalidOperationException("Invalid PostgreSQL DATABASE_URL credentials.");
            }

            return new NpgsqlConnectionStringBuilder
            {
                Host = uri.Host,
                Port = uri.Port == -1 ? 5432 : uri.Port,
                Database = Uri.UnescapeDataString(uri.AbsolutePath[1..]),
                Username = Uri.UnescapeDataString(credentials[0]),
                Password = Uri.UnescapeDataString(credentials[1]),
                SslMode = SslMode.Require
            }.ConnectionString;
        }

        // Separate local Compose variables avoid interpolating passwords into connection syntax.
        if (configuration["Database:Host"] is { Length: > 0 } host)
        {
            return new NpgsqlConnectionStringBuilder
            {
                Host = host,
                Database = Required(configuration, "Database:Name"),
                Username = Required(configuration, "Database:User"),
                Password = Required(configuration, "Database:Password")
            }.ConnectionString;
        }

        throw new InvalidOperationException("Database connection string is missing.");
    }

    private static string Required(IConfiguration configuration, string key) =>
        configuration[key] is { Length: > 0 } value
            ? value
            : throw new InvalidOperationException($"Missing database setting: {key}.");
}
