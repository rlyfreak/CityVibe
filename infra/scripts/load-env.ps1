
$ErrorActionPreference = "Stop"

$root = Resolve-Path (Join-Path $PSScriptRoot "../..")

Push-Location $root

try {
    if (-not (Test-Path ".env")) {
        throw "Missing .env. Create it from .env.example."
    }

    $json = docker compose config --format json

    if ($LASTEXITCODE -ne 0) {
        throw "Invalid Docker Compose configuration."
    }

    $config = $json | ConvertFrom-Json
    $db = $config.services.postgres.environment

    $port = $config.services.postgres.ports |
        Where-Object { $_.target -eq 5432 } |
        Select-Object -First 1

    if (-not $db.POSTGRES_PASSWORD -or -not $port.published) {
        throw "Incomplete PostgreSQL configuration."
    }

    function Quote-ConnectionValue($value) {
        '"' + ([string]$value).Replace('"', '""') + '"'
    }

    $env:ConnectionStrings__DefaultConnection = (
        "Host=127.0.0.1;Port={0};Database={1};Username={2};Password={3}" -f
        $port.published,
        (Quote-ConnectionValue $db.POSTGRES_DB),
        (Quote-ConnectionValue $db.POSTGRES_USER),
        (Quote-ConnectionValue $db.POSTGRES_PASSWORD)
    )

    Write-Host "[OK] CityVibe environment configured." `
        -ForegroundColor Green
}
finally {
    Pop-Location
}
