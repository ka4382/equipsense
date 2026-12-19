$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$pythonExe = Join-Path $root '.venv\Scripts\python.exe'
$webRoot = Join-Path $root 'frontend'
$desktopExe = Join-Path $root 'desktop\EquipSense.Desktop\bin\Release\net10.0-windows\EquipSense.Desktop.exe'
$runtime = Join-Path $root '.runtime'
$manifest = Join-Path $runtime 'processes.json'
$env:OMP_NUM_THREADS = '2'
$env:OPENBLAS_NUM_THREADS = '2'
$env:MKL_NUM_THREADS = '2'
$env:NEXT_TELEMETRY_DISABLED = '1'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_NOLOGO = '1'
$env:DOTNET_PROCESSOR_COUNT = '2'
$env:MSBUILDDISABLENODEREUSE = '1'
if (-not $env:DOTNET_CLI_HOME) {
    $env:DOTNET_CLI_HOME = Join-Path $root '.local-desktop\dotnet-home'
}
$env:PYTHONUTF8 = '1'

function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed (exit $LASTEXITCODE). Check the output above." }
}

function Assert-Installed {
    if (-not (Test-Path -LiteralPath $pythonExe)) { throw 'Run .\scripts\setup.ps1 first (Python environment missing).' }
}

function Get-TrackedProcess {
    param($Entry)
    $proc = Get-Process -Id $Entry.pid -ErrorAction SilentlyContinue
    if ($proc -and ($proc.StartTime.ToUniversalTime().Ticks.ToString() -eq $Entry.started) -and
        ($proc.Path -eq $Entry.path)) { return $proc }
}

function Get-LaunchEntries {
    if (Test-Path -LiteralPath $manifest) {
        $entries = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
        foreach ($entry in $entries) {
            if ($entry -and (Get-TrackedProcess $entry)) { $entry }
        }
    }
}

function Stop-EquipSenseInstances {
    param([array]$Entries)
    [array]::Reverse($Entries)
    foreach ($entry in $Entries) {
        $proc = Get-TrackedProcess $entry
        if (-not $proc) { continue }
        if ($entry.name -eq 'desktop') {
            [void]$proc.CloseMainWindow()
            if ($proc.WaitForExit(3000)) { continue }
        }
        # The Windows venv launcher may have a child interpreter. Restrict
        # shutdown to this exact recorded process and its server children.
        if ($entry.name -in @('api','web')) {
            $children = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($proc.Id)"
            foreach ($child in $children) {
                if ($child.Name -in @('python.exe','node.exe') -and $child.CreationDate -ge $proc.StartTime.AddSeconds(-1)) {
                    Stop-Process -Id $child.ProcessId -ErrorAction SilentlyContinue
                }
            }
        }
        if (-not $proc.HasExited) { Stop-Process -InputObject $proc -ErrorAction SilentlyContinue }
        [void]$proc.WaitForExit(4000)
        Write-Host "Stopped EquipSense $($entry.name)."
    }
}
