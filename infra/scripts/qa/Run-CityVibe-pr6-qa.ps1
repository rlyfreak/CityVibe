$ErrorActionPreference = "Stop"

# Run from the CityVibe repository root while backend and frontend are running.
# The backend must be connected to the separate QA Compose project / port.
if (-not (Test-Path "docker-compose.yml") -or -not (Test-Path "frontend/package.json")) {
    throw "Run this script from the CityVibe repository root."
}

$env:COMPOSE_PROJECT_NAME = "cityvibe-pr6-qa"
$env:POSTGRES_PORT = "55433"
$env:POSTGRES_DB = "cityvibe_pr6_qa"

$containerDatabase = docker compose exec -T postgres printenv POSTGRES_DB
if ($LASTEXITCODE -ne 0 -or ([string]$containerDatabase).Trim() -ne "cityvibe_pr6_qa") {
    throw "Isolated QA PostgreSQL is not running. Refusing to seed any other database."
}

$pgUser = docker compose exec -T postgres printenv POSTGRES_USER
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($pgUser)) {
    throw "Could not resolve the isolated QA database user."
}
$pgUser = ([string]$pgUser).Trim()

# Transfer the fixture bytes directly: preserves UTF-8 on Windows PowerShell.
docker compose cp "$PSScriptRoot/CityVibe-pr6-fixtures.sql" postgres:/tmp/cityvibe-pr6-fixtures.sql
if ($LASTEXITCODE -ne 0) { throw "Fixture copy failed." }

docker compose exec -T postgres psql -w -v ON_ERROR_STOP=1 -U "$pgUser" -d cityvibe_pr6_qa -f /tmp/cityvibe-pr6-fixtures.sql
if ($LASTEXITCODE -ne 0) { throw "Fixture seed failed. No existing data was overwritten." }

$catalog = Invoke-RestMethod "http://localhost:5100/api/v1/places"
$expected = @("test-gallery", "test-museum", "test-park", "test-cafe", "test-studio")
$missing = @($expected | Where-Object { $_ -notin $catalog.items.slug })
if ($catalog.total -ne 5 -or $missing.Count -ne 0) {
    throw "The live backend is not serving the expected five QA places. Check that it uses the isolated port 55433."
}

Write-Host "[OK] Isolated QA database: 5 publicly visible test places."
node "$PSScriptRoot/CityVibe-live-qa.mjs"
exit $LASTEXITCODE
