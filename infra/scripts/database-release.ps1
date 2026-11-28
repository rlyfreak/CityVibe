param(
    [Parameter(Mandatory)][ValidateSet('backup', 'restore')][string]$Action,
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9_-]+$')][string]$Project,
    [Parameter(Mandatory)][string]$EnvFile,
    [Parameter(Mandatory)][string]$Archive
)

$ErrorActionPreference = 'Stop'
$composeFile = Join-Path $PSScriptRoot '../../compose.release.yaml'
$composeArgs = @('compose', '-p', $Project, '--env-file', (Resolve-Path -LiteralPath $EnvFile).Path, '-f', $composeFile)
$archivePath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Archive)
$checksumPath = "$archivePath.sha256"
$remote = '/tmp/cityvibe-' + [guid]::NewGuid().ToString('N') + '.dump'

function Invoke-Compose {
    & docker @composeArgs @args
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed (exit $LASTEXITCODE)." }
}

if ($Action -eq 'backup') {
    if ((Test-Path -LiteralPath $archivePath) -or (Test-Path -LiteralPath $checksumPath)) {
        throw 'Choose a new archive path.'
    }

    $temporary = "$archivePath.$([guid]::NewGuid().ToString('N')).partial"
    try {
        Invoke-Compose exec -T postgres sh -eu -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-privileges -f "$1"' backup $remote
        Invoke-Compose exec -T postgres pg_restore --list $remote | Out-Null
        Invoke-Compose cp "postgres:$remote" $temporary
        $hash = (Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash
        [IO.File]::Move($temporary, $archivePath)
        $checksum = [IO.File]::Open($checksumPath, [IO.FileMode]::CreateNew)
        try {
            $bytes = [Text.Encoding]::ASCII.GetBytes($hash + [Environment]::NewLine)
            $checksum.Write($bytes, 0, $bytes.Length)
        } finally {
            $checksum.Dispose()
        }
        Write-Output "Backup verified. SHA256 $hash"
    } finally {
        if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
        Invoke-Compose exec -T postgres rm -f -- $remote
    }
    return
}

$expected = (Get-Content -LiteralPath $checksumPath -Raw).Trim()
$actual = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash
if ($expected -ne $actual) { throw 'Archive SHA256 does not match.' }
if (Invoke-Compose ps --status running -q api) { throw 'Stop the API before restore.' }

$timer = [Diagnostics.Stopwatch]::StartNew()
try {
    $inventory = "SELECT count(*) FROM pg_namespace WHERE nspname NOT IN ('information_schema', 'public') AND left(nspname, 3) <> 'pg_' UNION ALL SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace"
    $counts = @(Invoke-Compose exec -T postgres sh -eu -c 'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "$1"' restore $inventory)
    if ($counts.Count -ne 2 -or $counts[0] -ne '0' -or $counts[1] -ne '0') {
        throw 'Restore requires a fresh database in a separate Compose project.'
    }
    Invoke-Compose cp $archivePath "postgres:$remote"
    Invoke-Compose exec -T postgres pg_restore --list $remote | Out-Null
    Invoke-Compose exec -T postgres sh -eu -c 'exec pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error --single-transaction --no-owner --no-privileges "$1"' restore $remote
    Write-Output "Restore completed in $([math]::Round($timer.Elapsed.TotalSeconds, 2)) seconds."
} finally {
    Invoke-Compose exec -T postgres rm -f -- $remote
}
