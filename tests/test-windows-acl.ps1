$ErrorActionPreference = 'Stop'
$checker = Join-Path $PSScriptRoot '..\check-windows-acl.ps1'
$testRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$fixture = Join-Path $testRoot ('examwatch-acl-' + [Guid]::NewGuid().ToString('N'))
$protectedFile = Join-Path $fixture 'private-fixture.txt'
$readableFile = Join-Path $fixture 'shared-fixture.txt'
$hostExecutable = (Get-Process -Id $PID).Path
$checkArgs = @('-NoProfile', '-File', $checker)
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$everyone = [System.Security.Principal.SecurityIdentifier]::new('S-1-1-0')

try {
    New-Item -ItemType Directory -Path $fixture | Out-Null
    Set-Content -LiteralPath $protectedFile -Value 'synthetic ACL test'
    Set-Content -LiteralPath $readableFile -Value 'synthetic ACL test'

    $acl = Get-Acl -LiteralPath $protectedFile
    $acl.SetAccessRuleProtection($true, $false)
    $acl.SetOwner($sid)
    $acl.SetAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new(
        $sid, 'FullControl', 'Allow'))
    Set-Acl -LiteralPath $protectedFile -AclObject $acl
    & $hostExecutable @checkArgs -LiteralPath $protectedFile
    if ($LASTEXITCODE -ne 0) { throw 'Expected a private ACL to pass.' }

    $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new(
        $everyone, 'Read', 'Allow'))
    Set-Acl -LiteralPath $readableFile -AclObject $acl
    & $hostExecutable @checkArgs -LiteralPath $readableFile
    if ($LASTEXITCODE -ne 1) { throw 'Expected the shared ACL to be rejected.' }

    & $hostExecutable @checkArgs -LiteralPath (Join-Path $fixture 'absent.txt')
    if ($LASTEXITCODE -ne 1) { throw 'Expected the missing file to be rejected.' }
    Write-Output 'Windows ACL preflight: 3 checks passed.'
} finally {
    foreach ($file in @($protectedFile, $readableFile)) {
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
    }
    if (Test-Path -LiteralPath $fixture) { Remove-Item -LiteralPath $fixture }
}

# The last negative case intentionally returns 1 in the child process.
exit 0
