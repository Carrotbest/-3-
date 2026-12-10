# R492 공정 목표일 체계를 걷어낸다

상태: 미착수. **R490보다 먼저 한다.** 두 지시서가 같은 함수를 고친다. 이쪽이 먼저 가면
R490이 훨씬 작아진다.

2026-12-10 박향근 지시다.

> dd에서 각 공정 일자가 현재는 모두 목표일/완료일 두가지로 되어 있는데 이 체계를 삭제하고
> 일정 하나로만 간다. 각 담당의 목표에 대한 감시 체계를 삭제한다.

같은 날 두 가지를 더 정했다.

- **목표만 있고 완료가 빈 293칸은 일정 칸으로 옮긴다.** 버리지 않는다.
- **Due Date 쪽 감시도 같이 없앤다.** 지정 납기 사유 창(R375)과 원사 입고 납기 잠금(R376)
  둘 다 간다.

## 실측 (2026-12-07 백업, 358행)

```
공정       목표만   둘다(다름)   완료만   둘다없음
원사          7     147(131)     202        2
편직         78      75( 47)     201        4
염색        101      44( 13)     203       10
가공        107      47( 12)     187       17
```

목표만 있는 칸 293개가 121행에 걸쳐 있다. 둘 다 있는 313칸 중 203칸은 값이 다르다.
**둘 다 있으면 완료가 이긴다.** 실제로 일어난 날이라 고민할 것이 없다.

## 받아들여야 하는 결과

미래 날짜가 `processDates`에 들어간다. `dd-workflow.ts`의 `reached()`는 `날짜 <= 오늘`로
읽으므로 **그날이 지나면 아무도 손대지 않아도 그 공정이 도달로 잡힌다.** HOME 공정 카운트,
주간 보고, `stage`, DD 내보내기가 전부 따라 움직인다.

R372 사고와 **모양이 같다.** 다른 점은 그때는 기계가 목표일을 몰래 복사한 것이고 지금은
사람이 적은 계획일이라는 것이다. 감시를 없앤다는 결정의 당연한 결과다. 공정이 밀리면 그 칸의
날짜를 고쳐야 한다. 안 고치면 끝난 것으로 셈한다.

**`reached()`를 고쳐서 이것을 막으려 하지 마라.** 고치면 완료 판정이 통째로 움직인다.
GD 건은 R490이 올라가면 GD 실적이 우선해 영향이 적고, 국내·생산 건이 이 규칙을 그대로 받는다.

## 1. 자료 옮기기

DD MASTER에 일회성 효과를 둔다. R359 결과 자동 완료, R490 GD 채우기와 같은 모양이다.

```
조건   편집 권한자가 DD MASTER 를 열었다
대상   tech.targetDates 에 값이 하나라도 있는 행
규칙   processDates[p] 가 비고 targetDates[p] 에 값이 있으면 옮긴다
       둘 다 있으면 완료를 남기고 목표를 버린다
뒤처리 tech.targetDates 키를 통째로 지운다
쓰기   바뀐 행만 모아 writeDevelopmentRecords 한 번
```

**`useRef` 가드로 한 번만 돌게 하고 의존성 배열에 `records`나 `commitRecords`를 넣지 마라.**
넣으면 끝없이 돈다(R359).

`delete tech.targetDates`로 키를 지운다. `targetDates: undefined`를 넣지 마라. 값 없는 키가
생긴다(R340). `records`는 `state` 청크 동기화라 `JSON.stringify`가 없는 키를 떼어 내므로
삭제가 그대로 전파된다.

**옮기기가 끝나면 두 번째 실행부터는 바꿀 행이 0이라 저장하지 않는다.** 바뀐 것이 없으면
`writeDevelopmentRecords`를 아예 부르지 마라.

## 2. 파일별 조치

### `src/data/schema.ts`

`targetDates`(27행)를 **지우지 마라.** 옮기기 코드가 읽어야 한다. 주석만 바꾼다.

```ts
  /** @deprecated R492. 옮기기가 끝나면 비는 자리다. 다음 배포에서 뺀다. 새로 읽지 마라. */
  targetDates?: { yarn?: string; knitting?: string; dyeing?: string; finishing?: string }
```

`dueDateFixed`(31행)는 **그대로 둔다.** 지정 납기 굵은 글씨 표시가 남는다. 사라지는 것은
사유 창과 잠금이지 지정과 일반의 구분이 아니다.

### `src/data/dd-schedule.ts` 삭제

이 파일을 import 하는 곳이 `DevelopmentMasterSheet.tsx` 31행 **하나뿐**이다.

`DdScheduleBaseline`, `DdScheduleChange`, `ConfirmResult`, `fetchScheduleBaseline`,
`confirmScheduleBaseline`, `listScheduleChanges`는 **이미 아무도 안 부르는 죽은 코드다.**
`DdDelayReason`, `DD_DELAY_REASON_LABEL`, `appendScheduleChange`, `scheduleRowKey`,
`dayGap`은 전부 이번에 없어지는 감시 체계 전용이다.

남는 것이 타입 셋뿐이므로 **파일을 지우고 `src/data/dd-workflow.ts`로 옮긴다.**

```ts
export type DdProcess = "yarn" | "knitting" | "dyeing" | "finishing"
export const DD_PROCESSES: readonly DdProcess[] = ["yarn", "knitting", "dyeing", "finishing"]
export type DdProcessDates = Partial<Record<DdProcess, string>>
```

`DD_PROCESSES`와 `DdProcessDates`도 지금 쓰는 곳이 없지만 네 공정을 세는 자리가 곧 필요하니
같이 옮긴다. 옮긴 뒤 DD MASTER 31행 import 를 `@/data/dd-workflow`로 바꾼다.

### `src/routes/DevelopmentMasterSheet.tsx`

| 줄 | 하는 일 | 조치 |
|---|---|---|
| 31 | dd-schedule import | `DdProcess`만 `@/data/dd-workflow`에서 |
| 240 | `scheduleProcessOf` 주석 | 목표 언급 삭제 |
| 252~266 | `scheduleToneOf` | 통째로 삭제 |
| 270~299 | `scheduleCellRender` | 아래 참조 |
| 406~423 | 공정 열 묶음 | 목표 열 넷 삭제. 업체·완료 두 칸만 |
| 505 | `OVERDUE_SCHEDULE_BG` | 삭제. 쓰는 자리도 |
| 514~525 | `TARGET_COLUMN_IDS`, `TARGET_PROCESS_BY_COLUMN`, `TARGET_COLUMN_BY_PROCESS` | 삭제 |
| 671 | 열 순서 | `yarnTarget` 등 넷 제거 |
| 682 | 열 너비 | 넷 제거 |
| 698 | `DEFAULT_HIDDEN` | 넷 제거 |
| 953~955 | `rawCellText` 경로 맵 | 목표 네 줄 삭제 |
| 1063~1077 | R374 목표/완료 가름 | 삭제. 늘 `processDates`다 |
| 1339~1343 | `isDueDateLocked`와 `isLockedCell`의 그 줄 | 삭제 |
| 2944~2948 | `rawCellText` 목표일 폴백(R383) | 삭제 |
| 3342 | 복제의 `delete tech.targetDates` | 삭제 |
| 3990~3996 | 접수 가공 목표일 필수 검사 | 삭제 |
| 4095~4110 | `askDelayReason` | 통째로 삭제 |
| `saveReason`과 사유 팝업 | | 통째로 삭제 |
| `reasonPrompt`, `reasonCode`, `reasonMemo` 상태 | | 삭제 |

`scheduleCellRender`는 날짜 하나만 찍는다.

```ts
const scheduleCellRender = (process: DdProcess): NonNullable<MasterColumn["render"]> => (record) =>
  <>{dateText(String(record.tech?.processDates?.[process] ?? "").trim())}</>
```

괄호, 기울임꼴, 지연 배경, `sr-only` 안내가 전부 사라진다.

1063~1077의 `schedulePath`와 `deletePath`는 둘 다 `["processDates", 공정]`이 되므로
`path`가 이미 그 값이면 분기 자체를 들어낸다. **들어내기 전에 `path`가 실제로 무엇인지
확인하라.** 확인 없이 지우면 공정 칸 저장이 통째로 멈춘다.

2944~2948의 폴백을 지우면 `rawCellText`의 `scopeIds` 인자가 쓸모없어질 수 있다. **쓰는 자리가
그 하나뿐일 때만** 인자와 호출처 넷(복사, 잘라내기, 채우기 핸들, 아래로 채우기)을 정리한다.
다른 쓰임이 남아 있으면 인자를 그대로 둔다.

### `firestore.rules`

`scheduleBaseline`(95행)과 `scheduleLog`(105행) 블록을 삭제한다. **배포는 하지 마라.**
사람이 한다.

## 하지 말 것

- **`reached()`를 고치지 마라.** 완료 판정이 통째로 움직인다.
- **`tech.targetDates`를 스키마에서 지우지 마라.** 옮기기 코드가 읽어야 한다.
- **`targetDates: undefined`를 넣지 마라.** `delete`로 키를 없앤다(R340).
- **`dueDateFixed`와 접수 창 지정·일반 납기 두 칸을 지우지 마라.** 사라지는 것은 감시다.
- **`isLockedCell` 자체를 지우지 마라.** 고정 열과 GD 전용 열 판정이 거기 있다. Due Date
  줄만 뺀다.
- **`tools/gd-mes`를 건드리지 마라.**
- 커밋하거나 푸시하지 마라. `firebase deploy`도 하지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 넣지 마라.
- `public/data` 아래 JSON을 열지 마라.
- `npm run build`는 모든 수정을 마친 뒤 한 번만 돌려라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.

## 검증

1. `npm run build` 통과.
2. `grep -rn "targetDates" src/` 가 `schema.ts` 한 줄과 옮기기 코드만 남긴다.
3. `grep -rn "dd-schedule" src/` 가 0건이고 파일이 없다.
4. `grep -rn "scheduleToneOf\|OVERDUE_SCHEDULE_BG\|askDelayReason\|appendScheduleChange" src/` 가 0건.
5. 옮기기 효과의 의존성 배열에 `records`나 `commitRecords`가 없다.

화면 확인은 박향근이 한다. 다음을 적어 보고해라.

- 공정 네 칸에 날짜가 하나만 보이고 괄호와 붉은 배경이 없는지
- 목표 열 넷이 도구줄 `숨긴 열`에서도 안 보이는지
- 공정 칸에 날짜를 쳤을 때 그 자리에 바로 들어가는지
- 목표만 있던 행(121행)의 그 칸에 날짜가 그대로 보이는지
- Due Date 를 미룰 때 사유 창이 안 뜨는지
- 원사 완료일이 있는 행의 Due Date 가 고쳐지는지
- 접수 창에서 가공 일정을 비우고 저장되는지
