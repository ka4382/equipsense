[CmdletBinding()]
param(
    [switch]$SkipDesktop,
    [switch]$SkipWeb,
    [switch]$E2E
)
. "$PSScriptRoot\common.ps1"
Assert-Installed
Push-Location -LiteralPath $root
try {
    Write-Host "=== Python lint & tests (ML + FastAPI) ===" -ForegroundColor Cyan
    Invoke-Checked $pythonExe @('-m', 'ruff', 'check', 'backend', 'ml', 'scripts')
    Invoke-Checked $pythonExe @('-m', 'pytest', 'ml/tests', 'backend/tests', '--cov=backend/app', '--cov-report=term-missing')

    if (-not $SkipDesktop) {
        Write-Host "=== .NET desktop build & xUnit tests ===" -ForegroundColor Cyan
        $dotnet = Join-Path $root '.dotnet\dotnet.exe'
        if (-not (Test-Path -LiteralPath $dotnet)) { $dotnet = 'dotnet.exe' }
        Invoke-Checked $dotnet @('build', 'EquipSense.slnx', '--no-restore', '-c', 'Release', '-m:1')
        Invoke-Checked $dotnet @('test', 'EquipSense.slnx', '--no-build', '-c', 'Release', '--verbosity', 'minimal')
    }

    if (-not $SkipWeb) {
        Write-Host "=== Frontend typecheck, lint & Vitest ===" -ForegroundColor Cyan
        Push-Location -LiteralPath $webRoot
        try {
            Invoke-Checked npm.cmd @('run', 'typecheck')
            Invoke-Checked npm.cmd @('run', 'lint')
            Invoke-Checked npm.cmd @('test')
            if ($E2E) {
                Invoke-Checked npm.cmd @('run', 'test:e2e')
            }
        } finally { Pop-Location }
    }

    Write-Host "All requested EquipSense verification suites passed." -ForegroundColor Green
} finally { Pop-Location }
