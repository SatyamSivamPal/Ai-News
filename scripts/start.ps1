# Starts the AI News dashboard in the background. Output goes to data\server.log, which starts afresh each time.
# Run hidden at Windows sign-in by the shortcut that install-startup.ps1 creates.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$port = if ($env:DASHBOARD_PORT) { $env:DASHBOARD_PORT } else { '4310' }

# Already running, for example started at sign-in: say so, and leave its log alone.
try {
  $answer = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 -Uri "http://127.0.0.1:$port/api/news"
  if ($answer.Content -match '"lastRefreshAt"') {
    Write-Output "Dashboard is already running at http://127.0.0.1:$port"
    exit 0
  }
} catch { } # nothing answers, so start it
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
