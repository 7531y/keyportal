$ErrorActionPreference = 'Stop'
$root = 'D:/CodexData/KeyPortal-Public'
$secretFile = "$root/secrets/db-matrix.json"
if (!(Test-Path -LiteralPath $secretFile)) {
  @{ password = ([Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')) } | ConvertTo-Json | Set-Content -LiteralPath $secretFile
}
$config = Get-Content -LiteralPath $secretFile -Raw | ConvertFrom-Json
$env:MYSQL_ROOT_PASSWORD = $config.password
$env:POSTGRES_PASSWORD = $config.password
foreach ($name in @('mysql','postgres')) {
  $target = Join-Path "$root/test/db-matrix" $name
  New-Item -ItemType Directory -Force -Path $target | Out-Null
}
& docker inspect kp-public-test-mysql *> $null
if ($LASTEXITCODE -ne 0) {
  & docker run -d --name kp-public-test-mysql --label keyportal.public-test=true -e MYSQL_ROOT_PASSWORD -e MYSQL_DATABASE=kp_test -p 127.0.0.1:13306:3306 --mount 'type=bind,source=D:/CodexData/KeyPortal-Public/test/db-matrix/mysql,target=/var/lib/mysql' mysql:8.4 *> "$root/test/mysql-container-start.log"
  if ($LASTEXITCODE -ne 0) { throw 'MySQL test container startup failed; inspect its local log.' }
} else { & docker start kp-public-test-mysql | Out-Null }
& docker inspect kp-public-test-postgres *> $null
if ($LASTEXITCODE -ne 0) {
  & docker run -d --name kp-public-test-postgres --label keyportal.public-test=true -e POSTGRES_PASSWORD -e POSTGRES_DB=kp_test -p 127.0.0.1:15432:5432 --mount 'type=bind,source=D:/CodexData/KeyPortal-Public/test/db-matrix/postgres,target=/var/lib/postgresql/data' postgres:17 *> "$root/test/postgres-container-start.log"
  if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL test container startup failed; inspect its local log.' }
} else { & docker start kp-public-test-postgres | Out-Null }
Remove-Item Env:MYSQL_ROOT_PASSWORD,Env:POSTGRES_PASSWORD
Write-Output 'Test databases started on loopback with all database files under D:/CodexData/KeyPortal-Public/test/db-matrix.'
