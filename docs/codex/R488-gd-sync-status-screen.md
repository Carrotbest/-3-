# R488 GD 동기화 상태와 못 채우는 이유 표시

상태: 미착수.

## 왜 하는가

2026-12-10에 DD의 「GD 데이터 채우기」가 채울 칸 0을 내놓았다. 버튼은 정상이었다.
원인은 **수집이 2026-12-04에 멈춰 엿새치가 빠진 것**이었고, 그 사실을 웹 어디에서도 알 수 없었다.
R487이 수집을 무인으로 만들고 상태를 Firestore에 남기게 했다. 이번에는 그 상태를 화면에 올린다.

두 가지를 한다.

1. 수집이 어디까지 왔는지 보인다. 밀려 있으면 눈에 띄게 한다.
2. 채우기 대화상자에서 **왜 못 채우는지**를 셋으로 가른다. 지금은 전부 `0`으로만 보인다.

## 틀렸던 가설. 다시 시도하지 말 것

1. **"적재가 안 됐다"** — 틀렸다. 160행이 이미 붙어 있었다.
2. **"과거 이력이라 적재 범위(24개월) 밖이다"** — 정반대였다. 못 붙던 33행은 전부 최신 발행분이었다.
3. **"채우기 판정 로직이 잘못됐다"** — 아니다. 판정은 맞았고 원본에 자료가 없었다.
4. **"서비스 계정 키를 쓰면 된다"** — 조직 정책 `iam.disableServiceAccountKeyCreation`이 막는다.

## 실측 기준값 (2026-12-10, 적재 직후)

고치고 난 뒤에도 이 숫자가 나와야 한다. **changes 와 differences 는 한 칸도 달라지면 안 된다.**

```
대조        193행
붙은        165행
GD 미수집    28행
중복          0행
채울 칸     112칸
값이 다른 칸 101칸
Arrange# 없음 178행
```

새로 세는 값의 예상치는 `noSourceCells` 약 380칸, `lockedCells` 0칸이다.
**예상치일 뿐이니 불변식으로 박지 말 것.** 22개 채우기 열에 잠금 대상이 없어 0이 맞지만,
`isLockedCell`이 나중에 바뀔 수 있다.

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `src/data/gd-sync-status.ts` | 신규 |
| `src/data/gd-fabric.ts` | 행별 빈칸 집계 추가. 루프 재배치 |
| `src/components/dd/GdFillDialog.tsx` | 상태 줄, 요약 줄, 「채울 칸」 칸 분기 |
| `src/routes/DevelopmentMasterSheet.tsx` | 상태 읽어 넘기기. 도구줄 버튼에 점 |

다른 파일은 건드리지 않는다.

## 1. `src/data/gd-sync-status.ts` (신규)

```ts
import { doc, getDoc } from "firebase/firestore"

import { db } from "./firebase"

/**
 * GD MES 동기화 상태. `tools/gd-mes/upload.mjs`가 적재를 마칠 때마다 덮어쓴다(R487).
 *
 * **칸 이름 일곱 개를 바꾸지 말 것.** 적재 스크립트와 맺은 계약이고 양쪽을 같이 고쳐야 한다.
 */
export interface GdSyncStatus {
  collectionLatestInputDate: string
  normalizedAt: string
  uploadedAt: string
  documentCount: number
  writtenCount: number
  failedCount: number
  floorMonth: string
}

/**
 * 상태 문서 한 건을 읽는다. 읽기 1회다.
 *
 * **`onSnapshot`으로 구독하지 말 것.** 하루 한 번 바뀌는 값이라 구독할 이유가 없고,
 * 사람 수만큼 리스너가 붙는다. 대화상자를 열 때 한 번 읽으면 된다.
 *
 * 문서가 없거나 권한이 없으면 `null`이다. **던지지 말 것.** 상태 표시가 없다고
 * 채우기까지 막히면 안 된다.
 */
export async function readGdSyncStatus(): Promise<GdSyncStatus | null>
```

구현 요령.

- `getDoc(doc(db, "gdFabricMeta", "sync"))`. 없으면 `null`.
- 전체를 `try`로 감싸고 실패하면 `null`을 돌려준다.
- 읽은 값은 타입을 확인해서 넣는다. 문자열 넷은 `String(... ?? "")`, 숫자 셋은
  `Number.isFinite`를 통과할 때만 쓰고 아니면 `0`.

밀린 날수:

```ts
/**
 * 마지막으로 받은 입력일에서 오늘까지 며칠인지. 형식이 아니면 `null`.
 *
 * **`toISOString()`으로 오늘을 만들지 말 것.** 그 값은 UTC라 한국에서 오전 9시 전에
 * 어제가 나온다. `getFullYear`·`getMonth`·`getDate`로 만든다.
 */
export function gdSyncStaleDays(latestInputDate: string, today: Date): number | null
```

```ts
const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(latestInputDate)
if (!match) return null
const last = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
return Math.round((now - last) / 86400000)
```

문턱:

```ts
/** 4일부터 경고, 8일부터 빨강. GD가 주말에 Hanger Tag을 올리지 않아 3일까지는 정상이다. */
export const GD_SYNC_WARN_DAYS = 4
export const GD_SYNC_ALERT_DAYS = 8
```

## 2. `src/data/gd-fabric.ts`

`GdFillRow`에 셋을 더한다. 전부 **표시 전용 집계**다.

```ts
  /** 22개 채우기 열 중 DD가 비어 있는 칸 수. */
  blankCells: number
  /** 그중 GD에도 값이 없어 영영 못 채우는 칸 수. */
  noSourceCells: number
  /** 그중 GD에 값이 있는데 잠겨서 못 채우는 칸 수. */
  lockedCells: number
```

`GdFillPlan`에도 합계 둘을 더한다. `noSourceCells`, `lockedCells`.

matched 분기의 열 루프를 아래로 바꾼다. **순서를 바꾸지 말 것.**

```ts
    for (const field of GD_FILL_FIELDS) {
      const column = columnsById.get(field.columnId)
      if (!column) throw new Error(`GD 채우기 열을 찾을 수 없습니다: ${field.columnId}`)
      const value = sourceValueOf(document, field.source, field.actualField)
      const before = column.value(record, null)
      if (isDdBlank(before)) {
        blankCells += 1
        if (value === undefined) { noSourceCells += 1; continue }
        if (isLocked(record, column)) { lockedCells += 1; continue }
        changes.push({ rowId, columnId: field.columnId, before, value })
        continue
      }
      if (value === undefined) continue
      if ((typeof before === "string" || typeof before === "number") && !sameValue(before, value, field.kind)) {
        differences.push({ columnId: field.columnId, label: field.label, before, value })
      }
    }
```

**이 재배치로 `changes`와 `differences`의 내용이 바뀌면 안 된다.** 네 갈래를 대조해 보면 같다.

| 경우 | 전 | 후 |
|---|---|---|
| GD 값 없음 | `continue` | 빈칸이면 `noSourceCells` 세고 `continue` |
| GD 값 있고 DD 빈칸, 안 잠김 | `changes` | 같음 |
| GD 값 있고 DD 빈칸, 잠김 | 아무것도 안 함 | `lockedCells` 세기만 함 |
| GD 값 있고 DD 값 있고 다름 | `differences` | 같음 |

`missing`과 `duplicate` 분기의 행에는 셋 다 `0`을 넣는다. GD 문서가 없어 셀 기준이 없다.

**`GdFillRow.status` 값 이름(`matched`·`missing`·`duplicate`)을 바꾸지 말 것.** 화면 문구만 바꾼다.

## 3. `src/components/dd/GdFillDialog.tsx`

### prop 하나 추가

```ts
  loadStatus: () => Promise<GdSyncStatus | null>
```

여는 effect에서 plan과 같이 읽는다.

```ts
const [next, status] = await Promise.all([loadPlan(), loadStatus().catch(() => null)])
```

**상태 읽기 실패가 plan을 막지 않게 할 것.** `catch`를 빼지 말 것.
`setStatus(status)`를 `active` 검사 뒤에 둔다. 닫힌 뒤 setState 하면 경고가 난다.

### 머리말 아래 상태 줄

`DialogHeader`의 설명 문단 바로 아래다. 상태가 `null`이면 아무것도 그리지 않는다.

- 밀린 날수 `days`가 `GD_SYNC_ALERT_DAYS` 이상이면 `text-[var(--destructive)]`,
  `GD_SYNC_WARN_DAYS` 이상이면 앰버(`text-amber-600 dark:text-amber-500`), 아니면 기본 흐린 글자.
- 문구

```
GD 수집 {collectionLatestInputDate}까지, {days}일 전. 적재 문서 {documentCount}건.
```

`days`가 0이면 `오늘`, 1이면 `어제`로 적는다. 경고 구간이면 앞에 한 문장을 더 붙인다.

```
GD 수집이 밀려 있습니다. 새로 발행된 Arrange#는 아직 채울 수 없습니다.
```

`failedCount`가 0보다 크면 그 뒤에 `적재 실패 {failedCount}건.`을 더 붙인다.

### 요약 줄

지금 줄에서 「GD 없음」을 「GD 미수집」으로 바꾸고, 「다른 N칸」 뒤에
`· GD에도 없는 빈칸 {plan.noSourceCells}칸`을 끼운다.
`plan.lockedCells`가 0보다 클 때만 `· 잠긴 빈칸 {plan.lockedCells}칸`을 더 끼운다.

### 「채울 칸」 칸

지금은 `missing`, `duplicate`, 숫자 셋뿐이다. 아래 순서로 가른다. **순서를 바꾸지 말 것.**

```
status === "missing"        → <Badge variant="outline">GD 미수집</Badge>
status === "duplicate"      → <Badge variant="outline">중복 문서</Badge>
changes.length > 0          → 숫자
lockedCells > 0             → <Badge variant="outline">잠긴 칸 {lockedCells}</Badge>
noSourceCells > 0           → <Badge variant="outline">GD에 값 없음</Badge>
그 외                        → <span className="text-[var(--muted-foreground)]">다 찼음</span>
```

`GD 미수집` 뱃지에는 `title`로 `GD MES에 이 Arrange#의 Hanger Tag이 아직 없습니다.`를,
`GD에 값 없음` 뱃지에는 `title`로 `빈 칸 {blankCells}개가 GD에서도 비어 있습니다.`를 단다.

## 4. `src/routes/DevelopmentMasterSheet.tsx`

### 대화상자에 넘기기

`loadGdFillPlan` 옆에 둔다.

```ts
const loadGdSyncStatus = useCallback(() => readGdSyncStatus(), [])
```

`<GdFillDialog ... loadStatus={loadGdSyncStatus} />`.

### 도구줄 버튼에 점

**관리자일 때만** 마운트에서 한 번 읽는다. 읽기 1회다.

```ts
const [gdSyncStale, setGdSyncStale] = useState<number | null>(null)
useEffect(() => {
  if (!isAdmin) return
  let active = true
  void readGdSyncStatus().then((status) => {
    if (!active || !status) return
    setGdSyncStale(gdSyncStaleDays(status.collectionLatestInputDate, new Date()))
  }).catch(() => undefined)
  return () => { active = false }
}, [isAdmin])
```

밀린 날수가 `GD_SYNC_WARN_DAYS` 이상이면 버튼 안 아이콘 오른쪽 위에 지름 6px 점을 찍고
`title`을 `GD 수집이 {days}일 밀려 있습니다. 눌러서 확인하십시오.`로 바꾼다.
그렇지 않으면 지금 `title` 그대로다.

점은 버튼을 `relative`로 두고 `absolute right-1 top-1 size-1.5 rounded-full`에
경고면 앰버, 빨강 구간이면 `bg-[var(--destructive)]`로 칠한다.

**숫자 뱃지를 만들지 말 것.** 도구줄에 버튼이 열 개가 넘어 숫자가 붙으면 줄이 흔들린다.

## 하지 말 것

- **`gdFabricData`를 전체 구독하거나 조건 없이 `getDocs` 하지 말 것.** 17,588건이다.
  `gdDocumentsByArrange`의 `where("arrangeNo", "in", chunk)` 30개 끊기를 그대로 둔다.
- **`gdFabricMeta/sync`를 `onSnapshot`으로 구독하지 말 것.**
- **`CACHE_KEYS`에 `gdFabricMeta`를 넣지 말 것.** `state/{key}` 청크 동기화와 무관한 컬렉션이다.
- **`GD_FILL_FIELDS` 22개 매핑을 건드리지 말 것.**
- **`applyGdFill`을 건드리지 말 것.** 저장 경로이고 이번 작업과 무관하다.
- 날짜를 `toISOString()`으로 만들지 말 것.
- `firestore.rules`를 고치지 말 것. `gdFabricMeta` 규칙은 2026-12-10에 이미 배포했다.
- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset`이나 `git checkout`으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라.
- `npm run build`는 모든 수정을 마친 뒤 한 번만 돌려라.
- `public/data` 아래 JSON을 열지 마라.
- 외부 자격증명이 드는 명령을 돌리지 마라. `tools/gd-mes` 아래 스크립트와 `firebase` 명령을 실행하지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.

## 검증

- `npm run build` 한 번.
- 마지막 보고는 수정 파일, 검증 결과, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.

화면 확인은 박향근이 한다. DD MASTER에서 「GD 데이터 채우기」를 눌러
요약 줄 숫자가 위 기준값과 같은지, 상태 줄이 `2026-12-10까지`로 뜨는지 본다.
