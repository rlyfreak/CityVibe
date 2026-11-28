function Resolve-ReleaseBackupPath([string]$Archive) {
    $archivePath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Archive)
    if ((Test-Path -LiteralPath $archivePath) -or (Test-Path -LiteralPath "$archivePath.sha256")) {
        throw 'Choose a new archive path.'
    }
    $parent = [IO.Path]::GetDirectoryName($archivePath)
    if (!$parent -or !(Test-Path -LiteralPath $parent -PathType Container)) {
        throw 'The backup directory must exist.'
    }
    return $archivePath
}
