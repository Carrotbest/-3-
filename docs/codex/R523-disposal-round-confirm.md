# R523 폐기 라운드에서 고른 행만 이력으로 넘긴다

상태: 미착수

## 배경

라운드 팝업에서 이력으로 넘기는 길이 「최종 확정 · 이력 이동」 하나뿐이다. 그 버튼은 상태가 `창고 전달` 일 때만 뜨고, 판정이 최종 폐기인 행을 **전부** 옮긴 뒤 라운드를 `완료` 로 닫는다. 한 라운드를 여러 번에 나눠 처리할 수 없다.

R522가 표에 체크 칸을 붙였으니 **고른 행만 이력으로 넘기는** 버튼을 더한다. 창고보관 탭의 「폐기 확정」과 같은 일을 라운드 안에서 하는 것이다.

이력으로 옮기는 저장 경로(`applyDisposalRoundCompletion`)는 **이미 있는 것을 그대로 쓴다.** 그 함수가 창고 권한 검사(`firstWarehouseDenial`)와 장부 지문 검사를 들고 있다.

## 하지 말 것

- **`applyDisposalRoundCompletion`(`useAppStore.ts`)을 고치지 마라.** 권한과 장부 검사가 거기 있다. 새 저장 경로를 만들지도 마라.
- **「최종 확정 · 이력 이동」(`runCompletion`)을 고치지 마라.** 그 버튼은 지금 그대로 남는다. 라운드를 닫는 것은 그쪽 일이다.
- 새 버튼은 **라운드 상태를 바꾸지 않는다.** `완료` 로 닫지도, `창고 전달` 로 올리지도 않는다.
- `DisposalRoundEvent.action` 유니온에 값을 더하지 마라. 이미 있는 `"dispose"` 를 쓴다.
- `DisposalItem` 에 새 필드를 만들지 마라. `disposedAt`, `disposedBy`, `cutDoneAt`, `cutDoneBy` 가 이미 있다.
- `completionTargets` 를 고치지 마라. 「최종 확정」 전용이다.

---

## 1. `src/routes/Warehouse.tsx` — 팝업을 닫을지 고르게 한다

`onCompleteDisposal` 은 지금 일을 마치면 `setDisposalView(false)` 로 라운드 팝업을 닫는다. 「최종 확정」은 라운드가 끝나니 맞지만, 고른 행만 넘기는 경우에는 팝업에 남아 다음 묶음을 골라야 한다.

2277행 부근 `onCompleteDisposal` 의 콜백에 셋째 인자를 더한다.

```tsx
onCompleteDisposal={async (entries, reason, options) => {
  const moved = await applyDisposalRoundCompletion(entries, { reason, actor: authUser?.displayName || authUser?.email || "관리자" })
  setChecked(new Set())
  setTab("HISTORY")
  markJustMoved(entries.map((entry) => entry.key), options?.keepOpen ? "폐기 확정" : "폐기 라운드 최종 확정")
  if (!options?.keepOpen) setDisposalView(false)
  return moved
}}
```

**`setTab("HISTORY")` 와 `markJustMoved` 는 두 경우 모두 그대로 부른다.** 팝업을 닫지 않아도 뒤에서 이력 탭으로 옮겨 두어야, 팝업을 닫는 순간 넘어간 줄이 호박색으로 보인다(R521).

## 2. `src/components/warehouse/DisposalRoundPanel.tsx`

### 2-1. prop 타입

`onCompleteDisposal` 선언에 선택 인자를 더한다.

```ts
  /** 이력으로 옮긴다. 옮긴 건수를 돌려준다. keepOpen 이면 라운드 팝업을 닫지 않는다. */
  onCompleteDisposal: (entries: DisposalCompletionEntry[], reason: DisposalReason, options?: { keepOpen?: boolean }) => Promise<number>
```

> 지금 쓰는 타입 이름이 다르면 **그 이름을 그대로 두고 셋째 인자만 더한다.** 타입을 새로 만들지 마라.

### 2-2. 상태

`completing` 아래에 넷을 더한다. **`completeOpen`·`completeReason`·`completeError`·`completing` 을 같이 쓰지 마라.** 두 창의 글과 대상이 달라 한쪽을 고치면 다른 쪽이 조용히 틀어진다.

```ts
const [disposeOpen, setDisposeOpen] = useState(false)
const [disposeReason, setDisposeReason] = useState<DisposalReason>("용량 초과")
const [disposeError, setDisposeError] = useState("")
const [disposing, setDisposing] = useState(false)
```

### 2-3. 대상

`completionTargets` 아래에 둔다.

```ts
// 「폐기 확정」이 이력으로 넘길 행. 고른 행 중 아직 창고보관이고 이 라운드에서 아직 안 넘긴 것이다.
const disposeTargets = useMemo(() => (selected?.items ?? []).filter((item) =>
  checkedKeys.has(item.fabricKey)
  && !item.disposedAt
  && ledgerByKey.get(item.fabricKey)?.status === "WAREHOUSE"), [checkedKeys, ledgerByKey, selected])
```

**세 조건을 다 쓴다.** `disposedAt` 검사를 빼면 이미 넘긴 행을 다시 골라 두 번 기록한다. 창고보관 검사를 빼면 남이 먼저 처리한 행을 넘기려 든다.

**판정(`isKept`)으로 거르지 않는다.** 사람이 체크한 것이 곧 뜻이다. 보관으로 판정한 행을 체크해 넘기면 그대로 넘어간다. 이 버튼은 판정이 아니라 선택을 따른다.

### 2-4. 버튼

상단 버튼 줄에서 `폐기 요청` **다음**, `창고 전달` **앞**이다.

```tsx
{canWrite && selected.status !== "완료" ? <Button size="sm" variant="outline" disabled={!disposeTargets.length} className="border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20" title={disposeTargets.length ? `고른 ${disposeTargets.length}건을 이력으로 옮깁니다. 창고팀이 실물 폐기를 마친 뒤 누르세요.` : "이력으로 옮길 행을 먼저 고르세요. 이미 옮겼거나 창고에 없는 행은 빠집니다."} onClick={() => { setDisposeReason("용량 초과"); setDisposeError(""); setDisposeOpen(true) }}><Trash2 className="size-4" />폐기 확정{disposeTargets.length ? ` ${disposeTargets.length}` : ""}</Button> : null}
```

`Trash2` 는 이 파일이 이미 import 하고 있다.

> 라운드 상태가 `검토` 여도 뜬다. **`창고 전달` 을 조건으로 걸지 마라.** 창고보관 탭의 「폐기 확정」에도 그런 조건이 없고, 창고팀이 실물을 먼저 처리한 뒤 라운드를 여는 순서도 있다. 판단은 누르는 사람이 한다.

### 2-5. 실행

`runCompletion` 아래에 둔다. **그 함수를 고쳐 쓰지 말고 따로 만든다.**

```ts
/** 고른 행만 이력으로 넘긴다. 라운드는 열린 채로 둔다. 「최종 확정」과 달리 상태를 바꾸지 않는다. */
const runDispose = async () => {
  if (!selected || disposing || !disposeTargets.length) return
  setDisposing(true)
  setDisposeError("")
  try {
    const now = new Date().toISOString()
    const moving = new Set(disposeTargets.map((item) => item.fabricKey))
    const moved = await onCompleteDisposal(disposeTargets.map((item) => ({
      key: item.fabricKey,
      storageNo: item.storageNo,
      fromStatus: "WAREHOUSE" as const,
      note: `폐기 라운드 ${selected.title}${isCut(item) ? " (1yd 컷팅 후 폐기)" : ""}`,
    })), disposeReason, { keepOpen: true })
    const items = selected.items.map((item) => moving.has(item.fabricKey)
      ? { ...item, disposedAt: now, disposedBy: actor.email, ...(isCut(item) ? { cutDoneAt: now, cutDoneBy: actor.email } : {}) }
      : item)
    replaceRound({ ...selected, items, history: [...selected.history, disposalEvent(actor, "dispose", { target: "선택 폐기 확정", to: `이력 이동 ${moved}건` }, now)] })
    setCheckedKeys(new Set())
    setDisposeOpen(false)
  } catch (error) {
    setDisposeError(error instanceof Error ? error.message : "이력으로 옮기지 못했습니다.")
  } finally {
    setDisposing(false)
  }
}
```

**`note` 와 `disposedAt` 찍는 식을 `runCompletion` 과 똑같이 맞춘다.** 두 길로 넘어간 행이 이력에서 다르게 보이면 안 된다.

### 2-6. 확인 창

`addOpen` 창 옆에 둔다. 기존 「최종 확정」 창(`completeOpen`)을 보고 같은 모양으로 만들되 글자와 상태만 다르다.

```tsx
<Dialog open={disposeOpen} onOpenChange={(open) => { if (!disposing) setDisposeOpen(open) }}><DialogContent className="max-w-md">
  <DialogHeader><DialogTitle>고른 {disposeTargets.length}건을 폐기 확정</DialogTitle><DialogDescription>창고보관에서 이력으로 옮깁니다. 라운드는 열린 채로 남고 상태도 그대로입니다. 되돌리려면 이력 탭에서 복구합니다.</DialogDescription></DialogHeader>
  <DialogBody className="space-y-3">
    <label className="block text-xs font-semibold">폐기 사유
      <select value={disposeReason} onChange={(event) => setDisposeReason(event.target.value as DisposalReason)} className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-xs">
        {DISPOSAL_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
      </select>
    </label>
    {disposeError ? <p className="text-xs text-[var(--destructive)]">{disposeError}</p> : null}
  </DialogBody>
  <DialogFooter>
    <Button variant="outline" disabled={disposing} onClick={() => setDisposeOpen(false)}>취소</Button>
    <Button className="bg-rose-600 text-white hover:bg-rose-700" disabled={disposing || !disposeTargets.length} onClick={() => void runDispose()}>{disposing ? <Loader2 className="size-4 animate-spin" /> : null}폐기 확정</Button>
  </DialogFooter>
</DialogContent></Dialog>
```

`DISPOSAL_REASONS` 와 `Loader2` 는 이 파일이 이미 import 하고 있다. 기존 「최종 확정」 창의 사유 `select` 와 같은 모양을 쓴다. 거기 쓰인 클래스가 다르면 **그쪽 것을 그대로 베껴 쓴다.**

`handleKeys` 앞머리 가드에 `disposeOpen` 을 더한다. 지금 `createOpen || addOpen || sendOpen || requestOpen || completeOpen` 인 자리다.

### 2-7. 이미 넘긴 행 표시

넘기고 나면 그 행이 표에 그대로 남는다. 두 번 고르지 않게 표시한다.

`<tr>` 의 `className` 에 붙인다. 지금 `${active ? (kept ? "disposal-row-keep" : "disposal-row-dispose") : "opacity-50"}` 인 자리 뒤에 한 조각 더한다.

```
${item.disposedAt ? "opacity-60" : ""}
```

그리고 R&D No. 칸의 숫자 뒤에 뱃지를 붙인다. 지금 `<td style={fill} className="px-2 py-1 font-mono">{numberOf(item)}</td>` 다.

```tsx
<td style={fill} className="px-2 py-1 font-mono">{numberOf(item)}{item.disposedAt ? <Badge variant="secondary" className="ml-1.5 align-middle">이력</Badge> : null}</td>
```

`Badge` 는 이미 import 하고 있다.

---

## 검증

```
npm run build
```

- `tsc --noEmit` 통과, 미사용 변수 0
- `git status --short` 에 아래만 뜬다

```
M src/components/warehouse/DisposalRoundPanel.tsx
M src/routes/Warehouse.tsx
?? docs/codex/R523-disposal-round-confirm.md
```

화면 확인은 박향근이 한다.
