$ErrorActionPreference = 'Stop'
$root = 'D:/CodexData/KeyPortal-Public'
$config = Get-Content -LiteralPath "$root/secrets/db-matrix.json" -Raw | ConvertFrom-Json
$env:TEST_MYSQL_DSN = "root:$($config.password)@tcp(127.0.0.1:13306)/kp_test?charset=utf8mb4&parseTime=true"
$env:TEST_POSTGRES_DSN = "postgres://postgres:$($config.password)@127.0.0.1:15432/kp_test?sslmode=disable"
$env:GOPATH = "$root/cache/gopath"
$env:GOCACHE = "$root/cache/gobuild"
$env:GOTMPDIR = "$root/cache"
$env:TEMP = "$root/cache"
$env:TMP = "$root/cache"
$env:GOTOOLCHAIN = 'local'
$env:CGO_ENABLED = '0'
Push-Location 'D:/Projects/KeyPortal-Public/vendor/new-api'
try {
 & "$root/runtime/toolchain/go/bin/go.exe" test ./model -run '^TestKeyPortal' -count=1 -v *> "$root/test/prepaid-ledger-tests.log"
 if ($LASTEXITCODE -ne 0) { Get-Content -LiteralPath "$root/test/prepaid-ledger-tests.log" -Tail 30; throw 'Prepaid ledger database tests failed' }
 Get-Content -LiteralPath "$root/test/prepaid-ledger-tests.log" -Tail 22
 & "$root/runtime/toolchain/go/bin/go.exe" test ./middleware -run 'TestExhaustedKeyCanOnlyReadPaidTaskRoutes|TestSessionCookieOriginGuard' -count=1
 if ($LASTEXITCODE -ne 0) { throw 'Authentication tests failed' }
 & "$root/runtime/toolchain/go/bin/go.exe" test ./controller ./router ./service -run '^TestKeyPortal' -count=1
 if ($LASTEXITCODE -ne 0) { throw 'Prepaid service tests or compilation failed' }
} finally {
 Pop-Location
 Remove-Item Env:TEST_MYSQL_DSN,Env:TEST_POSTGRES_DSN
}
