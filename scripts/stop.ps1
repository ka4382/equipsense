[CmdletBinding()]
param()
. "$PSScriptRoot\common.ps1"
$entries = @(Get-LaunchEntries)
if (-not $entries.Count) { Write-Host 'No running processes recorded for this checkout.'; return }
Stop-EquipSenseInstances $entries
if (Get-LaunchEntries) { throw 'A recorded process is still running. Retry stop.ps1.' }
'[]' | Set-Content -LiteralPath $manifest
