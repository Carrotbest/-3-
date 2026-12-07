# R477 DEVELOPMENT REQUEST 검색·머리글 정렬·숨긴 열 메뉴

상태: 미착수. 2026-12-07 박향근 요청 5건.

고칠 파일은 `src/routes/FabricRequest.tsx` 하나다. 다른 화면은 건드리지 않는다.
`src/components/data-table/ColumnFilterMenu.tsx` 는 **읽기만 하고 고치지 않는다.** DD MASTER 가 같은 파일을 쓴다.

---

## A. 배경 좌표

`FabricRequest.tsx` 는 2,775행이다. 아래 번호는 수정 전 기준이고, 고치는 동안 밀린다.

| 것 | 줄 | 내용 |
|---|---|---|
| `FIXED_COLUMNS` | 76 | 사진, Garment No. 두 열. 좌측 고정 |
| `COLUMN_GROUPS` | 81 | ORIGINAL 4, 분석 4, 의뢰 3, 개발 4, 옵션 11 |
| `RequestColumn.scope` | 61 | `"style" | "option"` |
| `type Line` | 197 | `{kind:"style"|"option", style, option?}` |
| `SORT_LABEL` | 219 | 기존 순번/의뢰자/개발 담당/분석 담당 |
| `const [stage]` | 918 | 분석·개발 탭 |
| `const [sortKey]` | 919 | 기존 정렬 Select |
| `readOnly` | 922 | `activeBoard === ALL_BOARDS || ARCHIVE_VIEW` |
| `hiddenMenuOpen` | 965 | 숨긴 열 메뉴 열림 상태 |
| `scoped` | 980 | 현재 보드의 스타일 |
| `visible` | 998 | 필터 + 정렬된 스타일 배열 |
| `hiddenColumnList` | 1233 | 숨긴 열 목록 |
| `visibleColumns` | 1243 | colgroup·셀 좌표의 기준 |
| `slots` | 1245 | 스타일 하나당 옵션 수만큼 행 |
| `rawValue(line, columnId)` | 1748 | **열 값 읽기의 단일 통로.** 검색과 정렬이 이것을 쓴다 |
| `onKey` | 1946 | 전역 단축키. 입력 포커스면 바로 return |
| 상단 툴바 | 2247~2289 | 보드 탭, 새 보드, 보관함, 양식 내려받기 묶음 |
| 표 툴바 | 2301~2360 | 정렬 Select, 탭, URGENT, 숨긴 열, 초기화 |
| 표 머리글 | 2383~2466 | 2단. 1행=고정열(rowSpan 2)+그룹, 2행=그룹별 열 |

`rawValue` 는 `ddStage`·`ddLink`(계산 열)와 `remark`(옛 옵션별 값 합침)를 이미 처리한다.
**새 값 접근자를 따로 만들지 마라.** 전부 `rawValue` 를 거친다.

---

## B. 1번. 상단 검색창

### 위치

상단 툴바(2247행 `<div className="flex shrink-0 items-center gap-2 overflow-x-auto">`)에서
**보관함 버튼 바로 뒤, 양식 내려받기 묶음 바로 앞**에 넣는다.

지금 오른쪽 묶음이 `ml-auto` 로 밀려 있다. 검색창이 `flex-1` 을 먹으므로
그 `ml-auto` 는 **빼고** `className="flex shrink-0 items-center gap-2"` 로 바꾼다.

```tsx
{activeBoard !== ARCHIVE_VIEW ? (
  <div className="ml-2 flex min-w-0 flex-1 items-center gap-1.5">
    <Select value={searchScope} onValueChange={(next) => setSearchScope(next as SearchScope)}>
      <SelectTrigger className="h-8 w-36 shrink-0 text-[11px]"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="board">현재 보드에서 검색</SelectItem>
        <SelectItem value="all">전체 보드에서 검색</SelectItem>
      </SelectContent>
    </Select>
    <label className="relative block min-w-0 flex-1">
      <span className="sr-only">의뢰 전체 열 검색</span>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
      <Input
        ref={searchRef}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="전체 열 검색 (Ctrl+F)"
        className="h-8 pl-8 pr-8 text-[11px]"
      />
      {search ? (
        <button type="button" aria-label="검색어 지우기" onClick={() => { setSearch(""); searchRef.current?.focus() }}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
          <X className="size-3.5" />
        </button>
      ) : null}
    </label>
  </div>
) : null}
```

`Search` 와 `X` 는 `lucide-react` 임포트(13행)에 추가한다. `Select*`, `Input` 은 이미 임포트돼 있다.

### 상태

`const [stage]`(918행) 옆에 둔다. **`readOnly`(922행)보다 위여야 한다.**

```tsx
type SearchScope = "board" | "all"
```
는 `type SortKey`(203행) 옆에 둔다.

```tsx
const [search, setSearch] = useState("")
const [searchScope, setSearchScope] = useState<SearchScope>("board")
const searchRef = useRef<HTMLInputElement>(null)
```

### 전체 보드 검색은 보기 전용이다

보드 탭 하나를 보는 중에 전체 보드를 검색하면 다른 보드의 스타일이 격자에 섞인다.
그 상태에서 편집·붙여넣기를 허용하면 어느 보드를 고치는지 화면으로 알 수 없다.
그래서 **전체 탭과 같은 규칙으로 보기 전용**이 되고 보드 열이 뜬다.

```tsx
const searchTerms = useMemo(() => (
  search.split(/[\n\t]+/).map((term) => term.trim().toLowerCase()).filter(Boolean)
), [search])
/** 보드 탭을 보는 중에 전체 보드를 검색하는 상태. */
const crossBoard = searchTerms.length > 0 && searchScope === "all"
  && activeBoard !== ALL_BOARDS && activeBoard !== ARCHIVE_VIEW
const readOnly = activeBoard === ALL_BOARDS || activeBoard === ARCHIVE_VIEW || crossBoard
```

`visibleColumns`(1243행)의 `readOnly ? [...]` 조건은 그대로 두면 된다. 보드 열이 자동으로 붙는다.

`ReadOnlyBanner`(2372행)의 `hint` 에 분기를 하나 더 넣는다.

```tsx
hint={crossBoard
  ? "전체 보드 검색 결과입니다. 고치려면 검색 범위를 현재 보드로 바꾸십시오."
  : activeBoard === ARCHIVE_VIEW ? "종결된 보드의 기록입니다. 고칠 수 없습니다." : "고치려면 위에서 보드 탭을 고르십시오."}
```

### 검색 대상과 일치 규칙

스타일 하나의 건초더미는 **그 스타일의 모든 열 + 모든 옵션의 모든 열 + 보드 이름**이다.
숨긴 열과 접은 그룹도 포함한다. 보이는 열만 뒤지면 "분명히 있는데 안 나온다"가 된다.

여러 줄을 붙여넣었을 때를 위해 **줄바꿈과 탭으로 쪼갠 뒤 OR**로 맞춘다.
엑셀에서 Garment No. 를 여러 개 복사해 붙이면 그 행들이 다 뜬다.
**쉼표로 쪼개지 마라.** Contents 가 `95% COTTON, 5% SPAN` 처럼 쉼표를 쓴다.

```tsx
const boardNameById = useMemo(
  () => new Map(requestBoards.map((board) => [board.boardId, board.name])),
  [requestBoards],
)

/** 스타일 한 건의 검색 건초더미. 숨긴 열과 접은 그룹까지 전부 넣는다. */
const haystackOf = (style: RequestStyle): string => {
  const parts: string[] = [boardNameById.get(style.boardId) ?? ""]
  const styleLine: Line = { kind: "style", style }
  for (const column of ALL_COLUMNS) {
    if (column.id === "image") continue
    if (column.scope === "style") parts.push(rawValue(styleLine, column.id))
  }
  parts.push(style.urgent ? "URGENT" : "")
  for (const option of style.options) {
    const optionLine: Line = { kind: "option", style, option }
    for (const column of ALL_COLUMNS) {
      if (column.scope === "option") parts.push(rawValue(optionLine, column.id))
    }
  }
  return parts.join("\u0001").toLowerCase()
}
```

`haystackOf` 는 `rawValue`(1748행)를 쓰므로 **그 아래**에 둔다.
`visible`(998행)이 `haystackOf` 를 쓰려면 `visible` 계산을 `rawValue` 아래로 내려야 한다.

**`visible` 을 옮길 때 주의.** 지금 998행의 `visible` 을 1760행쯤으로 내리면
그 사이에서 `visible` 을 읽는 코드가 TDZ 로 깨진다. 옮기기 전에 `visible` 을 읽는 자리를
전부 찾아 확인해라(`optionCount`, `slots`, `cellLine`, `moveSelection` 등).
**더 안전한 대안:** `visible` 은 자리에 두고 `rawValue` 를 컴포넌트 함수 **맨 위**(상태 선언 직후)로
끌어올린다. `rawValue` 는 `ddByLine` 하나만 의존하므로 이쪽이 깨질 구석이 적다.
`ddByLine` 선언 위치를 먼저 확인하고 둘 중 깨지지 않는 쪽을 골라라.

### `visible` 바꾸기

```tsx
const searchBase = crossBoard ? requests : scoped
const visible = useMemo(() => {
  const filtered = searchBase.filter((item) => {
    if (stage !== "전체" && item.stage !== stage) return false
    if (urgentOnly && !item.urgent) return false
    if (searchTerms.length) {
      const hay = haystackOf(item)
      if (!searchTerms.some((term) => hay.includes(term))) return false
    }
    if (!passesColumnFilters(item)) return false      // D절
    return true
  })
  return [...filtered].sort(compareStyles)            // D절
}, [searchBase, stage, urgentOnly, searchTerms, columnFilters, sortBy, sortKey, /* haystack 의존 */])
```

`useMemo` 의존 배열에 `haystackOf` 가 닫고 있는 값(`boardNameById`, `ddByLine`)을 빠뜨리지 마라.
`haystackOf` 를 `useCallback` 으로 감싸 그 하나만 의존으로 넣는 편이 낫다.

분석·개발 탭 건수(2303행 `scoped.filter(...)`)도 `searchBase` 로 바꾼다.
**`RequestBoardHeader`(2255행 `styles={scoped}`)와 `deleteStats`(981행)는 `scoped` 그대로 둔다.**
보드 머리의 진행 막대는 검색과 무관하게 보드 전체를 보여야 한다.

---

## C. 2번. Ctrl+F 와 Ctrl+V

`onKey`(1946행)에 한 줄 더한다. Ctrl+Z/Y 줄 뒤, `Escape` 줄 앞이 자리다.

```tsx
if (mod && key === "f") { event.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); return }
```

Ctrl+V 는 **따로 할 일이 없다.** `onKey` 는 1954행에서
`active.closest("input,textarea,select,[contenteditable=true],[role=dialog]")` 이면 바로 return 한다.
Ctrl+F 로 검색창에 포커스가 간 뒤에는 이 가드에 걸려 격자 붙여넣기(`pasteRange`)가 돌지 않고
브라우저 기본 붙여넣기가 입력창에 들어간다. `.select()` 때문에 기존 글자는 덮인다.

**`pasteRange` 를 고치거나 검색창에 `onPaste` 를 달지 마라.** 둘 다 이미 되는 일을 두 번 하는 것이다.

끝나고 반드시 확인할 것: 격자에 포커스가 있을 때 Ctrl+V 가 **여전히 셀 붙여넣기**로 동작해야 한다.

---

## D. 4번. 머리글 드롭다운 정렬·필터

`ColumnFilterMenu`(`src/components/data-table/ColumnFilterMenu.tsx`)를 **그대로** 쓴다. 고치지 않는다.
DD MASTER 와 같은 메뉴가 된다. 정렬 오름/내림 + 값 체크박스 필터다.

```tsx
import { ColumnFilterMenu } from "@/components/data-table/ColumnFilterMenu"
```

### 상태

```tsx
const [sortBy, setSortBy] = useState<{ col: string; dir: "asc" | "desc" } | null>(null)
const [columnFilters, setColumnFilters] = useState<Record<string, string[]>>({})
```

### 값 규칙 — 스타일 한 줄에 옵션이 여럿이라는 문제

이 격자는 스타일 블럭 안에 옵션 줄이 여럿이다. 정렬과 필터는 **스타일 단위**로만 한다.
옵션 줄은 부모 스타일을 따라 움직인다(998행 주석이 이미 그렇게 적고 있다).

- **정렬 키**: style 열은 그 스타일의 값. option 열은 **첫 옵션**의 값(`style.options[0]`, 없으면 `""`).
- **필터 후보**: style 열은 스타일마다 값 하나. option 열은 **그 스타일의 모든 옵션 값**을 다 후보에 넣는다.
- **필터 통과**: style 열은 값이 선택 목록에 있으면 통과. option 열은 **옵션 중 하나라도** 선택 목록에 있으면 통과.

```tsx
const KO_COLLATOR_NUMERIC = new Intl.Collator("ko-KR", { numeric: true })   // 파일 상단 상수 자리에
```

```tsx
/** 정렬에 쓰는 대표값. 옵션 열은 첫 옵션 값을 쓴다. */
const sortValueOf = (style: RequestStyle, column: RequestColumn): string => {
  if (column.scope === "style") return rawValue({ kind: "style", style }, column.id)
  const option = style.options[0]
  return option ? rawValue({ kind: "option", style, option }, column.id) : ""
}

/** 필터 후보. 옵션 열은 그 스타일의 옵션 값을 전부 돌려준다. */
const filterValuesOf = (style: RequestStyle, column: RequestColumn): string[] => {
  if (column.scope === "style") return [rawValue({ kind: "style", style }, column.id).trim()]
  if (!style.options.length) return [""]
  return style.options.map((option) => rawValue({ kind: "option", style, option }, column.id).trim())
}
```

`boardName` 열은 `scope: "style"` 이고 `rawValue` 가 `style.boardName` 을 못 찾아 `""` 를 준다.
`sortValueOf`·`filterValuesOf` 둘 다 `columnId === "boardName"` 이면
`boardNameById.get(style.boardId) ?? ""` 를 돌려주도록 **앞에 분기를 하나 둬라.**

### 필터 통과 판정

```tsx
const menuColumns = useMemo(
  () => [...ALL_COLUMNS, boardColumn].filter((column) => column.id !== "image"),
  [/* boardColumn 은 렌더마다 새 객체다. 상수로 올려라 */],
)

const passesColumnFilters = (style: RequestStyle, exceptColumnId?: string): boolean =>
  Object.entries(columnFilters).every(([columnId, selected]) => {
    if (columnId === exceptColumnId) return true
    const column = menuColumns.find((candidate) => candidate.id === columnId)
    if (!column) return true
    return filterValuesOf(style, column).some((value) => selected.includes(value))
  })
```

`boardColumn`(1242행)은 지금 렌더마다 새로 만든다. **파일 상단 상수로 올려라.** 아니면 의존 배열이 매번 깨진다.

### 후보 목록

DD 와 같이 **다른 열의 필터는 적용하고 자기 열의 필터는 뺀 상태**의 후보를 보여 준다.
그래야 "체크를 풀면 후보가 사라져 되돌릴 수 없다"가 안 생긴다.

```tsx
const loadColumnOptions = (column: RequestColumn) => {
  const keys = new Set<string>()
  for (const style of searchBase) {
    if (stage !== "전체" && style.stage !== stage) continue
    if (urgentOnly && !style.urgent) continue
    if (searchTerms.length && !searchTerms.some((term) => haystackOf(style).includes(term))) continue
    if (!passesColumnFilters(style, column.id)) continue
    for (const value of filterValuesOf(style, column)) keys.add(value)
  }
  return [...keys]
    .sort((left, right) => KO_COLLATOR_NUMERIC.compare(left, right))
    .map((key) => ({ key, label: key === "" ? "(빈 칸)" : key }))
}
```

### 정렬 비교

기존 `sortKey` Select 는 **그대로 둔다.** 머리글 정렬이 걸리면 그쪽이 이긴다.

```tsx
const compareStyles = (a: RequestStyle, b: RequestStyle): number => {
  if (sortBy) {
    const column = menuColumns.find((candidate) => candidate.id === sortBy.col)
    if (column) {
      const order = KO_COLLATOR_NUMERIC.compare(sortValueOf(a, column), sortValueOf(b, column))
      if (order) return sortBy.dir === "asc" ? order : -order
    }
  }
  if (sortKey === "seq") return a.seq - b.seq || a.garmentNo.localeCompare(b.garmentNo, "ko-KR")
  return (a[sortKey] || "").localeCompare(b[sortKey] || "", "ko-KR") || a.seq - b.seq
}
```

### 머리글에 붙이기

세 자리다. 모두 `ColumnFilterMenu` 를 **같은 props 로** 받는다.

1. 고정 열 머리(2393행 `FIXED_COLUMNS.map`) — `사진`(`image`)은 **빼라.** 이미지는 정렬·필터할 값이 없다.
2. 그룹별 열 머리(2440행 `visibleGroups.flatMap`) — 전부 붙인다.
3. 보드 열 머리 — E절에서 새로 만든다.

공통 조각:

```tsx
<ColumnFilterMenu
  label={column.label}
  active={Boolean(columnFilters[column.id])}
  sortDir={sortBy?.col === column.id ? sortBy.dir : null}
  loadOptions={() => loadColumnOptions(column)}
  selected={columnFilters[column.id] ?? null}
  onSort={(dir) => setSortBy({ col: column.id, dir })}
  onApply={(next) => setColumnFilters((current) => {
    const copy = { ...current }
    if (next) copy[column.id] = next; else delete copy[column.id]
    return copy
  })}
/>
```

`ColumnFilterMenu` 의 트리거는 `absolute right-1.5 top-1/2` 다.
머리글 `<TableHead>` 는 이미 `relative` 이므로 그대로 들어간다.
**너비 조절 손잡이(`right-0 w-1.5`)와 열 숨김 버튼(`left-0.5`)은 그대로 둔다.**
라벨이 메뉴 단추에 가리지 않게 라벨을 `<span className="block truncate px-3">` 으로 감싼다.

머리글 `<th>` 자체에 `onClick` 정렬을 붙이지 마라. 너비 조절·열 숨김과 부딪힌다. 드롭다운으로만 정렬한다.

### 정렬 해제 단추

표 툴바(2301행)의 기존 정렬 Select 옆에, `sortBy` 가 있을 때만 띄운다.

```tsx
{sortBy ? <Button type="button" size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-[11px] text-[var(--muted-foreground)]" onClick={() => setSortBy(null)}><X className="size-3.5" />정렬 해제</Button> : null}
{Object.keys(columnFilters).length ? <Button type="button" size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-[11px] text-[var(--muted-foreground)]" onClick={() => setColumnFilters({})}><X className="size-3.5" />필터 해제 {Object.keys(columnFilters).length}</Button> : null}
```

---

## E. 보드 열 머리글이 빠져 있다 (기존 버그)

`visibleColumns`(1243행)는 `readOnly` 일 때 `boardColumn` 을 넣는다.
`<colgroup>`(2378행)과 본문 셀은 그 열을 그리는데 **머리글에는 `<th>` 가 없다.**
그래서 전체 탭과 보관함에서 그룹 머리(ORIGINAL·분석·의뢰·개발·옵션)가 데이터보다 한 칸 왼쪽에 붙는다.

B절에서 전체 보드 검색을 넣으면 이 상태가 보드 탭에서도 보이게 된다. 같이 고친다.

머리 1행의 `FIXED_COLUMNS.map(...)` 뒤, `visibleGroups.map(...)` 앞에 넣는다.

```tsx
{readOnly ? (
  <TableHead
    rowSpan={2}
    className="relative sticky top-0 z-30 border-b border-r border-[var(--border)] bg-[var(--muted)] px-2 text-center text-xs font-normal text-[var(--muted-foreground)]"
    style={{ width: widthOf(BOARD_COLUMN) }}
  >
    <span className="block truncate px-3">보드</span>
    <ColumnFilterMenu ... />
  </TableHead>
) : null}
```

고치기 전에 전체 탭을 열어 **정말로 한 칸 밀려 있는지 눈으로 확인하고**, 그 결과를 보고에 적어라.
밀려 있지 않다면 머리글을 어디선가 다르게 그리고 있다는 뜻이니 멈추고 보고해라.

---

## F. 5번. 숨긴 열 메뉴가 잘린다

### 원인

표 툴바(2301행)가 `className="... overflow-x-auto ..."` 다.
CSS 에서 한 축이 `visible` 이 아니면 다른 축도 `auto` 로 계산된다. 즉 `overflow-y` 도 `auto` 다.
숨긴 열 메뉴는 그 안의 `<span className="absolute right-0 top-full">` 이라 툴바 높이에서 잘린다.

### 고침

`DropdownMenu`(`@/components/ui/dropdown-menu`)로 바꾼다. 포털로 빠져서 잘리지 않는다.
`hiddenMenuOpen`(965행)과 `fixed inset-0` 덮개 `<span>` 은 **지운다.** 라딕스가 바깥 클릭을 처리한다.

```tsx
{hiddenColumnList.length ? (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button type="button" className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
        숨긴 열 <span className="tabular-nums">{hiddenColumnList.length}</span>
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" sideOffset={4} collisionPadding={8} className="z-[80] max-h-64 w-44 overflow-auto">
      <DropdownMenuItem onSelect={() => showAllColumns()} className="text-[11px] font-medium">모두 다시 보이기</DropdownMenuItem>
      <DropdownMenuSeparator />
      {hiddenColumnList.map((column) => (
        <DropdownMenuItem key={column.id} onSelect={() => showColumn(column.id)} className="truncate text-[11px]">{column.label}</DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  </DropdownMenu>
) : null}
```

`DropdownMenuContent` 가 기본으로 포털인지 `dropdown-menu.tsx` 에서 확인해라.
포털이 아니면 `DropdownMenuPortal` 로 감싼다.

**상단 툴바(2247행)도 `overflow-x-auto` 다.** B절의 범위 Select 는 라딕스 `Select` 라 포털로 나가므로 괜찮다.
직접 `absolute` 메뉴를 새로 만들지 마라. 같은 함정에 다시 빠진다.

---

## G. 하지 말 것

- `ColumnFilterMenu.tsx` 를 고치지 마라. DD MASTER 가 같은 파일을 쓴다.
- `DevelopmentMasterSheet.tsx` 를 고치지 마라. R476 가상 스크롤이 막 올라갔다.
- `rawValue` 의 동작을 바꾸지 마라. 복사·붙여넣기·바꾸기·엑셀 내보내기가 같이 쓴다.
- 검색·정렬이 `requests` 원본 배열을 바꾸면 안 된다. 반드시 `[...filtered].sort(...)` 로 복사본을 정렬해라.
- `seq` 를 다시 매기지 마라. 화면 정렬일 뿐이다. 저장하지 않는다.
- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 기존 사용자 변경을 `git reset`·`git checkout` 으로 되돌리지 마라.
- 공개 저장소다. 실데이터, 단가, 협력사명, 바이어명, 개인 메일을 코드나 주석에 넣지 마라.
- `public/data` 아래 JSON 을 열지 마라.
- `npm run build` 는 전부 고친 뒤 한 번만 돌려라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.

---

## H. 검증

1. `npm run build` 가 통과한다(`tsc --noEmit` 포함).
2. `git status --short` 에 `src/routes/FabricRequest.tsx` 와 이 문서만 뜬다.

화면 확인은 클로드가 한다. 보고에는 다음만 적어라.

- 고친 파일과 각 절(B~F) 대응 여부
- E절에서 보드 열 머리글이 정말 밀려 있었는지
- `visible` 과 `rawValue` 중 어느 쪽을 옮겼는지, 그 이유
- 판단이 필요했던 지점

---

## I. 2026-12-07 시공 기록

구현 완료, **화면 검증 미완**. 박향근 지시로 그대로 배포했다.

- 시공: 클로드(Codex 가 B~F 를 한 번에 끝냈다).
- `rawValue` 를 컴포넌트 맨 위로 올렸다. `visible` 은 참조처가 많아 자리에 뒀다.
- E절 확인: 머리글 1행에 보드 열 `<th>` 가 실제로 없었다. 전체 탭과 보관함에서 그룹 머리가 한 칸 밀려 있었다.
- 검색·필터에 아무것도 안 걸렸을 때의 안내를 따로 뒀다. 원장이 빈 것과 같은 문구를 쓰면 "자료가 사라졌다"로 읽힌다.
- `npm run build` 두 번 통과.

### 검증하지 못한 것

브라우저 패널에 구글 세션이 없어 로컬(5175)과 라이브 둘 다 랜딩에서 막혔다.
다음 항목은 **아무도 눈으로 보지 않았다.**

- 검색창이 상단 툴바에서 차지하는 폭과 줄바꿈
- 숨긴 열 드롭다운이 실제로 안 잘리는지
- 머리글 드롭다운 단추가 라벨·너비 손잡이·열 숨김 단추와 겹치지 않는지
- 보드 열 머리글을 넣은 뒤 전체 탭 정렬이 맞는지
- 전체 보드 검색 중 보기 전용 전환과 안내 문구

문제가 나오면 여기부터 본다.

### 되풀이 금지

- 툴바가 `overflow-x-auto` 다. 한 축이 `visible` 이 아니면 세로도 잘린다.
  이 안에서 `absolute` 로 메뉴를 띄우면 또 가려진다. 포털(라딕스)로만 띄운다.
- 이 격자는 스타일 한 덩어리 안에 옵션이 여러 줄이다.
  정렬·필터는 스타일 단위로만 한다. 옵션 줄을 따로 움직이면 병합 블럭이 깨진다.
- 검색어를 쉼표로 쪼개지 마라. Contents 가 쉼표를 쓴다.
