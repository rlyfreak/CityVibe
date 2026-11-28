param(
    [Parameter(Mandatory)][uri]$BaseUrl,
    [string]$CaCertificate
)

$ErrorActionPreference = 'Stop'
if ($BaseUrl.Scheme -ne 'https') { throw 'The release smoke requires HTTPS.' }
$base = $BaseUrl.AbsoluteUri.TrimEnd('/')
$curl = (Get-Command curl.exe, curl -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (!$curl) { throw 'curl is required.' }
$tls = @()
if ($CaCertificate) { $tls = @('--cacert', (Resolve-Path -LiteralPath $CaCertificate).Path) }

function Assert-Response([string]$Path, [string]$Status) {
    $response = @(& $curl --silent --show-error --max-time 15 @tls --write-out '\n%{http_code}' "$base$Path")
    if ($LASTEXITCODE -ne 0 -or $response.Count -lt 1 -or $response[-1] -ne $Status) {
        throw "Unexpected response for $Path. Expected HTTP $Status."
    }
    Write-Host "HTTP $Status $Path"
    $response | Select-Object -SkipLast 1
}

Assert-Response '/' 200 | Out-Null
Assert-Response '/admin/login' 200 | Out-Null
Assert-Response '/brand/logo-round.png' 200 | Out-Null
Assert-Response '/api/health' 200 | Out-Null
Assert-Response '/api/ready' 200 | Out-Null
$config = (Assert-Response '/api/v1/config' 200 | Out-String) | ConvertFrom-Json
if ($config.city.slug -ne 'belgorod' -or $config.features.events -ne $false) {
    throw 'Unexpected live configuration.'
}
$null = (Assert-Response '/api/v1/places' 200 | Out-String) | ConvertFrom-Json
Assert-Response '/api/v1/admin/auth/csrf' 200 | Out-Null
Assert-Response '/api/v1/admin/auth/me' 401 | Out-Null
Assert-Response '/api/v1/media/00000000-0000-4000-8000-000000000001' 404 | Out-Null
Assert-Response '/api/v1/admin/media' 404 | Out-Null
Assert-Response '/api/v1/events' 404 | Out-Null
Assert-Response '/fixtures/config.json' 404 | Out-Null
