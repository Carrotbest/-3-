# R476 · DD MASTER 가상 스크롤 2단계(화면 붙이기)

상태: **미착수.** 1단계(`src/data/row-offsets.ts`)는 2026-11-26에 끝났고 저장소 밖 하네스 66건으로 검증했다. 이 지시서는 그 모듈을 화면에 붙이는 일만 한다.

## 왜

DD MASTER 는 열 77개 × 행 약 1,200개 = 칸 92,477개를 **한 번에 전부** 그린다. 같은 모양의 표로 잰 값이다.

| | 마운트 | 스크롤 한 번 |
|---|---|---|
| 전 행 그리기(지금) | 3,000~3,500ms | 100~112ms |
| 창 60행만 그리기 | 178ms | 4.7ms |

## 틀렸던 가설. 다시 시도하지 말 것

1. **`table-fixed` + `colgroup`** 으로 바꿔 봤다. 3,000~3,500ms 그대로였다. 차이가 측정 잡음 안이다.
2. **고정 열 `sticky` 끄기.** 109ms 였다(켜면 119ms). 사실상 같다.
3. **`visibleGroups` / `displayedColumns` 를 `useMemo` 로 감싸기.** R475에서 했고 측정했다. 9,072칸을 선택한 상태 1,764ms 대 선택 없는 상태 1,848 / 1,512 / 1,503ms. **효과 없다.** 메모는 올바른 코드라 남겼을 뿐이다.

비용은 **그리는 칸 수 하나**다. 칸 수를 줄이는 것 말고 다른 길이 없다.

## 건드리지 말 것

- **`src/data/row-offsets.ts` 는 한 글자도 고치지 마라.** 순수 모듈이고 하네스로 검증돼 있다. 여기에 `document` 나 `window` 를 들이지 마라. 쓰기만 해라.
- `mergeRowHeights` / `pruneRowHeights` 가 **`null` 을 돌려주면 `setState` 를 건너뛰어라.** 이 가드가 재기 → 다시 그리기 → 다시 재기 무한 루프를 막는 유일한 장치다.
- 행 높이를 `32` 로 박지 마라. Alt+Enter 로 줄바꿈한 행은 더 높다(R437). 추정 32 와 실측 캐시뿐이다.
- 선택·채우기 핸들·복사/붙여넣기·엑셀 내보내기 로직을 건드리지 마라. 전부 `filtered` 데이터 기준이라 가상 스크롤과 무관하다.

## 좌표 함정(가장 중요)

`rowWindow` 와 `scrollTopToReveal` 은 **같은 `RowViewport` 타입을 받는데 `top` 의 뜻이 다르다.**

| 함수 | `view.top` 에 넣을 값 |
|---|---|
| `rowWindow` | **`scrollTop − headHeight`** (tbody 기준) |
| `scrollTopToReveal` | **`scrollTop` 날것** (컨테이너 기준) |

근거: `rowWindow` 는 `offsets.indexAt(view.top)` 을 부르고 오프셋은 `offsetAt(0) === 0` 인 tbody 기준이다. `scrollTopToReveal` 은 안에서 `top = head + offsetAt(index)`, `cover = viewTop + head + frozen` 을 계산하므로 `viewTop` 이 이미 `scrollTop` 이어야 한다. **둘을 같은 값으로 넣으면 머리말 높이만큼 어긋난다.**

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `src/routes/DevelopmentMasterSheet.tsx` | A~E 전부 |
| `src/components/data-table/StyleHoverLayer.tsx` | F |
| `src/data/row-offsets.ts` | **변경 없음** |

---

## A. 상태와 계산 붙이기

### A-1. import 추가

파일 머리 import 구역에 넣는다.

```ts
import { buildRowOffsets, mergeRowHeights, pruneRowHeights, rowWindow, scrollTopToReveal } from "@/data/row-offsets"
```

### A-2. 상수

`DevelopmentMasterSheet` 함수 바깥, 다른 모듈 상수들 옆에 둔다.

```ts
/** 창 위아래로 더 그려 두는 행 수. 스크롤 중 흰 줄이 보이지 않을 만큼만 둔다. */
const ROW_OVERSCAN = 8
```

### A-3. 새 상태

`const [frozenRowTops, setFrozenRowTops] = useState<number[]>([])`(1746행) 바로 아래에 넣는다.

```ts
// 가상 스크롤(R476). 보이는 구간만 그린다.
const [viewport, setViewport] = useState<{ top: number; height: number }>({ top: 0, height: 0 })
const [rowHeights, setRowHeights] = useState<ReadonlyMap<string, number>>(() => new Map())
const [headHeight, setHeadHeight] = useState(0)
```

### A-4. `headHeight` 측정

2140행 `useLayoutEffect` 안 `measure` 함수에 이미 `let acc = head.getBoundingClientRect().height` 가 있다. 그 **바로 다음 줄**에 한 줄 더한다. 나머지는 그대로 둔다.

```ts
      let acc = head.getBoundingClientRect().height
      setHeadHeight((cur) => Math.abs(cur - acc) < 0.5 ? cur : acc)   // ← 추가(R476)
```

### A-5. 뷰포트 추적

`freezeRows` 선언(2025행 근처) **아래**에 새 `useLayoutEffect` 를 넣는다.

```ts
// 스크롤 위치와 보이는 높이. rAF 로 묶어 한 프레임에 한 번만 상태를 바꾼다(R476).
useLayoutEffect(() => {
  const scroller = gridScrollRef.current
  if (!scroller) return
  let frame: number | null = null
  const read = () => {
    frame = null
    const top = scroller.scrollTop
    const height = scroller.clientHeight
    setViewport((cur) => Math.abs(cur.top - top) < 0.5 && Math.abs(cur.height - height) < 0.5 ? cur : { top, height })
  }
  const schedule = () => { if (frame === null) frame = window.requestAnimationFrame(read) }
  read()
  scroller.addEventListener("scroll", schedule, { passive: true })
  const observer = new ResizeObserver(schedule)
  observer.observe(scroller)
  return () => {
    scroller.removeEventListener("scroll", schedule)
    observer.disconnect()
    if (frame !== null) window.cancelAnimationFrame(frame)
  }
}, [])
```

### A-6. 오프셋과 창

A-5 바로 아래에 넣는다.

```ts
const rowKeys = useMemo(() => filtered.map((record) => recordIdentity(record)), [filtered])
const rowOffsets = useMemo(() => buildRowOffsets(rowKeys, rowHeights), [rowKeys, rowHeights])
// rowWindow 의 view.top 은 tbody 기준이다. 머리말 높이를 반드시 뺀다. scrollTopToReveal 과 다르다.
const rowWin = useMemo(
  () => rowWindow(rowOffsets, { top: viewport.top - headHeight, height: viewport.height }, ROW_OVERSCAN, freezeRows),
  [rowOffsets, viewport.top, viewport.height, headHeight, freezeRows],
)
```

`filtered` 는 `ordered`(1961행 `useMemo`) 그대로라 참조가 안정적이다. 매 렌더마다 다시 만들어지지 않는다.

### A-7. 높이 실측과 캐시 정리

A-6 아래에 넣는다.

```ts
// 그려진 행의 실제 높이를 캐시에 합친다. 의존성 배열을 두지 않는다. 열 너비와 줄바꿈이
// 바뀌면 높이도 바뀌는데 그 계기를 다 셀 수 없다. mergeRowHeights 가 바뀐 게 없으면
// null 을 주고, 그때 setState 를 건너뛰는 것이 무한 루프를 막는다. 이 가드를 빼지 마라.
useLayoutEffect(() => {
  const table = theadRef.current?.closest("table")
  if (!table) return
  const measured: [string, number][] = []
  table.querySelectorAll<HTMLElement>("tbody tr[data-row-id]").forEach((tr) => {
    const id = tr.dataset.rowId
    if (id) measured.push([id, tr.getBoundingClientRect().height])
  })
  if (!measured.length) return
  setRowHeights((current) => mergeRowHeights(current, measured) ?? current)
})

// 목록에서 빠진 행의 캐시를 버린다. 담당 탭과 필터로 행이 계속 들고 나는 화면이다.
useEffect(() => {
  setRowHeights((current) => pruneRowHeights(current, rowKeys) ?? current)
}, [rowKeys])
```

### A-8. 기하 정보 ref

`scrollCellIntoView` 는 rAF 안에서 불리고 `focus` 효과에서도 불린다. 그 효과의 클로저는 오래된 렌더 값을 쥐고 있을 수 있다. 최신 값을 ref 로 따로 둔다. A-7 아래에 넣는다.

```ts
// scrollCellIntoView 가 rAF 와 오래된 클로저에서도 최신 기하를 보게 한다(R476).
const gridGeomRef = useRef({ offsets: rowOffsets, rowIndexOf, headHeight, freezeRows })
useLayoutEffect(() => {
  gridGeomRef.current = { offsets: rowOffsets, rowIndexOf, headHeight, freezeRows }
})
```

`rowIndexOf` 는 2335행에 이미 있다. **`gridGeomRef` 선언은 `rowIndexOf` 선언보다 뒤여야 한다.** A-8 블록만 2335행 `rowIndexOf` 아래로 옮겨라. A-3~A-7 은 위 자리 그대로다.

---

## B. 행 그리기 함수 분리

지금 tbody 는 4196행 `{filtered.map((record) => {` 로 시작해 4314행 `})}` 로 끝난다.

그 화살표 함수를 **본문 한 줄도 바꾸지 말고** 컴포넌트의 최종 `return`(4025행) **바로 앞**으로 끌어올려 이름을 준다.

```ts
const renderRow = (record: DevRecord) => {
  ... 4197~4313 본문 그대로 ...
}
```

`DevRecord` 는 41행에서 이미 import 돼 있다. 본문이 쓰는 값(`ledgerByRecord`, `rowIndexOf`, `frozenRowTops`, `editCell`, `rect`, `extraRects`, `colIndexOf`, `gridActions` 등)은 4025행 시점에 전부 선언돼 있다.

---

## C. tbody 재구성

4195~4315행의 `<tbody> ... </tbody>` 를 통째로 아래로 바꾼다.

```tsx
          <tbody>
            {filtered.slice(0, freezeRows).map(renderRow)}
            {rowWin.topPad > 0
              ? <tr key="dd-pad-top" aria-hidden="true"><td colSpan={1 + displayedColumns.length} style={{ height: rowWin.topPad, padding: 0, border: 0 }} /></tr>
              : null}
            {filtered.slice(rowWin.start, rowWin.end).map(renderRow)}
            {rowWin.bottomPad > 0
              ? <tr key="dd-pad-bottom" aria-hidden="true"><td colSpan={1 + displayedColumns.length} style={{ height: rowWin.bottomPad, padding: 0, border: 0 }} /></tr>
              : null}
          </tbody>
```

지켜야 할 것.

- **빈 `tr` 에 `data-row-id` 를 달지 마라.** 달면 `tbody tr[data-row-id]` 로 고정 행과 행 높이를 재는 곳(2145, 2156, 2642행, A-7)이 빈 칸을 행으로 센다.
- `colSpan` 은 `1 + displayedColumns.length` 다. 1은 맨 왼쪽 `data-row-header` 칸이다.
- 표가 `border-separate border-spacing-0` 이라 높이를 `tr` 이 아니라 **`td` 에 줘야** 먹는다.
- 고정 행은 창과 **따로 늘 그린다.** sticky 로 떠 있어야 하는데 창 밖으로 밀리면 사라지기 때문이다. `rowWindow` 가 창을 `freezeRows` 부터 시작시키고 `topPad` 에서도 고정 행 높이를 빼 주므로 **중복해서 그려지지 않는다.**
- 기본값은 `freeze.rows === 0` 이라 `slice(0, 0)` 으로 아무것도 안 나온다. 정상이다.

---

## D. `scrollCellIntoView` 고치기

2560행 함수. 지금은 `document.querySelectorAll("tr[data-row-id]")` 로 대상 행을 찾는데 **창 밖 행은 DOM 에 없다.** 그대로 두면 화살표 이동·PageDown·Ctrl+End·`?focus=` 진입이 조용히 아무것도 안 한다.

데이터로 먼저 스크롤 위치를 옮기고, 그 행이 그려질 때까지 몇 프레임 기다린 뒤 **기존 보정 로직을 그대로** 돌린다.

```ts
  const scrollCellIntoView = (cellRef: CellRef) => {
    // 창 밖 행은 DOM 에 없다. 오프셋으로 먼저 옮기고 그려진 뒤에 미세 보정한다(R476).
    // 여기 view.top 은 scrollTop 날것이다. rowWindow 와 달리 머리말을 빼지 않는다.
    const geom = gridGeomRef.current
    const scroller = gridScrollRef.current
    const index = geom.rowIndexOf.get(cellRef.row)
    if (scroller && index !== undefined) {
      const next = scrollTopToReveal(
        geom.offsets,
        index,
        { top: scroller.scrollTop, height: scroller.clientHeight },
        { head: geom.headHeight, frozen: geom.offsets.offsetAt(geom.freezeRows) },
        geom.freezeRows,
      )
      if (next !== null) scroller.scrollTop = next
    }
    let tries = 10
    const run = () => {
      const row = [...document.querySelectorAll<HTMLElement>("tr[data-row-id]")].find((item) => item.dataset.rowId === cellRef.row)
      if (!row) {
        if (tries > 0) { tries -= 1; window.requestAnimationFrame(run) }
        return
      }
      ... 2563행 `const cell = ...` 부터 2583행 끝까지 **그대로** ...
    }
    window.requestAnimationFrame(run)
  }
```

옮겨 담을 때 주의.

- 기존 본문의 `const row = [...]` 줄은 위 `run` 안의 것으로 **대체**된다. 두 번 쓰지 마라.
- 기존 `const cell = row ? ... : null` 은 `row` 가 이제 확실히 있으므로 `const cell = [...row.querySelectorAll<HTMLElement>("td[data-col-id]")].find((item) => item.dataset.colId === cellRef.col)` 로 줄여도 되고 그대로 둬도 된다. **`if (!cell) return` 은 반드시 남겨라.**
- `scroller` 이름이 기존 본문 안에도 있다(`cell.closest<HTMLElement>("[data-route-scroll-root]")`). 바깥에서 같은 이름을 썼으니 **안쪽 것을 `cellScroller` 로 바꾸고 그 아래 쓰임도 같이 바꿔라.** 섀도잉으로 `const` 중복 선언 오류가 난다.
- 고정 행 가드(`if (rowIndex !== undefined && rowIndex < frozenRowTops.length) return`)를 빼지 마라. 빼면 고정 행에 들어갈 때마다 제 높이만큼 위로 튄다.

---

## E. `?focus=` 대기 루프 고치기

2623행. 지금은 DOM 에 행이 나타나길 기다린다. 가상 스크롤에서는 **스크롤하기 전엔 영영 안 나타난다.** 데이터 기준으로 바꾼다.

`rowIndexOf` 는 이 효과의 의존성에 없어서 클로저가 낡는다. A-8의 `gridGeomRef` 를 쓴다.

```ts
    let tries = 60
    const scrollWhenReady = () => {
      // 가상 스크롤에서는 창 밖 행이 DOM 에 없다. DOM 이 아니라 목록에 들어왔는지로 판단한다(R476).
      if (gridGeomRef.current.rowIndexOf.has(focusRowId)) {
        scrollCellIntoView({ row: focusRowId, col: "styleNo" })
        return
      }
      if (tries > 0) { tries -= 1; window.requestAnimationFrame(scrollWhenReady) }
    }
```

나머지(`window.requestAnimationFrame(scrollWhenReady)`, `clearFocus()`, 의존성 배열)는 그대로 둔다.

---

## F. `StyleHoverLayer` 를 DOM 측정에서 데이터 계산으로

`src/components/data-table/StyleHoverLayer.tsx` 54행이 `:scope > tbody > tr` 을 걸어 `data-style-key` 가 같은 연속 구간을 찾는다. 가상 스크롤에서는 **창 밖 행이 없어서 띠가 잘리고 `N행`·`N곳` 숫자가 틀린다.** 한 덩어리가 창 경계에 걸리면 두 곳으로 읽힌다.

띠의 `top`/`height` 는 **콘텐츠 좌표라 스크롤과 무관하다.** 부모가 데이터로 계산해 넘기고, 레이어는 스크롤 때 `left`/`width` 만 다시 잰다. 매 스크롤 프레임마다 돌던 O(n) DOM 훑기도 사라진다.

### F-1. `StyleHoverLayer.tsx`

```ts
export interface StyleHoverBlock { top: number; height: number }

export interface StyleHoverLayerHandle {
  show: (key: string, blocks: readonly StyleHoverBlock[], rowCount: number) => void
  hide: () => void
}
```

`LayerState` 에 `rowCount: number` 를 더하고 `rowCountRef` 는 지운다. 139행 아래 라벨에서 `rowCountRef.current` 를 `layer.rowCount` 로 바꾼다.

`show` 를 바꾼다.

```ts
  const measureFrame = useCallback(() => {
    const container = containerRef.current
    const table = container?.querySelector<HTMLTableElement>("table[data-dd-master-grid]")
    if (!container || !table) return null
    return { left: container.scrollLeft, width: Math.min(container.clientWidth, table.scrollWidth - container.scrollLeft) }
  }, [containerRef])

  // 띠의 top·height 는 부모가 행 오프셋으로 계산해 넘긴다. DOM 을 훑으면 가상 스크롤에서
  // 창 밖 행이 빠져 띠가 잘리고 행 수도 틀린다(R476).
  const show = useCallback((key: string, blocks: readonly StyleHoverBlock[], rowCount: number) => {
    const frame = measureFrame()
    if (!key || !blocks.length || !frame) { hide(); return }
    setLayer({ key, blocks: [...blocks], rowCount, left: frame.left, width: frame.width })
  }, [hide, measureFrame])
```

스크롤·리사이즈 효과(82~102행)는 `left`/`width` 만 갱신한다.

```ts
  useEffect(() => {
    if (!layer) return
    const container = containerRef.current
    if (!container) return
    let frame: number | null = null
    const schedule = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(() => {
        frame = null
        const next = measureFrame()
        if (!next) return
        // 같은 값으로 setState 하면 스크롤 프레임마다 다시 그린다. 달라졌을 때만 바꾼다.
        setLayer((current) => !current || (Math.abs(current.left - next.left) < 0.5 && Math.abs(current.width - next.width) < 0.5)
          ? current
          : { ...current, ...next })
      })
    }
    container.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)
    return () => {
      container.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [containerRef, layer !== null, measureFrame])
```

`useImperativeHandle` 은 그대로 `({ show, hide })` 다.

### F-2. `DevelopmentMasterSheet.tsx` 쪽

A-6 아래(= `rowOffsets` 가 있는 곳 뒤)에 helper 를 둔다.

```ts
// 같은 Style No. 가 이어지는 구간을 데이터로 찾아 호버 띠 좌표를 만든다(R476).
// top 은 스크롤 컨테이너 기준이라 머리말 높이를 더한다.
const styleHoverBlocksOf = useCallback((key: string) => {
  const blocks: { top: number; height: number }[] = []
  let rowCount = 0
  let runStart = -1
  const close = (end: number) => {
    if (runStart < 0) return
    const top = headHeight + rowOffsets.offsetAt(runStart)
    blocks.push({ top, height: headHeight + rowOffsets.offsetAt(end) - top })
    runStart = -1
  }
  for (let index = 0; index < filtered.length; index += 1) {
    if (filtered[index].styleNo.trim() === key) {
      if (runStart < 0) runStart = index
      rowCount += 1
    } else {
      close(index)
    }
  }
  close(filtered.length)
  return { blocks, rowCount }
}, [filtered, rowOffsets, headHeight])
```

호출부 4278행을 바꾼다.

```ts
                         styleHoverRef.current?.show(key)
```
→
```ts
                         const band = styleHoverBlocksOf(key)
                         styleHoverRef.current?.show(key, band.blocks, band.rowCount)
```

`styleHoverBlocksOf` 는 B 에서 분리하는 `renderRow` 안에서 쓰이므로 **`renderRow` 선언보다 앞**에 있어야 한다. A-6 자리면 충분하다.

---

## 검증

```bash
cd /c/Users/hkpark/Desktop/fabric-rnd && npm run build
```

**Git Bash 에서 돌려라.** 이 PC 의 PowerShell 은 실행 정책 때문에 `npm.ps1` 로드가 막힌다(R475에서 확인). 모든 수정을 마친 뒤 **한 번만** 돌린다.

성공 기준.

- `tsc --noEmit` 포함 종료 코드 0.
- `git status --short` 에 위 표의 두 파일만 뜬다.

빌드 외 검증은 하지 마라. 화면 실측은 클로드가 한다.

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일, 사번을 코드나 문서에 넣지 마라.
- `public/data` 아래 JSON 을 열지 마라. `archive.json` 은 2.5MB 다.
- `legacy/`, `legacy-vanilla/`, `backup/`, `share/` 를 읽지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 빌드 결과, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.

---

## 시공 기록(2026-12-04)

코덱스가 ChatGPT 사용 한도에 걸려 한 글자도 못 고쳤다. 박향근 지시로 클로드가 직접 지었다.

### 한 번 깨뜨렸다. 되돌렸다

첫 배포(`7b5acb6`)에서 DD MASTER 가 **React error #185(Maximum update depth exceeded)** 로 통째로 죽었다.
빈 화면에 오류 카드만 떴다. 즉시 `git revert`(`23be301`) 로 되돌렸고 R475 가 다시 살아 있는 것을 확인했다.

**원인은 높이 실측 효과의 `setState` 호출 방식이었다.**

```ts
// 죽는다
setRowHeights((current) => mergeRowHeights(current, measured) ?? current)
```

`mergeRowHeights` 가 `null` 이면 같은 값을 돌려주니 안전해 보인다. 아니다. **호출 자체가 매 렌더마다
들어간다.** 그 렌더에 다른 갱신이 하나라도 걸려 있으면 React 가 같은 값 조기 종료를 못 하고 렌더를
또 잡는다. DD MASTER 는 동시 갱신이 많아 그 고리가 50번을 넘긴다.

```ts
// 산다
const next = mergeRowHeights(rowHeightsRef.current, measured)
if (!next) return
rowHeightsRef.current = next
setRowHeights(next)
```

`row-offsets.ts` 주석의 "`null` 일 때 호출하는 쪽이 `setState` 를 건너뛰는 것이 무한 루프를 막는 길이다"
가 바로 이 말이었다. `?? current` 는 건너뛰는 것이 아니다.

### 하네스로는 안 잡혔다

1,200행짜리 독립 하네스에 같은 `?? current` 형태를 넣어 돌렸더니 **4렌더에 수렴하고 루프가 나지 않았다.**
동시 갱신이 없어 React 가 조기 종료를 해 버린 탓이다. **작은 하네스가 통과했다고 안전하다고 판단하지 말 것.**
개발 서버에서 실제 화면으로 두 형태를 바꿔 가며 재현해야 보인다(`?? cur` 흰 화면, ref 형태 정상).

### 지금 상태(2026-12-04 중단 시점)

- 워킹트리에 R476 전량이 들어 있다. **커밋하지 않았다.** `main` 은 `23be301`(되돌림) 이다.
- `npm run build` 통과. 개발 서버 실측으로 다음을 확인했다.
  - 156행 중 28행만 렌더, 여백 높이 합이 전체 높이와 맞는다
  - 맨 아래로 가면 위 여백만, 중간에서는 위아래 둘 다 생긴다
  - Ctrl+End 로 창 밖 156행까지 이동한다
  - 호버 띠가 렌더 2행일 때도 「5행 · 2곳」으로 전량을 센다. 띠 상단이 화면 위로 나간다
- **남은 일: 프로덕션 빌드로 마운트 시간과 스크롤 비용 실측.** R475 와 R476 을 같은 포트(5175,
  로그인 세션이 origin 에 묶여 있다)에 번갈아 올려 비교하려다 중단했다.
- 재배포는 그 측정 뒤에 한다. 한 번 깨뜨린 화면이다.

---

## 프로덕션 실측(2026-12-07)

두 빌드를 같은 포트(5175), 같은 브라우저, 같은 실데이터(156 / 358행)에 번갈아 올려 쟀다.
진입은 HOME 에서 DD MASTER 로 해시 이동해 첫 행이 그려질 때까지, 6회 중앙값.
스크롤은 맨 위에서 맨 아래까지 64px 씩 밀며 매 스텝 한 프레임 기다린 전 구간 시간을 스텝 수로 나눈 값.

| 조건 | 지표 | R475(전 행) | R476(가상) |
|---|---|---|---|
| 핵심 보기(26열) | 렌더 `td` | 4,056 | 729 |
| | 스크롤 1스텝 | **36.5ms** | **54.1ms** |
| 전체 64열(75열) | 렌더 `td` | 11,700 | 2,026~3,001 |
| | 진입 | **1,233ms** | **412ms** |
| | 스크롤 1스텝 | **47.3ms** | **109~152ms** |

**진입은 3배 빨라졌고 스크롤은 2~3배 느려졌다.** 목표의 절반만 이뤘다.

### 스크롤이 느려진 이유(실측)

창이 움직여서가 아니다. **스크롤 이벤트마다 화면 전체가 다시 그려져서다.**

2px 씩 20번 밀어 창이 2번만 움직인 경우에도 스텝당 중앙값 **117.6ms** 였다.
32px 씩 밀어 20번 다 움직인 경우가 **129.5ms** 다. 차이가 거의 없다.
즉 비용은 창 이동이 아니라 `setViewport` 가 부르는 **렌더 한 번**에 붙어 있다.

### 다음에 할 일

1. **상태에 뷰포트가 아니라 창을 담는다.** 스크롤 핸들러에서 ref 로 `rowWindow` 를 계산하고
   `start`/`end`/`topPad`/`bottomPad` 가 실제로 달라질 때만 `setState` 한다.
2. **이력(hysteresis)을 둔다.** 뷰포트가 그려 둔 창의 가장자리에서 N행 안으로 들어올 때만
   다시 계산한다. overscan 을 키우고 재계산 빈도를 낮춘다.
3. 그래도 모자라면 행 컴포넌트를 `memo` 로 감싼다.
4. 고친 뒤 **이 표와 같은 방법으로 다시 잰다.** 스크롤이 R475 보다 느리면 배포하지 않는다.

### 전제 하나가 틀렸다

`CLAUDE.md` 의 "전 행 그리면 마운트 3,000~3,500ms, 스크롤 100~112ms" 는 1,200행 × 77열짜리
**같은 모양의 표**로 잰 값이었다. 실데이터는 지금 156 / 358행이라 전 행을 그려도 그만큼 무겁지 않다.
그래서 진입 이득은 예상보다 작고, 스크롤 이득은 아예 손해로 뒤집혔다.
**행 수가 지금 수준이면 가상 스크롤의 값어치는 진입 시간에만 있다.**

---

## 보완과 재측정(2026-12-07)

### 한 번 더 잘못 고쳤다

처음에 **창을 상태로 빼고 이력을 두는** 쪽으로 고쳤다. 더 나빠졌다. 스텝당 **644ms**.

높이 실측이 오프셋을 바꾸고, 오프셋이 바뀌면 여백이 어긋나니 창을 강제로 다시 잡고,
그 창이 새 행을 들여 다시 실측을 부르는 **왕복**이 생겼다. 스크롤 중에 이 왕복이 매 스텝 돌았다.
진입도 412ms 에서 1,300~1,500ms 로 되돌아갔다. 첫 렌더에 창이 비어 있어 한 바퀴를 더 돈 탓도 있다.

**창 계산을 상태로 빼지 말 것.** 창은 렌더 안에서 `useMemo` 로 뽑는다.

### 맞는 고침

창은 `useMemo` 그대로 두고, **스크롤 위치를 상태에 넣는 문턱**만 뒀다.

- `ROW_OVERSCAN` 8 → **16** (위아래 여유 512px)
- `ROW_SCROLL_SLACK` **320px**. 이만큼 움직였을 때만 `setViewport` 한다. 위아래 끝은 문턱을 무시한다.
- 높이 실측 효과에 의존성을 줬다(`rowWin`, `colWidths`, `displayedColumns.length`, `rowKeys`).
  예전에는 배열이 없어 매 렌더마다 전 행에 `getBoundingClientRect` 를 돌려 강제 레이아웃을 일으켰다.

문턱은 **반드시 `ROW_OVERSCAN * DEFAULT_ROW_HEIGHT` 보다 작아야 한다.** 크면 안 그린 행이 화면에 들어온다.

### 결과

같은 포트(5175), 같은 브라우저, 같은 실데이터(156 / 358행). 진입은 6회 중 중앙값,
스크롤은 맨 위에서 맨 아래까지 64px 씩 민 전 구간을 스텝 수로 나눈 값(3회 중 중앙값).

| 조건 | 지표 | R475 | R476 첫 판 | **R476 보완** |
|---|---|---|---|---|
| 핵심 보기(26열) | 진입 | 763ms | — | **363ms** |
| | 렌더 `td` | 4,056 | 729 | **937** |
| | 스크롤/스텝 | 36.0ms | 54.1ms | **42.7ms** |
| 전체 64열(75열) | 진입 | 1,233ms | 412ms | **456ms** |
| | 렌더 `td` | 11,700 | 2,026 | **2,701** |
| | 스크롤/스텝 | 47.3ms | 109~152ms | **54.8ms** |

**진입 2.1~2.7배 빠르고, 스크롤은 16~19% 느리다.** 스크롤 차이는 64px 한 번에 6~8ms 라 체감되지 않고,
진입 차이는 0.4~0.8초라 체감된다. 첫 판의 2~3배 스크롤 손해는 없어졌다.

### 동작 확인(보완본)

- 맨 위 1~36행 + 아래 여백 3,360, 중간 52~106행 + 여백 1,437/1,400, 맨 아래 123~156행 + 위 여백 3,425.
  **네 위치에서 전체 높이가 4,559 로 같다.**
- Ctrl+End 로 창 밖 156행까지 간다(119~156행이 그려진다).
- 호버 띠가 렌더 2행일 때 「3행」으로 세고 띠가 화면 위로 넘어간다(상단 −100px).
- **Ctrl+A 전체 선택 요약이 두 빌드에서 완전히 같다. 2,843개 / 합계 5,786,482 / 평균 14,686.5.**
  선택과 집계는 창 밖 행을 그대로 포함한다.
- React error #185 재발 없음. 화면 전환을 20회 넘게 반복했다.

### 아직 확인 못 한 것

**편집 경로.** 전체 미리보기는 보기 전용이라 실제 쓰기를 해 보지 않았다. 실데이터에 쓰는 일이라
일부러 건드리지 않았다. 셀 편집, 채우기 핸들, 붙여넣기는 모두 `filtered` 기준이라 가상 스크롤과
무관하지만 **확인한 것은 아니다.**
