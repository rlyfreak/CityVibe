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

function Assert-Response([string]$Path, [string]$Status, [switch]$CheckContentPolicy) {
    $includeHeaders = @()
    if ($CheckContentPolicy) { $includeHeaders = @('--include') }
    $response = @(& $curl --silent --show-error --max-time 15 @tls @includeHeaders --write-out '\n%{http_code}' "$base$Path")
    if ($LASTEXITCODE -ne 0 -or $response.Count -lt 1 -or $response[-1] -ne $Status) {
        throw "Unexpected response for $Path. Expected HTTP $Status."
    }
    if ($CheckContentPolicy) {
        $headers = @($response | Select-String '^Content-Security-Policy:\s*(.+)$')
        if ($headers.Count -ne 1) { throw "Expected one Content-Security-Policy for $Path." }
        $policy = $headers[0].Matches[0].Groups[1].Value -split ';' | ForEach-Object { $_.Trim() }
        $required = @(
            "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:",
            "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"
        )
        if (Compare-Object $required $policy) { throw "Unexpected Content-Security-Policy for $Path." }
    }
    Write-Host "HTTP $Status $Path"
    $response | Select-Object -SkipLast 1
}

Assert-Response '/' 200 -CheckContentPolicy | Out-Null
Assert-Response '/admin/login' 200 -CheckContentPolicy | Out-Null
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
