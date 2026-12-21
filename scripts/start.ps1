# Starts the AI News dashboard in the background. Output goes to data\server.log, which starts afresh each time.
# Run hidden at Windows sign-in by the shortcut that install-startup.ps1 creates.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$data = if ($env:DASHBOARD_DATA_DIR) { $env:DASHBOARD_DATA_DIR } else { Join-Path $root 'data' }
New-Item -ItemType Directory -Force -Path $data | Out-Null
$log = Join-Path $data 'server.log'
Set-Location $root
[IO.File]::WriteAllText($log, "Starting at $(Get-Date -Format s)`r`n")
# cmd writes the programs' output as it is; PowerShell 5.1 would turn it into UTF-16.
if (-not (Test-Path (Join-Path $root 'dist\index.html'))) {
  cmd /c "npm run build >> `"$log`" 2>&1"
}
cmd /c "node --use-system-ca server\main.ts >> `"$log`" 2>&1"
exit $LASTEXITCODE
