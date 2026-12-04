$ErrorActionPreference = 'Stop'
$project = 'D:/Projects/KeyPortal-Public'
$data = 'D:/CodexData/KeyPortal-Public'
if (![IO.Path]::GetFullPath((Split-Path $PSScriptRoot -Parent)).Equals([IO.Path]::GetFullPath($project), [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Clone the public workspace to D:/Projects/KeyPortal-Public; current scripts require that explicit layout.'
}
if (Test-Path -LiteralPath "$data/database/keyportal-local.db") {
  throw 'An existing database is present. Inspect the existing workspace instead of reinitializing it.'
}
foreach ($relative in @('database','secrets','logs','backups','test','cache','cache/source','runtime','runtime/work','runtime/toolchain')) {
  New-Item -ItemType Directory -Force -Path (Join-Path $data $relative) | Out-Null
}
$bridgeFile = "$data/secrets/prepaid-runtime.json"
if (!(Test-Path -LiteralPath $bridgeFile)) {
  $bytes = [Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
  $key = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
  @{ bridgeKey = $key } | ConvertTo-Json | Set-Content -LiteralPath $bridgeFile -Encoding utf8NoBOM
}
Write-Output 'Prepared the isolated public development directories. No provider Key was read and no service was started.'
