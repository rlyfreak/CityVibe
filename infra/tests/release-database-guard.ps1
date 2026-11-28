param([string]$PostgresImage = 'postgres:17')

$ErrorActionPreference = 'Stop'
$release = Join-Path $PSScriptRoot '../scripts'
. (Join-Path $release 'database-state.ps1')
$composeFile = Join-Path $PSScriptRoot '../../compose.release.yaml'
$runId = [guid]::NewGuid().ToString('N').Substring(0, 12)
$temp = Join-Path ([IO.Path]::GetTempPath()) "cityvibe-db-guard-$runId"
New-Item -ItemType Directory -Path $temp | Out-Null
$dbEnv = Join-Path $temp 'postgres.env'
$apiEnv = Join-Path $temp 'api.env'
$envFile = Join-Path $temp 'compose.env'
$archive = Join-Path $temp 'empty.dump'
@('POSTGRES_USER=cityvibe_guard', 'POSTGRES_DB=cityvibe_guard', "POSTGRES_PASSWORD=$runId") | Set-Content -LiteralPath $dbEnv
Set-Content -LiteralPath $apiEnv -Value 'ASPNETCORE_ENVIRONMENT=Production'
@(
    "CITYVIBE_POSTGRES_IMAGE=$PostgresImage"
    "CITYVIBE_API_IMAGE=$PostgresImage"
    "CITYVIBE_GATEWAY_IMAGE=$PostgresImage"
    "CITYVIBE_POSTGRES_ENV_FILE=$dbEnv"
    "CITYVIBE_API_ENV_FILE=$apiEnv"
    "CITYVIBE_TLS_DIR=$temp"
    'CITYVIBE_ALLOWED_HOSTS=localhost'
    'CITYVIBE_BIND=127.0.0.1'
) | Set-Content -LiteralPath $envFile

$fixtures = [ordered]@{
    function = 'CREATE FUNCTION public.guard_marker() RETURNS integer LANGUAGE sql AS $$ SELECT 42 $$'
    large_object = 'SELECT pg_catalog.lo_create(0)'
}

foreach ($fixture in $fixtures.GetEnumerator()) {
    $project = "cityvibe-guard-$runId-$($fixture.Key)"
    $compose = @('compose', '-p', $project, '--env-file', $envFile, '-f', $composeFile)
    try {
        & docker @compose up -d --wait --pull never postgres
        if ($LASTEXITCODE -ne 0) { throw 'Could not start the fixture database.' }
        if (!(Test-ReleaseDatabaseEmpty $compose)) { throw 'The fresh fixture database was rejected.' }
        if (!(Test-Path -LiteralPath $archive)) {
            & (Join-Path $release 'database-release.ps1') backup $project $envFile $archive
        }

        & docker @compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U cityvibe_guard -d cityvibe_guard -Atc $fixture.Value
        if ($LASTEXITCODE -ne 0) { throw "Could not create $($fixture.Key) fixture." }

        try {
            & (Join-Path $release 'database-release.ps1') restore $project $envFile $archive
            throw "Restore proceeded on a database containing a $($fixture.Key)."
        } catch {
            if ($_.Exception.Message -ne 'Restore requires a fresh database in a separate Compose project.') { throw }
        }

        try {
            & (Join-Path $release 'deploy-release.ps1') -Project $project -EnvFile $envFile -BaseUrl https://localhost:1
            throw "Deploy without backup proceeded on a database containing a $($fixture.Key)."
        } catch {
            if ($_.Exception.Message -ne 'A deployment to an existing database requires -BackupArchive.') { throw }
        }

        Write-Output "Restore and deployment guards passed for $($fixture.Key)."
    } finally {
        & docker @compose stop postgres
        if ($LASTEXITCODE -ne 0) { Write-Warning "Could not stop test database in $project." }
    }
}
