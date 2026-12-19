# Use a system SDK when possible. Otherwise keep the SDK inside this checkout.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $root '.dotnet'
$localHost = Join-Path $target 'dotnet.exe'

function Test-DesktopSdk([string]$Path) {
    if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $false }
    $sdk = & $Path --list-sdks | Where-Object { $_ -match '^10\.0\.\d+ \[' }
    $runtime = & $Path --list-runtimes | Where-Object { $_ -match '^Microsoft\.WindowsDesktop\.App 10\.0\.' }
    return [bool]($sdk -and $runtime)
}

if (-not (Test-DesktopSdk $localHost)) {
    $system = Get-Command dotnet.exe -ErrorAction SilentlyContinue
    if ($system -and (Test-DesktopSdk $system.Source)) {
        Write-Host 'Using the installed .NET 10 SDK and Windows Desktop Runtime.'
        return
    }
    if (-not [Environment]::Is64BitOperatingSystem) {
        throw 'Install the .NET 10 SDK for your platform before running setup.'
    }
    # Source: https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/10.0/releases.json
    $sdkVersion = '10.0.405'
    $archive = "dotnet-sdk-$sdkVersion-win-x64.zip"
    $digest = '0f6f74b00a3a610520f722ae54ef00fdd5039df797eae23f42ed705a0d7d156759ca4aedbf888f5039d60d75e9a547e330e03e3f73a567a06c519fb09237c282'
    $zip = Join-Path $root ('.dotnet-' + [Guid]::NewGuid() + '.zip')
    $installer = Join-Path $target 'dotnet.exe'
    try {
        $ProgressPreference = 'SilentlyContinue'
        Write-Host "Downloading Microsoft .NET SDK $sdkVersion for Windows x64..."
        $urls = @("https://builds.dotnet.microsoft.com/dotnet/Sdk/$sdkVersion/$archive",
                  "https://dotnetcli.blob.core.windows.net/dotnet/Sdk/$sdkVersion/$archive")
        foreach ($url in $urls) {
            try {
                Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing -TimeoutSec 900
                if ((Get-FileHash -LiteralPath $zip -Algorithm SHA512).Hash -ne $digest) {
                    throw 'Download did not match the Microsoft SHA-512 digest.'
                }
                break
            } catch {
                if ($url -eq $urls[-1]) { throw }
                Write-Warning "First source failed, retrying Microsoft Azure Blob Storage. $_"
            }
        }
        Write-Host 'Verified SHA-512. Extracting into .dotnet...'
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        if (Test-Path -LiteralPath $target) {
            throw 'The local .dotnet directory is incomplete. Rename it and rerun setup.'
        }
        [IO.Compression.ZipFile]::ExtractToDirectory($zip, $target)
        if (-not (Test-DesktopSdk $installer)) { throw 'SDK installation failed verification.' }
    } finally {
        if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
    }
}
$env:DOTNET_ROOT = $target
$env:DOTNET_ROOT_X64 = $target
if (($env:PATH -split ';') -notcontains $target) { $env:PATH = "$target;$env:PATH" }
Write-Host "Using checkout-local SDK $(& $localHost --version)."
