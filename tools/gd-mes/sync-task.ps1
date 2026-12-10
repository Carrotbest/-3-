param(
    [int]$Months = 2,
    [string]$Node = ""
)

# 작업 스케줄러가 부르는 래퍼다. sync.mjs 를 돌리고 결과를 로그로 남긴다.
# 로그는 저장소 밖에 둔다. 수집 결과에 협력사 자료가 섞여 있다.

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($Node)) {
    $found = Get-Command node -ErrorAction SilentlyContinue
    if ($found) { $Node = $found.Source } else { $Node = "C:\Program Files\nodejs\node.exe" }
}
if (-not (Test-Path $Node)) { throw "node 를 찾지 못했습니다: $Node" }

$Repository = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Script = Join-Path $Repository "tools\gd-mes\sync.mjs"
if (-not (Test-Path $Script)) { throw "sync.mjs 를 찾지 못했습니다: $Script" }

$LogDir = Join-Path $env:USERPROFILE "fabric-gd-sync"
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir | Out-Null }
$LogFile = Join-Path $LogDir ("sync-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".log")

Set-Location $Repository
$header = "[{0}] 동기화 시작 (최근 {1}개월)" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Months
$header | Out-File -FilePath $LogFile -Encoding utf8
Write-Host $header

# 네이티브 실행 파일이 stderr 에 쓰면 5.1 이 ErrorRecord 로 감싼다.
# Stop 인 채로 두면 종료 코드를 읽기 전에 스크립트가 끊긴다.
# node 가 UTF-8 로 쓴다. 5.1 은 기본으로 ANSI 코드페이지로 읽어 한글이 깨진다.
$previousOutputEncoding = [Console]::OutputEncoding
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
$ErrorActionPreference = "Continue"
$output = & $Node $Script "--months" $Months "--yes" 2>&1 | ForEach-Object { $_.ToString() }
$code = $LASTEXITCODE
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = $previousOutputEncoding

if ($output) {
    $output | Write-Host
    $output | Out-File -FilePath $LogFile -Encoding utf8 -Append
}

$footer = "[{0}] 종료 코드 {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $code
$footer | Out-File -FilePath $LogFile -Encoding utf8 -Append
Write-Host $footer

# 로그는 30일만 남긴다.
Get-ChildItem -Path $LogDir -Filter "sync-*.log" -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } |
    Remove-Item -Force -ErrorAction SilentlyContinue

exit $code
