[CmdletBinding()]
param([switch]$PublishReports)
. "$PSScriptRoot\common.ps1"
Assert-Installed
Push-Location -LiteralPath $root
try {
    if (Get-LaunchEntries) { throw 'Run .\scripts\stop.ps1 before replacing the model.' }
    $parameters = @('-m','ml.train')
    if ($PublishReports) { $parameters += '--publish-reports' }
    Invoke-Checked $pythonExe $parameters
} finally { Pop-Location }
