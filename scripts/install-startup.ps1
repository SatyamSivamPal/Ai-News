# Starts the dashboard hidden at every Windows sign-in, and puts an "AI News" link on the desktop.
# No administrator rights needed. Run remove-startup.ps1 to undo it.
param(
  [string]$StartupDir = [Environment]::GetFolderPath('Startup'),
  [string]$DesktopDir = [Environment]::GetFolderPath('Desktop')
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
Write-Output 'The dashboard will start when you sign in to Windows. Open it with "AI News" on the desktop.'
