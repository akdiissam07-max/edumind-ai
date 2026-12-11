[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string[]] $LiteralPath,
    [System.Security.Principal.SecurityIdentifier] $ServiceSid =
        [System.Security.Principal.WindowsIdentity]::GetCurrent().User
)

$ErrorActionPreference = 'Stop'
$allowedSids = @($ServiceSid.Value, 'S-1-5-18', 'S-1-5-32-544')
$failed = $false

foreach ($path in $LiteralPath) {
    try {
        if ($path -notmatch '^[A-Za-z]:[\\/]') {
            throw 'Use an absolute path on a local Windows drive.'
        }
        $item = Get-Item -LiteralPath $path -Force
        $ancestor = $item
        while ($null -ne $ancestor) {
            if ($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw 'The path or one of its parents is a reparse point.'
            }
            if ($ancestor -is [IO.FileInfo]) {
                $ancestor = $ancestor.Directory
            } else {
                $ancestor = $ancestor.Parent
            }
        }

        $acl = Get-Acl -LiteralPath $item.FullName
        $descriptor = [System.Security.AccessControl.RawSecurityDescriptor]::new(
            $acl.GetSecurityDescriptorBinaryForm(), 0)
        if ($null -eq $descriptor.DiscretionaryAcl) {
            throw 'The object has no discretionary ACL.'
        }
        if ($descriptor.Owner.Value -notin $allowedSids) {
            throw "Owner outside the allowed list ($($descriptor.Owner.Value))."
        }
        foreach ($ace in $descriptor.DiscretionaryAcl) {
            if ($ace -isnot [System.Security.AccessControl.QualifiedAce]) {
                throw "Unsupported ACL entry ($($ace.AceType))."
            }
            if ($ace.AceQualifier -eq 'AccessAllowed' -and $ace.SecurityIdentifier.Value -notin $allowedSids) {
                throw "Access granted to an unexpected SID ($($ace.SecurityIdentifier.Value))."
            }
        }

        Write-Output "OK $($item.FullName)"
    } catch {
        [Console]::Error.WriteLine("ACL check failed for '$path': $($_.Exception.Message)")
        $failed = $true
    }
}

if ($failed) { exit 1 }
exit 0
