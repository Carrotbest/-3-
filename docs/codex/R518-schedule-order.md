# R518 공정 SCHEDULE 날짜 순서 검사

상태: 미착수.

원사, 편직, 염색, 가공은 순서대로 일어난다. 뒤 공정의 완료일이 앞 공정보다
빠를 수 없다. 지금은 아무 검사가 없어 거꾸로 된 날짜가 그냥 저장된다.
박향근이 2026-12-17 에 실제 화면에서 가공 12-16 이 염색 12-31 보다 빠른 행을
보고 지시했다.

요구는 셋이다.
1. 앞 공정보다 빠른 날짜를 **새로 넣는 것을 막는다.**
2. **이미 들어 있는 것은 막지 않는다.** 고치도록 유도만 한다.
3. 어긋난 칸은 회색 대신 **빨간색**으로 칠하고 **우측 상단에 표시**를 단다.

## 지금 구조

- 열은 `src/routes/DevelopmentMasterSheet.tsx` 360행 `공정 SCHEDULE` 그룹이다.
  공정마다 업체와 완료일 두 칸이고, 완료일은 `yarnStatus`, `knittingStatus`,
  `dyeingStatus`, `finishingStatus` 넷이다.
- 날짜는 `tech.processDates` 한 곳에만 있다. 읽는 길은 `processDateOf`.
- 순서는 `src/data/dd-workflow.ts` 5행 `DD_PROCESSES` 에 이미 있다.
  `["yarn", "knitting", "dyeing", "finishing"]`. **이 배열을 순서의 근거로 쓴다.
  새 배열을 만들지 마라.**
- 회색 칠은 같은 파일 1516행이다. `SCHEDULE_DATE_COLUMN_IDS` 와
  `PAST_SCHEDULE_BG` 로 오늘보다 이전이면 덮는다.
- 칸 내용은 245행 `scheduleCellRender` 가 만든다.

## 수정 1. 어긋난 공정을 찾는 함수

`src/data/dd-workflow.ts`, `processDateOf` 바로 아래에 넣는다.

```ts
/** 어긋난 공정 하나. 이 공정이 어느 앞 공정보다 빠른지 함께 들고 있다. */
export interface ProcessOrderConflict {
  /** 이 공정보다 빨라서 문제다. */
  blockedBy: DdProcess
  /** 그 앞 공정의 날짜(YYYY-MM-DD). */
  earliest: string
}

const PROCESS_LABELS: Record<DdProcess, string> = {
  yarn: "원사", knitting: "편직", dyeing: "염색", finishing: "가공",
}
export const ddProcessLabel = (process: DdProcess): string => PROCESS_LABELS[process]

// 레코드는 고칠 때마다 새 객체다. 참조로 캐시하면 저절로 비워진다.
const orderConflictCache = new WeakMap<DevRecord, Map<DdProcess, ProcessOrderConflict>>()

/**
 * 공정 순서를 어긴 칸을 찾는다(R518).
 *
 * 앞 공정 **전부** 중 가장 늦은 날짜와 견준다. 바로 앞 공정만 보면
 * 원사 12-31, 편직 12-01, 염색 12-02 에서 염색이 통과한다. 원사가 안 들어온
 * 날에 염색이 끝날 수는 없다.
 *
 * **같은 날은 어김이 아니다.** 당일에 넘기는 일이 흔하다. 더 빠른 것만 잡는다.
 * 빈 칸은 건너뛴다. 아직 안 끝난 공정이지 틀린 값이 아니다.
 * 날짜 형식이 아닌 값도 건너뛴다. 그것은 `ddWarnings` 의 `dateFormat` 이 맡는다.
 */
export function processOrderConflicts(record: DevRecord): ReadonlyMap<DdProcess, ProcessOrderConflict> {
  const cached = orderConflictCache.get(record)
  if (cached) return cached
  const conflicts = new Map<DdProcess, ProcessOrderConflict>()
  let latest: { process: DdProcess; date: string } | null = null
  for (const process of DD_PROCESSES) {
    const value = processDateOf(record, process)
    if (!value || !isDateValue(value)) continue
    if (latest && value < latest.date) {
      conflicts.set(process, { blockedBy: latest.process, earliest: latest.date })
    } else {
      latest = { process, date: value }
    }
  }
  orderConflictCache.set(record, conflicts)
  return conflicts
}
```

**지킬 것.**

- `YYYY-MM-DD` 는 문자열 비교로 날짜 순서가 맞는다. `new Date()` 를 쓰지 마라.
  이 파일 95행 근처 주석이 같은 것을 이미 경고한다.
- 어긴 칸은 `latest` 를 **갱신하지 않는다.** 틀린 값을 기준으로 삼으면 뒤 공정이
  줄줄이 딸려 어긋난다.
- `isDateValue` 는 이 파일에 이미 있다. 새로 만들지 마라.

## 수정 2. 새 어김만 막는다

`src/store/useAppStore.ts`. `invalidFlEdits`(459행) 바로 아래에 넣는다.
**그 함수를 그대로 본떠라.** 새로 생긴 것만 잡고 원래 있던 것은 안 건드리는
방식이 이미 거기 있다.

```ts
/**
 * 이번 수정으로 **새로 생긴** 공정 순서 어김만 돌려준다(R518).
 * 원래 어긋나 있던 칸은 문제 삼지 않는다. 그것까지 막으면 그 행을 아예
 * 고칠 수 없게 되어 사용자가 어김을 바로잡을 길이 사라진다.
 */
function newProcessOrderEdits(before: readonly DevRecord[], after: readonly DevRecord[]): string[] {
  const previous = new Map(before.map((record) => [recordIdentity(record), processOrderConflicts(record)]))
  const messages: string[] = []
  after.forEach((record) => {
    const had = previous.get(recordIdentity(record))
    processOrderConflicts(record).forEach((conflict, process) => {
      if (had?.has(process)) return
      const style = String(record.styleNo ?? "").trim() || "(Style No. 없음)"
      messages.push(`${style} ${ddProcessLabel(process)} ${processDateOf(record, process)} (${ddProcessLabel(conflict.blockedBy)} ${conflict.earliest} 보다 빠름)`)
    })
  })
  return messages
}
```

막는 자리는 **둘**이다. 각각 `invalidFl` 검사 **바로 다음**에 같은 모양으로 넣는다.

- `saveDevelopmentRecord` (744행). 셀 하나 고치는 길이다.
- `writeDevelopmentRecords` (851행). 붙여넣기와 채우기다. 여기서는
  `recalculate` 가 참일 때만 검사한다. `invalidFl` 과 같다.

```ts
  const badOrder = newProcessOrderEdits(current, next)
  if (badOrder.length) {
    noticeBlocked("format", "DD 수정", badOrder.slice(0, 5), "공정 완료일은 원사, 편직, 염색, 가공 순서를 거스를 수 없습니다. 앞 공정 날짜를 먼저 고쳐 주세요.")
    return
  }
```

`writeDevelopmentRecords` 쪽은 `current` 대신 `before` 이고 `return null` 이다.
안내문 첫 인자도 `"DD 붙여넣기"` 로 한다. 그 함수의 `invalidFl` 블록을 보고 맞춰라.

**지킬 것.**

- **`saveDevelopmentIntakeRecords`(773행)에는 넣지 마라.** 밖에서 들어오는
  업로드다. 막으면 수입 자체가 멈춘다. 들어온 뒤 빨간 칸으로 보이면 된다.
- `blockedByWarehouseDrift` 호출보다 **앞에** 둔다. 창고 검사가 더 비싸다.
- 목록은 다섯 줄까지만 보낸다. 붙여넣기 한 번에 수십 줄이 나올 수 있다.

## 수정 3. 빨간 칸과 우측 상단 표시

`src/routes/DevelopmentMasterSheet.tsx`.

### 3-a. 칸 배경

460행 `PAST_SCHEDULE_BG` 아래에 더한다.

```ts
/** 순서를 어긴 공정 완료일. 회색보다 먼저다. 지나간 날짜라도 빨강으로 보여야 한다. */
const ORDER_BREAK_BG = "color-mix(in srgb, var(--destructive) 20%, var(--card))"
```

1515행부터의 `pastScheduleStyle` 계산을 이렇게 바꾼다.

```ts
  // 공정 완료일이 오늘보다 이전이면 지나간 공정이다. 남은 공정만 눈에 들어오게 회색으로 덮는다.
  // 순서를 어긴 칸은 회색을 건너뛰고 빨강으로 칠한다(R518). 지나간 공정이라도 고쳐야 할 값이다.
  const scheduleProcess = SCHEDULE_PROCESS_BY_COLUMN[column.id]
  const orderConflict = scheduleProcess ? processOrderConflicts(record).get(scheduleProcess) ?? null : null
  const scheduleDate = scheduleProcess ? toDate(column.value(record, ledger)) : null
  const pastScheduleStyle = sel.inRange ? null
    : orderConflict ? { backgroundColor: ORDER_BREAK_BG }
    : scheduleDate && dayStamp(scheduleDate) < dayStamp(new Date()) ? { backgroundColor: PAST_SCHEDULE_BG }
    : null
```

`SCHEDULE_DATE_COLUMN_IDS` 를 열 id 에서 공정으로 가는 표로 바꾼다. 460행 근처다.

```ts
/** 공정 SCHEDULE 완료일 열과 그 공정. 회색과 순서 검사 둘 다 이 표로 돈다. */
const SCHEDULE_PROCESS_BY_COLUMN: Record<string, DdProcess | undefined> = {
  yarnStatus: "yarn", knittingStatus: "knitting", dyeingStatus: "dyeing", finishingStatus: "finishing",
}
```

**`SCHEDULE_DATE_COLUMN_IDS` 를 쓰는 다른 자리가 있는지 먼저 찾아라.** 있으면
그 자리도 새 표로 바꾼다. 없으면 상수를 지운다.

### 3-b. 우측 상단 표시

245행 `scheduleCellRender` 를 바꾼다.

```ts
/** 순서를 어긴 공정 완료일 칸의 우측 상단 표시(R518). 칸이 좁아 글자 대신 삼각형이다. */
const ScheduleOrderMark = ({ conflict }: { conflict: ProcessOrderConflict }) => (
  <span
    aria-label={`${ddProcessLabel(conflict.blockedBy)} ${conflict.earliest} 보다 빠릅니다`}
    title={`${ddProcessLabel(conflict.blockedBy)} 완료일(${conflict.earliest})보다 빠릅니다. 공정 순서는 원사, 편직, 염색, 가공입니다.`}
    className="absolute right-0 top-0 size-0 border-l-[6px] border-t-[6px] border-l-transparent border-t-[var(--destructive)]"
  />
)

const scheduleCellRender = (process: DdProcess): NonNullable<MasterColumn["render"]> => (record) => {
  const conflict = processOrderConflicts(record).get(process)
  if (!conflict) return <>{dateText(processDateOf(record, process))}</>
  return (
    <span className="relative block min-w-0 pr-2">
      <span className="block truncate text-[var(--destructive)]">{dateText(processDateOf(record, process))}</span>
      <ScheduleOrderMark conflict={conflict} />
    </span>
  )
}
```

**지킬 것.**

- 표시는 `absolute` 라 감싸는 `span` 에 `relative` 가 있어야 한다. 같은 파일
  `storageNo` 열이 같은 수법을 쓴다(1526행 근처). 그것을 본떠라.
- **`td` 에 `relative` 를 더하지 마라.** 셀 5천 개에 다 붙는다. 어긴 칸만 감싼다.
- 어김이 없으면 **예전과 똑같은 것을 돌려준다.** 위 코드의 첫 `return` 이다.
  대다수 칸이 이 길로 간다.

## 하지 말 것

- **`ddWarnings` 에 새 키를 더하지 마라.** 그것은 행 단위 경고이고 이것은 칸
  단위다. 행 끝 삼각형에 섞이면 어느 칸인지 알 수 없다.
- **`DD_PROCESSES` 순서를 바꾸거나 복제하지 마라.** 엑셀 내보내기와
  `dd-export.ts` 가 같은 순서를 쓴다.
- **`processDates` 저장 구조를 바꾸지 마라.** 95행 주석이 2026-12-10 에 그것으로
  한 번 사고가 났다고 적고 있다.
- **기존 값을 코드로 고치려 들지 마라.** 자동 보정은 없다. 사람이 고친다.
- 마이그레이션 스크립트를 만들지 마라.

## 검증

`npm run build` 와 `tsc --noEmit`.

`processOrderConflicts` 는 순수 함수다. 아래 경우가 맞는지 확인한다.
클로드가 저장소 밖 하네스로 돌린다. 저장소에 테스트 파일을 만들지 마라.

| 원사 | 편직 | 염색 | 가공 | 어긴 칸 |
|---|---|---|---|---|
| 11-28 | 12-20 | 12-31 | 12-16 | 가공 (염색 12-31 보다 빠름) |
| 11-28 | 12-20 | 12-20 | 12-21 | 없음 (같은 날은 통과) |
| 12-31 | 12-01 | 12-02 | 12-03 | 편직, 염색, 가공 셋 다 |
| (빈칸) | 12-20 | (빈칸) | 12-31 | 없음 |
| 11-28 | 아님 | 12-20 | 12-31 | 없음 (형식 오류는 다른 경고가 맡음) |
