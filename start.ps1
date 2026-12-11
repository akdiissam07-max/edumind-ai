[CmdletBinding()]
param(
    [ValidateRange(1, 65535)][int]$Port = 3100,
    [string]$DataDirectory
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$env:PORT = "$Port"
if (Test-Path -LiteralPath 'install-config.json' -PathType Leaf) {
    $config = Get-Content -LiteralPath 'install-config.json' -Raw | ConvertFrom-Json
    if (-not $DataDirectory -and -not $env:EXAMWATCH_DATA_DIR) { $DataDirectory = $config.DataDirectory }
    if ($config.UseLocalPython -and -not $env:EXAMWATCH_PYTHON) {
        $env:EXAMWATCH_PYTHON = (Resolve-Path -LiteralPath '.venv-installed\Scripts\python.exe').Path
    }
}
if ($DataDirectory) { $env:EXAMWATCH_DATA_DIR = [IO.Path]::GetFullPath($DataDirectory) }
if ($env:EXAMWATCH_DATA_DIR -and -not $env:EXAMWATCH_ML_DATA) {
    $env:EXAMWATCH_ML_DATA = Join-Path $env:EXAMWATCH_DATA_DIR 'ml'
}
node server.js
exit $LASTEXITCODE
