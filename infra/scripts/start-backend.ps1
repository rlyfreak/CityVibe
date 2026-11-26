$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "../..")

Push-Location $root
try {
    if (-not (Test-Path ".env")) {
        throw "Missing .env. Create it from .env.example and set a local PostgreSQL password."
    }

    docker compose up -d --wait postgres
    if ($LASTEXITCODE -ne 0) { throw "PostgreSQL startup failed." }

    . "$PSScriptRoot/load-env.ps1"

    dotnet restore backend/CityVibe.sln --locked-mode
    if ($LASTEXITCODE -ne 0) { throw "NuGet restore failed." }

    dotnet tool restore
    if ($LASTEXITCODE -ne 0) { throw "Local tool restore failed." }

    dotnet tool run dotnet-ef database update --project backend/CityVibe.Api
    if ($LASTEXITCODE -ne 0) { throw "Database migration failed. Backend was not started." }

    dotnet run --project backend/CityVibe.Api --no-restore
    if ($LASTEXITCODE -ne 0) { throw "Backend exited with an error." }
}
finally {
    Pop-Location
}
