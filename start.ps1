param([int]$Port = 3100)
Set-Location $PSScriptRoot
$env:PORT = "$Port"
node server.js
