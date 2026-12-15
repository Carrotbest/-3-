# R504 — 복사 알림을 가운데로, 행은 통째로, 표 아래 Ctrl+V 로 새 행

상태: 미착수. R502·R503(커밋 `35d4e26`) 다음이다. 2026-12-15 박향근 요구 셋이다.

## 1. 복사 알림을 화면 가운데에 1초

지금 `notify` 하나가 복사 성공부터 거부 사유까지 전부 받아 **아래쪽에 2.5초** 뜬다
(`DevelopmentMasterSheet.tsx` 2929행, 4495행).

복사·잘라내기 성공만 **화면 가운데에 1초** 띄운다.

- 공용 조각 `src/components/ui/CenterFlash.tsx` 를 새로 만든다.
  `fixed inset-0 z-[85] grid place-items-center pointer-events-none` 안에 알약 하나다.
  `role="status"`, 글자는 지금 알약과 같은 꼴(`bg-[var(--foreground)]` / `text-[var(--background)]`).
- 각 화면이 제 상태를 들고 `flashNotify(message)` 로 1000ms 띄운다.
- **복사·잘라내기 성공에만 쓴다.** 거부 사유와 경고는 지금 자리에 그대로 둔다.
  **`notify` 를 통째로 옮기지 마라.** 「형식이 맞지 않는 3칸은 건너뛰었습니다」 같은 글을
  1초에 읽을 수 없다.
- 세 화면 모두 건다. DD MASTER `buildCopyText` 의 끝,
  FABRIC REQUEST `buildCopyText` 의 끝, WAREHOUSE `buildCopyText` 의 끝이다.
  창고는 지금 복사 성공 알림이 여러 영역일 때만 떴다. **늘 뜨게 한다.**
- `z-[85]` 다. 일정 알림 카드(`z-[90]`)보다 아래, 팝업(`z-50`)보다 위다.
  **`z-[90]` 이상으로 올리지 마라.**

## 2. 행 전체를 고르면 「행」으로 복사한다

지금은 어떤 선택이든 보이는 칸의 TSV 로만 복사한다. 그래서 행 전체를 골라도
**숨긴 열과 표에 없는 값(실측 물성, tech.*)이 빠진다.**

`DevelopmentMasterSheet.tsx` 만 고친다.

- `rowCopyRef = useRef<DevRecord[] | null>(null)` 을 더한다.
- `buildCopyText` 에서 선택이 **보이는 폭 전체**(`rect.left === 0 &&
  rect.right === displayedColumns.length - 1`)면 그 행들의 `DevRecord` 를 담는다.
  아니면 `null` 로 비운다. `setCopyMark(null)` 하는 자리에서도 비운다.
- 쓰는 곳은 **행을 새로 만드는 길 둘뿐**이다(아래 3장, 그리고 기존 「복사한 행 삽입」).
  **이미 있는 행 위에 붙여넣는 길(`pasteRange`)은 건드리지 마라.** 거기서 기록을 통째로
  덮으면 숨은 값과 실측 물성이 소리 없이 사라진다. 그 칸들은 표에 없어서 사람이 알아챌 수 없다.
- 기록을 쓰려면 **클립보드가 그 복사 그대로여야 한다.** `rowCopyRef` 가 있고
  `clipRef.current.text` 와 지금 받은 글이 같을 때만이다. 다르면 사람이 그 사이 다른 것을
  복사한 것이므로 지금처럼 TSV 로 간다.

### 행 복제 규칙 (`cloneRowForInsert`)

`duplicateSelectedRows`(3282행)와 같은 틀이되 **날짜를 지우지 않는다.**
그쪽은 N차 재작업이라 비우고(R384), 이쪽은 「복사한 값 그대로」가 약속이다.

지우는 것은 신분에 해당하는 값뿐이다.

| 지움 | 왜 |
|---|---|
| `_src` | `createBlankDevRecord` 가 새로 발급한 것을 쓴다. 같으면 `recordIdentity` 가 같아 두 행이 한 행이 된다 |
| `flNo` | FL# 은 RDDA 원장 번호다. 같은 번호가 둘이면 창고 원장이 깨진다(R229·R230) |
| `tech.requestLink` | 요청 옵션 하나에 DD 행이 겹쳐 붙는다(R322) |
| `tech.costRef` | 그 행의 계산서를 가리키는 포인터다 |
| `tech.bodyNo` | FDS/YDS 요청서에 같은 BODY 가 두 줄 나간다(R384) |
| `tech.intakeSource` | 어디서 접수됐는지 기록이다. 베끼면 출처가 틀린다 |
| `tech.optionProgress` | 그 행의 진행 기록이다 |

**날짜는 비운다**(2026-12-15 박향근 지시). `tech.processDates`, `dueDate`,
`receivedDate`, `tech.sampleDates` 를 지우고 `requestDate` 는 오늘,
`devStatus` 는 `진행중` 으로 되돌린다. 아직 아무것도 안 한 새 줄이다.
**`tech.mills` 와 `opt` 는 그대로 둔다.** 업체는 재작업이든 신규든 대개 같고
옵션 번호는 표에 보이는 값이라 사람이 고친다.

**이 규칙은 「이 화면이 복사한 행」에만 건다.** 엑셀에서 온 TSV 는 적힌 값 그대로
들어간다(R384). 그쪽까지 비우면 엑셀에 날짜를 적어 와 한 번에 올리는 길이 막힌다.
그래서 R384 의 두 메뉴 구분 중 **DD 안에서 행을 복사하는 경우만** 「날짜 빼고」로 바뀐다.

## 3. 표 아래 빈 자리에서 Ctrl+V 하면 맨 아래에 새 행

지금은 우클릭 「복사한 행 삽입」 하나뿐이다. 붙여넣을 자리를 먼저 골라야 한다.

- `data-grid-bottom-area` div(4485행)에서 `aria-hidden` 을 떼고 `onMouseDown` 을 단다.
  누르면 `setRange(null)` 과 `setBottomFocus(true)` 다. **셀을 누르면 `bottomFocus` 를 끈다.**
- `bottomFocus` 인 동안 그 자리에 옅은 안내 한 줄을 띄운다.
  `여기에 붙여넣으면 맨 아래에 행이 생깁니다`.
- 네이티브 `paste` 핸들러에서 `rect` 가 없고 `bottomFocus` 면 `appendPastedRows(text)` 로 간다.
- `appendPastedRows` 는 `appendBlankRows`(3361행)의 정렬·커밋을 그대로 쓰고 만드는 것만 다르다.
  `createEmptyGridRecord` 대신 아래 둘 중 하나다.
  - **이 화면이 복사한 행 그대로면**(2장 조건) `cloneRowForInsert` 로 만든다. **확인 창을 띄우지 않는다.**
    출처가 분명하고 건수도 사람이 방금 고른 수다. 끝나면 1장의 가운데 알림으로
    `N개 행을 아래에 추가했습니다`.
  - **아니면**(엑셀이나 밖에서 온 글) `insertCopiedRows` 와 **똑같은 확인 창**을 먼저 띄운다.
    건수, 첫 세 줄 미리보기, 탭이 없으면 「탭으로 나뉜 표가 아닙니다」까지 그대로다.
    열 매핑은 `rect` 가 없으므로 `displayedColumns[0]` 부터다.
    담당 칸은 `isBulkAcceptableCellValue` 를 지나고 거부되면 현재 담당 탭 값으로 둔다.

### 이 기능이 다시 여는 위험

**2026-12-14 사고가 바로 이 길이다**(R500). 그때는 메뉴를 눌러야 했는데 이제 키 하나다.
**확인 창을 「우리가 복사한 행」 쪽으로도 넓히지 말고, 바깥 글 쪽에서 빼지도 마라.**
그 두 갈래가 이 기능의 안전장치 전부다.

`editEnabled` 검사를 **맨 앞에** 둔다. 전체 미리보기는 읽기 전용이다(R310).

## 4. 하지 말 것

- `pasteRange` 가 이미 있는 행에 쓰는 방식을 바꾸지 마라.
- 「복사한 행 삽입」과 「선택 행 복제」 두 메뉴를 합치거나 메뉴를 더 늘리지 마라(R384).
- `notify` 를 가운데로 옮기지 마라. 1장은 복사 성공에만이다.
- `appendBlankRows` 의 정렬(`rankOf` + `sortOrder` 다시 매기기)을 바꾸지 마라.
- R501·R502·R503 이 넣은 것을 지우지 마라.
- 데이터 이관 코드를 만들지 마라.

## 5. 검증

- `npm run build` 통과.
- `git status --short` 에 `src/components/ui/CenterFlash.tsx` 와 화면 세 파일만 뜬다.
- 화면 확인은 사람이 한다. 개발 서버를 띄우지 마라.
