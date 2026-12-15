# R501 — 메일 본문이 DD 행으로 들어가는 길을 막는다

상태: 미착수. R500(유령 행 정리)과 같은 작업 트리에서 이어 한다.
**R500 명세 5.3 (e) 의 확인 창은 이 문서 3.1 로 대체한다.** 두 개를 다 넣지 마라.

## 1. 사고

2026-12-14 에 메일 본문 한 통이 DD MASTER 에 행 약 360건으로 들어갔다.
인사말, 빈 줄, 구분선, 머리말, 본문이 **한 줄에 한 행씩** 들어갔고 글은 전부 담당 칸에 있다.

## 2. 왜 들어갔나 (코드로 확인했다. 추정 아님)

네 가지가 겹쳤다. 하나만 막아도 안 생겼다.

**(1) 「복사한 행 삽입」은 클립보드가 표인지 보지 않는다.**
`insertCopiedRows`(`DevelopmentMasterSheet.tsx` 3141행)가 `navigator.clipboard.readText()` 로
OS 클립보드 전문을 읽어 `parseTsvGrid` 로 줄을 쪼갠 뒤 **줄마다 행을 하나씩** 만든다.
탭이 하나도 없는 글이어도 "한 열짜리 표" 로 읽힌다.

**(2) 아무것도 묻지 않는다.** 메뉴를 한 번 누르면 360행이 그대로 들어간다.
건수도 미리보기도 없다. 되돌리기는 그 탭을 닫으면 사라진다.

**(3) 담당 열은 목록 밖 값을 받는다.**
`isAcceptableCellValue`(923행) 932행이 `if (list && !column.suggest)` 다.
담당은 `suggest: true`(294행)라 목록 검사를 통째로 건너뛴다.
**이 자체는 의도다.** 병행 담당의 새 조합(`A/B`)을 타자로 만들 길이 그것뿐이다(R430 미결).
타자로 한 칸씩 치는 길은 그대로 둔다.

**(4) 담당이 명단 밖이면 그 행은 어디에도 안 보인다.**
담당 탭은 그 이름으로 거르므로 안 뜨고, 전체 미리보기는 읽기 전용이다(R310).
그래서 **만든 사람이 자기가 무엇을 만들었는지 못 봤고 지울 수도 없었다.**
이것이 사고가 하루 넘게 남아 있던 이유다.

**아닌 것.** 다시 재 보지 마라.
Ctrl+V(`pasteRange`, 3386행)는 `if (!record) break` 라 행을 안 늘린다.
`insertCopiedRows` 를 부르는 길은 우클릭 메뉴 한 곳(4421행)뿐이고 단축키가 없다.

## 3. 조치

### 3.1 「복사한 행 삽입」은 늘 묻는다

`insertCopiedRows` 안, `const created = grid.map(...)` 와 `if (!created.length) return` **다음**에
확인을 넣는다. 건수 문턱을 두지 마라. 세 줄짜리도 묻는다.
이 메뉴는 자주 쓰는 길이 아니고(정식 길은 「신규 작지 접수」) 한 번 잘못되면 복구가 어렵다.

확인 문구에 담을 것:

- 만들 행 수
- **첫 세 줄 미리보기.** 줄마다 30자에서 자르고, 빈 줄은 `(빈 줄)` 로 적는다.
  사람이 "이건 메일인데" 를 알아차리는 자리가 여기다.
- 모든 줄의 칸이 하나뿐이면(= 탭이 하나도 없다) 한 줄 더 붙인다:
  `탭으로 나뉜 표가 아닙니다. 메일이나 메모를 복사한 것일 수 있습니다.`
- 마지막 줄: `값만 채우려면 취소하고 Ctrl+V 를 쓰십시오.`

`window.confirm` 을 쓴다. 이 함수는 Dialog 안이 아니라 표 본문에서 불린다.
같은 파일 `unlinkSelectedRequests`, `clearBrokenRequestLinks` 가 이미 그렇게 쓴다.

### 3.2 기계가 여러 칸을 쓰는 길에서는 담당 목록을 지킨다

새 헬퍼를 `isAcceptableCellValue`(923행) 바로 아래에 둔다.

```ts
/**
 * 붙여넣기와 행 삽입처럼 **기계가 한 번에 여러 칸을 쓰는 길** 전용 검사.
 *
 * `suggest` 열(담당·Buyer)은 타자로는 목록 밖 값을 받는다. 병행 담당의 새 조합을
 * 만들 길이 그것뿐이라 의도한 것이다(R430). 그런데 담당이 목록 밖이면 그 행은
 * 담당 탭 어디에도 안 뜨고 전체 미리보기는 읽기 전용이라(R310) 손댈 길이 없어진다.
 * 2026-12-14 에 메일 본문 한 통이 그렇게 360행으로 들어가 조용히 쌓였다(R500).
 *
 * 그래서 담당 열만, 사람이 한 칸씩 보면서 치지 않는 길에서 목록을 지킨다.
 * **다른 suggest 열로 넓히지 마라.** Buyer 는 새 이름이 수시로 들어온다.
 * **셀 편집(`InlineTextEditor`)에 걸지도 마라.** 새 병행 조합을 만들 길이 막힌다.
 */
function isBulkAcceptableCellValue(column: MasterColumn, raw: string, allowed?: readonly string[]): boolean {
  if (!isAcceptableCellValue(column, raw, allowed)) return false
  if (column.id !== "owner") return true
  const value = raw.trim()
  if (!value) return true
  const list = allowed ?? column.options
  return !list || list.some((option) => option === value)
}
```

쓰는 곳은 둘이다.

**(a) `insertCopiedRows`(3156행)**

지금:
```ts
if (column && !isFixedColumn(column)) draft = updateRecordCell(draft, column, value, allowedFor(column, optionsById))
```
바꿀 모습: 담당 열이고 목록 밖이면 그 칸을 건너뛴다. 건너뛰면 `createBlankDevRecord(blankOwner)`
가 넣어 둔 **지금 담당 탭 값이 그대로 남아** 행이 그 사람 탭에 보인다.
건너뛴 건수를 세어 삽입 뒤 알림에 덧붙인다.
`${created.length}개 행을 아래에 삽입했습니다. 담당 ${n}칸은 목록에 없는 값이라 현재 담당으로 두었습니다.`

**(b) `pasteRange`(3386행)**

`isAcceptableCellValue` 를 쓰는 자리 셋(3407행, 3428행, 3481행 부근)을
`isBulkAcceptableCellValue` 로 바꾼다. 거부된 칸은 이미 `invalid` 로 세어
`형식이 맞지 않는 N칸은 건너뛰었습니다` 가 나간다. 그 문구를 그대로 쓴다.

**건드리지 말 것:** `clearRange`, `fillDown`, 채우기 핸들, 아래로 채우기.
그 값들은 이미 표 안에 있던 값이라 목록 안이다. 바꾸면 멀쩡한 동작이 막힌다.

### 3.3 명단에 없는 담당이 생기면 눈에 띄게 한다

도구줄 「담당만 찬 행 N」 버튼(R500)이 그 자리다. R500 에서 만든 것을 그대로 쓴다.
여기서 더 만들 것은 없다.

## 4. 하지 말 것

- **담당 열의 `suggest: true` 를 떼지 마라.** 타자 입력까지 막힌다.
- **`isAcceptableCellValue` 932행의 `!column.suggest` 를 고치지 마라.**
  그 함수는 셀 편집기도 쓴다. 고치면 새 병행 담당 조합을 영영 못 만든다.
- `insertCopiedRows` 가 `createBlankDevRecord` 를 쓰는 것을 고치지 마라(R384).
- 확인 창을 Dialog 로 만들지 마라. `window.confirm` 이다.
- 사람 이름이나 실데이터를 코드와 주석에 넣지 마라. 공개 저장소다.

## 5. 검증

- `npm run build` 통과.
- `git status --short` 에 `DevelopmentMasterSheet.tsx` 만 추가로 뜬다(R500 파일 외).
- 화면 확인은 사람이 한다.
