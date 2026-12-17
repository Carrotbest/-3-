# R521 창고 도구줄을 묶고 선택으로 폐기 라운드를 만든다

상태: 미착수

## 배경

창고보관 탭 도구줄에 버튼이 열한 개 한 줄로 서 있다. 구분선 셋이 있지만 간격이 모두 `gap-2`라 어디서 묶음이 갈리는지 보이지 않는다. 폐기 흐름(R520)이 붙으면서 더 빽빽해졌다.

네 가지를 한 번에 한다. 도구줄 묶음, 선택한 원단으로 라운드 만들기, 라운드 팝업의 폐기 요청, 이력 탭 신규 표시다.

## 하지 말 것

- `openAction`, `runAction`, `applyFabricActions` 의 동작을 바꾸지 마라. 이번 작업은 버튼 배치와 표시뿐이고, 새로 더하는 것은 라운드 만들기 하나다.
- `historyEnteredAt` 과 이력 탭 정렬(`tab === "HISTORY"` 분기)을 고치지 마라. 넘어온 순서대로 아래에 쌓는 것이 지금 동작이고 그대로 둔다.
- 도구줄의 **버튼 조건식(`tab === ...`, `canEditScope`, `canRequestOutbound` 등)을 바꾸지 마라.** 묶음 상자로 감싸기만 한다. 조건이 바뀌면 권한이 조용히 넓어진다.
- 상단 탭 줄의 기존 `폐기 라운드` 버튼(`setDisposalView(true)`)은 그대로 둔다. 이번에 더하는 것은 이름이 다른 별개 버튼이다.
- `src/components/warehouse/DisposalRequestMailDialog.tsx` 와 `src/data/disposal-request-mail.ts` 를 고치지 마라. 라운드 팝업이 그대로 가져다 쓴다.

---

## 1. `src/data/schema.ts` — `source` 에 값 하나 추가

`DisposalRound.source` 를 세 값으로 넓힌다. 735행 근처다.

```ts
  /** 범위, 직접 입력, 창고보관 선택 중 무엇으로 만들었는지. 없으면 범위(R520 이전 라운드) */
  source?: "range" | "list" | "selection"
```

## 2. `src/data/disposal-round.ts` — 선택 원단으로 후보 만들기

`buildDisposalItemsFromList` 바로 아래에 둔다. 모듈 안 `decorateDisposalItems` 를 그대로 쓴다.

```ts
/** 창고보관 탭에서 고른 원단으로 바로 라운드를 만들 때 쓴다. 창고보관 상태가 아닌 건은 버린다. */
export function buildDisposalItemsFromSelection(
  items: readonly FabricLedgerItem[],
  sequenceStart: number,
  perfIndex: Map<string, FabricPerformance> | null = null,
): DisposalItem[] {
  const candidates = items
    .filter((item) => item.status === "WAREHOUSE")
    .sort((left, right) => warehouseOrderKey(left, sequenceStart) - warehouseOrderKey(right, sequenceStart))
  return decorateDisposalItems(candidates, perfIndex)
}
```

같은 파일에 라운드 제목 기본값도 옮겨 둔다. 지금 `DisposalRoundPanel.tsx` 안 지역 함수 `today`·`defaultTitle` 이 있는데 창고 화면도 같은 값을 써야 한다.

```ts
/** 오늘(yyyy-mm-dd). toISOString 은 UTC 라 한국 시간 오전 9시 전에 어제가 나온다. */
export const disposalToday = (): string => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
}
/** 라운드 제목 기본값. 예: 26.12 폐기 */
export const defaultDisposalTitle = (): string => {
  const day = disposalToday()
  return `${day.slice(2, 4)}.${day.slice(5, 7)} 폐기`
}
```

`DisposalRoundPanel.tsx` 의 지역 `today`·`defaultTitle` 두 줄을 지우고 이 둘을 import 해서 쓴다. **`defaultTitle()` 호출부를 `defaultDisposalTitle()` 로, `today()` 호출부를 `disposalToday()` 로 바꾼다.** 호출부는 `useState` 초기값과 `createRound` 끝 초기화 둘이다.

> 지금 패널의 `today()` 는 `new Date().toISOString().slice(0, 10)` 이라 **UTC 기준이다.** 오전 9시 전에 열면 어제 날짜가 요청일로 들어간다. 위 `disposalToday` 는 현지 날짜라 그 버그가 같이 고쳐진다. 의도한 것이다.

## 3. `src/routes/Warehouse.tsx`

### 3-1. 도구줄을 묶음 상자로 가른다

도구줄은 2177행 `<div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-[var(--border)] p-2">` 로 시작하는 줄이다.

- 그 `div` 의 `gap-2` 를 `gap-3` 으로 바꾼다. 묶음 사이 간격이다.
- 컴포넌트 안, `return` 위에 묶음 상자 클래스를 상수로 둔다.

```ts
// 도구줄 버튼 묶음. 묶음 안은 gap-1, 묶음 사이는 부모의 gap-3 이다.
const TOOL_GROUP = "flex shrink-0 items-center gap-1 rounded-md border border-[var(--border)] bg-[color-mix(in_srgb,var(--muted)_50%,transparent)] px-1.5 py-1"
```

- **기존 구분선 `<span aria-hidden="true" className="h-5 w-px shrink-0 bg-[var(--border)]" />` 를 전부 지운다.** 세 줄이다. 상자가 그 일을 대신한다.
- 묶음마다 `<div className={TOOL_GROUP}>` 로 감싼다. 이미 `<div className="flex shrink-0 items-center gap-2">` 로 감싼 묶음은 그 클래스를 `TOOL_GROUP` 으로 바꾸기만 하면 된다.

묶음은 아래와 같다. **조건식은 지금 그대로 쓰고 자리만 옮긴다.**

| 탭 | 묶음 | 들어가는 버튼 | 묶음 조건 |
|---|---|---|---|
| READY | 입고 | 선택 입고, 직접 추가, 선택 삭제 | `tab === "READY" && !hiddenOnly && canEditScope` |
| WAREHOUSE | 입고 확인 | 입고 확인, 입고 확인 취소 | `tab === "WAREHOUSE" && canEditScope` (지금 그대로) |
| WAREHOUSE | 출고 | 출고 요청, 출고 확정, 출고 취소 | `tab === "WAREHOUSE" && (canRequestOutbound \|\| canEditScope)` |
| READY·WAREHOUSE | 폐기·소진 | 소진, 폐기 요청, 폐기 확정, 폐기 라운드 생성 | `(tab === "READY" \|\| tab === "WAREHOUSE") && canEditScope` (지금 그대로) |
| WAREHOUSE | 되돌리기 | 입고 대기로 | `tab === "WAREHOUSE" && canEditScope && teamScope !== "team1"` |
| HISTORY | 되돌리기 | 창고 보관으로, 입고 대기로, 출고 취소 | `tab === "HISTORY" && canEditScope` |
| 모든 탭 | 보기 | 신규 N건(3-4), 미확인 N건, 숨긴 행 N건, 되살리기 | 각 버튼의 지금 조건을 버튼마다 그대로 둔다 |

**출고 묶음은 안에서 버튼마다 조건이 갈린다.** 출고 요청은 `canRequestOutbound`, 출고 확정과 출고 취소는 `canEditScope` 다. 상자는 하나로 두고 안에서 각 버튼을 지금 조건으로 감싼다. 이렇게 한다.

```tsx
{tab === "WAREHOUSE" && (canRequestOutbound || canEditScope) ? <div className={TOOL_GROUP}>
  {canRequestOutbound ? <Button …출고 요청… /> : null}
  {canEditScope ? <><Button …출고 확정… /><Button …출고 취소… /></> : null}
</div> : null}
```

**되돌리기 묶음(WAREHOUSE)의 `입고 대기로` 는 지금 폐기·소진 묶음 안에 있다. 그것을 빼서 제 상자로 옮긴다.** READY 탭에는 그 버튼이 없으므로 묶음째 `tab === "WAREHOUSE"` 조건이 붙는다.

**보기 묶음은 버튼이 하나도 안 뜰 때가 있다.** 빈 상자가 남지 않게 묶음 조건에 `tab === "WAREHOUSE" || hiddenCount > 0 || (tab === "HISTORY" && justMoved.size > 0)` 를 건다. 안에 버튼이 없으면 상자를 그리지 마라.

검색칸과 `창고 보관 734건 · 선택 0건` 글자는 상자 밖이다. 그대로 둔다.

### 3-2. 「폐기 라운드 생성」 버튼

폐기·소진 묶음의 맨 끝, `폐기 확정` 다음이다.

```tsx
{tab === "WAREHOUSE" && teamScope === "team3" && canWriteDisposalRounds ? <Button type="button" size="sm" variant="outline" disabled={!selectedRows.length} title={selectedRows.length ? "고른 원단으로 새 폐기 라운드를 만들고 라운드 창을 엽니다" : "라운드에 넣을 원단을 먼저 선택하세요."} onClick={createRoundFromSelection}><ClipboardList />폐기 라운드 생성</Button> : null}
```

`canWriteDisposalRounds` 는 컴포넌트 안에 한 줄로 둔다. 2277행 `DisposalRoundPanel` 에 넘기는 값과 같은 식이다.

```ts
const canWriteDisposalRounds = currentUserCanEditKey("disposalRounds")
```

`DisposalRoundPanel` 의 `canWrite` prop 도 이 변수를 쓰게 바꿔 식이 두 곳에 흩어지지 않게 한다.

핸들러는 `openAction` 정의 근처에 둔다.

```ts
/** 고른 창고보관 원단으로 폐기 라운드를 바로 만든다. 만든 뒤 라운드 창을 연다. */
const createRoundFromSelection = () => {
  const items = buildDisposalItemsFromSelection(selectedRows, sequenceStart, perfIndex)
  if (!items.length) { setSelectionNotice("라운드에 넣을 창고보관 원단이 없습니다."); return }
  if (!window.confirm(`고른 ${items.length}건으로 새 폐기 라운드를 만듭니다.`)) return
  const now = new Date().toISOString()
  const actor = { email: authUser?.email ?? "", name: authUser?.displayName || authUser?.email?.split("@")[0] || "" }
  const next: DisposalRound = {
    roundId: crypto.randomUUID(), title: defaultDisposalTitle(), status: "검토",
    rangeFrom: 0, rangeTo: 0, source: "selection",
    pickList: items.map((item) => item.storageNo),
    requestedAt: disposalToday(), note: "", createdAt: now,
    createdBy: actor.email, createdByName: actor.name, updatedAt: now,
    items,
    history: [disposalEvent(actor, "create", { to: `창고보관 선택 ${items.length}건` }, now)],
  }
  saveDisposalRounds([...disposalRounds, next])
  setChecked(new Set())
  setDisposalView(true)
}
```

import 를 더한다. `buildDisposalItemsFromSelection`, `defaultDisposalTitle`, `disposalToday`, `disposalEvent` 는 `@/data/disposal-round` 에서, `type DisposalRound` 는 `@/data/schema` 에서 온다(이미 schema 를 import 하고 있으면 거기에 붙인다). 아이콘 `ClipboardList` 는 이 파일이 이미 쓰고 있다.

**새로 만든 라운드가 패널에서 저절로 골라진다.** 패널의 `selectedId` 초기값이 `rounds.find((round) => round.status !== "완료")?.roundId` 이고 `ordered` 가 완료 아닌 것 중 `createdAt` 내림차순이라 방금 만든 것이 맨 위다. **패널에 선택을 넘기는 prop 을 새로 만들지 마라.**

> 다만 패널이 이미 마운트된 채 닫혀 있던 경우 `selectedId` 는 `useState` 초기값이라 바뀌지 않는다. 그때는 사람이 왼쪽 목록 맨 위를 한 번 누른다. **이것을 `useEffect` 로 고치려 들지 마라.** 보고 있던 라운드가 남의 저장 때문에 바뀌는 일이 생긴다.

### 3-3. 이력으로 막 넘어간 건을 기억한다

상태 둘을 `selectionNotice` 근처(713행 부근)에 더한다.

```ts
// 창고보관에서 이력으로 막 넘어간 건(1회성 표시). 이력 탭을 떠나면 비운다.
const [justMoved, setJustMoved] = useState<Set<string>>(new Set())
const [justMovedOnly, setJustMovedOnly] = useState(false)
```

`runAction` 안 세 자리에서 채운다. **지금 있는 `setChecked`·`setTab` 줄은 그대로 두고 그 옆에 한 줄씩 더하는 것이다.**

| 자리 | 넣을 줄 |
|---|---|
| `kind === "DISPOSE"` (1173행 부근) | 이력으로 간 key 로 `markJustMoved(...)` |
| `kind === "EXHAUST"` (1227행 부근) | 같다 |
| `onCompleteDisposal` (2277행 부근) | `markJustMoved(entries.map((entry) => entry.key))` |

`markJustMoved` 는 컴포넌트 안 한 줄짜리 함수다.

```ts
const markJustMoved = (keys: readonly string[], label: string) => {
  setJustMoved(new Set(keys))
  setJustMovedOnly(false)
  if (keys.length) setSelectionNotice(`${label} ${keys.length}건을 이력으로 옮겼습니다.`)
}
```

DISPOSE 와 EXHAUST 는 `applyFabricActions` 에 넘긴 입력에서 key 를 뽑아 쓴다. **`actionItems` 전체를 넘기지 마라.** 둘 다 `.filter(...)` 로 상태를 거르고 있어서 실제로 옮겨진 것만 세야 한다. 입력 배열을 지역 변수로 한 번 받아 `applyFabricActions` 에 넘기고 그 배열에서 key 를 뽑는다. label 은 각각 `"폐기 확정"`, `"소진"`, `"폐기 라운드 최종 확정"` 이다.

### 3-4. 이력 탭의 신규 표시와 건수

**탭을 떠나면 비운다.** `changeTab`(1433행 부근) 안에서 떠나는 탭이 `HISTORY` 면 `setJustMoved(new Set())` 과 `setJustMovedOnly(false)` 를 부른다. 다른 탭 전환은 건드리지 않는다.

**건수 버튼**은 보기 묶음 안, `미확인 N건` 앞이다.

```tsx
{tab === "HISTORY" && justMoved.size > 0 ? <Button type="button" size="sm" variant={justMovedOnly ? "default" : "outline"} aria-pressed={justMovedOnly} className={justMovedOnly ? "" : "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200 dark:hover:bg-amber-500/20"} title="방금 창고보관에서 넘어온 건만 봅니다. 이 탭을 떠나면 표시가 사라집니다." onClick={() => setJustMovedOnly((current) => !current)}>신규 {justMoved.size}건</Button> : null}
```

**거르기**는 `rows` 를 만드는 `filter` 사슬(778행 부근, `unconfirmedOnly` 를 보는 줄 옆)에 한 줄 더한다.

```ts
.filter((item) => !(justMovedOnly && tab === "HISTORY") || justMoved.has(item.key))
```

그 `useMemo` 의 의존성 배열에 `justMoved` 와 `justMovedOnly` 를 더한다.

**행 표시**는 2000행 `<TableRow>` 의 `className` 이다. 지금 이 모양이다.

```
${selected ? `${accent.rowBar} bg-[color-mix(in_srgb,var(--primary)_6%,transparent)]` : "border-l-transparent"}
```

이것을 아래로 바꾼다. 고른 행이 먼저이고, 아니면서 신규면 호박색 막대와 옅은 채움이다.

```
${selected ? `${accent.rowBar} bg-[color-mix(in_srgb,var(--primary)_6%,transparent)]`
  : tab === "HISTORY" && justMoved.has(item.key) ? "border-l-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)]"
  : "border-l-transparent"}
```

**고정 열(`fixed`) 칸은 제 배경을 `style` 로 따로 칠한다**(2036행 부근). 거기도 같은 색을 넣지 않으면 왼쪽 세 칸만 채움이 빠져 보인다. 그 `background` 식은 지금 `inRange ? … : selected ? "color-mix(in srgb, var(--primary) 6%, var(--card))" : "var(--card)"` 다. `selected` 분기 뒤에 신규 분기를 하나 끼운다.

```
: tab === "HISTORY" && justMoved.has(item.key) ? "color-mix(in srgb, var(--warning) 10%, var(--card))"
```

**이력 탭은 넘어온 순서 오름차순이라 새 건이 맨 아래에 선다.** 정렬을 바꾸지 마라. 찾는 길은 위 `신규 N건` 버튼이다.

## 4. `src/components/warehouse/DisposalRoundPanel.tsx` — 폐기 요청 버튼

### 4-1. props 하나 추가

```ts
  /** 폐기 요청 메일 부서 칸 기본값. 창고 화면의 defaultDivision 을 그대로 받는다 */
  defaultDivision: string
```

`Warehouse.tsx` 2277행 `DisposalRoundPanel` 호출에 `defaultDivision={defaultDivision}` 을 더한다.

### 4-2. 대상과 상태

```ts
const [requestOpen, setRequestOpen] = useState(false)
// 폐기 요청 메일에 담을 원단. 보관으로 판정한 건과 이미 창고를 떠난 건은 뺀다.
const requestItems = useMemo(() => (selected?.items ?? [])
  .filter(isFinalDispose)
  .map((item) => ledgerByKey.get(item.fabricKey))
  .filter((item): item is FabricLedgerItem => !!item && item.status === "WAREHOUSE"), [ledgerByKey, selected])
```

`handleKeys` 앞머리 가드에 `requestOpen` 을 더한다. 지금 `createOpen || sendOpen || completeOpen` 인 자리다.

### 4-3. 버튼과 대화상자

상단 버튼 줄에서 `리스트 다운로드` 다음, `창고 전달` 앞이다.

```tsx
{canWrite && selected.status !== "완료" ? <Button size="sm" variant="outline" disabled={!requestItems.length} className="border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20" title={requestItems.length ? "이 라운드에서 폐기로 판정한 원단의 폐기 요청 메일을 만듭니다" : "폐기로 판정한 창고보관 원단이 없습니다."} onClick={() => setRequestOpen(true)}><Mail className="size-4" />폐기 요청</Button> : null}
```

아이콘 `Mail` 을 `lucide-react` import 에 더한다.

대화상자는 `DisposalSendMailDialog` 옆에 둔다.

```tsx
<DisposalRequestMailDialog open={requestOpen} onOpenChange={setRequestOpen} items={requestItems} defaultRequester={actor.name || actor.email} defaultDivision={defaultDivision} />
```

import 둘을 더한다. `DisposalRequestMailDialog` 와 `type FabricLedgerItem`(이미 import 하고 있다).

### 4-4. 범위 표시에 선택 갈래를 더한다

`source` 가 `"selection"` 인 라운드는 `선택 N건` 으로 적는다. 지금 두 자리(왼쪽 목록 단추, 오른쪽 머리글)가 `round.source === "list" ? …직접 입력… : …범위…` 로 갈린다. 컴포넌트 안에 한 줄짜리 함수를 두고 둘이 같이 쓴다.

```ts
const roundScope = (round: DisposalRound): string =>
  round.source === "list" ? `직접 입력 ${round.items.length}건`
  : round.source === "selection" ? `선택 ${round.items.length}건`
  : `${round.rangeFrom}~${round.rangeTo}`
```

오른쪽 머리글은 범위일 때만 앞에 `범위 ` 를 붙여야 하므로 그 자리에서 `selected.source ? roundScope(selected) : \`범위 ${roundScope(selected)}\`` 식으로 쓴다. 지금 글자(`범위 1200~1400`, `직접 입력 12건`)가 그대로 나와야 한다.

---

## 검증

```
npm run build
```

- `tsc --noEmit` 통과, 미사용 변수 0
- `git status --short` 에 아래만 뜬다

```
M src/components/warehouse/DisposalRoundPanel.tsx
M src/data/disposal-round.ts
M src/data/schema.ts
M src/routes/Warehouse.tsx
?? docs/codex/R521-warehouse-toolbar-groups.md
```

화면 확인은 박향근이 한다.
