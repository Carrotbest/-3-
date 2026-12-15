# R503 — 담당이 아예 빈 유령 행까지 잡는다

상태: 미착수. R500·R501(커밋 `eabcd17`)과 R502 다음이다.

## 1. 빠진 것

R500 이 지우는 조건은 `owner.trim() !== ""` 를 요구했다. 그래서 **담당이 아예 빈 행**이
그대로 남았다(2026-12-15 박향근 확인). 화면에서 담당·Style No. 를 비롯해 모든 칸이 비고
Status 만 `진행중` 인 행으로 보인다.

같은 사고에서 나온 행이 맞다. `insertCopiedRows` 가 클립보드를 줄 단위로 쪼갤 때
**메일의 빈 줄**이 `[""]` 한 칸짜리 줄이 되고, 그 빈 값이 담당 열에 쓰여
`createBlankDevRecord(blankOwner)` 가 넣어 둔 현재 담당을 **덮어 버린다.**
`isAcceptableCellValue` 가 빈 값을 언제나 통과시키기 때문이다(925행 `if (!value) return true`).

## 2. 안전 근거

"사람이 적는 칸이 전부 비어 있고 담당도 빈 행" 을 12/07·12/10·12/14 백업 실데이터
371행에 걸어 보니 **세 번 모두 0건**이었다(2026-12-15 실측). 담당이 빈 행 자체가 0건이다.

**정상적으로 만든 빈 행은 이 조건에 안 걸린다.** 「위/아래에 행 삽입」과 「행 추가」는
`blankOwner = owner === ALL ? "" : owner` 를 쓰는데, 전체 미리보기는 읽기 전용이라(R310)
그 경로가 막혀 있다. 그러니 **담당 탭에서 만든 빈 행은 늘 그 사람 이름을 달고 있다.**

## 3. 조치

### 3.1 `src/data/orphan-rows.ts` — 담당이 빈 경우를 포함한다

`isOrphanOwnerRow` 를 이렇게 일반화한다.

```ts
export function isOrphanOwnerRow(record: DevRecord): boolean {
  // 사람이 적는 칸이 하나라도 차 있으면 손대지 않는다.
  if (!Object.entries(record).every(([key, value]) => ignoredFields.has(key) || isDeepEmpty(value))) return false
  // 담당이 비었거나(= 토큰이 하나도 없다) 모든 토큰이 명단 밖이다.
  const names = ownerNames(record.owner)
  return names.length === 0 || names.every((name) => !memberNames.has(name))
}
```

`owner.trim() !== ""` 요구를 **없앤다.** 나머지는 그대로다.
`removeOrphanRows` 의 대조(`record.owner !== plan.get(key)`)는 빈 문자열에도 그대로 맞는다.

### 3.2 창과 버튼 글자

담당이 빈 행도 들어오므로 이름이 맞지 않는다.

- 도구줄 버튼: `담당만 찬 행 N` → `빈 행 정리 N`
  `title`: `담당이 비었거나 명단 밖이고 나머지 칸이 전부 빈 행입니다. 어느 담당 탭에도 안 떠서 여기서만 지울 수 있습니다`
- 창 제목: `담당 칸만 찬 행 N건` → `내용이 없는 행 N건`
- 창 설명: `담당이 비었거나 팀원 명단 밖이고, 나머지 칸이 전부 빈 행입니다. 지우면 되돌리기로 복구할 수 있습니다.`
- 목록의 담당 칸이 비면 `(담당 없음)` 으로 적는다. 복사하는 TSV 에는 **빈 칸 그대로** 넣는다.
  화면 표시와 내보내는 값을 섞지 마라.

### 3.3 담당을 빈 값으로 덮지 못하게 한다

`DevelopmentMasterSheet.tsx` 의 `isBulkAcceptableCellValue`(935행 부근)에서
담당 열의 빈 값을 **받지 않는다.**

```ts
  if (column.id !== "owner") return true
  const value = raw.trim()
  // 담당을 빈 값으로 덮으면 그 행이 담당 탭 어디에도 안 뜨고 전체 미리보기는 읽기 전용이라
  // 손댈 길이 없어진다. 2026-12-14 에 메일의 빈 줄이 그렇게 담당 없는 행을 만들었다(R503).
  if (!value) return false
  const list = allowed ?? column.options
  return !list || list.some((option) => option === value)
```

따라오는 것 둘.

- `insertCopiedRows` 는 이미 담당 칸이 거부되면 건너뛰므로 `createBlankDevRecord(blankOwner)`
  가 넣은 **현재 담당이 그대로 남는다.** 코드는 그대로 두고 **알림 문구만** 고친다.
  `담당 ${n}칸은 목록에 없는 값이라` → `담당 ${n}칸은 받을 수 없는 값이라`
- `pasteRange` 는 그 칸을 `invalid` 로 세어 기존 문구(`형식이 맞지 않는 N칸은 건너뛰었습니다`)로
  알린다. **이것은 의도한 변경이다.** 붙여넣기로 담당을 지우는 길을 닫는다.
  담당을 비우려면 칸을 골라 Delete 를 쓴다(`clearRange`). 그쪽은 **건드리지 마라.**
  사람이 보고 누르는 동작이고, 결과가 생겨도 3.1 의 정리 도구가 잡는다.

### 3.4 사람이 글자를 직접 골라 복사한 것을 가로채지 않는다

R502 검토에서 찾았다. `attachGridClipboard` 의 `copy` 리스너가 `document` 에 붙어 있어
**화면 아무 데서나 누른 Ctrl+C 를 전부 받는다.** 사용자가 안내 문구나 머리말 글자를
마우스로 골라 복사하면 그 선택이 표 범위로 바뀌어 버린다.

`clipboardTargetBlocked()` 에 한 조건을 더한다.

```ts
export function clipboardTargetBlocked(): boolean {
  const active = document.activeElement
  if (active instanceof HTMLElement
    && active.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return true
  // 사람이 글자를 직접 골라 둔 상태면 그 복사를 가로채지 않는다.
  const selection = window.getSelection()
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim())
}
```

**`onKey` 도 같은 함수를 쓴다는 것을 기억할 것.** 글자를 골라 둔 동안에는 표 단축키가
통째로 쉰다. 그래도 그게 맞다. 그 상태에서 Delete 가 표를 지우면 안 된다.

## 4. 하지 말 것

- `isAcceptableCellValue`(923행)를 고치지 마라. 셀 편집기가 같이 쓴다. 바꾸는 것은
  `isBulkAcceptableCellValue` 하나다.
- `clearRange`, `fillDown`, 채우기 핸들을 건드리지 마라.
- 판정에서 "담당 외 모든 칸이 비었다" 조건을 느슨하게 하지 마라. 그 조건이 백업 371행에
  0건인 근거의 전부다.
- 데이터 이관이나 일괄 수정 코드를 만들지 마라. 기존 데이터를 건드리지 마라.
- R501·R502 가 넣은 것을 지우지 마라.

## 5. 검증

- `npm run build` 통과.
- `git status --short` 에 `src/data/orphan-rows.ts`,
  `src/components/dd/OrphanRowCleanupDialog.tsx`, `src/routes/DevelopmentMasterSheet.tsx`
  만 뜬다(R502 가 고친 파일 외).
