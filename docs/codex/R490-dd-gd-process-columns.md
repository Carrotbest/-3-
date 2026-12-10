# R490 DD 공정 현황을 GD MES 기준으로 바꾼다

상태: 미착수. R489(수집기)는 구현과 검증이 끝났다. R491(대상 좁히기)도 끝났다.

**R492 는 끝났다**(2026-12-10 시공, 검증 통과). 그쪽이 공정 목표일 체계를 걷어내면서
`DevelopmentMasterSheet.tsx` 에서 366행을 들어냈다. **그래서 아래 본문에 적힌 줄 번호 중
일부가 밀렸다. 다음 표가 R492 이후 실측값이고 이것이 맞다.**

| 자리 | 파일 | 줄 |
|---|---|---|
| `DdProcess` | `src/data/dd-workflow.ts` | 4 (같은 파일이라 import 불필요) |
| `isGdRecord` | `src/data/dd-workflow.ts` | 86 |
| `processReached` | `src/data/dd-workflow.ts` | 197~202 |
| 공정 완료일 네 쌍 | `src/data/dd-workflow.ts` | 296~299 |
| 업체와 완료일 짝 | `src/data/dd-workflow.ts` | 312~315 |
| `tech.processDates` | `src/data/schema.ts` | 20 |
| 내보내기 Status 넷 | `src/data/dd-export.ts` | 92~98 |
| 주간 공정 카운트 | `src/data/derive.ts` | 1089 |
| REQUEST 공정 단계 | `src/data/request-process-stage.ts` | 85 |
| `GroupKey` | `DevelopmentMasterSheet.tsx` | 150 |
| `gdReceiptDateRender` | `DevelopmentMasterSheet.tsx` | 211 |
| `scheduleCellRender` | `DevelopmentMasterSheet.tsx` | 234 |
| 공정 열 넷(`yarnStatus` 등) | `DevelopmentMasterSheet.tsx` | 344~350 |
| `DEFAULT_OPEN` | `DevelopmentMasterSheet.tsx` | 424 |
| `COMPUTED_COLUMN_IDS` | `DevelopmentMasterSheet.tsx` | 846 |
| `isLockedCell` | `DevelopmentMasterSheet.tsx` | 1212 |

**`scheduleCellRender` 는 이제 두 줄짜리다.** 괄호와 지연 배경이 전부 빠졌다.

```ts
const scheduleCellRender = (process: DdProcess): NonNullable<MasterColumn["render"]> => (record) =>
  <>{dateText(String(record.tech?.processDates?.[process] ?? "").trim())}</>
```

`tech.targetDates`(schema 22행)는 **R492 가 남겨 둔 폐기 자리다. 읽지도 쓰지도 마라.**

이 문서는 2026-12-10 오전판을 **버리고 다시 쓴 것**이다. 옛판은 "기존 네 칸을 건드리지
않고 읽기 전용 여덟 칸만 붙인다"였다. 박향근이 그 설계를 물렸다.

> MES 기준으로 입력하면 좋겠다. (...) 나는 GD 개발 샘플에 대해선 모든 공정 현황과
> 데이터가 daily 로 자동 입력되기를 원한다. 그리고 그 현황과 데이터가 사람이 입력하는
> 것보다 정확해야 한다.

그리고 편직의 뜻을 정했다.

> arrange 일자를 편직 완료일로 봐도 무방하다.

## 왜 MES 를 바로 읽는가

GD 현지 담당이 매일 저녁 7시에 보내는 엑셀 현황은 **그 자신이 MES 에서 내려받은 것**이다.
근거가 있다. 그 엑셀의 현재공정 칸에 든 값이 `finish`, `net dry`, `arrangement` 로
**MES 공정 카드의 단계 이름 그대로**다. 사람이 옮겨 적고 있다.

받는 쪽은 다음 날 아침에 연다. 그래서 하루가 밀린다. 게다가 그 엑셀은 현재 단계 한 단어뿐이고
1,712건 중 1,504건(88%)이 `finish` 다. 끝난 건은 전부 같은 글자라 이력이 없다.

MES 를 직접 읽으면 사람 손 하나와 하루를 같이 덜어낸다.

## 공정 짝

| DD 칸 | GD 단계 | 카드에 있는 비율 | 비고 |
|---|---|---|---|
| 원사 | **없다** | | GD 는 염색 공장이라 원사를 안 받는다. 사람이 적는다 |
| 편직 | `Complete Arrange` | 100% | 박향근이 편직 완료로 봐도 된다고 정했다 |
| 염색 | `Net Dry` | 98% | 박향근 정의 |
| 가공 | `Final Inspection` | 90% | 박향근 정의의 finish |

**원사 칸은 이 작업에서 건드리지 않는다.** GD MES 13개 화면을 전부 열어 확인했다. 원사 입고
자료가 없다. 일일 엑셀에는 있지만 그건 메일 경로라 별도 건이다.

## 설계

### `tech.processDates` 에 GD 값을 쓰지 않는다

두 함정에 정면으로 걸린다. 반드시 피해야 한다.

**R374.** 공정 칸 하나가 목표와 완료를 순서대로 받는다. `updateRecordCell` 은 목표와 완료가
둘 다 비어 있을 때 들어온 첫 날짜를 **목표일로** 넣는다. GD 실적을 그 경로로 흘리면 실적이
목표일로 박힌다.

**R372.** 2026-10-30 에 복제본이 `processDates` 를 채워 네 공정 전부에 지연 괄호가 붙은
적이 있다. `reached()` 가 `날짜 <= 오늘` 로 도달을 판정하기 때문이다.

그래서 **새 자리에 담는다.**

```
tech.processDates   사람이 적은 값. 그대로 남는다. 아무도 덮지 않는다
tech.gdProcess      GD 실적. 기계만 쓴다
```

사람이 적은 값을 지우지 않는 것은 되돌릴 수 있게 하기 위해서다. 한 달 뒤에 "GD 가 정말 더
정확했나"를 숫자로 확인할 수 있어야 한다. 실측으로 DD 와 GD 는 ±3일 안에 76~78% 가 들고
날짜까지 같은 것은 17~22% 다. 두 값은 서로 다른 사건을 적고 있다.

### 읽는 쪽에서 GD 를 우선한다

`tech.processDates` 를 읽는 곳이 지금 **여섯 군데**다. 한 군데라도 빠지면 화면과 보고서가
어긋난다. 그래서 해석 함수 하나를 만들고 **전부 그리로 보낸다.**

| 파일 | 줄 | 하는 일 |
|---|---|---|
| `src/data/dd-workflow.ts` | 193~198 | `processReached`, `stage` |
| `src/data/dd-workflow.ts` | 292~295 | 공정 완료일 네 쌍 |
| `src/data/dd-workflow.ts` | 308~311 | 업체와 완료일 짝 |
| `src/data/dd-export.ts` | 92~98 | 내보내기 Status 네 칸 |
| `src/data/derive.ts` | 1089 | 주간 공정 카운트 |
| `src/data/request-process-stage.ts` | 85 | REQUEST 공정 단계 |
| `src/routes/DevelopmentMasterSheet.tsx` | 283 | `scheduleCellRender` |

## 파일별 조치

### 1. `src/data/schema.ts`

`tech` 안에 `gdProcess` 를 더한다. **전부 문자열이다.**

```ts
/**
 * GD MES 공정 카드에서 받은 실적(R490). `gdProcessCard` 컬렉션이 원본이고 여기 있는 것은
 * 사본이다. DD MASTER 가 자동으로 채운다. 사람이 고치지 않는다.
 *
 * 값이 없는 칸은 빈 문자열이다. `undefined` 를 넣으면 Firestore 가 키를 거부한다(R340).
 */
gdProcess?: {
  arrangement?: string
  preSetting?: string
  pDyeing?: string
  cDyeing?: string
  netDry?: string
  tenter?: string
  tumble?: string
  inspection?: string
  /** 카드의 마지막 단계 이름. 현재 어디까지 왔는지 한 줄로 보여 줄 때 쓴다 */
  lastStep?: string
  /** 공정 경로. 빈 칸이 왜 비었는지 설명한다. 텀블을 안 거치는 원단이 43% 다 */
  route?: string
}
```

필드 이름은 `tools/gd-mes/cards.mjs` 의 `GROUP_FIELDS` 와 **글자까지 같아야 한다.** 거기서
온 값을 그대로 담는다.

### 2. `src/data/dd-workflow.ts` 해석 함수

`isGdRecord`(82행) 아래에 둔다.

`DdProcess` 는 R492 가 이 파일 4행으로 옮겨 두었다. **import 가 필요 없다.**

```ts
/** DD 공정 칸과 GD 단계의 짝(R490). 원사는 GD MES 에 자료가 없어 비운다. */
const GD_PROCESS_BY_DD = {
  yarn: null,
  knitting: "arrangement",
  dyeing: "netDry",
  finishing: "inspection",
} as const

/**
 * 그 공정의 완료일을 돌려준다(R490).
 *
 * **GD 건이면 GD 실적이 먼저다.** 박향근이 2026-12-10 에 정했다. 현지 담당이 MES 를 보고
 * 옮겨 적은 것을 다시 사람이 받아 적는 것보다 MES 를 직접 읽는 쪽이 정확하고 하루 빠르다.
 *
 * **GD 값이 비면 사람이 적은 값으로 내려간다.** 공정이 아직 안 끝났거나 카드를 아직 못 받은
 * 경우다. 거기서 빈 칸을 돌려주면 이미 쌓인 기록이 화면에서 사라진다.
 *
 * 국내·생산 건은 `isGdRecord` 가 걸러 내 사람 값만 본다.
 */
export function processDateOf(record: DevRecord, process: DdProcess): string {
  const key = GD_PROCESS_BY_DD[process]
  if (key && isGdRecord(record)) {
    const gd = String(record.tech?.gdProcess?.[key] ?? "").trim()
    if (gd) return gd
  }
  return String(record.tech?.processDates?.[process] ?? "").trim()
}
```

그리고 위 표의 일곱 자리를 전부 이 함수로 바꾼다. `dd-workflow.ts` 193~198 은 이렇게 된다.

```ts
    const processReached = {
      yarn: flDone || reached(processDateOf(record, "yarn"), today),
      knitting: flDone || reached(processDateOf(record, "knitting"), today),
      dyeing: flDone || reached(processDateOf(record, "dyeing"), today),
      finishing: flDone || reached(processDateOf(record, "finishing"), today),
    }
```

`processDates` 지역 변수(193행)가 다른 데 안 쓰이면 지운다.

**이 변경으로 HOME 공정 카운트, 주간 보고, stage, REQUEST 단계, 내보내기가 한꺼번에 움직인다.
그것이 목적이다.** 박향근에게 보고할 때 "첫 적용 때 숫자가 한 번 크게 바뀐다"를 적어라.

### 3. `src/routes/DevelopmentMasterSheet.tsx` 공정 칸 표시

`scheduleCellRender`(283행) 첫 줄만 바꾼다.

```ts
const scheduleCellRender = (process: DdProcess): NonNullable<MasterColumn["render"]> => (record) => {
  const actual = processDateOf(record, process)
  const target = String(record.tech?.targetDates?.[process] ?? "").trim()
```

나머지는 그대로다. 목표 대비 괄호, 기울임꼴 목표, 지연 색이 전부 살아 있다.

그리고 **GD 값이 사람이 적은 값과 다를 때 툴팁에 알린다.** R492 뒤로 `title` 이 아예 없으니
새로 단다.

```ts
const scheduleCellRender = (process: DdProcess): NonNullable<MasterColumn["render"]> => (record) => {
  const shown = processDateOf(record, process)
  const typed = String(record.tech?.processDates?.[process] ?? "").trim()
  const note = shown && shown !== typed
    ? (typed ? `GD MES 실적. 입력값 ${dateText(typed)}` : "GD MES 실적")
    : undefined
  return <span title={note}>{dateText(shown)}</span>
}
```

네 칸의 `value` 도 같이 바꾼다. 복사와 정렬이 `value` 를 쓰기 때문에 여기를 빼면 화면과
복사본이 어긋난다. 414행 근처의 네 줄이다.

```ts
{ id: "yarnStatus", ..., value: (row) => processDateOf(row, "yarn"), render: scheduleCellRender("yarn") },
{ id: "knittingStatus", ..., value: (row) => processDateOf(row, "knitting"), ... },
{ id: "dyeingStatus", ..., value: (row) => processDateOf(row, "dyeing"), ... },
{ id: "finishingStatus", ..., value: (row) => processDateOf(row, "finishing"), ... },
```

### 4. 잠금

GD 가 쓴 칸을 사람이 고치면 값이 `processDates` 로 가고 화면은 안 바뀐다. 쳤는데 아무 일도
안 일어나는 칸은 가장 나쁜 칸이다. **막는다.**

`isLockedCell`에 한 줄 더한다. **R492 가 그 함수를 줄여 놓았다.** 지금은 1212행이고 Due Date
잠금이 빠지면서 셋째 인자가 `_canEditLocked` 로 밑줄이 붙어 있다(쓰는 데가 없어서다).
**여기서 다시 쓰므로 밑줄을 떼라.** 호출하는 쪽 배선은 그대로 살아 있다.

```ts
/** GD 실적이 들어와 사람이 못 고치는 공정 칸(R490). 원사는 GD 에 자료가 없어 빠진다. */
const GD_FILLED_COLUMN_IDS = new Map([
  ["knittingStatus", "knitting"],
  ["dyeingStatus", "dyeing"],
  ["finishingStatus", "finishing"],
] as const)

const isGdFilledCell = (record: DevRecord, column: MasterColumn): boolean => {
  const process = GD_FILLED_COLUMN_IDS.get(column.id as never)
  if (!process || !isGdRecord(record)) return false
  return Boolean(processDateOf(record, process)) && processDateOf(record, process) !== String(record.tech?.processDates?.[process] ?? "").trim()
}

const isLockedCell = (record: DevRecord, column: MasterColumn, canEditLocked = false): boolean =>
  isFixedColumn(column)
  || (GD_ONLY_COLUMN_IDS.has(column.id) && !isGdRecord(record))
  || (column.id === "dueDate" && !canEditLocked && isDueDateLocked(record))
  || (!canEditLocked && isGdFilledCell(record, column))
```

**GD 값이 있을 때만 잠근다.** 아직 안 온 공정은 열려 있어서 사람이 평소처럼 적을 수 있다.
관리자는 `canEditLocked` 로 연다.

### 5. 자동 채우기

`DevelopmentMasterSheet.tsx` 에 효과 하나를 더한다. REQUEST 화면의 결과 자동 완료(R359)와
같은 모양이다.

**`currentUserCanEditKey` 는 이 파일에 없다.** `src/data/auth.ts` 114행이 원본이고 지금
`DevelopmentMasterSheet.tsx` 는 `../data/auth` 를 아예 import 하지 않는다. 더해야 한다.
이 파일의 관리자 판정(`isAdmin`)은 `useAuthStore` 에서 오는 별개 값이라 그것으로 갈음하지
마라. 관리자만 채우면 나머지 담당자 화면에서는 영영 안 채워진다.

```
조건   편집 권한자가 DD MASTER 를 열었다
대상   records 중 isGdRecord 인 것
읽기   gdProcessCard 컬렉션, where("arrangeNo","in",chunk) 30개씩
비교   tech.gdProcess 와 카드 내용이 다른 행만
쓰기   한 번에 모아 writeDevelopmentRecords 한 번
```

**효과 의존성 배열에 `commitRecords` 나 `records` 를 넣지 마라(R359).** 쓰면 records 가
바뀌고 효과가 다시 돌아 무한히 돈다. 한 번만 돌게 `useRef` 가드를 둔다.

```ts
const gdProcessFilled = useRef(false)
useEffect(() => {
  if (gdProcessFilled.current) return
  if (!currentUserCanEditKey("records")) return
  gdProcessFilled.current = true
  void (async () => { ... })()
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [])
```

**`gdProcessCard` 를 전체 구독하지 마라.** `where in` 30개씩 끊는다. `gd-fabric.ts` 가
그렇게 하고 있으니 그 모양을 그대로 베낀다. `onSnapshot` 을 쓰지 마라. 한 번 읽고 끝이다.

비교는 여덟 칸과 `lastStep`, `route` 를 전부 본다. 하나라도 다르면 그 행을 쓴다. **값이
같으면 쓰지 않는다.** 매번 쓰면 동기화가 끝없이 돈다.

빈 값은 빈 문자열이다. `undefined` 를 넣지 마라(R340).

실패하면 조용히 넘어간다. 화면이 안 뜨는 것보다 공정 칸이 하루 늦는 쪽이 낫다. `console.warn`
한 줄만 남기고 **arrange# 를 로그에 찍지 마라.**

### 6. GD 공정 여덟 칸

박향근이 Sample Status 의 Process 격자를 보고 "이 정도 현황이면 충분하다"고 했다. 그 모양을
새 묶음으로 붙인다. `tech.gdProcess` 에서 읽으니 Firestore 를 따로 안 읽는다.

`GroupKey`(151행)에 `gdProcess` 를 더하고 `DEFAULT_OPEN`(497행)에 `gdProcess: false` 를
더한다. 열 여덟 개를 `COMPUTED_COLUMN_IDS`(941행)에 **전부** 넣는다. 사람이 고칠 값이 아니다.

| id | label | width |
|---|---|---|
| `gdArrangement` | Arrangement | 86 |
| `gdPreSetting` | Pre Setting | 86 |
| `gdPDyeing` | P-Dyeing | 86 |
| `gdCDyeing` | C-Dyeing | 86 |
| `gdNetDry` | Net Dry | 86 |
| `gdTenter` | Tenter | 86 |
| `gdTumble` | Tumble | 86 |
| `gdInspection` | Inspection | 86 |

전부 `date: true`, `value` 는 `(row) => row.tech?.gdProcess?.<칸> ?? ""`.

국내·생산 건은 `<NotApplicable />` 을 보인다. `gdReceiptDateRender`(212행)가 그 모양을
쓰고 있으니 같은 식으로 한다.

## 하지 말 것

- **`tech.processDates` 에 GD 값을 쓰지 마라.** R374 와 R372 에 정면으로 걸린다.
- **`updateRecordCell` 로 GD 값을 넣지 마라.** 목표일로 박힌다.
- **국내·생산 건을 건드리지 마라.** `isGdRecord` 로 먼저 거른다.
- **원사 칸을 건드리지 마라.** GD MES 에 자료가 없다.
- **`gdProcessCard` 를 전체 구독하지 마라.** `where in` 30개씩이다.
- **`undefined` 를 넣지 마라.** 빈 문자열이다(R340).
- **수집기(`tools/gd-mes/`)를 고치지 마라.** R489 와 R491 에서 끝났다.
- **`firestore.rules` 를 고치지 마라.** R489 에서 끝났다.
- **arrange# 를 `console` 에 찍지 마라.** 협력사 자료다.
- 커밋하거나 푸시하지 마라.

## 검증

1. `npm run build` 가 통과한다.
2. `grep -rn "processDates" src/` 결과에 `processDateOf` 를 안 거친 읽기가 남아 있지 않다.
   `schema.ts` 의 정의와 `dd-workflow.ts` 의 해석 함수 안쪽은 예외다.
3. `grep -rn "gdProcess" src/` 에 쓰기가 자동 채우기 한 곳에만 있다.
4. 효과 의존성 배열에 `records` 나 `commitRecords` 가 없다.

화면 확인은 박향근이 한다. 다음을 적어 보고해라.

- DD MASTER 를 열고 GD 행의 편직·염색·가공 완료 칸이 바뀌었는지
- 그 칸에 마우스를 올려 툴팁에 입력값과 GD 실적이 같이 보이는지
- 그 칸을 눌러 고쳐지지 않는지
- 도구줄에서 GD 공정 묶음을 펴면 여덟 칸이 보이는지
- 국내·생산 행의 네 칸이 안 바뀌었는지
- HOME 공정 카운트가 달라졌는지
