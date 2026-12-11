[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$configuration = Join-Path $PSScriptRoot 'install-config.json'
if (-not (Test-Path -LiteralPath $configuration -PathType Leaf)) {
    throw 'Executez install-windows.ps1 avant de configurer le premier compte.'
}
$data = (Get-Content -LiteralPath $configuration -Raw | ConvertFrom-Json).DataDirectory
if ([string]::IsNullOrWhiteSpace($data) -or -not [IO.Path]::IsPathRooted($data)) {
    throw 'Le dossier de donnees configure est invalide.'
}
$node = (Get-Command node -CommandType Application | Select-Object -First 1).Source
$cli = Join-Path $PSScriptRoot 'auth-admin.js'
$account = Read-Host 'Identifiant du premier compte (exemple administrateur)'
if ($account -cnotmatch '^[a-z][a-z0-9_.-]{2,39}$') {
    throw 'Choisissez un identifiant de 3 a 40 caracteres commencant par une lettre minuscule.'
}
$password = Read-Host -AsSecureString 'Choisissez une phrase secrete de 14 caracteres ou plus'
$previousDirectory = $env:EXAMWATCH_DATA_DIR
$previousEncoding = $OutputEncoding
$secret = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
try {
    $env:EXAMWATCH_DATA_DIR = $data
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secret) | & $node $cli $account
    if ($LASTEXITCODE -ne 0) { throw 'Le compte n a pas pu etre cree. Lisez la cause ci-dessus.' }
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secret)
    $password.Dispose()
    $OutputEncoding = $previousEncoding
    $env:EXAMWATCH_DATA_DIR = $previousDirectory
}

try {
    $env:EXAMWATCH_DATA_DIR = $data
    Write-Host 'Inscrivez la cle suivante dans votre application TOTP (6 chiffres, 30 secondes). Gardez-la privee.'
    & $node $cli --enroll-mfa $account
    if ($LASTEXITCODE -ne 0) {
        throw 'Le compte a ete cree. Pour terminer son inscription MFA, suivez le manuel utilisateur.'
    }
    Write-Host 'Demarrez EduMind AI, puis saisissez votre identifiant, votre mot de passe et votre code MFA.'
} finally {
    $env:EXAMWATCH_DATA_DIR = $previousDirectory
}
