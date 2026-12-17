# R520 창고 원단 폐기 흐름을 메일 기반으로 바꾼다

상태: 미착수

## 배경

창고 원단 폐기가 지금은 두 갈래다. 창고보관 탭의 `폐기` 버튼은 누르는 즉시 이력으로 보낸다. 폐기 라운드 팝업은 범위로만 리스트를 만들고, 상단에 RDDA 관련 버튼이 여섯 개 붙어 있다. 창고팀에 실물 폐기를 알리는 길이 어디에도 없다.

출고는 이미 `출고 요청`(메일) → 창고팀 작업 → `출고 확정`(기록) 두 단계다. 폐기도 같은 모양으로 맞춘다.

## 하지 말 것

- `OutboundRequestMailDialog.tsx`와 `outbound-request-mail.ts`를 고치지 마라. 새 파일이 그 모양을 본뜨는 것이지 공용화하는 것이 아니다.
- 수신자 주소를 코드나 문서에 적지 마라. `MailRecipientsField`가 Firestore에서 읽는다.
- `buildDisposalWorkbook`의 `kind: "rdda"` 갈래를 지우지 마라. 호출부만 없어지고 함수는 그대로 둔다.
- `applyPerformance`, `applyKeepList`, `applyListMarks`, `applyRddaUsage`는 `disposal-round.ts`에 그대로 둔다. 쓰는 화면만 없어진다.
- `rddaUsageFile`, `keepListFile` 필드를 `schema.ts`에서 지우지 마라. 기존 라운드 문서에 남아 있다.

---

## 1. 새 파일 `src/data/disposal-request-mail.ts`

창고보관 탭에서 보내는 폐기 요청 메일. `src/data/outbound-request-mail.ts`를 그대로 본뜬다.

```ts
import { storageNoLabel, type FabricLedgerItem } from "@/data/fabric-ledger"
import { mailBodyHtml, mailTableHtml, shortDate, storageNoSummary } from "@/data/mail-draft"
import { stockYds } from "@/data/outbound-request-mail"

export interface DisposalRequestLine { item: FabricLedgerItem; note: string }
export interface DisposalRequestMeta {
  division: string
  requester: string
  /** yyyy-mm-dd. 창을 열 때 오늘 날짜가 채워진다 */
  wantedDate: string
  /** DISPOSAL_REASONS 중 하나 */
  reason: string
}

export const DISPOSAL_REQUEST_COLUMNS = ["R&D No.", "Rack No.", "FL#", "원단", "재고(yds)", "비고"] as const
```

- `disposalRequestRows(lines)` → `[storageNoLabel(item), item.rackNo ?? "", item.flNo, item.construction, stock === null ? "" : String(stock), note.trim()]`
- `disposalRequestSubject(lines, today = new Date())` → `[원단 폐기 요청] R&D No. ${storageNoSummary(...)} (${월}/${일})`
- `disposalRequestLines(meta, lines)` 본문 글 줄:

```
정산관리팀 담당자님,
(빈 줄)
안녕하세요.
아래 원단 N건 폐기 요청 드립니다.
(빈 줄)
{table}
(빈 줄)
부서: ...            // meta.division 이 있을 때만
요청자: ...          // meta.requester 가 있을 때만
희망 폐기일: ...      // shortDate(meta.wantedDate), 값이 있을 때만
폐기 사유: ...        // meta.reason 이 있을 때만
(빈 줄)
폐기 완료되면 회신 부탁드립니다. 회신 확인 후 대시보드에서 폐기 확정으로 이력에 남기겠습니다.
(빈 줄)
감사합니다.
```

- `disposalRequestHtml(meta, lines)` → `mailBodyHtml(disposalRequestLines(...), mailTableHtml(DISPOSAL_REQUEST_COLUMNS, disposalRequestRows(lines)))`

## 2. 새 파일 `src/components/warehouse/DisposalRequestMailDialog.tsx`

`src/components/warehouse/OutboundRequestMailDialog.tsx`를 본뜬다. 다른 점만 적는다.

- props: `{ open, onOpenChange, items: readonly FabricLedgerItem[], defaultRequester: string, defaultDivision: string }`
- 수량 입력과 수량 검증(`qtyError`, `overStock`, `invalid`)이 없다. 행마다 `비고` 입력 하나만 둔다.
- Teams 알림 버튼과 `sendTeamsNotice`, `buildOutboundCard`, `notifyTeams` 를 넣지 마라.
- 머리 입력칸 네 개: `부서`, `요청자`, `희망 폐기일`(type=date), `폐기 사유`(select, `DISPOSAL_REASONS` 를 `@/data/disposal-round` 에서 가져온다. 기본값 `"용량 초과"`).
- 제목 `폐기 요청 메일`, 설명 `선택한 원단 N건의 폐기 요청 메일을 만듭니다. 받는 사람과 제목이 채워진 Outlook 새 메일 창이 뜨고, 본문은 클립보드에 담아 둡니다.`
- 표 머리는 `DISPOSAL_REQUEST_COLUMNS`. 비고 칸만 `Input`, 나머지는 읽기 전용 셀.
- `makeMail` 의 `composeMail` 인자: `fileName: \`원단폐기요청_${fileDateStamp()}.eml\``, `subject: disposalRequestSubject(requestLines)`, `lines: disposalRequestLines(meta, requestLines)`, `columns: DISPOSAL_REQUEST_COLUMNS`, `rows: disposalRequestRows(requestLines)`.
- 바닥 안내문: `메일은 자동으로 보내지 않습니다. 창고팀이 실물 폐기를 마치고 회신하면 창고보관 탭에서 폐기 확정을 눌러 이력으로 옮깁니다.`
- 바닥 버튼: `닫기`, `표 복사`, `메일로 작성` 세 개.

## 3. `src/routes/Warehouse.tsx`

### 3-1. 폐기 요청 버튼 추가

- import 추가: `import { DisposalRequestMailDialog } from "@/components/warehouse/DisposalRequestMailDialog"`
- 545행 `const [outboundMailOpen, setOutboundMailOpen] = useState(false)` 바로 아래에 `const [disposalMailOpen, setDisposalMailOpen] = useState(false)` 를 둔다.
- 2203행, 지금 이 줄:

```tsx
<Button type="button" size="sm" variant="outline" disabled={!selectedRows.length} onClick={() => guardedAction("lifecycle", selectedRows, () => openAction("DISPOSE", selectedRows))}><Trash2 />폐기</Button>
```

를 아래 두 줄로 바꾼다. 앞줄이 요청, 뒷줄이 기존 동작이다.

```tsx
{tab === "WAREHOUSE" ? <Button type="button" size="sm" variant="outline" className="border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20" disabled={!selectedRows.length} title={selectedRows.length ? "선택한 원단의 폐기를 창고팀에 메일로 요청합니다" : "요청할 원단을 먼저 선택하세요."} onClick={() => setDisposalMailOpen(true)}><Mail />폐기 요청</Button> : null}
<Button type="button" size="sm" variant="outline" disabled={!selectedRows.length} title={tab === "WAREHOUSE" ? "창고팀이 실물 폐기를 마친 뒤 누르세요. 이력으로 옮깁니다." : undefined} onClick={() => guardedAction("lifecycle", selectedRows, () => openAction("DISPOSE", selectedRows))}><Trash2 />{tab === "WAREHOUSE" ? "폐기 확정" : "폐기"}</Button>
```

- 2255행 `<OutboundRequestMailDialog ... />` 바로 아래에 한 줄 더 둔다:

```tsx
<DisposalRequestMailDialog open={disposalMailOpen} onOpenChange={setDisposalMailOpen} items={selectedRows} defaultRequester={defaultRequester} defaultDivision={defaultDivision} />
```

### 3-2. 대화상자 제목

1419행 `: actionDialog?.kind === "DISPOSE" ? "선택 폐기"` 를 `: actionDialog?.kind === "DISPOSE" ? "폐기 확정"` 으로 바꾼다.

**`openAction("DISPOSE", ...)` 의 동작, 사유 선택, `applyFabricActions` 호출(1172~1173행)은 건드리지 마라.** 버튼 이름과 메일 한 겹만 더 붙는 것이다.

## 4. `src/data/schema.ts` — `DisposalRound` 에 두 필드 추가

730행 `interface DisposalRound` 안, `rangeTo: number` 아래에 넣는다. 둘 다 선택 필드라 기존 문서는 그대로 읽힌다.

```ts
  /** 범위로 만들었는지 직접 입력 목록으로 만들었는지. 없으면 범위(R520 이전 라운드) */
  source?: "range" | "list"
  /** 직접 입력으로 만들 때 사람이 넣은 R&D No./FL# 원문 토큰 */
  pickList?: string[]
```

## 5. `src/data/disposal-round.ts` — 직접 입력 목록으로 라운드 만들기

### 5-1. 후보 꾸미기를 떼어낸다

`buildDisposalItems` 안에서 `candidates.map(...)` 로 `DisposalItem` 을 만드는 부분을 그대로 떼어 모듈 안 함수로 만든다. 로직을 바꾸지 마라.

```ts
function decorateDisposalItems(
  candidates: readonly FabricLedgerItem[],
  perfIndex: Map<string, FabricPerformance> | null,
): DisposalItem[] {
  const seen = new Set<string>()
  return candidates.map((item) => { /* 지금 buildDisposalItems 의 map 본문 그대로 */ })
}
```

`buildDisposalItems` 는 후보를 고르고 정렬한 뒤 `return decorateDisposalItems(candidates, perfIndex)` 만 한다. 시그니처는 그대로다.

### 5-2. 토큰 파서

```ts
/** 붙여넣은 글에서 R&D No./FL# 토큰을 끊어낸다. 공백, 쉼표, 줄바꿈, 탭으로 가른다. */
export function parseDisposalPicks(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((token) => token.trim()).filter(Boolean))]
}
```

### 5-3. 목록으로 후보 만들기

```ts
export interface DisposalPickResult {
  items: DisposalItem[]
  /** 창고보관에서 못 찾은 토큰 */
  unmatched: string[]
}

export function buildDisposalItemsFromList(
  ledger: readonly FabricLedgerItem[],
  tokens: readonly string[],
  sequenceStart: number,
  perfIndex: Map<string, FabricPerformance> | null = null,
): DisposalPickResult
```

- 대상은 `item.status === "WAREHOUSE"` 인 것만이다.
- 토큰이 숫자뿐이면(`/^\d{1,5}$/`) `storageNumberOf(item) === Number(token)` 로 찾는다. 네 자리 R&D No. 가 주 용도지만 자릿수를 네 자리로 못박지 마라. 1팀 대역과 과거 번호가 자릿수가 다르다.
- 아니면 `item.flNo.replace(/\s/g, "").toUpperCase() === token.replace(/\s/g, "").toUpperCase()` 로 찾는다.
- 한 토큰이 여러 건에 맞으면 전부 담는다(번호 재사용 때문에 생긴다).
- 아무 것도 못 찾은 토큰은 `unmatched` 에 원문 그대로 담는다.
- 찾은 건은 `item.key` 로 중복을 없앤 뒤 `warehouseOrderKey(item, sequenceStart)` 오름차순으로 정렬하고 `decorateDisposalItems` 에 넘긴다.

## 6. 새 파일 `src/data/disposal-send-mail.ts` — 창고 전달 메일

```ts
import { formatDisposalVerdictForWarehouse, isActiveItem, isCut, isKept, disposalSummary } from "@/data/disposal-round"
import { mailBodyHtml, mailTableHtml, shortDate, storageNoSummary } from "@/data/mail-draft"
import type { DisposalRound } from "@/data/schema"

export const DISPOSAL_SEND_COLUMNS = ["R&D No.", "Rack No.", "FL#", "원단", "처리"] as const
export interface DisposalSendMeta { requester: string; wantedDate: string }
```

- 표에 담는 줄: `round.items.filter(isActiveItem)`. 제외된 건은 넣지 마라.
- `처리` 값: `isKept(item)` 이면 `보관`, `isCut(item)` 이면 `1yd 컷팅 후 폐기`, 아니면 `폐기`.
- 행 값: `[String(앞 숫자), item.rackNo ?? "", item.flNo, item.construction ?? "", 처리]`. 앞 숫자는 `disposal-round.ts` 가 이미 쓰는 `item.storageNo.trim().match(/^\d{1,4}(?!\d)/)?.[0]` 와 같은 규칙으로 뽑는다. 해당 헬퍼가 모듈 바깥에 없으면 이 파일에 같은 모양으로 하나 둔다.
- `disposalSendSubject(round, today = new Date())` → `[원단 폐기 리스트 전달] ${round.title} (${월}/${일})`
- `disposalSendLines(meta, round)` 본문:

```
정산관리팀 담당자님,
(빈 줄)
안녕하세요.
폐기 라운드 「<round.title>」 최종 리스트 전달 드립니다.
폐기 N건, 컷팅 후 폐기 N건, 보관 N건입니다.     // disposalSummary 값
(빈 줄)
{table}
(빈 줄)
요청자: ...        // meta.requester 가 있을 때만
희망 폐기일: ...    // shortDate(meta.wantedDate), 값이 있을 때만
(빈 줄)
보관으로 적힌 건은 그대로 두시고, 폐기와 컷팅 건만 처리 부탁드립니다.
처리 완료되면 회신 부탁드립니다.
(빈 줄)
감사합니다.
```

`formatDisposalVerdictForWarehouse` 를 굳이 새로 만들 필요는 없다. `isKept`/`isCut` 만 가져다 이 파일 안에서 문자열을 정해라.

## 7. 새 파일 `src/components/warehouse/DisposalSendMailDialog.tsx`

`DisposalRequestMailDialog` 와 같은 뼈대다.

- props: `{ open, onOpenChange, round: DisposalRound | null, defaultRequester: string, onSent: () => void }`
- `MailRecipientsField` 를 쓴다.
- 머리 입력칸 둘: `요청자`, `희망 폐기일`(type=date, 기본 오늘).
- 표는 `DISPOSAL_SEND_COLUMNS` / 본문 전량 읽기 전용. 줄이 많으므로 `max-h-[50vh] overflow-auto` 를 준다.
- `메일로 작성` 을 누르면 `composeMail` 을 부르고, 성공하면(둘 중 어느 갈래든) `onSent()` 를 부른다. `fileName: \`원단폐기리스트_${fileDateStamp()}.eml\``.
- 바닥 버튼: `닫기`, `표 복사`, `메일로 작성`.

## 8. `src/components/warehouse/DisposalRoundPanel.tsx`

### 8-1. 상단 버튼을 넷으로 줄인다

지금 상단(`<div className="mt-3 flex flex-wrap gap-2">` 안, `summary` 배지 줄 다음)에 버튼이 여덟 개다. **아래 넷만 남기고 나머지를 지운다.**

| 버튼 | 처리 |
|---|---|
| RDDA 목록 내려받기 | 삭제 |
| RDDA 활용 파일 올리기 | 삭제 (`<input ref={usageInput}>` 도 함께) |
| RDDA 성과 반영 | 삭제 |
| 보관 목록 파일 올리기 | 삭제 (`<input ref={keepInput}>` 도 함께) |
| 목록 붙여넣기로 표시 | 삭제 (아래 `markOpen` Dialog 도 함께) |
| 최종 리스트 내려받기 | **남긴다. 이름만 `리스트 다운로드` 로 바꾼다.** |
| 창고 전달 | **남긴다. 동작을 8-3 으로 바꾼다.** |
| 검토로 되돌리기 | 삭제 |
| 최종 확정 · 이력 이동 | **남긴다. 지금 그대로.** |
| 라운드 삭제 | **남긴다.** 조건을 `isOwner && selected.status === "검토"` 에서 `isOwner && selected.status !== "완료"` 로 넓힌다. 창고 전달까지 간 라운드도 지울 수 있어야 한다는 요구다. |

버튼이 사라지면서 쓸 데가 없어지는 것들을 같이 지운다. 지우고 나서 `npm run build` 가 미사용 변수로 깨지지 않아야 한다.

- 상태: `markOpen`, `markTarget`, `markText`, `markResult`, `fileError`, `showUnmatched`, `perfResult`
- ref: `usageInput`, `keepInput`
- 함수: `applyRddaPerformance`, `uploadFile`
- 상수: `markTargets`
- 상단 안내 줄 중 `fileError`, `selected.rddaUsageFile`, `perfResult`, `selected.keepListFile` 를 보이는 네 개의 `<p>`/`<div>`
- `markOpen` 대화상자 전체
- `handleKeys` 의 `markOpen` 참조
- import: `XLSX`, `Upload`, `Undo2`, `applyKeepList`, `applyListMarks`, `applyPerformance`, `applyRddaUsage`, `parseRddaFlList`, `parseRddaUsage`, `type DisposalMarkTarget`, `type ChangeEvent`

**`Sparkles`, `Scissors`, `Trash2`, `PackageOpen`, `Send`, `Download`, `Loader2`, `Plus` 아이콘은 남는다.** `Sparkles` 는 표의 보관 버튼이, `Trash2` 는 폐기 버튼과 라운드 삭제가 쓴다. `PerfBadge`, `usePerformanceIndex`, `lookupPerformance` 도 표와 새 라운드 미리보기가 계속 쓴다.

`editable` 변수는 새 라운드 만들기와 `patchItem` 의 포함/제외 버튼이 계속 쓴다. 지우지 마라.

### 8-2. 새 라운드 대화상자 — 직접 입력 갈래

`draft` 상태에 두 칸을 더한다.

```ts
const [draft, setDraft] = useState({ title: defaultTitle(), requestedAt: today(), from: "", to: "", note: "", mode: "range" as "range" | "list", picks: "" })
```

`setDraft({ title: defaultTitle(), ... })` 로 초기화하는 자리(`createRound` 끝)도 같이 고친다.

대화상자 안에, 제목·날짜 칸 다음에 갈래 고르는 버튼 두 개를 둔다.

```tsx
<div className="flex gap-2">
  <Button size="sm" variant={draft.mode === "range" ? "default" : "outline"} onClick={() => setDraft({ ...draft, mode: "range" })}>범위로 고르기</Button>
  <Button size="sm" variant={draft.mode === "list" ? "default" : "outline"} onClick={() => setDraft({ ...draft, mode: "list" })}>직접 입력</Button>
</div>
```

- `mode === "range"` 면 지금의 범위 시작/끝 `Input` 두 개를 보인다.
- `mode === "list"` 면 그 자리에 `textarea` 하나를 보인다. `placeholder="R&D No.(예: 4312) 또는 FL No.(예: FL25-0412)를 줄바꿈이나 쉼표로 구분해 넣으세요."`, `min-h-32`.

미리보기 `useMemo` 를 두 갈래로 나눈다.

```ts
const pickTokens = useMemo(() => draft.mode === "list" ? parseDisposalPicks(draft.picks) : [], [draft.mode, draft.picks])
const listResult = useMemo(
  () => draft.mode === "list" && pickTokens.length ? buildDisposalItemsFromList(ledger, pickTokens, sequenceStart, perfIndex) : null,
  [draft.mode, ledger, perfIndex, pickTokens, sequenceStart],
)
const preview = useMemo(() => {
  if (draft.mode === "list") return listResult?.items ?? []
  const from = Number(draft.from); const to = Number(draft.to)
  return from && to ? buildDisposalItems(ledger, from, to, sequenceStart, perfIndex) : []
}, [draft.from, draft.mode, draft.to, ledger, listResult, perfIndex, sequenceStart])
```

미리보기 안내문(`후보 N건, 자동 제외 ...`) 은 그대로 두고, `mode === "list"` 이고 `listResult.unmatched.length` 가 0 보다 크면 아래 줄을 하나 더 보인다.

```tsx
<p className="text-xs text-[var(--warning)]">창고보관에서 못 찾은 값 {listResult.unmatched.length}개: {listResult.unmatched.slice(0, 20).join(", ")}{listResult.unmatched.length > 20 ? " …" : ""}</p>
```

`만들기` 버튼의 `disabled` 는 그대로 `!preview.length || !draft.title.trim() || !draft.requestedAt` 이면 된다. 직접 입력에서도 후보가 0건이면 못 만든다.

`createRound` 에서 라운드를 만들 때:

```ts
const list = draft.mode === "list"
const next: DisposalRound = {
  roundId: crypto.randomUUID(), title: draft.title.trim(), status: "검토",
  rangeFrom: list ? 0 : Number(draft.from),
  rangeTo: list ? 0 : Number(draft.to),
  ...(list ? { source: "list" as const, pickList: pickTokens } : { source: "range" as const }),
  requestedAt: draft.requestedAt, note: draft.note.trim(), createdAt: now, createdBy: actor.email,
  createdByName: actor.name, updatedAt: now, items: preview,
  history: [disposalEvent(actor, "create", { to: list ? `직접 입력 ${pickTokens.length}개, 후보 ${preview.length}건` : `범위 ${draft.from}~${draft.to}, 후보 ${preview.length}건` }, now)],
}
```

범위를 0~0 으로 적는 자리가 두 군데에 보인다. 둘 다 고친다.

- 왼쪽 목록 단추: `{round.rangeFrom}~{round.rangeTo}` → `{round.source === "list" ? `직접 입력 ${round.items.length}건` : `${round.rangeFrom}~${round.rangeTo}`}`
- 오른쪽 머리글: `범위 {selected.rangeFrom}~{selected.rangeTo}` → 같은 조건으로 `직접 입력 {selected.items.length}건` 을 보인다.

### 8-3. 창고 전달을 메일 대화상자로 바꾼다

지금은 `window.confirm` 을 띄우고 바로 상태를 `창고 전달` 로 바꾼다. 이걸 `DisposalSendMailDialog` 를 여는 것으로 바꾼다.

- 상태 `const [sendOpen, setSendOpen] = useState(false)` 를 더한다.
- 버튼 조건을 `canWrite && selected.status === "검토"` 에서 `canWrite && selected.status !== "완료"` 로 넓힌다. 한 번 전달한 뒤에도 다시 보낼 수 있어야 한다.
- `onClick={() => setSendOpen(true)}`
- 대화상자를 `markOpen` 대화상자가 있던 자리에 둔다.

```tsx
<DisposalSendMailDialog
  open={sendOpen}
  onOpenChange={setSendOpen}
  round={selected ?? null}
  defaultRequester={actor.name || actor.email}
  onSent={() => {
    if (!selected || selected.status !== "검토") return
    const summaryNow = disposalSummary(selected)
    replaceRound({ ...selected, status: "창고 전달", sentAt: new Date().toISOString(), sentBy: actor.email, history: [...selected.history, disposalEvent(actor, "send", { to: `폐기 ${summaryNow.finalDispose} / 보관 ${summaryNow.keeping}` })] })
  }}
/>
```

이미 `창고 전달` 이나 그 뒤 단계면 상태를 다시 바꾸지 않는다. 이력에도 한 번만 남는다.

`verdictEditable` 은 `검토` 와 `창고 전달` 두 상태에서 참이므로 그대로 둔다. 전달 뒤 판정 수정은 지금처럼 열려 있다.

---

## 검증

```
npm run build
```

`tsc --noEmit` 이 포함되어 있다. 아래가 모두 통과해야 한다.

- 미사용 import/변수 오류 0
- `DisposalRoundPanel.tsx` 에서 `XLSX`, `parseRddaUsage`, `parseRddaFlList` 참조가 남아 있지 않다
- `git status --short` 에 아래 여덟 파일만 뜬다

```
M src/components/warehouse/DisposalRoundPanel.tsx
M src/data/disposal-round.ts
M src/data/schema.ts
M src/routes/Warehouse.tsx
?? src/components/warehouse/DisposalRequestMailDialog.tsx
?? src/components/warehouse/DisposalSendMailDialog.tsx
?? src/data/disposal-request-mail.ts
?? src/data/disposal-send-mail.ts
?? docs/codex/R520-warehouse-disposal-mail.md
```

화면 확인은 박향근이 한다.
