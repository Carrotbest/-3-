param(
    [int]$Months = 2,
    [string]$Node = "",
    [int]$CooldownMinutes = 30,
    [switch]$Force
)

# 작업 스케줄러가 부르는 래퍼다. sync.mjs 를 돌리고 결과를 로그로 남긴다.
# 로그는 저장소 밖에 둔다. 수집 결과에 협력사 자료가 섞여 있다.
#
# 2026-12-11 부터 트리거가 시각이 아니라 로그온과 잠금 해제다.
# 잠금 해제는 하루에도 여러 번이라 하루 한 번 제한을 여기서 건다.
# 한 번 도는 데 9분이 걸리므로 막지 않으면 하루 내내 돈다.

$ErrorActionPreference = "Stop"

$LogDir = Join-Path $env:USERPROFILE "fabric-gd-sync"
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir | Out-Null }

$SuccessFile = Join-Path $LogDir "last-success.txt"
$AttemptFile = Join-Path $LogDir "last-attempt.txt"
$SkipLog = Join-Path $LogDir "skip.log"
$Today = Get-Date -Format "yyyy-MM-dd"

function Write-SkipLine([string]$Reason) {
    $line = "[{0}] 건너뜀: {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Reason
    $line | Out-File -FilePath $SkipLog -Encoding utf8 -Append
    Write-Host $line
    $lines = @(Get-Content -Path $SkipLog -ErrorAction SilentlyContinue)
    if ($lines.Count -gt 200) { $lines[-200..-1] | Out-File -FilePath $SkipLog -Encoding utf8 }
}

# 성공한 날짜와 마지막 시도 시각을 따로 둔다.
# 성공 전에는 다시 와야 한다. 아침 첫 잠금 해제 때 사내망 밖일 수 있다.
# 그렇다고 실패가 이어질 때 잠금 해제마다 또 9분을 쓰면 안 된다.
# 마지막 시도 시각은 파일 내용이 아니라 수정 시각으로 본다. 파싱할 것이 없다.
if (-not $Force) {
    if ((Test-Path $SuccessFile) -and ((Get-Content -Path $SuccessFile -Raw).Trim() -eq $Today)) {
        Write-SkipLine "오늘 이미 동기화했습니다."
        exit 0
    }
    if (Test-Path $AttemptFile) {
        $elapsed = ((Get-Date) - (Get-Item $AttemptFile).LastWriteTime).TotalMinutes
        if ($elapsed -lt $CooldownMinutes) {
            Write-SkipLine ("마지막 시도가 {0:N0}분 전입니다. {1}분은 지나야 다시 옵니다." -f $elapsed, $CooldownMinutes)
            exit 0
        }
    }
}

if ([string]::IsNullOrWhiteSpace($Node)) {
    $found = Get-Command node -ErrorAction SilentlyContinue
    if ($found) { $Node = $found.Source } else { $Node = "C:\Program Files\nodejs\node.exe" }
}
if (-not (Test-Path $Node)) { throw "node 를 찾지 못했습니다: $Node" }

$Repository = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Script = Join-Path $Repository "tools\gd-mes\sync.mjs"
if (-not (Test-Path $Script)) { throw "sync.mjs 를 찾지 못했습니다: $Script" }

$LogFile = Join-Path $LogDir ("sync-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".log")

Set-Location $Repository
(Get-Date -Format "yyyy-MM-dd HH:mm:ss") | Out-File -FilePath $AttemptFile -Encoding utf8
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

# 성공한 날만 적는다. 실패하면 파일이 그대로라 다음 잠금 해제에 다시 온다.
if ($code -eq 0) { $Today | Out-File -FilePath $SuccessFile -Encoding utf8 }

$footer = "[{0}] 종료 코드 {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $code
$footer | Out-File -FilePath $LogFile -Encoding utf8 -Append
Write-Host $footer

# 로그는 30일만 남긴다.
Get-ChildItem -Path $LogDir -Filter "sync-*.log" -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } |
    Remove-Item -Force -ErrorAction SilentlyContinue

exit $code
