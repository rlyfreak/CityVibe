$ErrorActionPreference = 'Stop'
$release = Join-Path $PSScriptRoot '../scripts'
$temp = [IO.Directory]::CreateDirectory((Join-Path ([IO.Path]::GetTempPath()) "cityvibe-preflight-$([guid]::NewGuid())")).FullName
$envFile = Join-Path $temp 'compose.env'
$occupiedArchive = Join-Path $temp 'existing.dump'
$occupiedSidecar = Join-Path $temp 'missing-archive.dump'
$missingParent = Join-Path $temp 'missing-directory/backup.dump'
$missingCa = Join-Path $temp 'missing.crt'
$fixtures = @($envFile, $occupiedArchive, "$occupiedSidecar.sha256")

# A deployment that has reached Docker could already take the running API offline.
function docker { throw 'Invalid input reached Docker.' }

function Assert-PreflightError([string]$Message, [scriptblock]$Action) {
    try {
        & $Action
        throw "Expected preflight error: $Message"
    } catch {
        if ($_.Exception.Message -ne $Message) { throw }
    }
}

try {
    foreach ($fixture in $fixtures) { Set-Content -LiteralPath $fixture -Value 'fixture' }
    $deploy = Join-Path $release 'deploy-release.ps1'
    $database = Join-Path $release 'database-release.ps1'
    $options = @{ Project = 'cityvibe-preflight'; EnvFile = $envFile; BaseUrl = 'https://localhost:8443' }
    foreach ($archive in @($occupiedArchive, $occupiedSidecar, $missingParent)) {
        $message = if ($archive -eq $missingParent) { 'The backup directory must exist.' } else { 'Choose a new archive path.' }
        Assert-PreflightError $message { & $deploy @options -BackupArchive $archive }
        Assert-PreflightError $message { & $database backup $options.Project $envFile $archive }
    }
    Assert-PreflightError 'The CA certificate file must exist.' { & $deploy @options -CaCertificate $missingCa }
    $options.BaseUrl = 'http://localhost:8443'
    Assert-PreflightError 'The release deployment requires HTTPS.' { & $deploy @options }
    Write-Output 'Invalid backup, CA and URL inputs were rejected before any Docker command.'
} finally {
    foreach ($fixture in $fixtures) {
        if (Test-Path -LiteralPath $fixture) { Remove-Item -LiteralPath $fixture }
    }
    [IO.Directory]::Delete($temp)
}
