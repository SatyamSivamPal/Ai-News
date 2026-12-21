# Undoes install-startup.ps1: removes only its two shortcuts. A dashboard that is running keeps running until sign-out.
param(
  [string]$StartupDir = [Environment]::GetFolderPath('Startup'),
  [string]$DesktopDir = [Environment]::GetFolderPath('Desktop')
)
$ErrorActionPreference = 'Stop'
foreach ($file in @((Join-Path $StartupDir 'AI News Dashboard.lnk'), (Join-Path $DesktopDir 'AI News.url'))) {
  if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
}
Write-Output 'The dashboard will no longer start with Windows.'
