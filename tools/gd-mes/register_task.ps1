param(
    [int]$Months = 2,
    [string]$TaskName = "FabricRnD GD 동기화",
    [int]$DelayMinutes = 3
)

# 매일 GD MES 를 수집해 Firestore 에 올리는 작업을 등록한다.
# 로그온한 동안에만 돈다. 자격 증명 관리자와 사내망이 둘 다 필요하기 때문이다.
#
# 2026-12-11 박향근 지시로 고정 시각 09:30 을 버리고 노트북을 켜는 시점으로 바꿨다.
# 09:30 에 로그온 상태가 아닌 날이 많아 그날 수집이 통째로 빠졌다.
#
# 트리거가 둘인 이유가 있다. 노트북을 덮었다 여는 것은 로그온이 아니다.
# 절전에서 깨어나면 새 로그온 세션이 생기지 않고 잠금 해제로만 잡힌다.
# 로그온 하나만 걸면 재부팅한 날에만 돈다.
#
# 하루 한 번 제한은 작업이 아니라 sync-task.ps1 이 건다.
# 잠금 해제는 하루에도 여러 번이라 트리거만으로는 못 막는다.

$ErrorActionPreference = "Stop"

$Repository = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Wrapper = Join-Path $Repository "tools\gd-mes\sync-task.ps1"
if (-not (Test-Path $Wrapper)) { throw "sync-task.ps1 을 찾지 못했습니다: $Wrapper" }

$Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$Wrapper`" -Months $Months"
$Action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $Arguments -WorkingDirectory $Repository

$UserId = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$Delay = "PT{0}M" -f $DelayMinutes

$LogonTrigger = New-ScheduledTaskTrigger -AtLogOn -User $UserId
$LogonTrigger.Delay = $Delay

# New-ScheduledTaskTrigger 에 잠금 해제가 없어 CIM 클래스로 직접 만든다.
# StateChange 8 이 TASK_SESSION_UNLOCK 이다.
$StateChangeClass = Get-CimClass -ClassName MSFT_TaskSessionStateChangeTrigger -Namespace Root/Microsoft/Windows/TaskScheduler
$UnlockTrigger = New-CimInstance -CimClass $StateChangeClass -ClientOnly
$UnlockTrigger.StateChange = 8
$UnlockTrigger.UserId = $UserId
$UnlockTrigger.Delay = $Delay
$UnlockTrigger.Enabled = $true

# 노트북이라 배터리 기본값을 꺼야 한다.
# 그냥 두면 전원을 안 꽂은 날 작업이 시작조차 안 된다.
# StartWhenAvailable 은 뺐다. 놓친 시각을 따라잡는 설정이라 시각 트리거가 없으면 뜻이 없다.
$Settings = New-ScheduledTaskSettingsSet `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 60) `
    -MultipleInstances IgnoreNew `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries

$Principal = New-ScheduledTaskPrincipal -UserId $UserId -LogonType Interactive

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger @($LogonTrigger, $UnlockTrigger) `
    -Settings $Settings `
    -Principal $Principal `
    -Description "GD MES Hanger Tag 수집, 정규화, Firestore 적재. 로그온과 잠금 해제 때 깨어나고 하루 한 번만 실제로 돈다." `
    -Force
