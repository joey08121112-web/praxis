$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$credential = Read-Host 'Praxis DashScope key (hidden, session only)' -AsSecureString
if ($credential.Length -lt 10) {throw 'No usable key supplied'}
$before = $env:DASHSCOPE_API_KEY
try {
 $env:DASHSCOPE_API_KEY = [System.Net.NetworkCredential]::new('', $credential).Password
 Write-Host 'Local author mode http://127.0.0.1:18756'
 Write-Host 'No automatic model requests. Select DashScope and confirm each excerpt in the author tab.'
 node server.js
} finally {
 $env:DASHSCOPE_API_KEY = $before
 $credential.Dispose()
}
