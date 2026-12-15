# R506 — SETTING 작업 이력 탭을 쓸 수 있게 만든다

상태: 미착수. R504(커밋 `e647ddf`) 다음이다. SETTING 화면 개선 갈래 1이다.
브랜치 `claude/setting-screen-926cde`, 워크트리
`C:\Users\hkpark\Desktop\fabric-rnd\.claude\worktrees\setting-screen-926cde` 에서 작업한다.

## 배경

SETTING 「작업 이력」 탭은 `auditLog` 컬렉션을 읽어 보여 주는 자리다.
2026-12-14 에 메일 본문이 DD 행 360건으로 들어간 사고(R500~R503)가 있었는데,
그때 이 화면으로는 **무엇이 들어갔는지 볼 수가 없었다.** 고치는 것이 이 지시서다.

고치는 파일은 셋이다.

| 파일 | 조치 |
|---|---|
| `src/data/audit.ts` | 기간 경계 UTC 밀림 고침, 상수 셋 추가 |
| `src/store/useAppStore.ts` | `planAuditRevert` 내보내기, `conflicted` 계산 바로잡음 |
| `src/components/settings/AuditLogPanel.tsx` | 대부분의 변경 |

---

## 1. 기간이 9시간 밀린다 (`audit.ts`)

`listActions` 가 날짜 글자 뒤에 `Z` 를 그냥 붙인다.

```ts
const from = input.from ? `${input.from}T00:00:00.000Z` : retention
const to = input.to ? `${input.to}T23:59:59.999Z` : new Date(Date.now() + 86400000).toISOString()
```

`at` 은 `new Date().toISOString()` 이라 UTC 인데 화면 날짜 칸은 한국 날짜다.
그래서 **고른 첫날 00:00~09:00 작업이 빠지고 마지막 날 다음 날 오전 9시까지가 끼어든다.**

고른 날의 00:00 과 23:59:59.999 를 **지역 시각으로** 만든 뒤 UTC 로 바꾼다.
`listActions` 바로 위에 둔다.

```ts
/**
 * 화면의 날짜 칸은 그 사람이 있는 시간대의 날짜다. `at` 은 UTC(`toISOString`) 라
 * 날짜 글자 뒤에 `Z` 를 그냥 붙이면 한국에서 창이 9시간 밀린다.
 * **`${day}T00:00:00.000Z` 로 되돌리지 말 것.**
 */
const localDayStart = (day: string): string => {
  const [year, month, date] = day.split("-").map(Number)
  return new Date(year, month - 1, date, 0, 0, 0, 0).toISOString()
}
const localDayEnd = (day: string): string => {
  const [year, month, date] = day.split("-").map(Number)
  return new Date(year, month - 1, date, 23, 59, 59, 999).toISOString()
}
```

그리고 두 줄을 `localDayStart(input.from)`, `localDayEnd(input.to)` 로 바꾼다.
`retention` 줄은 기간이 아니라 보관 기한이라 그대로 둔다.

## 2. 상수 셋을 `audit.ts` 에 둔다

화면이 제 목록을 따로 들고 있으면 어긋난다. 전부 `audit.ts` 한곳에서 낸다.
`auditKindLabel` 아래에 둔다.

```ts
/** 작업 이력 화면의 화면 필터 목록. `AuditScreen` 전부를 담는다. */
export const AUDIT_SCREENS: readonly AuditScreen[] = ["dd", "ts", "request", "warehouse", "analysis", "rdda"]

/**
 * 값을 실제로 되돌릴 수 있는 화면. 지금은 DD MASTER 하나다.
 * `applyAuditRevert` 가 `plans.find((plan) => plan.screen === "dd")` 로 그 화면만 적용한다.
 * 창고는 이력이 곧 원장이라 반대 작업(입고 취소·폐기 복구)을 화면에서 하는 것이 맞고,
 * TS·REQUEST·FABRIC ANALYSIS·RDDA 는 되돌리기 경로 자체가 없다.
 * **이 목록과 `applyAuditRevert` 가 실제로 처리하는 화면을 따로 두지 마라.**
 */
export const REVERTABLE_SCREENS: readonly AuditScreen[] = ["dd"]
export const isRevertableScreen = (screen: AuditScreen): boolean => REVERTABLE_SCREENS.includes(screen)

/**
 * 행이 통째로 늘거나 준 변경. `diffByKey` 가 `c: "*"` 로 남긴다.
 * **되돌릴 수 없다.** `planRevert` 가 보는 현재 값은 칸 값인데 이 변경의 `a` 는
 * `(추가)`·`(삭제)` 라는 표시라 절대 같아지지 않아 늘 충돌로 빠진다.
 */
export const isRowChange = (change: AuditChange): boolean => change.c === "*"
```

## 3. 되돌리기 계획을 화면도 쓸 수 있게 한다 (`useAppStore.ts`)

지금 `AuditLogPanel` 의 `revert` 가 이렇게 한다.

```ts
const plan = planRevert(chosen, () => null)
void plan
```

**결과를 버린다.** 게다가 `() => null` 이라 전부 충돌로 나오는 계획이다. 죽은 코드다.
진짜 계획은 `applyAuditRevert` 안에만 있어 화면이 못 본다.

`applyAuditRevert`(637행) 바로 위에 꺼내 쓸 수 있는 함수를 만든다.

```ts
/**
 * 지금 DD 값으로 되돌리기 계획을 세운다. 화면이 미리보기에 쓰고
 * `applyAuditRevert` 도 같은 것을 쓴다. **두 곳이 다른 계획을 보면 안 된다.**
 */
export function planAuditRevert(actions: readonly AuditAction[]): RevertPlan[] {
  const records = useAppStore.getState().records
  const byKey = new Map(records.map((record) => [`${record._src.sheet}::${record._src.row}`, record]))
  const readCell = (key: string, field: string): string | null => {
    const record = byKey.get(key)
    if (!record) return null
    const value = field.split(".").reduce<unknown>((node, part) =>
      node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined, record)
    return value === null || value === undefined ? "" : String(value)
  }
  return planRevert(actions, readCell)
}
```

`RevertPlan` 타입을 `@/data/audit` import 에 더한다(4행).

그리고 `applyAuditRevert` 안에서 지역 `readCell` 을 지우고 두 줄을 바꾼다.

```ts
  const plans = planAuditRevert(actions)
  const ddPlan = plans.find((plan) => plan.screen === "dd")
  // DD 말고는 되돌리는 경로가 없다. 그 화면의 칸을 「남이 고쳐서 건너뛴 것」으로 세면 거짓말이 된다.
  const conflicted = ddPlan?.conflicted ?? 0
```

**`byKey` 는 `applyAuditRevert` 안에 그대로 둔다.** 아래 `drafts` 루프가 쓴다.
레코드가 수백 건이라 두 번 만들어도 비용이 없다.

`blockedByWarehouseDrift` 분기의 `return { applied: 0, conflicted: actions.length }` 는
**건드리지 마라.** 그 길은 `IntegrityNoticeDialog` 가 따로 설명한다.

## 4. `AuditLogPanel.tsx` — 본 작업

### 4-1. 오늘 날짜를 `toISOString()` 으로 만들지 않는다

```ts
const isoDay = (offset = 0): string => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
```

이 줄이 UTC 라 **한국에서 오전 9시 전에는 어제 날짜가 기본값으로 들어간다.**
저장소 규칙으로 금지된 모양이다.

```ts
const pad = (value: number) => String(value).padStart(2, "0")
/** 오늘(지역 시각) 기준 날짜. **`toISOString()` 으로 만들지 말 것.** UTC 라 오전 9시 전에 어제가 나온다. */
const isoDay = (offset = 0): string => {
  const day = new Date()
  day.setDate(day.getDate() + offset)
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}
```

### 4-2. 화면 필터 목록을 `audit.ts` 에서 받는다

지역 상수 `const SCREENS: AuditScreen[] = ["dd", "ts", "request", "warehouse"]` 를 지우고
import 한 `AUDIT_SCREENS` 를 쓴다. `analysis` 와 `rdda` 가 빠져 있었다.

### 4-3. 400건에서 잘린 것을 알린다

지금 `listActions({ from, to, max: 400 })` 로 읽고, **작업자·화면 필터는 그 400건 뒤에** 건다.
바쁜 주에 한 사람으로 거르면 실제보다 적게 보이는데 화면이 아무 말도 안 한다.

상수와 상태를 더한다.

```ts
const PAGE_SIZE = 400
const MAX_PAGE_SIZE = 2000
```

```ts
const [max, setMax] = useState(PAGE_SIZE)
const [truncated, setTruncated] = useState(false)
```

`load` 를 고친다. 의존성에 `max` 를 넣는다.

```ts
const load = useCallback(async () => {
  setLoading(true)
  setMessage(null)
  try {
    const rows = await listActions({ from, to, max })
    setActions(rows)
    setTruncated(rows.length >= max)
    setPicked(new Set())
    setExpanded(new Set())
  } finally {
    setLoading(false)
  }
}, [from, to, max])
```

도구줄 아래, `message` 위에 안내를 넣는다.

```tsx
{truncated ? <div className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-xs text-[var(--foreground)]">
  <p>이 기간에 작업이 많아 최신 {max.toLocaleString("ko-KR")}건까지만 읽었습니다. 작업자·화면 필터는 읽어 온 것 안에서만 거릅니다.</p>
  {max < MAX_PAGE_SIZE
    ? <Button type="button" size="sm" variant="outline" className="mt-2" disabled={loading} onClick={() => setMax(Math.min(MAX_PAGE_SIZE, max * 2))}>
        {Math.min(MAX_PAGE_SIZE, max * 2).toLocaleString("ko-KR")}건까지 읽기
      </Button>
    : <p className="mt-1 text-[var(--muted-foreground)]">더 보려면 기간을 좁히세요.</p>}
</div> : null}
```

**`max` 를 처음부터 2000 으로 올리지 마라.** 감사 문서 하나에 셀 변경이 2000개까지 들어가
용량이 크다. 필요할 때만 사람이 늘린다.

### 4-4. 무엇이 바뀌었는지 펼쳐 본다 — 이 지시서의 핵심

표가 「N칸」까지만 보여 준다. `AuditChange` 에 `k`(대상) `c`(필드) `b`(이전) `a`(이후) 가
전부 들어 있는데 화면이 안 쓴다.

행을 펼치면 그 작업의 변경 목록이 아래에 붙게 한다.

상수:

```ts
/** 한 작업에서 펼쳐 보여 주는 칸 수. 붙여넣기 하나가 2,000칸까지 될 수 있다. */
const DETAIL_LIMIT = 200
/** 한 칸 값의 표시 길이. `flatten` 이 배열을 통째로 JSON 으로 만들어 길어질 수 있다. */
const VALUE_LIMIT = 200
const short = (value: string): string => value.length > VALUE_LIMIT ? `${value.slice(0, VALUE_LIMIT)}…` : value
```

상태 `const [expanded, setExpanded] = useState<Set<string>>(() => new Set())` 와 토글을 더한다.

**대상(`k`)을 사람이 읽을 수 있게 만든다.** DD 는 `sheet::row` 라 그대로는 뜻이 없다.
`records` 로 Style No. 를 찾아 붙인다.

```ts
const records = useAppStore((state) => state.records)
const ddLabel = useMemo(() => {
  const map = new Map<string, string>()
  records.forEach((record) => {
    const parts = [record.styleNo, record.opt ? `opt ${record.opt}` : "", record.flNo].filter(Boolean)
    map.set(`${record._src.sheet}::${record._src.row}`, parts.join(" · "))
  })
  return map
}, [records])
/** DD 는 Style No. 로 바꿔 보이고, 못 찾거나 다른 화면이면 저장된 키 그대로 보인다. */
const targetLabel = (screen: AuditScreen, key: string): string =>
  (screen === "dd" ? ddLabel.get(key) : undefined) || key
```

표의 「변경」 칸을 누를 수 있는 버튼으로 바꾼다.

```tsx
<td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
  <button type="button" aria-expanded={expanded.has(action.id)} onClick={() => toggleExpanded(action.id)}
    className="inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 hover:bg-[var(--muted)]">
    <ChevronRight className={cn("size-3.5 transition-transform", expanded.has(action.id) && "rotate-90")} aria-hidden="true" />
    {action.ch.length.toLocaleString("ko-KR")}칸
  </button>
</td>
```

그 아래에 펼친 줄을 붙인다. 두 `<tr>` 을 `<Fragment key={action.id}>` 로 묶는다.

```tsx
{expanded.has(action.id) ? <tr className="border-t border-[var(--border)] bg-[var(--muted)]">
  <td colSpan={isOwner ? 6 : 5} className="px-3 py-2">
    <table className="w-full text-[11px]">
      <thead className="text-[var(--muted-foreground)]">
        <tr>
          <th className="py-1 pr-3 text-left font-medium">대상</th>
          <th className="py-1 pr-3 text-left font-medium">필드</th>
          <th className="py-1 pr-3 text-left font-medium">이전</th>
          <th className="py-1 text-left font-medium">이후</th>
        </tr>
      </thead>
      <tbody>
        {action.ch.slice(0, DETAIL_LIMIT).map((change, index) => <tr key={`${change.k}:${change.c}:${index}`} className="align-top">
          <td className="py-0.5 pr-3">{targetLabel(action.screen, change.k)}</td>
          <td className="py-0.5 pr-3 text-[var(--muted-foreground)]">{isRowChange(change) ? "행 전체" : change.c}</td>
          <td className="py-0.5 pr-3 whitespace-pre-wrap break-all">{short(change.b) || "(빈 칸)"}</td>
          <td className="py-0.5 whitespace-pre-wrap break-all">{short(change.a) || "(빈 칸)"}</td>
        </tr>)}
      </tbody>
    </table>
    {action.ch.length > DETAIL_LIMIT
      ? <p className="mt-1 text-[var(--muted-foreground)]">외 {(action.ch.length - DETAIL_LIMIT).toLocaleString("ko-KR")}칸 더 있습니다.</p>
      : null}
  </td>
</tr> : null}
```

`ChevronRight` 는 `lucide-react`, `cn` 은 `@/lib/utils`, `Fragment` 는 `react` 에서 받는다.

### 4-5. 되돌릴 수 없는 작업은 고를 수 없게 한다

`applyAuditRevert` 는 DD 계획만 적용한다. 그런데 화면은 TS·REQUEST·WAREHOUSE 작업도
체크하게 두고, 끝나면 **「이후 다른 사람이 고쳐서 건너뛰었습니다」라는 틀린 이유**를 말한다.

체크박스를 막는다.

```tsx
<td className="px-2 py-2">
  <span title={isRevertableScreen(action.screen) ? undefined : "DD MASTER 작업만 되돌릴 수 있습니다"}>
    <Checkbox checked={picked.has(action.id)} disabled={!isRevertableScreen(action.screen)}
      onCheckedChange={() => toggle(action.id)} aria-label={`${action.name} 작업 선택`} />
  </span>
</td>
```

`chosen` 도 같이 거른다. 체크가 걸린 뒤 필터가 바뀌어도 섞이지 않는다.

```ts
const chosen = useMemo(
  () => visible.filter((action) => picked.has(action.id) && isRevertableScreen(action.screen)),
  [visible, picked],
)
```

머리말 `subtitle` 에 한 줄 더한다.

```ts
subtitle={`최근 ${AUDIT_RETENTION_DAYS}일까지 남습니다. 되돌리기는 관리자가 DD MASTER 작업에만 쓸 수 있습니다.`}
```

### 4-6. 되돌리기 전에 실제 숫자를 보여 준다

`cellCount` 를 지우고 계획 미리보기로 바꾼다.

```ts
const preview = useMemo(() => {
  if (!chosen.length) return null
  const rows = planAuditRevert(chosen).flatMap((plan) => plan.rows)
  const applicable = rows.filter((row) => row.ok).length
  // 행 추가·삭제는 칸 값이 아니라 행의 존재라 되돌릴 수 없다. 충돌과 따로 센다.
  const rowLevel = rows.filter((row) => !row.ok && isRowChange(row.change)).length
  return { total: rows.length, applicable, rowLevel, conflicted: rows.length - applicable - rowLevel }
  // records 가 바뀌면 계획도 다시 세운다.
}, [chosen, records])
```

`revert` 를 고친다.

```ts
const revert = async () => {
  if (!chosen.length || !preview) return
  if (!preview.applicable) {
    setMessage("선택한 작업에 지금 되돌릴 수 있는 칸이 없습니다. 이후 다른 사람이 고쳤거나 행 추가·삭제입니다.")
    return
  }
  const notes = [
    preview.conflicted ? `이후 다른 사람이 고쳐 건너뛸 칸 ${preview.conflicted.toLocaleString("ko-KR")}개` : "",
    preview.rowLevel ? `행 추가·삭제라 되돌릴 수 없는 칸 ${preview.rowLevel.toLocaleString("ko-KR")}개` : "",
  ].filter(Boolean)
  const question = [
    `선택한 작업 ${chosen.length}건에서 칸 ${preview.applicable.toLocaleString("ko-KR")}개를 되돌립니다.`,
    ...notes,
    "진행할까요?",
  ].join("\n")
  if (!window.confirm(question)) return
  setBusy(true)
  setMessage(null)
  try {
    const result = await applyAuditRevert(chosen)
    setMessage(result.conflicted
      ? `${result.applied}개 칸을 되돌렸습니다. ${result.conflicted}개는 되돌릴 수 없어 건너뛰었습니다.`
      : `${result.applied}개 칸을 되돌렸습니다.`)
    setPicked(new Set())
    await load()
  } catch {
    setMessage("되돌리기에 실패했습니다. 잠시 후 다시 시도해 주세요.")
  } finally {
    setBusy(false)
  }
}
```

되돌리기 버튼 글자도 실제 칸 수를 쓴다.

```tsx
선택 {chosen.length}건{preview ? ` · ${preview.applicable.toLocaleString("ko-KR")}칸` : ""} 되돌리기
```

버튼 아래 또는 옆에 미리보기 한 줄을 둔다(선택이 있을 때만).

```tsx
{preview && (preview.conflicted || preview.rowLevel) ? <p className="mt-2 text-xs text-[var(--muted-foreground)]">
  고른 칸 {preview.total.toLocaleString("ko-KR")}개 중 {preview.applicable.toLocaleString("ko-KR")}개를 되돌립니다.
  {preview.conflicted ? ` 이후 다른 사람이 고친 칸 ${preview.conflicted.toLocaleString("ko-KR")}개` : ""}
  {preview.rowLevel ? ` 행 추가·삭제라 되돌릴 수 없는 칸 ${preview.rowLevel.toLocaleString("ko-KR")}개` : ""}는 건너뜁니다.
</p> : null}
```

---

## 하지 말 것

- **`isOwner` 분기를 지우지 마라.** `/setting` 라우트가 이미 소유자만 통과시켜 지금은 죽은 코드지만,
  권한 판정을 느슨하게 바꾸는 쪽으로는 손대지 않는다.
- **`listActions` 의 `where` 절에 `by` 나 `screen` 을 넣지 마라.** Firestore 복합 색인이
  필요한데 이 저장소는 색인을 수동 배포한다. 필터는 읽어 온 뒤에 거는 지금 방식 그대로 두고
  **잘렸다는 사실만 알린다.**
- `applyAuditRevert` 가 DD 만 처리하는 것을 바꾸지 마라. 창고를 값으로 되돌리면
  원장이 깨진다. 이번 작업은 **화면이 그 사실을 정직하게 말하게** 하는 것이다.
- `firestore.rules` 를 건드리지 마라.
- `AuditChange` 의 키 이름(`k`, `c`, `b`, `a`)을 늘리거나 바꾸지 마라.
  문서 수천 개가 쌓이므로 이름 길이가 그대로 용량이다.
- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라.
- 파일을 지우지 마라.
- `public/data` 아래 JSON 을 열지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.

## 검증

`npm run build`(`tsc --noEmit` 포함)를 **모든 수정을 마친 뒤 한 번만** 돌린다.
오류 0으로 끝나면 성공이다.

마지막 보고는 수정한 파일 목록, 빌드 결과, 판단이 필요한 지점만 적는다.
바꾼 코드를 다시 붙이지 마라.
