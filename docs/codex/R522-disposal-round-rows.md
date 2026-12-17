# R522 폐기 라운드 표에 체크와 행 고치기를 더한다

상태: 미착수

## 배경

R521에서 라운드 팝업에 「폐기 요청」을 붙였는데 대상을 **판정이 「최종 폐기」인 행**으로만 잡았다. 실데이터 라운드 하나가 35건 전부 `FL 미기입` 자동 제외라 최종 폐기가 0이었고 버튼이 눌리지 않았다. 사람이 행을 골라 보낼 길이 없다.

그리고 라운드를 만든 뒤에는 행을 더하거나 뺄 수 없다. 범위나 직접 입력을 한 글자 틀리면 라운드를 지우고 다시 만드는 수밖에 없다.

둘을 한 번에 한다. 고칠 파일은 `src/components/warehouse/DisposalRoundPanel.tsx` **하나뿐이다.**

## 하지 말 것

- `patchItem`, `replaceRound`, `completeRound`, `exportWorkbook` 의 동작을 바꾸지 마라.
- **`DisposalRoundEvent.action` 유니온에 값을 더하지 마라.** 행 추가와 빼기는 `"update"` 로 적는다.
- `buildDisposalItemsFromList` 와 `parseDisposalPicks`(`src/data/disposal-round.ts`)를 고치지 마라. 그대로 가져다 쓴다.
- **`<td colSpan={4}>` 의 4를 바꾸지 마라.** 제외 행이 판정·M/P·Cutting·메모 네 칸을 합치는 자리이고, 새 체크 칸은 그 왼쪽 **바깥**이다.
- `handleKeys` 의 `matches("input, textarea, select, button")` 가드를 고치지 마라. 체크박스가 `input` 이라 그 가드가 이미 받는다.
- 창고 화면(`Warehouse.tsx`)과 메일 모듈은 건드리지 않는다.

---

## 1. 체크 상태

`completing` 상태 선언 아래에 둔다.

```ts
// 표에서 사람이 고른 행. 폐기 요청 대상과 행 빼기가 쓴다.
const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set())
```

**라운드를 바꾸면 비운다.** 이미 있는 `useEffect` 와 섞지 말고 한 줄짜리 effect 를 따로 둔다.

```ts
useEffect(() => { setCheckedKeys(new Set()) }, [selectedId])
```

`visibleItems` 정의 아래에 셋을 둔다.

```ts
const visibleKeys = useMemo(() => visibleItems.map((item) => item.fabricKey), [visibleItems])
const allVisibleChecked = visibleKeys.length > 0 && visibleKeys.every((key) => checkedKeys.has(key))
const toggleAllVisible = () => setCheckedKeys((current) => {
  const next = new Set(current)
  if (allVisibleChecked) visibleKeys.forEach((key) => next.delete(key))
  else visibleKeys.forEach((key) => next.add(key))
  return next
})
```

**전체 선택은 「보이는 행」 기준이다.** 거르기나 검색이 걸려 있으면 그 안에서만 고른다. 숨은 행까지 고르면 사람이 보지 못한 행이 메일에 실린다. 다만 **고른 뒤 거르기를 바꿔도 고른 것은 남는다.** 보관·폐기 탭을 오가며 골라 담는 길이다.

## 2. 체크 칸을 표에 더한다

머리말 배열(222행)의 **맨 앞**에 빈 칸 하나를 더한다. 지금 배열은 `["R&D No.", "Rack No.", …]` 이다. 글자가 아니라 전체 선택 체크박스가 들어가므로 `map` 으로 돌리지 말고 그 칸만 따로 쓴다.

```tsx
<thead className="sticky top-0 z-10"><tr>
  <th className="w-9 px-2 py-2">
    <input type="checkbox" aria-label="보이는 행 전체 선택" title={allVisibleChecked ? "보이는 행 전체 선택 해제" : "보이는 행 전체 선택"} checked={allVisibleChecked} disabled={!visibleKeys.length} onChange={toggleAllVisible} className="size-3.5 cursor-pointer align-middle accent-[var(--primary)]" />
  </th>
  {["R&D No.", "Rack No.", "FL#", "Requester", "Developer", "Yarn Detail", "Cons.", "판정", "M/P", "Cutting", "메모"].map((head) => <th key={head} className="px-2 py-2">{head}</th>)}
</tr></thead>
```

각 `<tr>` 의 **맨 앞**에 칸을 더한다. 지금 첫 칸이 `<td style={fill} className="px-2 py-1 font-mono">{numberOf(item)}</td>` 다. 그 앞이다.

```tsx
<td style={fill} className="px-2 py-1 text-center" onClick={(event) => event.stopPropagation()}>
  <input type="checkbox" aria-label={`${numberOf(item)} 선택`} checked={checkedKeys.has(item.fabricKey)} onChange={() => setCheckedKeys((current) => { const next = new Set(current); if (next.has(item.fabricKey)) next.delete(item.fabricKey); else next.add(item.fabricKey); return next })} className="size-3.5 cursor-pointer align-middle accent-[var(--primary)]" />
</td>
```

**`stopPropagation` 을 빼지 마라.** `<tr>` 에 `onClick={() => setSelectedRow(index)}` 가 걸려 있어 체크할 때마다 키보드 선택 줄이 같이 옮겨 간다.

`min-w-[1320px]` 은 그대로 둔다. 한 칸 36px 늘어나는 것은 가로 스크롤이 받는다.

## 3. 폐기 요청 대상을 고른 행으로 바꾼다

지금 `requestItems` 는 `isFinalDispose` 만 본다. 두 갈래로 바꾼다.

```ts
// 폐기 요청 메일에 담을 원단. 고른 행이 있으면 그것이고, 없으면 판정이 최종 폐기인 행이다.
// 어느 쪽이든 이미 창고를 떠난 건은 뺀다.
const requestSource = useMemo(() => {
  const items = selected?.items ?? []
  const picked = items.filter((item) => checkedKeys.has(item.fabricKey))
  return picked.length ? picked : items.filter(isFinalDispose)
}, [checkedKeys, selected])
const requestItems = useMemo(() => requestSource
  .map((item) => ledgerByKey.get(item.fabricKey))
  .filter((item): item is FabricLedgerItem => !!item && item.status === "WAREHOUSE"), [ledgerByKey, requestSource])
```

**판정 폴백을 지우지 마라.** 아무것도 안 고르고 눌렀을 때 R521까지의 동작이 그대로 남는다.

버튼의 `title` 을 고친다. 무엇이 나가는지 그 자리에서 알아야 한다.

```tsx
title={!requestItems.length ? "보낼 창고보관 원단이 없습니다. 행을 골라 주세요."
  : checkedKeys.size ? `고른 행 중 창고보관인 ${requestItems.length}건의 폐기 요청 메일을 만듭니다`
  : `판정이 최종 폐기인 ${requestItems.length}건의 폐기 요청 메일을 만듭니다`}
```

버튼 글자에 건수를 붙인다. `폐기 요청` 을 `폐기 요청{requestItems.length ? ` ${requestItems.length}` : ""}` 로 바꾼다.

## 4. 행 추가와 행 빼기

### 4-1. 자리

상단 버튼 줄, `리스트 다운로드` **다음**이고 `폐기 요청` **앞**이다. 둘 다 `editable` 일 때만 뜬다.

> `editable` 은 `status === "검토" && canWrite` 다. **`verdictEditable` 로 바꾸지 마라.** 바로 위 주석이 적듯 라운드 구성은 검토 단계에서만 고친다. 창고 전달 뒤에 행이 늘거나 줄면 이미 보낸 메일과 장부가 어긋난다.

```tsx
{editable ? <Button size="sm" variant="outline" onClick={() => { setAddPicks(""); setAddOpen(true) }}><Plus className="size-4" />행 추가</Button> : null}
{editable ? <Button size="sm" variant="outline" disabled={!checkedKeys.size} title={checkedKeys.size ? `고른 ${checkedKeys.size}건을 이 라운드에서 뺍니다. 원단 자체는 창고에 그대로 남습니다.` : "뺄 행을 먼저 고르세요."} onClick={removeCheckedRows}><Scissors className="size-4" />선택 행 빼기</Button> : null}
```

`Plus` 와 `Scissors` 는 이 파일이 이미 import 하고 있다. **`Trash2` 를 쓰지 마라.** 바로 옆 `라운드 삭제` 가 그 아이콘이라 헷갈린다.

### 4-2. 행 빼기

```ts
/** 고른 행을 라운드에서 뺀다. 원단은 창고에 그대로 있고 라운드 목록에서만 사라진다. */
const removeCheckedRows = () => {
  if (!selected || !editable || !checkedKeys.size) return
  const dropping = selected.items.filter((item) => checkedKeys.has(item.fabricKey))
  if (!dropping.length) return
  if (!window.confirm(`고른 ${dropping.length}건을 이 라운드에서 뺍니다. 원단은 창고에 그대로 남습니다.`)) return
  const items = selected.items.filter((item) => !checkedKeys.has(item.fabricKey))
  replaceRound({ ...selected, items, history: [...selected.history, disposalEvent(actor, "update", { target: "행 빼기", from: `${selected.items.length}건`, to: `${items.length}건` })] })
  setCheckedKeys(new Set())
  setSelectedRow(0)
}
```

**`setSelectedRow(0)` 을 빼지 마라.** 키보드 선택 줄이 사라진 행을 가리키면 `handleKeys` 가 `undefined` 를 집는다.

### 4-3. 행 추가

상태 둘을 더한다.

```ts
const [addOpen, setAddOpen] = useState(false)
const [addPicks, setAddPicks] = useState("")
```

미리보기는 새 라운드 창의 직접 입력과 같은 길을 쓴다.

```ts
const addTokens = useMemo(() => parseDisposalPicks(addPicks), [addPicks])
const addResult = useMemo(() => addTokens.length ? buildDisposalItemsFromList(ledger, addTokens, sequenceStart, perfIndex) : null, [addTokens, ledger, perfIndex, sequenceStart])
// 이미 라운드에 있는 건은 더하지 않는다. 같은 원단이 두 줄이 되면 판정이 갈린다.
const addNew = useMemo(() => {
  const have = new Set(selected?.items.map((item) => item.fabricKey) ?? [])
  return (addResult?.items ?? []).filter((item) => !have.has(item.fabricKey))
}, [addResult, selected])
const addDuplicates = (addResult?.items.length ?? 0) - addNew.length
```

더하기는 이렇게 한다.

```ts
const addRows = () => {
  if (!selected || !editable || !addNew.length) return
  const items = [...selected.items, ...addNew].sort((left, right) => numberOf(left) - numberOf(right))
  replaceRound({
    ...selected, items,
    pickList: [...(selected.pickList ?? []), ...addTokens],
    history: [...selected.history, disposalEvent(actor, "update", { target: "행 추가", from: `${selected.items.length}건`, to: `${items.length}건` })],
  })
  setAddOpen(false); setAddPicks(""); setCheckedKeys(new Set())
}
```

**R&D No. 오름차순으로 다시 정렬한다.** 라운드 표가 번호 순서로 보이는 것이 지금 모습이고, 뒤에 그냥 붙이면 더한 행만 맨 아래에 따로 선다. `numberOf` 는 이 파일 안 지역 함수다.

**`pickList` 에 토큰을 이어 붙이는 줄을 빼지 마라.** 그 값이 라운드를 무엇으로 만들었는지 적은 기록이다.

### 4-4. 추가 창

`DisposalSendMailDialog` 옆에 둔다. 새 라운드 창(`createOpen`)의 직접 입력 칸을 본떠 만든다.

```tsx
<Dialog open={addOpen} onOpenChange={setAddOpen}><DialogContent className="max-w-lg">
  <DialogHeader><DialogTitle>라운드에 행 추가</DialogTitle><DialogDescription>창고보관 원단의 R&D No. 나 FL No. 를 넣습니다. 줄바꿈, 쉼표, 빈칸으로 나눕니다.</DialogDescription></DialogHeader>
  <DialogBody className="space-y-3">
    <textarea value={addPicks} onChange={(event) => setAddPicks(event.target.value)} rows={6} placeholder={"1050\n1053\nFL26120001"} className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 font-mono text-xs" />
    <p className="text-xs text-[var(--muted-foreground)]">넣을 값 {addTokens.length}개, 더할 행 {addNew.length}건{addDuplicates > 0 ? `, 이미 들어 있어 건너뛴 행 ${addDuplicates}건` : ""}</p>
    {addResult?.unmatched.length ? <p className="text-xs text-[var(--warning)]">창고보관에서 못 찾은 값 {addResult.unmatched.length}개: {addResult.unmatched.slice(0, 20).join(", ")}{addResult.unmatched.length > 20 ? " …" : ""}</p> : null}
  </DialogBody>
  <DialogFooter><Button variant="outline" onClick={() => setAddOpen(false)}>취소</Button><Button disabled={!addNew.length} onClick={addRows}>추가</Button></DialogFooter>
</DialogContent></Dialog>
```

`handleKeys` 앞머리 가드에 `addOpen` 을 더한다. 지금 `createOpen || sendOpen || requestOpen || completeOpen` 인 자리다.

> 새로 더한 행도 `buildDisposalItemsFromList` 가 FL 미기입과 FL 중복을 자동 제외로 매긴다. **FL 중복은 더하는 묶음 안에서만 본다.** 라운드에 이미 있는 행과 FL 이 겹쳐도 못 잡는다. 사람이 표에서 보고 「포함」이나 「선택 행 빼기」로 고친다. 이 판정을 라운드 전체로 넓히려 들지 마라. `buildDisposalItemsFromList` 를 고쳐야 하고 그 함수는 새 라운드 만들기와 공용이다.

---

## 검증

```
npm run build
```

- `tsc --noEmit` 통과, 미사용 변수 0
- `git status --short` 에 아래만 뜬다

```
M src/components/warehouse/DisposalRoundPanel.tsx
?? docs/codex/R522-disposal-round-rows.md
```

화면 확인은 박향근이 한다.
