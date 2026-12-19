[CmdletBinding(DefaultParameterSetName='All')]
param(
    [Parameter(ParameterSetName='Web')][switch]$WebOnly,
    [Parameter(ParameterSetName='Desktop')][switch]$DesktopOnly,
    [Parameter(ParameterSetName='All')][switch]$All,
    [ValidateRange(1024,65535)][int]$ApiPort = 8000,
    [ValidateRange(1024,65535)][int]$WebPort = 3000,
    [switch]$OpenBrowser
)
. "$PSScriptRoot\common.ps1"
Assert-Installed
$tracked = [Collections.ArrayList]::new()
$env:EQUIPSENSE_API_URL = "http://127.0.0.1:$ApiPort"
$env:EQUIPSENSE_WEB_URL = "http://localhost:$WebPort"

function Assert-PortFree([int]$Port) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$Port)
    try {
        $listener.ExclusiveAddressUse = $true
        $listener.Start()
    } catch { throw "Loopback port $Port is in use. Choose -ApiPort and -WebPort, or run .\scripts\stop.ps1 for this project." }
    finally { $listener.Stop() }
}

function Start-Component([string]$Name,[string]$File,[string]$Directory,[string]$Parameters) {
    $options = @{ FilePath=$File; WorkingDirectory=$Directory; PassThru=$true }
    if ($Parameters) {
        $options.ArgumentList=$Parameters
        $options.WindowStyle='Hidden'
        $options.RedirectStandardOutput=Join-Path $runtime "$Name.out.log"
        $options.RedirectStandardError=Join-Path $runtime "$Name.err.log"
    }
    $proc = Start-Process @options
    $entry = [pscustomobject]@{name=$Name;pid=$proc.Id;path=$proc.Path;started=$proc.StartTime.ToUniversalTime().Ticks.ToString()}
    [void]$tracked.Add($entry)
    ConvertTo-Json -InputObject @($tracked) | Set-Content -LiteralPath $manifest -Encoding UTF8
    return $proc
}

function Wait-Component($Process,[string]$Url,[string]$Name) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    while ($watch.Elapsed.TotalSeconds -lt 120 -and -not $Process.HasExited) {
        try {
            $result = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 3
            if ($result.StatusCode -eq 200) { return }
        } catch { Start-Sleep -Milliseconds 500 }
    }
    throw "$Name did not become ready. Check .runtime\$Name.err.log, then run setup and training if needed."
}

Push-Location -LiteralPath $root
try {
    if (Get-LaunchEntries) { throw 'EquipSense is already running. Use .\scripts\stop.ps1 before changing modes.' }
    if ($WebPort -eq $ApiPort -and -not $DesktopOnly) { throw 'Choose two distinct ports.' }
    Assert-PortFree $ApiPort
    if (-not $DesktopOnly) {
        Assert-PortFree $WebPort
        if (-not (Test-Path 'frontend\.next\BUILD_ID')) { throw 'Run setup or npm run build in frontend first.' }
        $node = (Get-Command node.exe -ErrorAction Stop).Source
    }
    if (-not $WebOnly) {
        if (-not (Test-Path -LiteralPath $desktopExe)) { throw 'Run setup to build the Windows desktop executable.' }
        if (Test-Path '.dotnet\dotnet.exe') {
            $env:DOTNET_ROOT = Join-Path $root '.dotnet'
            $env:DOTNET_ROOT_X64 = $env:DOTNET_ROOT
        }
    }
    foreach ($artifact in @('pipeline.joblib','metadata.json','metrics.json')) {
        if (-not (Test-Path "ml\artifacts\$artifact")) { throw "Missing $artifact. Run .\scripts\train.ps1 first." }
    }
    [void](New-Item -ItemType Directory -Path $runtime -Force)
    $api = Start-Component api $pythonExe $root "-m uvicorn backend.app.main:app --host 127.0.0.1 --port $ApiPort --no-access-log"
    Wait-Component $api "$env:EQUIPSENSE_API_URL/health" api
    Write-Host "API  $env:EQUIPSENSE_API_URL    Swagger  $env:EQUIPSENSE_API_URL/docs"
    if (-not $DesktopOnly) {
        $web = Start-Component web $node $webRoot "node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port $WebPort"
        Wait-Component $web "http://127.0.0.1:$WebPort/" web
        Write-Host "Web  $env:EQUIPSENSE_WEB_URL"
    }
    if (-not $WebOnly) {
        $desktop = Start-Component desktop $desktopExe $root ''
        if ($desktop.WaitForExit(1200)) { throw 'Desktop exited during startup. See the local desktop log.' }
        Write-Host "Windows  $desktopExe"
    }
    $private = if ($env:EQUIPSENSE_PRIVATE) { $env:EQUIPSENSE_PRIVATE } else { Join-Path $root '.local-prep' }
    if (Test-Path (Join-Path $private 'DEMO_CREDENTIALS.md')) { Write-Host "Initial local credentials  $private\DEMO_CREDENTIALS.md" }
    if ($OpenBrowser -and -not $DesktopOnly) { Start-Process $env:EQUIPSENSE_WEB_URL }
} catch {
    if ($tracked.Count) {
        Stop-EquipSenseInstances @($tracked)
        '[]' | Set-Content -LiteralPath $manifest
    }
    throw
} finally { Pop-Location }
