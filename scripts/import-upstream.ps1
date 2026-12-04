$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$project = 'D:/Projects/KeyPortal-Public'
$cache = 'D:/CodexData/KeyPortal-Public/cache'
$lock = Get-Content "$project/upstream-lock.json" -Raw | ConvertFrom-Json
$destination = "$project/vendor/new-api"
if (Test-Path -LiteralPath $destination) { throw 'Source directory already exists; refusing to overwrite local changes.' }
$archive = "$cache/new-api-source.zip"
if (!(Test-Path -LiteralPath $archive)) { Invoke-WebRequest "https://codeload.github.com/QuantumNous/new-api/zip/$($lock.commit)" -OutFile $archive }
if ((Get-FileHash -LiteralPath $archive).Hash -ne $lock.sourceArchiveSha256) { throw 'Source checksum mismatch' }
$expanded = "$cache/import-$($lock.commit)"
Expand-Archive -LiteralPath $archive -DestinationPath $expanded -Force
New-Item -ItemType Directory -Path $destination | Out-Null
Get-ChildItem -LiteralPath "$expanded/new-api-$($lock.commit)" -Force | Copy-Item -Destination $destination -Recurse
$main = "$destination/main.go"
$text = [IO.File]::ReadAllText($main)
if (!$text.Contains('Addr:    ":" + port,')) { throw 'Unexpected upstream listener implementation' }
[IO.File]::WriteAllText($main, $text.Replace('Addr:    ":" + port,', 'Addr:    "127.0.0.1:" + port,'))
& git -C $destination apply --check "$project/patches/task-action-labels.patch"
if ($LASTEXITCODE -ne 0) { throw 'Task action patch does not match the locked source.' }
& git -C $destination apply "$project/patches/task-action-labels.patch"
if ($LASTEXITCODE -ne 0) { throw 'Task action patch failed.' }
& git -C $destination apply --check "$project/patches/zhongshu-frontend.patch"
if ($LASTEXITCODE -ne 0) { throw 'Zhongshu frontend patch does not match the locked source.' }
& git -C $destination apply "$project/patches/zhongshu-frontend.patch"
if ($LASTEXITCODE -ne 0) { throw 'Zhongshu frontend patch failed.' }
Write-Output "Imported fixed source $($lock.commit) with loopback, task label and Zhongshu frontend patches."
& git -C $destination apply --check "$project/patches/prepaid-ledger.patch"
if ($LASTEXITCODE -ne 0) { throw 'Prepaid ledger patch does not match the locked source.' }
& git -C $destination apply "$project/patches/prepaid-ledger.patch"
if ($LASTEXITCODE -ne 0) { throw 'Prepaid ledger patch failed.' }
Write-Output 'Applied opt-in prepaid ledger and paid-task query fixes.'
