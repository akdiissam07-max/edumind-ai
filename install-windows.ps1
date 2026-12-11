[CmdletBinding()]
param(
    [string]$DataDirectory = (Join-Path $env:LOCALAPPDATA 'EduMindAI\Data'),
    [string]$PythonExecutable = 'python',
    [switch]$WithoutMl,
    [switch]$Guided
)

$ErrorActionPreference = 'Stop'
if ($Guided) {
    do {
        $profile = Read-Host 'Choisissez M pour la gestion des examens ou L pour ajouter le laboratoire ML'
    } until ($profile -in @('M', 'L'))
    $WithoutMl = $profile -ieq 'M'
    if (-not $WithoutMl) {
        $selected = Read-Host 'Chemin complet de Python 3.12, ou Entree si python est dans le PATH'
        if ($selected) { $PythonExecutable = $selected.Trim().Trim('"') }
    }
}
$application = [IO.Path]::GetFullPath($PSScriptRoot)
$data = [IO.Path]::GetFullPath($DataDirectory)
$parentPrefix = $application.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
if ($data.TrimEnd('\', '/') -ieq $application.TrimEnd('\', '/') -or
    $data.StartsWith($parentPrefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choisissez un dossier de donnees en dehors du dossier de cette version.'
}

$node = (Get-Command node -CommandType Application | Select-Object -First 1).Source
$npm = (Get-Command npm.cmd -CommandType Application | Select-Object -First 1).Source
& $node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'
if ($LASTEXITCODE -ne 0) { throw 'Node.js 24 ou plus recent est requis.' }

Push-Location $application
try {
    & $npm ci --omit=dev --ignore-scripts
    if ($LASTEXITCODE -ne 0) { throw 'Installation des dependances Node en echec.' }
    if (-not $WithoutMl) {
        $python = (Get-Command $PythonExecutable -CommandType Application | Select-Object -First 1).Source
        & $python -c 'import sys; sys.exit(0 if sys.version_info[:2] == (3, 12) else 1)'
        if ($LASTEXITCODE -ne 0) { throw 'Fournissez un executable Python 3.12.' }
        $venv = Join-Path $application '.venv-installed'
        $isolated = Join-Path $venv 'Scripts\python.exe'
        if (-not (Test-Path -LiteralPath $isolated -PathType Leaf)) {
            & $python -m venv $venv
            if ($LASTEXITCODE -ne 0) { throw 'Creation du venv en echec.' }
        }
        & $isolated -m pip install -r ml/requirements.txt
        if ($LASTEXITCODE -ne 0) { throw 'Installation Python en echec.' }
        & $isolated -m pip check
        if ($LASTEXITCODE -ne 0) { throw 'Dependances Python incoherentes.' }
        & $isolated -E ml/check_runtime.py
        if ($LASTEXITCODE -ne 0) {
            throw 'Le laboratoire ne demarre pas. Consultez docs/windows-installation.md pour le diagnostic et le profil -WithoutMl.'
        }
    }
    New-Item -ItemType Directory -Path $data -Force | Out-Null
    $config = @{ DataDirectory = $data; UseLocalPython = -not $WithoutMl }
    $config | ConvertTo-Json -Compress | Set-Content -LiteralPath 'install-config.json' -Encoding UTF8
    Write-Output ('Installation terminee. Dossier des donnees : ' + $data)
    Write-Output 'Lancez configurer-compte.cmd pour preparer le premier compte MFA.'
} finally {
    Pop-Location
}

if ($Guided -and (Read-Host 'Creer le premier compte maintenant ? (o/N)') -ieq 'o') {
    & (Join-Path $PSScriptRoot 'configurer-compte.ps1')
}
