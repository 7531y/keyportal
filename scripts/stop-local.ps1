$ErrorActionPreference = 'Stop'
$file = 'D:/CodexData/KeyPortal-Public/runtime/processes.json'
if (!(Test-Path -LiteralPath $file)) { Write-Output 'No local process record'; exit 0 }
$record = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
$gateway = Get-CimInstance Win32_Process -Filter "ProcessId=$($record.gateway)"
if ($gateway) {
  if ($gateway.ExecutablePath -ne 'D:\CodexData\KeyPortal-Public\runtime\keyportal-local.exe') { throw 'Gateway PID belongs to another executable' }
  Stop-Process -Id $record.gateway
}
$launcher = Get-CimInstance Win32_Process -Filter "ProcessId=$($record.launcher)"
if ($launcher) {
  if ($launcher.CommandLine -notlike '*D:/Projects/KeyPortal-Public/scripts/run-local.mjs*') { throw 'Launcher PID belongs to another command' }
  Stop-Process -Id $record.launcher
}
Write-Output 'KeyPortal local preview stopped.'
