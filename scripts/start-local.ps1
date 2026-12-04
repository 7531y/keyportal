$ErrorActionPreference = 'Stop'
$project = 'D:/Projects/KeyPortal-Public'
$data = 'D:/CodexData/KeyPortal-Public'
if (Get-NetTCPConnection -LocalPort 5400,5399 -State Listen -ErrorAction SilentlyContinue) { throw 'Local ports are already occupied; inspect or stop the existing KeyPortal instance.' }
$node = (Get-Command node.exe).Source
Start-Process -FilePath $node -ArgumentList @("$project/scripts/run-local.mjs") -WorkingDirectory $project -WindowStyle Hidden -RedirectStandardOutput "$data/logs/launcher.out.log" -RedirectStandardError "$data/logs/launcher.err.log" | Out-Null
for ($attempt = 0; $attempt -lt 60; $attempt++) {
  Start-Sleep -Milliseconds 500
  $response = $null
  try {
    $response = Invoke-RestMethod 'http://127.0.0.1:5400/api/status' -TimeoutSec 2
  } catch { }
  if ($response -and $response.success) {
    $listeners = Get-NetTCPConnection -LocalPort 5400,5399 -State Listen
    if ($listeners.LocalAddress | Where-Object { $_ -ne '127.0.0.1' }) { throw 'Unexpected non-loopback listener' }
    Write-Output 'KeyPortal local preview: http://127.0.0.1:5400'
    exit 0
  }
}
throw 'Startup did not become ready. Check D:/CodexData/KeyPortal-Public/logs/launcher.err.log'
