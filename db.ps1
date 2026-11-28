$envFile = Join-Path $PSScriptRoot '.env'
if (-not (Test-Path $envFile)) {
    Write-Error "Missing .env file. Copy .env.example to .env and set PGPASSWORD."
    exit 1
}

foreach ($rawLine in Get-Content $envFile) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith('#')) { continue }
    $parts = $line -split '=', 2
    if ($parts.Count -ne 2) { continue }
    $key = $parts[0].Trim()
    $val = $parts[1].Trim()
    if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
        if ($val.Length -ge 2) { $val = $val.Substring(1, $val.Length - 2) }
    }
    [Environment]::SetEnvironmentVariable($key, $val, 'Process')
}

if (-not $env:PGPASSWORD -or $env:PGPASSWORD -eq 'replace_with_your_supabase_db_password') {
    Write-Host "Set your Supabase password on line 5 of .env (PGPASSWORD=...), then re-run .\db.ps1" -ForegroundColor Yellow
    exit 1
}

& psql @args
exit $LASTEXITCODE
