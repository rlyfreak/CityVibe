function Test-ReleaseDatabaseEmpty([string[]]$ComposeArgs) {
    $probe = @'
has_large_objects=$(psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT EXISTS (SELECT FROM pg_catalog.pg_largeobject_metadata)")
if [ "$has_large_objects" != f ]; then
    printf 'Large objects exist\n'
    exit 0
fi

schema=$(mktemp)
trap 'rm -f -- "$schema"' EXIT
pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --schema-only --format=custom --lock-wait-timeout=5s --file="$schema"
pg_restore --list "$schema"
'@

    $inventory = @(& docker @ComposeArgs exec -T postgres sh -eu -c ($probe -replace "`r`n", "`n"))
    if ($LASTEXITCODE -ne 0) { throw 'Could not check whether the release database is empty.' }

    # The archive list prefixes metadata with a semicolon and leaves object entries uncommented.
    $objects = $inventory | Where-Object { $_ -notmatch '^;' -and ![string]::IsNullOrWhiteSpace($_) }
    return !$objects
}
