# Starts the dashboard hidden at every Windows sign-in, and puts an "AI News" link on the desktop.
# No administrator rights needed. Run remove-startup.ps1 to undo it.
param(
  [string]$StartupDir = [Environment]::GetFolderPath('Startup'),
  [string]$DesktopDir = [Environment]::GetFolderPath('Desktop'),
  # Only create the shortcuts; do not start the dashboard now
  [switch]$NoStart
)
$ErrorActionPreference = 'Stop'
$start = Join-Path $PSScriptRoot 'start.ps1'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut((Join-Path $StartupDir 'AI News Dashboard.lnk'))
$link.TargetPath = $powershell
$link.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$start`""
$link.WorkingDirectory = Split-Path -Parent $PSScriptRoot
$link.WindowStyle = 7 # minimised, so no window flashes up
$link.Description = 'Starts the AI News dashboard in the background'
$link.Save()

"[InternetShortcut]`r`nURL=http://127.0.0.1:4310/`r`n" | Set-Content -Path (Join-Path $DesktopDir 'AI News.url') -Encoding ascii -NoNewline
if (-not $NoStart) {
  # Start it now too, so the desktop link works before the next sign-in
  Start-Process -FilePath $powershell -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', "`"$start`"")
}
Write-Output 'The dashboard is starting, and will start each time you sign in to Windows. Open it with "AI News" on the desktop.'
