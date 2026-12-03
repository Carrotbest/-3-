# R462 DD MASTER — 축률 빈 칸 `-` 표시, 셀 확정 회귀 복구

상태: 미착수. `src/routes/DevelopmentMasterSheet.tsx` 한 파일만 고친다.

## 요구 (2026-12-03 김지현)

1. 축률 칸이 비었을 때 `-` 로 보였으면 한다.
2. **엔터를 안 치면 입력이 등록되지 않는다.**

## 조사 결과 (이미 확인했다. 다시 재현하지 마라)

### 2번은 오늘 R460 이 만든 회귀다

R460 에서 `setCellAnchor` 에 이 줄을 넣었다.

```ts
    if (editCell && (editCell.row !== row || editCell.col !== col)) cancelCellEdit()
```

`setCellAnchor` 는 `onRowMouseDown`(2175행)에서 불린다. **그 길은 `mousedown` 이다.**
브라우저는 `mousedown` 을 먼저 보내고 포커스 이동은 그 뒤에 한다. 그래서 순서가 이렇게 된다.

1. 다른 칸에 `mousedown` → `onRowMouseDown` → `setCellAnchor` → `cancelCellEdit()`
2. React 가 그 자리에서 상태를 흘려 `editCell` 이 `null` 이 되고 **편집기 input 이 DOM 에서 사라진다**
3. 포커스를 쥔 노드가 제거된 것이라 `blur` 가 오지 않는다. `onBlur={onCommit}` 이 영영 안 돈다

편집기가 그려지는 조건은 `editCell` 하나다(4098행 `isActive`). R460 전에는 `setCellAnchor` 가
`setRange` 만 해서 편집기가 살아 있었고, 이어 오는 `blur` 가 값을 확정했다. 그래서 **R460 전에는
멀쩡했고 R460 뒤부터 엔터를 쳐야 들어간다.** 축률만의 문제가 아니라 모든 열이 그렇다.

### R460 의 나머지 둘은 그대로 둔다

날짜 칸이 열린 채 남던 원래 증상은 `InlineDateEditor` 가 `DatePickerPopover` 에 넘기는
`onCancel`(1368행)과 `onKey` 의 Escape 분기(3463행)가 이미 막는다. 그 둘은 건드리지 않는다.

지우기만 하면 한 자리가 다시 열린다. **편집기가 열려 있는데 포커스가 입력칸이 아닌 경우**다.
날짜 칸에서 달력 아이콘을 누르면 포커스가 트리거 `<button>` 으로 가는데, 그 상태에서는
입력칸의 `blur` 가 다시 오지 않는다. 그래서 **포커스가 입력칸에 있으면 손대지 않고,
없을 때만 닫는** 식으로 바꾼다.

---

## 1. 축률 빈 칸을 `-` 로 보여 준다

### 1-1. 헬퍼 추가

`const text = ...`, `const dateText = ...` 두 줄(151~152행) **바로 아래**에 더해라.

```ts
/**
 * 값이 비면 `-` 로 보여 주는 열(2026-12-03 김지현 요구, R462). 지금은 축률 두 열뿐이다.
 * **표시 전용이다. 이 글자를 셀 값으로 저장하지 말 것.** 복사(`rawCellText`), 정렬,
 * 열 필터, 엑셀 내보내기는 전부 `column.value` 를 보므로 빈 값 그대로 남는다.
 * 편집기 초기값도 `column.value` 라서 빈 칸을 고치기 시작할 때 `-` 가 미리 들어가지 않는다.
 */
const EMPTY_DASH_COLUMN_IDS = new Set(["shrinkageLength", "shrinkageWidth"])
const cellDisplayText = (column: MasterColumn, value: CellValue): string => {
  const shown = text(value)
  return shown === "" && EMPTY_DASH_COLUMN_IDS.has(column.id) ? "-" : shown
}
```

`MasterColumn` 과 `CellValue` 는 이 파일에 이미 있는 타입이다. 선언이 이 두 줄보다 뒤에 있으면
`cellDisplayText` 를 `MasterColumn` 선언 아래로 옮겨라. 타입 선언 순서만 맞추면 된다.

### 1-2. `GridCell` 의 표시 텍스트 (1533~1535행)

현재:

```tsx
  const content = column.id === "storageNo" && ledger?.storageNo
    ? <div className="relative min-w-0 pr-4"><span className="block truncate">{ledger.storageNo}</span><Link to={`/fabric/${encodeURIComponent(ledger.key)}`} title="원단 상세 보기" aria-label={`${ledger.storageNo} 원단 상세 보기`} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()} className="pointer-events-none absolute right-0 top-1/2 z-10 -translate-y-1/2 rounded p-0.5 text-[var(--muted-foreground)] opacity-0 transition-opacity hover:bg-[var(--muted)] hover:text-[var(--foreground)] group-hover:pointer-events-auto group-hover:opacity-100"><ExternalLink className="size-3.5" /></Link></div>
    : column.render ? column.render(record, ledger) : column.date ? dateText(column.value(record, ledger)) : text(column.value(record, ledger))
```

마지막 줄의 **맨 끝 `text(...)` 하나만** 바꿔라.

```tsx
    : column.render ? column.render(record, ledger) : column.date ? dateText(column.value(record, ledger)) : cellDisplayText(column, column.value(record, ledger))
```

앞의 `column.render` 와 `column.date` 분기는 그대로 둔다. 축률 두 열은 둘 다 아니다.

### 하지 말 것

- `text()` 자체를 고치지 마라. 그 함수는 표 전체와 Style No. 칸(4191행)이 같이 쓴다. 빈 칸 전부가 `-` 가 된다.
- `rawCellText`(2698행대), `compareColumnRows`, `loadColumnOptions`, `dd-export.ts` 를 건드리지 마라. 그쪽에 `-` 가 새면 복사·정렬·필터·엑셀에 없는 값이 들어간다.
- 열 정의(400~401행)에 `render` 를 달지 마라. 74열 수정 모달과 접수 그리드가 같은 열 정의를 쓴다.
- 축률 말고 다른 열을 `EMPTY_DASH_COLUMN_IDS` 에 넣지 마라. 요구는 축률 둘뿐이다.

---

## 2. 엔터 없이도 확정되게 되돌린다

### 2-1. `setCellAnchor` (2496행대)

현재:

```ts
  const setCellAnchor = (row: string, col: string) => {
    // Ctrl+mousedown 직후 이어지는 셀 click은 선택을 새로 잡지 않는다(추가 영역을 지키기 위해).
    if (additiveClickRef.current) return
    // 다른 셀을 고르면 열려 있던 편집기를 닫는다(R460). 보통은 편집기 input 의 blur 가
    // 먼저 확정한 다음 닫아 준다. 날짜 셀에서 달력 팝오버를 연 채 다른 셀을 누르면 blur 가
    // 안 나서 편집기가 남는데, 그 자리를 여기서 막는다.
    if (editCell && (editCell.row !== row || editCell.col !== col)) cancelCellEdit()
    setRange({ anchor: { row, col }, focus: { row, col } })
  }
```

이렇게 바꿔라.

```ts
  const setCellAnchor = (row: string, col: string) => {
    // Ctrl+mousedown 직후 이어지는 셀 click은 선택을 새로 잡지 않는다(추가 영역을 지키기 위해).
    if (additiveClickRef.current) return
    // 다른 칸을 고를 때 남아 있는 편집기를 닫는다(R460). 단 **입력칸이 포커스를 쥐고 있으면
    // 손대지 않는다**(R462). 이 함수는 `onRowMouseDown` 에서 `mousedown` 에 불리는데,
    // 포커스 이동과 `blur` 는 그 뒤에 온다. 여기서 먼저 닫으면 편집기 input 이 DOM 에서
    // 사라져 `blur` 가 아예 안 오고, 타자로 친 값이 확정되지 않은 채 버려진다.
    // 엔터를 쳐야만 입력이 들어가던 증상이 그것이었다.
    // 포커스가 입력칸이 아닐 때만 닫는다. 날짜 칸에서 달력 아이콘을 누르면 포커스가
    // 트리거 `<button>` 으로 가는데, 그때는 입력칸 `blur` 가 다시 오지 않아 편집기가 남는다.
    if (editCell && (editCell.row !== row || editCell.col !== col)) {
      const focused = document.activeElement
      const editorFocused = focused instanceof HTMLElement
        && Boolean(focused.closest("input, textarea, select"))
        && Boolean(focused.closest("td[data-col-id]"))
      if (!editorFocused) cancelCellEdit()
    }
    setRange({ anchor: { row, col }, focus: { row, col } })
  }
```

### 하지 말 것

- `onRowMouseDown`(2175행)을 `mousedown` 에서 `click` 으로 옮기지 마라. 끌기 선택이 거기서 시작한다.
- `InlineDateEditor` 의 `onCancel`(1368행)과 `onKey` 의 Escape 분기(3463행)는 건드리지 마라. R460 에서 넣은 것이고 그 둘은 옳다.
- `setCellAnchor` 에서 편집기 값을 직접 읽어 확정하려 하지 마라. 각 편집기의 `onBlur` 가 그 일을 한다.
- `cancelCellEdit()` 을 `commitCell` 로 바꾸지 마라. 여기에는 확정할 값이 없다.

---

## 검증

```
npm run build
git status --short
```

- 빌드가 `tsc --noEmit` 까지 통과해야 한다.
- `git status --short` 에 `M src/routes/DevelopmentMasterSheet.tsx` 하나만 새로 떠야 한다.

## 제약

- 이 파일 밖은 고치지 마라.
- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 파일을 지우지 마라. 이 작업에 삭제는 없다.
- 타입 오류를 `as` 캐스트로 덮지 마라. 남으면 고치지 말고 그대로 보고해라.
- `npm run build` 는 수정을 마친 뒤 한 번만 돌려라.
- `public/data` 아래 JSON 을 열지 마라.
- `legacy/`, `legacy-vanilla/`, `backup/` 은 읽지 마라.
- 마지막 보고는 수정 파일, 빌드 결과, 판단이 필요한 지점만 적어라. 코드를 다시 붙이지 마라.
