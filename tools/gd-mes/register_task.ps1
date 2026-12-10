param(
    [string]$Time = "09:30",
    [int]$Months = 2,
    [string]$TaskName = "FabricRnD GD 동기화"
)

# 매일 GD MES 를 수집해 Firestore 에 올리는 작업을 등록한다.
# 로그온한 동안에만 돈다. 자격 증명 관리자와 사내망이 둘 다 필요하기 때문이다.

$ErrorActionPreference = "Stop"

$Repository = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Wrapper = Join-Path $Repository "tools\gd-mes\sync-task.ps1"
if (-not (Test-Path $Wrapper)) { throw "sync-task.ps1 을 찾지 못했습니다: $Wrapper" }

$Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$Wrapper`" -Months $Months"
$Action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $Arguments -WorkingDirectory $Repository
$Trigger = New-ScheduledTaskTrigger -Daily -At $Time
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 60) -MultipleInstances IgnoreNew
$UserId = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$Principal = New-ScheduledTaskPrincipal -UserId $UserId -LogonType Interactive

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger $Trigger `
    -Settings $Settings `
    -Principal $Principal `
    -Description "GD MES Hanger Tag 수집, 정규화, Firestore 적재를 하루 한 번 돌린다." `
    -Force
