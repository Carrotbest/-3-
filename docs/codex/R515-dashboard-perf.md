# R515 대시보드 성능 수정 3건

상태: 미착수

코드 점검에서 나온 심각 항목 3건을 고친다. 세 건은 서로 독립이다. 파일은 두 개만 건드린다.

## 근거 수치 (수정 전 기준)

빌드 결과 `dist/index.html`에 아래 두 줄이 있다.

```
<link rel="modulepreload" crossorigin href="/-3-/assets/recharts-....js">
<link rel="modulepreload" crossorigin href="/-3-/assets/firebase-....js">
```

| 파일 | 수정 전 크기 |
|---|---|
| assets/index-*.js | 603,072 bytes |
| assets/recharts-*.js | 587,010 bytes |
| assets/firebase-*.js | 558,548 bytes |

`buildFabricLedger`를 완료 샘플 5,190행으로 돌리면 Node에서 24.8ms 걸린다. 이번 작업 범위는 아니고 참고 수치다.

## 틀렸던 가설

없다. 세 건 모두 코드를 읽고 확인했다. 아래 두 가지는 확인한 사실이라 다시 조사하지 마라.

- `recharts`를 쓰는 모듈은 전부 lazy 라우트다. 예외가 `Home` 하나뿐이고 `Home`은 `App.tsx`에서 정적 import다. 그래서 차트 587KB가 첫 화면 의존성에 들어간다.
- `@/routes/Home`을 import하는 곳은 `src/App.tsx:25` 한 곳뿐이다. 다른 곳을 찾지 마라.

## 파일별 조치

| 파일 | 조치 |
|---|---|
| src/App.tsx | 수정 3-1 |
| src/routes/DevelopmentMasterSheet.tsx | 수정 3-2, 3-3 |

다른 파일은 건드리지 않는다.

---

## 수정 3-1. HOME을 지연 로딩으로 바꾼다

### 왜

앱은 `LoginGate` 안에 있다. 로그인 화면에서는 HOME이 필요 없다. 그런데 지금은 HOME이 정적 import라 recharts 587KB가 로그인 화면과 함께 내려온다.

### 어디

`src/App.tsx` 25행.

```ts
import { Home } from "@/routes/Home"
```

### 무엇을

이 import 줄을 지운다. 아래쪽 `lazy` 선언 목록(30행 근처, `const Development = lazy(...)`로 시작하는 블록)에 같은 형식으로 한 줄을 더한다.

```ts
const Home = lazy(() => import("@/routes/Home").then((module) => ({ default: module.Home })))
```

라우트 정의는 그대로 둔다. `<Route path="/" element={<HomeGate><Home /></HomeGate>} />`는 이미 `<Suspense fallback={<RouteFallback />}>` 안에 있다.

### 하지 말 것

- `ts-seed.ts`나 `sample.ts`를 동적 import로 바꾸지 마라. 부팅 순서가 바뀌어 TS 씨앗이 깨진다. 이번 범위가 아니다.
- `vite.config.ts`의 `manualChunks`를 손대지 마라.
- `index.html`의 폰트 링크를 손대지 마라.

---

## 수정 3-2. DD MASTER 드래그 선택이 매 mousemove마다 전체를 다시 그리는 것을 막는다

### 왜

드래그 중에는 `updateDragAt`이 두 군데서 불린다. `window`의 mousemove 리스너와, 자동 스크롤 rAF 루프다. 그래서 1초에 60번에서 120번 돈다.

문제는 그 안에서 부르는 setState들이 값이 그대로여도 매번 새 객체를 만든다는 것이다. 같은 셀 안에서 마우스를 1px 움직여도 상태 참조가 바뀐다. 이 컴포넌트는 `useState`가 81개고 `renderRow`는 메모되지 않은 함수다. 한 번 다시 그릴 때 창에 든 행 40개에 열 60개면 셀 2,400개를 새로 만든다.

고칠 것은 네 군데다. 전부 "값이 같으면 이전 상태를 그대로 돌려준다"로 바꾼다. 리렌더 횟수를 줄이는 것이지 동작을 바꾸는 것이 아니다.

### 2-a. extendTo (2712행)

현재 코드다.

```ts
const extendTo = (row: string, col: string) => setRangeState((current) => current ? { anchor: current.anchor, focus: { row, col } } : { anchor: { row, col }, focus: { row, col } })
```

focus가 이미 같은 칸이면 `current`를 그대로 돌려주게 바꾼다.

```ts
const extendTo = (row: string, col: string) => setRangeState((current) => {
  if (current && current.focus.row === row && current.focus.col === col) return current
  return current ? { anchor: current.anchor, focus: { row, col } } : { anchor: { row, col }, focus: { row, col } }
})
```

### 2-b. selectWholeRow (2668행)

현재 코드다.

```ts
const selectWholeRow = (rowId: string, extend = false) => {
  const first = displayedColumns[0], last = displayedColumns[displayedColumns.length - 1]
  if (!first || !last) return
  setRange((current) => extend && current
    ? { anchor: { row: current.anchor.row, col: first.id }, focus: { row: rowId, col: last.id } }
    : { anchor: { row: rowId, col: first.id }, focus: { row: rowId, col: last.id } })
}
```

행 드래그 중에 `updateDragAt`이 `selectWholeRow(rowId, true)`로 부른다. 결과가 이전과 완전히 같으면 `current`를 돌려주게 바꾼다. 넓히기와 새로 잡기 두 경우 모두에 적용한다. anchor의 row와 col, focus의 row와 col 네 값을 모두 비교한다.

### 2-c. setMovePreview (updateDragAt 안, 2397행 근처)

현재 코드다.

```ts
const next = { top, bottom: top + height - 1, left, right: left + width - 1 }
movePreviewRef.current = next
setMovePreview(next)
```

바로 위에 `movePreviewRef.current`와 네 값을 비교하는 줄을 넣는다. 전부 같으면 `return`한다. ref 대입과 setState를 둘 다 건너뛴다.

### 2-d. setFillPreview (updateDragAt 안, 2412행 근처)

현재 코드다.

```ts
const next = !down && !right ? source : down >= right ? { ...source, bottom: row } : { ...source, right: col }
fillPreviewRef.current = next
setFillPreview(next)
```

2-c와 같은 방식으로 `fillPreviewRef.current`와 네 값을 비교해 같으면 `return`한다.

### 하지 말 것

- `onMove`나 `updateDragAt`을 rAF로 감싸지 마라. 자동 스크롤 rAF 루프가 이미 `gridMouseRef.current.moveAt`을 매 프레임 부른다. 또 감싸면 두 루프가 겹친다.
- `renderRow`를 `memo` 컴포넌트로 빼지 마라. 이번 범위가 아니다.
- `onGridMouseMove`(2604행)는 이미 같은 값이면 `current`를 돌려준다. 손대지 마라.

---

## 수정 3-3. 열 너비를 끄는 동안 행 높이 측정을 멈춘다

### 왜

`startColumnResize`와 `startGroupResize`는 mousemove마다 `setColWidths`를 부른다. 그런데 행 높이를 재는 `useLayoutEffect`(2135행 근처)가 의존성에 `colWidths`를 들고 있다.

```ts
}, [rowWin, colWidths, displayedColumns.length, rowKeys])
```

너비가 1px 바뀔 때마다 `querySelectorAll`로 그려진 행을 전부 긁고 `getBoundingClientRect`를 돈다. 강제 레이아웃이다. 게다가 너비가 바뀌면 줄바꿈이 실제로 달라져서 `setRowHeights`가 걸린다. 한 프레임에 렌더가 두 번 들어간다.

끄는 동안에는 이 측정이 필요 없다. 손을 떼고 한 번만 재면 된다.

### 무엇을

1. ref 하나와 상태 하나를 더한다. `const columnResizingRef = useRef(false)`와 `const [measureTick, setMeasureTick] = useState(0)`. 선언 위치는 `rowHeightsRef` 근처가 좋다.

2. 행 높이 측정 `useLayoutEffect` 맨 앞에 한 줄을 넣는다.

```ts
if (columnResizingRef.current) return
```

`const table = ...` 줄보다 앞에 둔다.

3. 같은 effect의 의존성 배열 끝에 `measureTick`을 더한다.

```ts
}, [rowWin, colWidths, displayedColumns.length, rowKeys, measureTick])
```

4. `startColumnResize`(2213행)와 `startGroupResize`(2239행) 두 곳에서, `document.body.style.userSelect = "none"` 줄 근처에 `columnResizingRef.current = true`를 넣는다. 각자의 `cleanup` 함수 안에 `columnResizingRef.current = false`와 `setMeasureTick((current) => current + 1)`을 넣는다. `saveColumnWidths(nextWidths)` 다음 줄이면 된다.

### 반드시 지킬 것

이 effect 위에 붙은 긴 주석을 읽어라. React error #185로 배포본이 한 번 죽은 자리다. **`setRowHeights` 호출 방식은 절대 바꾸지 마라.** `rowHeightsRef`로 먼저 비교하고 바뀐 것이 있을 때만 `setRowHeights`를 부르는 지금 구조를 그대로 둔다. `setRowHeights((cur) => mergeRowHeights(cur, measured) ?? cur)` 형태로 바꾸면 흰 화면이 된다. 이번 수정은 effect 맨 앞의 early return 한 줄과 의존성 한 개를 더하는 것뿐이다. 주석도 지우지 마라.

---

## 검증

수정을 모두 마친 뒤 `npm run build`를 한 번 돌린다. `tsc --noEmit`이 그 안에 들어 있다.

성공 기준은 둘이다.

1. 빌드가 오류 없이 끝난다.
2. `dist/index.html`에 `recharts` modulepreload 줄이 더 이상 없다. `firebase` 줄은 그대로 남아 있어야 정상이다.

두 번째가 확인되지 않으면 수정 3-1이 안 먹은 것이다. 그때는 고치려 들지 말고 보고해라.

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 git reset이나 git checkout으로 되돌리지 마라.
- 파일을 지우지 마라. 이번 작업에 삭제는 없다.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라.
- `npm run build`는 모든 수정을 마친 뒤 한 번만 돌려라.
- `public/data` 아래 JSON을 열지 마라. archive.json은 2.5MB다.
- `legacy/`, `legacy-vanilla/`, `backup/`은 읽지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 검증 결과, 판단이 필요한 지점만 적어라. 바꾼 코드를 다시 붙이지 마라.
