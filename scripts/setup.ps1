[CmdletBinding()]
param([switch]$SkipWeb,[switch]$SkipDesktop)
. "$PSScriptRoot\common.ps1"
Push-Location -LiteralPath $root
try {
    if (Get-LaunchEntries) { throw 'Stop the running project with .\scripts\stop.ps1 before setup.' }
    if (-not (Test-Path -LiteralPath $pythonExe)) {
        Write-Host 'Creating Python 3.11 environment...'
        if (Get-Command py.exe -ErrorAction SilentlyContinue) {
            Invoke-Checked py.exe @('-3.11','-m','venv','.venv')
        } else {
            Invoke-Checked python.exe @('-c','import sys; assert sys.version_info[:2] == (3,11), "Install Python 3.11"')
            Invoke-Checked python.exe @('-m','venv','.venv')
        }
    }
    Write-Host 'Installing pinned Python packages...'
    Invoke-Checked $pythonExe @('-m','pip','install','--disable-pip-version-check','--timeout','180','pip>=25.2')
    Invoke-Checked $pythonExe @('-m','pip','install','--timeout','180','--resume-retries','10','--only-binary=:all:','-r','backend/requirements.txt')
    Invoke-Checked $pythonExe @('-m','pip','check')
    Invoke-Checked $pythonExe @('-m','backend.app.bootstrap')
    if (-not $SkipDesktop) {
        & "$PSScriptRoot\install-dotnet.ps1"
        Invoke-Checked dotnet.exe @('restore','EquipSense.slnx','--locked-mode','--disable-parallel')
        Invoke-Checked dotnet.exe @('build','EquipSense.slnx','--no-restore','-c','Release','-m:1')
    }
    if (-not $SkipWeb) {
        Invoke-Checked node.exe @('-e','if(+process.versions.node.split(".")[0]<22) process.exit(1)')
        Push-Location -LiteralPath $webRoot
        try {
            Invoke-Checked npm.cmd @('ci','--no-fund','--no-audit','--fetch-retries=5')
            Invoke-Checked npm.cmd @('run','build')
        } finally { Pop-Location }
    }
    Write-Host 'Setup complete. Run .\scripts\train.ps1 then .\scripts\start.ps1'
} finally { Pop-Location }
