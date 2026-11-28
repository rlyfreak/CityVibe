param(
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9_-]+$')][string]$Project,
    [Parameter(Mandatory)][string]$EnvFile,
    [Parameter(Mandatory)][uri]$BaseUrl,
    [string]$CaCertificate,
    [string]$BackupArchive
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'database-state.ps1')
. (Join-Path $PSScriptRoot 'backup-path.ps1')
$composeFile = Join-Path $PSScriptRoot '../../compose.release.yaml'
$composeArgs = @('compose', '-p', $Project, '--env-file', (Resolve-Path -LiteralPath $EnvFile).Path, '-f', $composeFile)
if ($BaseUrl.Scheme -ne 'https') { throw 'The release deployment requires HTTPS.' }
if ($CaCertificate) {
    if (!(Test-Path -LiteralPath $CaCertificate -PathType Leaf)) { throw 'The CA certificate file must exist.' }
    $CaCertificate = (Resolve-Path -LiteralPath $CaCertificate).Path
}
if ($BackupArchive) { $BackupArchive = Resolve-ReleaseBackupPath $BackupArchive }

function Invoke-Compose {
    & docker @composeArgs @args
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed (exit $LASTEXITCODE)." }
}

Invoke-Compose config --quiet
Invoke-Compose up -d --wait --no-recreate postgres
if (!$BackupArchive -and !(Test-ReleaseDatabaseEmpty $composeArgs)) {
    throw 'A deployment to an existing database requires -BackupArchive.'
}
Invoke-Compose stop api
if ($BackupArchive) {
    & (Join-Path $PSScriptRoot 'database-release.ps1') backup $Project $EnvFile $BackupArchive
}
Invoke-Compose run --rm --no-deps migrate
Invoke-Compose up -d api gateway
$smoke = Join-Path $PSScriptRoot 'smoke-release.ps1'
for ($attempt = 1; $attempt -le 6; $attempt++) {
    try {
        & $smoke -BaseUrl $BaseUrl -CaCertificate $CaCertificate
        return
    } catch {
        if ($attempt -eq 6) { throw }
        Start-Sleep -Seconds 2
    }
}
