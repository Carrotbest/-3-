# R460 DD MASTER — Dyeing Side PRINT 추가, 편집기 비활성 전환

상태: 미착수. 파일 두 개만 고친다.

## 요구 (2026-12-03 박향근)

1. 개발 DETAIL 의 Dyeing Side 드롭다운에 `PRINT` 를 더한다.
2. 셀 편집기를 켠 뒤 **다른 행을 누르거나 ESC 를 누르면 편집이 꺼져야 한다.** 지금은 날짜 칸에서 꺼지지 않는다.

## 조사 결과 (이미 확인했다. 다시 재현하지 마라)

편집기가 남는 자리는 **날짜 열 하나**다. 다른 열은 멀쩡하다. 근거는 이렇다.

`InlineEditor` 가 만드는 편집기는 여섯 종류이고, 날짜 말고는 전부 `onBlur` 로 확정하거나 취소한다. `select` 는 `onBlur={onCancel}`, 나머지 `input`·`textarea` 는 `onBlur={onCommit}` 이다. 다른 행을 누르면 blur 가 나고 `commitCell` 이 맨 앞에서 `cancelCellEdit()` 을 불러 편집기가 닫힌다.

날짜만 다르다. `InlineDateEditor`(1352행~) 안에 `DatePickerPopover` 가 함께 있다.

- 달력 아이콘을 누르면 포커스가 그 트리거 `<button>` 으로 간다. 그 버튼은 `editorRef` 안에 있어서 텍스트 입력의 `onBlur` 가 `editorRef.current?.contains(next)` 에 걸려 **확정하지 않고 빠져나간다**(1364~1366행). 여기까지는 의도한 동작이다.
- 그 상태에서 달력을 날짜를 안 고르고 닫으면 `DatePickerPopover` 의 `changeOpen(false)` 가 `onCancel?.()` 을 부른다(1098행). 그런데 `InlineDateEditor` 는 `onCancel` 을 **안 넘긴다**(1368행). 그래서 아무 일도 안 일어나고 `editCell` 이 그대로 남는다.
- 이때 포커스는 트리거 `<button>` 에 있다. `onKey` 앞머리 가드는 `input, textarea, select, [contenteditable=true]` 만 보므로(3423행) 이 버튼은 안 걸러지고 표 단축키가 산다. 그런데 `onKey` 의 Escape 분기(3462행)는 선택 범위만 지우고 **편집기는 안 닫는다.**
- 다른 행을 눌러도 입력칸은 이미 포커스를 잃은 뒤라 blur 가 다시 나지 않는다. 그래서 편집기가 남는다.

막는 자리는 셋이다.

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `src/data/dd-workflow.ts` | `DD_DYEING_OPTIONS` 에 `"PRINT"` 추가 |
| `src/routes/DevelopmentMasterSheet.tsx` | 주석 1곳 문구, 편집기 비활성 3곳 |

---

## 1. Dyeing Side 에 PRINT

### 1-1. `src/data/dd-workflow.ts` 56행

현재:

```ts
export const DD_DYEING_OPTIONS = ["CSD", "PSD", "DD", "SOAP", "YD", "PFD"] as const
```

이렇게 바꿔라:

```ts
export const DD_DYEING_OPTIONS = ["CSD", "PSD", "DD", "SOAP", "YD", "PFD", "PRINT"] as const
```

**이 한 줄이 전부다.** 바로 아래 `DYEING_BY_KEY` 가 이 배열에서 만들어지고, 드롭다운 목록과 저장 검증 목록이 모두 `DD_DYEING_OPTIONS` 하나를 본다(`optionsById.dyeing`, `allowedFor`). 다른 곳을 고치면 표시와 검증이 갈라진다.

### 1-2. `src/routes/DevelopmentMasterSheet.tsx` 1856~1857행 주석

현재:

```ts
      // Dyeing Side 는 CSD, PSD, DD, SOAP, YD, PFD 여섯이 전부다(2026-10-01 박향근 확정, R281).
      // 데이터 값을 합치지 않는다. 합치면 폐기한 SD 와 기타가 목록에 되살아나 다시 선택된다.
```

첫 줄만 이렇게 바꿔라:

```ts
      // Dyeing Side 는 CSD, PSD, DD, SOAP, YD, PFD, PRINT 일곱이 전부다(2026-12-03 박향근 추가, R460).
```

둘째 줄은 그대로 둔다.

### 하지 말 것

- `src/data/zaji.ts` 의 `matchDyeing` 에 PRINT 판정을 **넣지 마라.** 작지 원본에서 `PRINT` 가 Dyeing Side 를 뜻하는지 가공 지시를 뜻하는지 확인된 바가 없다. 모르는 값을 넣느니 빈칸이다.
- `optionsById` 의 `dyeing: DD_DYEING_OPTIONS` 줄을 `union(...)` 으로 바꾸지 마라. 폐기한 `SD`·`기타`·`CPB` 가 되살아난다.

---

## 2. 편집기 비활성 전환

전부 `src/routes/DevelopmentMasterSheet.tsx` 안이다.

### 2-1. 달력을 닫으면 편집기도 닫는다 (1368행)

현재:

```tsx
    <DatePickerPopover value={raw} onChange={chooseDate} iconOnly triggerClassName="h-8 w-8 shrink-0 justify-center border-l border-[var(--border)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]" />
```

`onCancel` 을 더해라:

```tsx
    <DatePickerPopover value={raw} onChange={chooseDate} onCancel={() => onCommit(raw)} iconOnly triggerClassName="h-8 w-8 shrink-0 justify-center border-l border-[var(--border)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]" />
```

`onCancel` 은 날짜를 **안 고르고** 달력을 닫았을 때만 불린다. 날짜를 고르면 `commit()` 이 `committedRef` 를 세워 `onCancel` 을 건너뛴다(1096~1101행). 그러니 여기서 치던 값 `raw` 를 그대로 확정하면 된다. 확정이 `commitCell` 을 지나 `cancelCellEdit()` 까지 간다.

`onCancel={onCancel}` 로 쓰지 마라. 그러면 달력만 닫았을 뿐인데 타자로 친 날짜가 버려진다.

### 2-2. ESC 가 편집기를 먼저 닫는다 (3462행)

현재:

```ts
    if (event.key === "Escape") { setCopyMark(null); setRange(null); setMenu(null); setFocusedRowId(null); return }
```

이렇게 바꿔라:

```ts
    if (event.key === "Escape") {
      // 편집기가 열려 있으면 그것부터 닫고 선택 범위는 남긴다. 엑셀과 같다.
      // 편집기 안에 포커스가 있으면 이 줄까지 오지 않는다. `onKey` 앞머리 가드가 막는다.
      // 날짜 칸에서 달력을 열면 포커스가 트리거 `<button>` 으로 가서 그 가드에 안 걸린다.
      if (editCell) { setCopyMark(null); cancelCellEdit(); return }
      setCopyMark(null); setRange(null); setMenu(null); setFocusedRowId(null)
      return
    }
```

`editCell` 과 `cancelCellEdit` 은 같은 컴포넌트 안에 이미 있다. 새로 만들지 마라.

### 2-3. 다른 칸을 고르면 편집기를 닫는다 (2496행 `setCellAnchor`)

현재:

```ts
  const setCellAnchor = (row: string, col: string) => {
    // Ctrl+mousedown 직후 이어지는 셀 click은 선택을 새로 잡지 않는다(추가 영역을 지키기 위해).
    if (additiveClickRef.current) return
    setRange({ anchor: { row, col }, focus: { row, col } })
  }
```

이렇게 바꿔라:

```ts
  const setCellAnchor = (row: string, col: string) => {
    // Ctrl+mousedown 직후 이어지는 셀 click은 선택을 새로 잡지 않는다(추가 영역을 지키기 위해).
    if (additiveClickRef.current) return
    // 다른 칸을 고르면 열려 있던 편집기를 닫는다(R460). 보통은 편집기 input 의 blur 가
    // 먼저 확정해 이미 닫혀 있다. 날짜 칸에서 달력을 띄운 채 다른 행을 누르면 blur 가
    // 안 나서 편집기가 남는데, 그 자리를 여기서 막는다.
    if (editCell && (editCell.row !== row || editCell.col !== col)) cancelCellEdit()
    setRange({ anchor: { row, col }, focus: { row, col } })
  }
```

**같은 칸이면 닫지 않는다.** 편집 중인 칸의 `td` 자신도 `onClick` 에서 `selectCell` 을 불러 이 함수로 들어온다(4150행). 좌표 비교를 빼면 편집기를 열자마자 자기 클릭에 닫힌다.

### 하지 말 것

- `onKey` 앞머리 가드(3423행)의 선택자에 `button` 을 더하지 마라. 표의 모든 버튼에서 단축키가 죽는다.
- 문서 전역 `pointerdown` 리스너를 새로 달지 마라. 달력 팝오버가 포털로 뜨기 때문에 표 밖 클릭으로 잡히고, 날짜를 고르기 전에 편집기가 닫힌다.
- `InlineDateEditor` 의 `onBlur` 안 `editorRef.current?.contains(next)` 가드를 빼지 마라. 달력 아이콘을 누르는 순간 편집기가 닫힌다.
- 다른 편집기(`InlineFlNoEditor`, `GuardedTextInput`, `select`, `textarea`)는 건드리지 마라. 이미 `onBlur` 로 닫힌다.

---

## 검증

```
npm run build
git status --short
```

- 빌드가 `tsc --noEmit` 까지 통과해야 한다.
- `git status --short` 에 `M src/data/dd-workflow.ts`, `M src/routes/DevelopmentMasterSheet.tsx` 둘만 새로 떠야 한다. `CLAUDE.md`, `src/data/row-offsets.ts`, `docs/codex/R459-dd-row-offsets.md` 는 이 작업 전부터 있던 변경이니 그대로 두고 건드리지 마라.

## 제약

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라.
- 파일을 지우지 마라. 이 작업에 삭제는 없다.
- `npm run build` 는 모든 수정을 마친 뒤 한 번만 돌려라.
- `public/data` 아래 JSON 을 열지 마라. `archive.json` 은 2.5MB 다.
- `legacy/`, `legacy-vanilla/`, `backup/` 은 읽지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 검증 결과, 판단이 필요한 지점만 적어라. 바꾼 코드를 다시 붙이지 마라.
