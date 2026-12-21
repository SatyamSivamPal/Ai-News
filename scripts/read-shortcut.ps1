# Prints what a shortcut runs: used by the tests.
param([Parameter(Mandatory)][string]$Path)
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($Path)
Write-Output "$($link.TargetPath) $($link.Arguments)"
