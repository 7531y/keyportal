$ErrorActionPreference = 'Stop'
$project = 'D:/Projects/KeyPortal-Public'
$data = 'D:/CodexData/KeyPortal-Public'
$go = "$data/runtime/toolchain/go/bin/go.exe"
$bun = "$data/runtime/toolchain/bun-windows-x64/bun.exe"
if (!(Test-Path $go) -or !(Test-Path $bun)) { throw 'Portable Go 1.26.10 and Bun 1.4.4 are required under the D drive runtime/toolchain directory.' }
$source = "$project/vendor/new-api"
if (!(Test-Path "$source/main.go")) { throw 'Run scripts/import-upstream.ps1 first.' }
if (!(Select-String -LiteralPath "$source/main.go" -SimpleMatch 'Addr:    "127.0.0.1:" + port,' -Quiet)) { throw 'Loopback-only source patch is missing.' }
$env:GOPATH = "$data/cache/gopath"
$env:GOCACHE = "$data/cache/gobuild"
$env:GOTMPDIR = "$data/cache"
$env:GOTOOLCHAIN = 'local'
$env:GOPROXY = 'https://goproxy.cn,https://proxy.golang.org,direct'
$env:CGO_ENABLED = '0'
$env:BUN_INSTALL_CACHE_DIR = "$data/cache/bun"
$env:TEMP = "$data/cache"
$env:TMP = $env:TEMP
Push-Location "$source/web"
try {
  & $bun install --frozen-lockfile
  if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency install failed' }
  & $bun run build *> "$data/logs/frontend-build.log"
  if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed; see frontend-build.log' }
} finally { Pop-Location }
Push-Location $source
try {
  & $go build -trimpath -ldflags '-s -w -X github.com/QuantumNous/new-api/common.Version=v1.0.0-rc.49-keyportal-local' -o "$data/runtime/keyportal-local.exe" .
  if ($LASTEXITCODE -ne 0) { throw 'Gateway build failed' }
} finally { Pop-Location }
$lock = Get-Content "$project/upstream-lock.json" -Raw | ConvertFrom-Json
@{ sha256=(Get-FileHash "$data/runtime/keyportal-local.exe").Hash.ToLower(); upstream=$lock.commit; patches=@('loopback-only','task-action-labels','zhongshu-frontend','prepaid-ledger'); go='1.26.10'; bun='1.4.4' } | ConvertTo-Json | Set-Content "$data/runtime/build.json"
Write-Output 'Local build complete. Run npm run start:local.'
