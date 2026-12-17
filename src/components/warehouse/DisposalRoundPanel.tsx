import { useEffect, useMemo, useState, type KeyboardEvent } from "react"
import { Download, Loader2, Mail, PackageOpen, Plus, Scissors, Send, Sparkles, Trash2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { PerfBadge, usePerformanceIndex } from "@/components/fabric/PerfBadge"
import { DisposalSendMailDialog } from "@/components/warehouse/DisposalSendMailDialog"
import { DisposalRequestMailDialog } from "@/components/warehouse/DisposalRequestMailDialog"
import { lookupPerformance } from "@/data/fabric-performance"
import { buildDisposalItems, buildDisposalItemsFromList, buildDisposalWorkbook, defaultDisposalTitle, DISPOSAL_REASONS, disposalEvent, disposalSummary, disposalToday, disposalWorkbookFileName, formatMeetingPickup, isActiveItem, isCut, isFinalDispose, isKept, itemVerdict, parseDisposalPicks, parseMeetingPickup, type DisposalActor, type DisposalCompletionEntry, type DisposalReason } from "@/data/disposal-round"
import { type FabricLedgerItem } from "@/data/fabric-ledger"
import type { DisposalItem, DisposalRound } from "@/data/schema"
import { downloadBlob } from "@/data/dd-export"

interface Props {
  ledger: readonly FabricLedgerItem[]
  sequenceStart: number
  rounds: DisposalRound[]
  actor: DisposalActor
  canWrite: boolean
  /** 폐기 요청 메일 부서 칸 기본값. 창고 화면의 defaultDivision 을 그대로 받는다 */
  defaultDivision: string
  isOwner: boolean
  onSave: (rounds: DisposalRound[]) => void
  /** 이력으로 옮긴다. 옮긴 건수를 돌려준다. keepOpen 이면 라운드 팝업을 닫지 않는다. */
  onCompleteDisposal: (entries: ReadonlyArray<DisposalCompletionEntry>, reason: string, options?: { keepOpen?: boolean }) => Promise<number>
}

type Filter = "전체" | "보관" | "폐기" | "컷팅" | "제외"
const filters: Filter[] = ["전체", "보관", "폐기", "컷팅", "제외"]
const numberOf = (item: DisposalItem) => Number(item.storageNo.trim().match(/^\d{1,4}(?!\d)/)?.[0] ?? 0)

export function DisposalRoundPanel({ ledger, sequenceStart, rounds, actor, canWrite, defaultDivision, isOwner, onSave, onCompleteDisposal }: Props) {
  const roundScope = (round: DisposalRound): string =>
    round.source === "list" ? `직접 입력 ${round.items.length}건`
    : round.source === "selection" ? `선택 ${round.items.length}건`
    : `${round.rangeFrom}~${round.rangeTo}`
  const ordered = useMemo(() => [...rounds].sort((a, b) => Number(a.status === "완료") - Number(b.status === "완료") || b.createdAt.localeCompare(a.createdAt)), [rounds])
  const [selectedId, setSelectedId] = useState(rounds.find((round) => round.status !== "완료")?.roundId ?? rounds[0]?.roundId ?? "")
  const selected = rounds.find((round) => round.roundId === selectedId)
  // 검토는 1팀 판정 단계, 창고 전달은 창고팀 실물 작업 단계다.
  // 라운드 자체(제목·범위·파일·제외)는 검토에서만 고치고, 판정·컷팅·메모는 창고 전달에서도 고친다.
  // 실물이 없거나 재고가 달라 창고팀이 판정을 되돌리는 일이 있어서다. 완료는 전부 읽기 전용이다.
  const editable = !!selected && selected.status === "검토" && canWrite
  const verdictEditable = !!selected && (selected.status === "검토" || selected.status === "창고 전달") && canWrite
  const [createOpen, setCreateOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [addPicks, setAddPicks] = useState("")
  const [sendOpen, setSendOpen] = useState(false)
  const [requestOpen, setRequestOpen] = useState(false)
  const [draft, setDraft] = useState({ title: defaultDisposalTitle(), requestedAt: disposalToday(), from: "", to: "", note: "", mode: "range" as "range" | "list", picks: "" })
  const [filter, setFilter] = useState<Filter>("전체")
  const [search, setSearch] = useState("")
  const [selectedRow, setSelectedRow] = useState(0)
  const [localNumbers, setLocalNumbers] = useState<Record<string, string>>({})
  const [invalidNumbers, setInvalidNumbers] = useState<Set<string>>(new Set())
  const [completeOpen, setCompleteOpen] = useState(false)
  const [completeReason, setCompleteReason] = useState<DisposalReason>("용량 초과")
  const [completeError, setCompleteError] = useState("")
  const [completing, setCompleting] = useState(false)
  const [disposeOpen, setDisposeOpen] = useState(false)
  const [disposeReason, setDisposeReason] = useState<DisposalReason>("용량 초과")
  const [disposeError, setDisposeError] = useState("")
  const [disposing, setDisposing] = useState(false)
  // 표에서 사람이 고른 행. 폐기 요청 대상과 행 빼기가 쓴다.
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set())
  const ledgerByKey = useMemo(() => new Map(ledger.map((item) => [item.key, item])), [ledger])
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
  const perfIndex = usePerformanceIndex()

  useEffect(() => { setCheckedKeys(new Set()) }, [selectedId])
  useEffect(() => {
    if (!selectedId && rounds[0]) setSelectedId(rounds[0].roundId)
  }, [rounds, selectedId])

  const pickTokens = useMemo(() => draft.mode === "list" ? parseDisposalPicks(draft.picks) : [], [draft.mode, draft.picks])
  const addTokens = useMemo(() => parseDisposalPicks(addPicks), [addPicks])
  const addResult = useMemo(() => addTokens.length ? buildDisposalItemsFromList(ledger, addTokens, sequenceStart, perfIndex) : null, [addTokens, ledger, perfIndex, sequenceStart])
  // 이미 라운드에 있는 건은 더하지 않는다. 같은 원단이 두 줄이 되면 판정이 갈린다.
  const addNew = useMemo(() => {
    const have = new Set(selected?.items.map((item) => item.fabricKey) ?? [])
    return (addResult?.items ?? []).filter((item) => !have.has(item.fabricKey))
  }, [addResult, selected])
  const addDuplicates = (addResult?.items.length ?? 0) - addNew.length
  const listResult = useMemo(
    () => draft.mode === "list" && pickTokens.length ? buildDisposalItemsFromList(ledger, pickTokens, sequenceStart, perfIndex) : null,
    [draft.mode, ledger, perfIndex, pickTokens, sequenceStart],
  )
  const preview = useMemo(() => {
    if (draft.mode === "list") return listResult?.items ?? []
    const from = Number(draft.from)
    const to = Number(draft.to)
    return from && to ? buildDisposalItems(ledger, from, to, sequenceStart, perfIndex) : []
  }, [draft.from, draft.mode, draft.to, ledger, listResult, perfIndex, sequenceStart])
  const previewExcluded = preview.filter((item) => item.excluded)

  const replaceRound = (next: DisposalRound) => onSave(rounds.map((round) => round.roundId === next.roundId ? { ...next, updatedAt: new Date().toISOString() } : round))
  const patchItem = (fabricKey: string, patch: Partial<DisposalItem>) => {
    if (!selected || !verdictEditable) return
    const before = selected.items.find((item) => item.fabricKey === fabricKey)
    const items = selected.items.map((item) => item.fabricKey === fabricKey ? { ...item, ...patch } : item)
    const after = items.find((item) => item.fabricKey === fabricKey)
    // 창고 전달 뒤 판정이 바뀌는 것은 창고팀이 실물을 보고 고친 결과다. 근거가 남아야 해서 이력에 적는다.
    // 검토 단계는 판정을 자주 뒤집는 자리라 적지 않는다. 적으면 이력이 수백 줄이 된다.
    const changed = selected.status === "창고 전달" && before && after && itemVerdict(before) !== itemVerdict(after)
    if (!changed || !before || !after) { replaceRound({ ...selected, items }); return }
    replaceRound({ ...selected, items, history: [...selected.history, disposalEvent(actor, "update", { target: `${numberOf(after)} ${after.flNo}`, from: itemVerdict(before), to: itemVerdict(after) })] })
  }
  const createRound = () => {
    if (!preview.length) return
    const now = new Date().toISOString()
    const list = draft.mode === "list"
    const next: DisposalRound = {
      roundId: crypto.randomUUID(), title: draft.title.trim(), status: "검토",
      rangeFrom: list ? 0 : Number(draft.from), rangeTo: list ? 0 : Number(draft.to),
      ...(list ? { source: "list" as const, pickList: pickTokens } : { source: "range" as const }),
      requestedAt: draft.requestedAt, note: draft.note.trim(), createdAt: now, createdBy: actor.email, createdByName: actor.name, updatedAt: now,
      items: preview, history: [disposalEvent(actor, "create", { to: list ? `직접 입력 ${pickTokens.length}개, 후보 ${preview.length}건` : `범위 ${draft.from}~${draft.to}, 후보 ${preview.length}건` }, now)],
    }
    onSave([...rounds, next]); setSelectedId(next.roundId); setCreateOpen(false)
    setDraft({ title: defaultDisposalTitle(), requestedAt: disposalToday(), from: "", to: "", note: "", mode: "range", picks: "" })
  }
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

  const summary = selected ? disposalSummary(selected) : null
  // 라운드를 만든 뒤 개별 폐기나 소진으로 이미 창고를 떠난 건이 있을 수 있다. 그런 건은 건너뛰고 건수만 알린다.
  const completionTargets = useMemo(() => {
    const move: DisposalItem[] = []
    const skipped: DisposalItem[] = []
    selected?.items.filter(isFinalDispose).forEach((item) => {
      if (ledgerByKey.get(item.fabricKey)?.status === "WAREHOUSE") move.push(item)
      else skipped.push(item)
    })
    return { move, skipped }
  }, [ledgerByKey, selected])
  // 「폐기 확정」이 이력으로 넘길 행. 고른 행 중 아직 창고보관이고 이 라운드에서 아직 안 넘긴 것이다.
  const disposeTargets = useMemo(() => (selected?.items ?? []).filter((item) =>
    checkedKeys.has(item.fabricKey)
    && !item.disposedAt
    && ledgerByKey.get(item.fabricKey)?.status === "WAREHOUSE"), [checkedKeys, ledgerByKey, selected])
  const visibleItems = useMemo(() => selected?.items.filter((item) => {
    const active = isActiveItem(item)
    const verdict = itemVerdict(item)
    const filterOk = filter === "전체" || filter === "제외" ? (filter === "전체" || !active) : active && verdict === filter
    const needle = search.trim().toLowerCase()
    const live = ledgerByKey.get(item.fabricKey)
    return filterOk && (!needle || [item.storageNo, item.flNo, item.requester ?? live?.planner, item.developer ?? live?.owner, item.yarnDetail ?? live?.fields.yarnDetail, item.construction ?? live?.construction].some((value) => (value ?? "").toLowerCase().includes(needle)))
  }) ?? [], [filter, ledgerByKey, search, selected])
  const visibleKeys = useMemo(() => visibleItems.map((item) => item.fabricKey), [visibleItems])
  const allVisibleChecked = visibleKeys.length > 0 && visibleKeys.every((key) => checkedKeys.has(key))
  const toggleAllVisible = () => setCheckedKeys((current) => {
    const next = new Set(current)
    if (allVisibleChecked) visibleKeys.forEach((key) => next.delete(key))
    else visibleKeys.forEach((key) => next.add(key))
    return next
  })

  const commitNumber = (item: DisposalItem) => {
    const raw = localNumbers[item.fabricKey]
    if (raw === undefined) return
    const parsed = parseMeetingPickup(raw)
    if (!parsed) { setInvalidNumbers((current) => new Set(current).add(item.fabricKey)); return }
    patchItem(item.fabricKey, parsed)
    setLocalNumbers((current) => { const next = { ...current }; delete next[item.fabricKey]; return next })
    setInvalidNumbers((current) => { const next = new Set(current); next.delete(item.fabricKey); return next })
  }
  const handleKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!verdictEditable || createOpen || addOpen || sendOpen || requestOpen || completeOpen || disposeOpen || (event.target as HTMLElement).matches("input, textarea, select, button")) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setSelectedRow((current) => Math.max(0, Math.min(visibleItems.length - 1, current + (event.key === "ArrowDown" ? 1 : -1)))); return }
    const item = visibleItems[selectedRow]
    if (!item || !isActiveItem(item)) return
    if (event.key.toLowerCase() === "k") patchItem(item.fabricKey, { keep: true })
    else if (event.key.toLowerCase() === "d") patchItem(item.fabricKey, { keep: false })
    else if (event.key.toLowerCase() === "c" && !isKept(item)) patchItem(item.fabricKey, { swatchLow: !item.swatchLow })
  }
  const runCompletion = async () => {
    if (!selected || completing) return
    setCompleting(true)
    setCompleteError("")
    try {
      const now = new Date().toISOString()
      const moving = new Set(completionTargets.move.map((item) => item.fabricKey))
      const moved = await onCompleteDisposal(completionTargets.move.map((item) => ({
        key: item.fabricKey,
        storageNo: item.storageNo,
        fromStatus: "WAREHOUSE" as const,
        note: `폐기 라운드 ${selected.title}${isCut(item) ? " (1yd 컷팅 후 폐기)" : ""}`,
      })), completeReason)
      const items = selected.items.map((item) => moving.has(item.fabricKey)
        ? { ...item, disposedAt: now, disposedBy: actor.email, ...(isCut(item) ? { cutDoneAt: now, cutDoneBy: actor.email } : {}) }
        : item)
      const keeping = disposalSummary(selected).keeping
      const skippedNote = completionTargets.skipped.length ? `, 건너뜀 ${completionTargets.skipped.length}건` : ""
      replaceRound({ ...selected, status: "완료", completedAt: now, items, history: [...selected.history, disposalEvent(actor, "complete", { to: `이력 이동 ${moved}건, 보관 유지 ${keeping}건${skippedNote}` }, now)] })
      setCompleteOpen(false)
    } catch (error) {
      setCompleteError(error instanceof Error ? error.message : "이력으로 옮기지 못했습니다.")
    } finally {
      setCompleting(false)
    }
  }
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
  const exportWorkbook = async (kind: "rdda" | "final") => {
    if (!selected) return
    downloadBlob(await buildDisposalWorkbook(selected, kind), disposalWorkbookFileName(selected, kind))
  }
  const uploadTime = (value: string) => { const date = new Date(value); return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}` }

  return <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--radius)] border border-t-4 border-[var(--warning)] bg-[var(--card)] lg:flex-row" onKeyDown={handleKeys} tabIndex={0}>
    {/* 창고보관 표처럼 옅은 격자. 보관은 초록 막대와 반짝임, 폐기는 붉은 막대로 판정을 한눈에 가른다.
        행과 셀에는 transform을 걸지 않는다(sticky 머리). 움직임은 버튼 안쪽 요소에만 준다. */}
    <style>{`
      .disposal-grid { border-collapse: separate; border-spacing: 0; }
      .disposal-grid th { background: color-mix(in srgb, var(--muted) 70%, var(--card)); color: var(--muted-foreground); font-weight: 600; text-align: center; white-space: nowrap; border-bottom: 1px solid var(--border); border-right: 1px solid color-mix(in srgb, var(--border) 80%, transparent); }
      .disposal-grid td { height: 36px; vertical-align: middle; border-bottom: 1px solid color-mix(in srgb, var(--border) 70%, transparent); border-right: 1px solid color-mix(in srgb, var(--border) 50%, transparent); transition: background-color 300ms ease-out; }
      .disposal-grid tbody tr:hover td { background-image: linear-gradient(color-mix(in srgb, var(--foreground) 3%, transparent), color-mix(in srgb, var(--foreground) 3%, transparent)); }
      .disposal-grid tbody tr.disposal-row-selected td { background-image: linear-gradient(color-mix(in srgb, var(--primary) 9%, transparent), color-mix(in srgb, var(--primary) 9%, transparent)); }
      .disposal-row-keep td:first-child { box-shadow: inset 3px 0 0 #10b981; }
      .disposal-row-dispose td:first-child { box-shadow: inset 3px 0 0 #e11d48; }
      @keyframes disposal-shine { 0% { transform: translateX(-160%) skewX(-20deg); } 55%, 100% { transform: translateX(360%) skewX(-20deg); } }
      .disposal-shine { animation: disposal-shine 2.8s ease-in-out infinite; }
      @keyframes disposal-pop { 0% { transform: scale(0.9); } 60% { transform: scale(1.06); } 100% { transform: scale(1); } }
      .disposal-pop { animation: disposal-pop 260ms ease-out; }
      @media (prefers-reduced-motion: reduce) { .disposal-shine { display: none; } .disposal-pop { animation: none !important; } .disposal-grid td { transition: none; } }
    `}</style>
    <aside className="w-full shrink-0 border-b border-[var(--border)] p-3 lg:w-[260px] lg:border-b-0 lg:border-r">
      {canWrite ? <Button className="mb-3 w-full" size="sm" onClick={() => setCreateOpen(true)}><Plus className="size-4" />새 라운드</Button> : null}
      <div className="space-y-2">{ordered.map((round) => { const value = disposalSummary(round); return <button key={round.roundId} type="button" onClick={() => setSelectedId(round.roundId)} className={`w-full rounded-md border p-2 text-left text-xs ${round.roundId === selectedId ? "border-[var(--primary)] bg-[var(--accent)]" : "border-[var(--border)]"}`}>
        <div className="flex items-center justify-between gap-2"><strong className="truncate text-sm">{round.title}</strong><StatusBadge status={round.status} /></div>
        <div className="mt-1 text-[var(--muted-foreground)]">{roundScope(round)}　{Number(round.requestedAt.slice(5, 7))}/{Number(round.requestedAt.slice(8, 10))}</div>
        <div className="mt-1">최종 폐기 {value.finalDispose} / 보관 {value.keeping} / 컷팅 {value.cut}</div>
      </button> })}</div>
    </aside>
    {!selected || !summary ? <div className="grid flex-1 place-items-center p-8 text-sm text-[var(--muted-foreground)]">라운드를 선택하거나 새로 만들어 주세요.</div> : <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="shrink-0 border-b p-3">
        <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold" onDoubleClick={() => { if (!editable) return; const title = window.prompt("새 제목", selected.title)?.trim(); if (title && title !== selected.title) replaceRound({ ...selected, title, history: [...selected.history, disposalEvent(actor, "update", { target: "제목", from: selected.title, to: title })] }) }}>{selected.title}</h2><StatusBadge status={selected.status} /><span className="text-xs text-[var(--muted-foreground)]">{selected.source === "list" || selected.source === "selection" ? roundScope(selected) : `범위 ${roundScope(selected)}`} / 요청일 {selected.requestedAt} / 만든 사람 {selected.createdByName}{selected.sentAt ? ` / 창고 전달 ${uploadTime(selected.sentAt)}` : ""}{selected.completedAt ? ` / 완료 ${uploadTime(selected.completedAt)}` : ""}</span></div>
        {selected.note ? <p className="mt-1 text-xs text-[var(--muted-foreground)]">{selected.note}</p> : null}
        <div className="mt-3 flex flex-wrap gap-2">{[["전달받은", summary.received], ["제외", summary.excluded], ["보관", summary.keeping], ["컷팅", summary.cut], ["최종 폐기", summary.finalDispose]].map(([label, value]) => <Badge key={label} variant="secondary">{label} {value}</Badge>)}</div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => void exportWorkbook("final")}><Download className="size-4" />리스트 다운로드</Button>
          {editable ? <Button size="sm" variant="outline" onClick={() => { setAddPicks(""); setAddOpen(true) }}><Plus className="size-4" />행 추가</Button> : null}
          {editable ? <Button size="sm" variant="outline" disabled={!checkedKeys.size} title={checkedKeys.size ? `고른 ${checkedKeys.size}건을 이 라운드에서 뺍니다. 원단 자체는 창고에 그대로 남습니다.` : "뺄 행을 먼저 고르세요."} onClick={removeCheckedRows}><Scissors className="size-4" />선택 행 빼기</Button> : null}
          {canWrite && selected.status !== "완료" ? <Button size="sm" variant="outline" disabled={!requestItems.length} className="border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20" title={!requestItems.length ? "보낼 창고보관 원단이 없습니다. 행을 골라 주세요."
            : checkedKeys.size ? `고른 행 중 창고보관인 ${requestItems.length}건의 폐기 요청 메일을 만듭니다`
            : `판정이 최종 폐기인 ${requestItems.length}건의 폐기 요청 메일을 만듭니다`} onClick={() => setRequestOpen(true)}><Mail className="size-4" />폐기 요청{requestItems.length ? ` ${requestItems.length}` : ""}</Button> : null}
          {canWrite && selected.status !== "완료" ? <Button size="sm" variant="outline" disabled={!disposeTargets.length} className="border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20" title={disposeTargets.length ? `고른 ${disposeTargets.length}건을 이력으로 옮깁니다. 창고팀이 실물 폐기를 마친 뒤 누르세요.` : "이력으로 옮길 행을 먼저 고르세요. 이미 옮겼거나 창고에 없는 행은 빠집니다."} onClick={() => { setDisposeReason("용량 초과"); setDisposeError(""); setDisposeOpen(true) }}><Trash2 className="size-4" />폐기 확정{disposeTargets.length ? ` ${disposeTargets.length}` : ""}</Button> : null}
          {canWrite && selected.status !== "완료" ? <Button size="sm" onClick={() => setSendOpen(true)}><Send className="size-4" />창고 전달</Button> : null}
          {canWrite && selected.status === "창고 전달" ? <Button size="sm" className="bg-rose-600 text-white hover:bg-rose-700" onClick={() => { setCompleteReason("용량 초과"); setCompleteError(""); setCompleteOpen(true) }}><PackageOpen className="size-4" />최종 확정 · 이력 이동</Button> : null}
          {isOwner && selected.status !== "완료" ? <Button size="sm" variant="destructive" onClick={() => { if (window.confirm("이 라운드를 삭제할까요?")) { onSave(rounds.filter((round) => round.roundId !== selected.roundId)); setSelectedId("") } }}><Trash2 className="size-4" />라운드 삭제</Button> : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">{filters.map((value) => <Button key={value} size="sm" variant={filter === value ? "default" : "outline"} onClick={() => setFilter(value)}>{value}</Button>)}<Input className="h-8 min-w-52 flex-1" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="R&D No., FL#, Requester, Developer, Yarn Detail, Cons. 검색" /></div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto"><table className="disposal-grid w-full min-w-[1320px] text-[11px]"><thead className="sticky top-0 z-10"><tr>
        <th className="w-9 px-2 py-2">
          <input type="checkbox" aria-label="보이는 행 전체 선택" title={allVisibleChecked ? "보이는 행 전체 선택 해제" : "보이는 행 전체 선택"} checked={allVisibleChecked} disabled={!visibleKeys.length} onChange={toggleAllVisible} className="size-3.5 cursor-pointer align-middle accent-[var(--primary)]" />
        </th>
        {["R&D No.", "Rack No.", "FL#", "Requester", "Developer", "Yarn Detail", "Cons.", "판정", "M/P", "Cutting", "메모"].map((head) => <th key={head} className="px-2 py-2">{head}</th>)}
      </tr></thead><tbody>{visibleItems.map((item, index) => {
        const active = isActiveItem(item); const kept = isKept(item); const live = ledgerByKey.get(item.fabricKey); const fill = kept ? { background: "color-mix(in srgb, #059669 12%, transparent)", transition: "background-color 300ms ease-out" } : undefined
        const requester = item.requester ?? live?.planner ?? ""; const developer = item.developer ?? live?.owner ?? ""; const yarnDetail = item.yarnDetail ?? live?.fields.yarnDetail ?? ""; const construction = item.construction ?? live?.construction ?? ""
        return <tr key={item.fabricKey} onClick={() => setSelectedRow(index)} className={`${index === selectedRow ? "disposal-row-selected" : ""} ${active ? (kept ? "disposal-row-keep" : "disposal-row-dispose") : "opacity-50"} ${item.disposedAt ? "opacity-60" : ""}`}>
          <td style={fill} className="px-2 py-1 text-center" onClick={(event) => event.stopPropagation()}>
            <input type="checkbox" aria-label={`${numberOf(item)} 선택`} checked={checkedKeys.has(item.fabricKey)} onChange={() => setCheckedKeys((current) => { const next = new Set(current); if (next.has(item.fabricKey)) next.delete(item.fabricKey); else next.add(item.fabricKey); return next })} className="size-3.5 cursor-pointer align-middle accent-[var(--primary)]" />
          </td>
          <td style={fill} className="px-2 py-1 font-mono">{numberOf(item)}{item.disposedAt ? <Badge variant="secondary" className="ml-1.5 align-middle">이력</Badge> : null}</td><td style={fill} className="px-2 py-1">{item.rackNo}</td><td style={fill} className="px-2 py-1 font-mono"><span className="inline-flex items-center gap-1.5">{item.flNo}<PerfBadge perf={lookupPerformance(perfIndex, item.flNo)} compact /></span></td><td style={fill} className="px-2 py-1">{requester}</td><td style={fill} className="px-2 py-1">{developer}</td><td style={fill} className="max-w-[220px] truncate px-2 py-1" title={yarnDetail}>{yarnDetail}</td><td style={fill} className="px-2 py-1">{construction}</td>
          {!active ? <td style={fill} colSpan={4} className="px-2 py-1"><Badge variant="secondary">{item.excluded}</Badge>{editable ? <Button className="ml-2 h-6" size="sm" variant="outline" onClick={() => patchItem(item.fabricKey, { included: true })}>포함</Button> : null}</td> : <>
            <td style={fill} className="px-2 py-1 text-center"><div className="inline-flex whitespace-nowrap rounded-lg bg-[color-mix(in_srgb,var(--muted)_85%,transparent)] p-0.5 shadow-[inset_0_1px_2px_rgba(0,0,0,0.12)]">
              <button type="button" disabled={!verdictEditable} aria-pressed={kept} title="보관" onClick={() => patchItem(item.fabricKey, { keep: true })} className={`relative inline-flex items-center gap-1 overflow-hidden rounded-md px-2.5 py-1 text-[11px] font-semibold transition-[color,box-shadow,background-color] duration-200 active:translate-y-px disabled:cursor-default ${kept ? "disposal-pop bg-gradient-to-b from-emerald-400 to-emerald-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_2px_6px_rgba(16,185,129,0.45)]" : "text-[var(--muted-foreground)] enabled:hover:text-emerald-600"}`}>
                {kept ? <span aria-hidden="true" className="disposal-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent" /> : null}
                <Sparkles className="relative size-3" /><span className="relative">보관</span>
              </button>
              <button type="button" disabled={!verdictEditable} aria-pressed={!kept} title="폐기" onClick={() => patchItem(item.fabricKey, { keep: false })} className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-[color,box-shadow,background-color] duration-200 active:translate-y-px disabled:cursor-default ${!kept ? "disposal-pop bg-gradient-to-b from-rose-500 to-rose-700 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_2px_6px_rgba(225,29,72,0.4)]" : "text-[var(--muted-foreground)] enabled:hover:text-rose-600"}`}>
                <Trash2 className="size-3" />폐기
              </button>
            </div></td>
            <td style={fill} className="px-2 py-1"><input className={`h-7 w-16 rounded-md border bg-[var(--background)] px-1 text-center font-mono tabular-nums shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)] outline-none transition focus:border-[var(--ring)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--ring)_30%,transparent)] disabled:opacity-60 ${invalidNumbers.has(item.fabricKey) ? "border-[var(--destructive)] ring-2 ring-[color-mix(in_srgb,var(--destructive)_25%,transparent)]" : "border-[var(--border)]"}`} inputMode="numeric" placeholder="0/0" disabled={!editable} value={localNumbers[item.fabricKey] ?? formatMeetingPickup(item)} title={invalidNumbers.has(item.fabricKey) ? "미팅/픽업 형식으로 적어 주세요. 예: 3/1" : undefined} onChange={(event) => { setLocalNumbers((current) => ({ ...current, [item.fabricKey]: event.target.value })); setInvalidNumbers((current) => { const next = new Set(current); next.delete(item.fabricKey); return next }) }} onBlur={() => commitNumber(item)} onKeyDown={(event) => { if (event.key === "Enter") { commitNumber(item); event.currentTarget.blur() } }} /></td>
            <td style={fill} className="px-2 py-1 text-center"><button type="button" aria-pressed={!kept && !!item.swatchLow} disabled={!verdictEditable || kept} title={kept ? "보관 원단은 컷팅하지 않습니다" : "1yd 컷팅 후 폐기"} onClick={() => patchItem(item.fabricKey, { swatchLow: !item.swatchLow })} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-[color,box-shadow,background-color,border-color] duration-200 active:translate-y-px disabled:cursor-not-allowed ${kept ? "border-dashed border-[var(--border)] text-[var(--muted-foreground)] opacity-40" : item.swatchLow ? "disposal-pop border-transparent bg-gradient-to-b from-amber-400 to-amber-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_2px_5px_rgba(217,119,6,0.4)]" : "border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)] shadow-sm enabled:hover:border-amber-400 enabled:hover:text-amber-600"}`}><Scissors className="size-3" />{!kept && item.swatchLow ? "1yd" : "컷팅"}</button></td>
            <td style={fill} className="px-2 py-1"><input className="h-7 w-40 rounded-md border border-transparent bg-transparent px-2 outline-none transition placeholder:text-[var(--muted-foreground)] enabled:hover:border-[var(--border)] focus:border-[var(--ring)] focus:bg-[var(--background)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--ring)_30%,transparent)]" placeholder="메모" defaultValue={item.memo ?? ""} disabled={!verdictEditable} onBlur={(event) => { if (event.target.value !== (item.memo ?? "")) patchItem(item.fabricKey, { memo: event.target.value }) }} /></td>
          </>}
          {active && item.excluded ? <td className="px-2 py-1"><Button className="h-6" size="sm" variant="outline" disabled={!editable} onClick={() => patchItem(item.fabricKey, { included: false })}>다시 제외</Button></td> : null}
        </tr>})}</tbody></table></div>
    </section>}

    <Dialog open={createOpen} onOpenChange={setCreateOpen}><DialogContent><DialogHeader><DialogTitle>새 폐기 라운드</DialogTitle></DialogHeader><DialogBody className="space-y-3">
      <Input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="제목" />
      <Input type="date" value={draft.requestedAt} onChange={(event) => setDraft({ ...draft, requestedAt: event.target.value })} />
      <div className="flex gap-2">
        <Button size="sm" variant={draft.mode === "range" ? "default" : "outline"} onClick={() => setDraft({ ...draft, mode: "range" })}>범위로 고르기</Button>
        <Button size="sm" variant={draft.mode === "list" ? "default" : "outline"} onClick={() => setDraft({ ...draft, mode: "list" })}>직접 입력</Button>
      </div>
      {draft.mode === "range" ? <div className="grid grid-cols-2 gap-2"><Input type="number" min="1" max="7999" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} placeholder="범위 시작" /><Input type="number" min="1" max="7999" value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} placeholder="범위 끝" /></div>
        : <textarea className="min-h-32 w-full rounded-md border bg-transparent p-2 text-sm" value={draft.picks} onChange={(event) => setDraft({ ...draft, picks: event.target.value })} placeholder="R&D No.(예: 4312) 또는 FL No.(예: FL25-0412)를 줄바꿈이나 쉼표로 구분해 넣으세요." />}
      <textarea className="min-h-20 w-full rounded-md border bg-transparent p-2 text-sm" value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} placeholder="메모" />
      <p className="text-xs text-[var(--muted-foreground)]">후보 {preview.length}건, 자동 제외 {previewExcluded.length}건(FL 미기입 {previewExcluded.filter((item) => item.excluded === "FL 미기입").length}, FL 중복 {previewExcluded.filter((item) => item.excluded === "FL 중복").length}, 오더·베스트 원단 {previewExcluded.filter((item) => item.excluded === "오더 원단" || item.excluded === "베스트 원단").length}){perfIndex ? "" : ". RDDA 데이터가 없어 성과 제외는 적용되지 않았습니다"}</p>
      {draft.mode === "list" && listResult?.unmatched.length ? <p className="text-xs text-[var(--warning)]">창고보관에서 못 찾은 값 {listResult.unmatched.length}개: {listResult.unmatched.slice(0, 20).join(", ")}{listResult.unmatched.length > 20 ? " …" : ""}</p> : null}
    </DialogBody><DialogFooter><Button variant="outline" onClick={() => setCreateOpen(false)}>취소</Button><Button disabled={!preview.length || !draft.title.trim() || !draft.requestedAt} onClick={createRound}>만들기</Button></DialogFooter></DialogContent></Dialog>
    <DisposalRequestMailDialog open={requestOpen} onOpenChange={setRequestOpen} items={requestItems} defaultRequester={actor.name || actor.email} defaultDivision={defaultDivision} />
    <Dialog open={addOpen} onOpenChange={setAddOpen}><DialogContent className="max-w-lg">
      <DialogHeader><DialogTitle>라운드에 행 추가</DialogTitle><DialogDescription>창고보관 원단의 R&D No. 나 FL No. 를 넣습니다. 줄바꿈, 쉼표, 빈칸으로 나눕니다.</DialogDescription></DialogHeader>
      <DialogBody className="space-y-3">
        <textarea value={addPicks} onChange={(event) => setAddPicks(event.target.value)} rows={6} placeholder={"1050\n1053\nFL26120001"} className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 font-mono text-xs" />
        <p className="text-xs text-[var(--muted-foreground)]">넣을 값 {addTokens.length}개, 더할 행 {addNew.length}건{addDuplicates > 0 ? `, 이미 들어 있어 건너뛴 행 ${addDuplicates}건` : ""}</p>
        {addResult?.unmatched.length ? <p className="text-xs text-[var(--warning)]">창고보관에서 못 찾은 값 {addResult.unmatched.length}개: {addResult.unmatched.slice(0, 20).join(", ")}{addResult.unmatched.length > 20 ? " …" : ""}</p> : null}
      </DialogBody>
      <DialogFooter><Button variant="outline" onClick={() => setAddOpen(false)}>취소</Button><Button disabled={!addNew.length} onClick={addRows}>추가</Button></DialogFooter>
    </DialogContent></Dialog>
    <Dialog open={disposeOpen} onOpenChange={(open) => { if (!disposing) setDisposeOpen(open) }}><DialogContent className="max-w-md">
      <DialogHeader><DialogTitle>고른 {disposeTargets.length}건을 폐기 확정</DialogTitle><DialogDescription>창고보관에서 이력으로 옮깁니다. 라운드는 열린 채로 남고 상태도 그대로입니다. 되돌리려면 이력 탭에서 복구합니다.</DialogDescription></DialogHeader>
      <DialogBody className="space-y-3">
        <div className="space-y-1"><label className="text-xs text-[var(--muted-foreground)]" htmlFor="disposal-selected-reason">폐기 사유</label><select id="disposal-selected-reason" className="h-9 w-full rounded-md border bg-[var(--background)] px-2 text-sm" value={disposeReason} onChange={(event) => setDisposeReason(event.target.value as DisposalReason)}>{DISPOSAL_REASONS.map((reason) => <option key={reason}>{reason}</option>)}</select></div>
        {disposeError ? <p className="text-xs text-[var(--destructive)]">{disposeError}</p> : null}
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" disabled={disposing} onClick={() => setDisposeOpen(false)}>취소</Button>
        <Button className="bg-rose-600 text-white hover:bg-rose-700" disabled={disposing || !disposeTargets.length} onClick={() => void runDispose()}>{disposing ? <Loader2 className="size-4 animate-spin" /> : null}폐기 확정</Button>
      </DialogFooter>
    </DialogContent></Dialog>
    <DisposalSendMailDialog open={sendOpen} onOpenChange={setSendOpen} round={selected ?? null} defaultRequester={actor.name || actor.email} onSent={() => {
      if (!selected || selected.status !== "검토") return
      const summaryNow = disposalSummary(selected)
      replaceRound({ ...selected, status: "창고 전달", sentAt: new Date().toISOString(), sentBy: actor.email, history: [...selected.history, disposalEvent(actor, "send", { to: `폐기 ${summaryNow.finalDispose} / 보관 ${summaryNow.keeping}` })] })
    }} />
    <Dialog open={completeOpen} onOpenChange={(open) => { if (!completing) setCompleteOpen(open) }}><DialogContent><DialogHeader><DialogTitle>최종 확정 · 이력 이동</DialogTitle></DialogHeader><DialogBody className="space-y-3">
      <p className="text-sm">폐기가 확정된 원단을 창고 보관에서 <strong>이력</strong>으로 옮깁니다. 되돌리려면 이력 탭에서 건별로 창고 보관으로 되돌려야 합니다.</p>
      <div className="rounded-md border border-[var(--border)] p-3 text-sm">
        <div className="flex justify-between"><span>이력으로 이동</span><strong>{completionTargets.move.length}건</strong></div>
        <div className="mt-1 flex justify-between text-[var(--muted-foreground)]"><span>창고 보관 유지</span><span>{selected ? disposalSummary(selected).keeping : 0}건</span></div>
        {completionTargets.skipped.length ? <div className="mt-1 flex justify-between text-[var(--muted-foreground)]"><span>이미 창고를 떠난 건(건너뜀)</span><span>{completionTargets.skipped.length}건</span></div> : null}
      </div>
      <div className="space-y-1"><label className="text-xs text-[var(--muted-foreground)]" htmlFor="disposal-complete-reason">폐기 사유</label><select id="disposal-complete-reason" className="h-9 w-full rounded-md border bg-[var(--background)] px-2 text-sm" value={completeReason} onChange={(event) => setCompleteReason(event.target.value as DisposalReason)}>{DISPOSAL_REASONS.map((reason) => <option key={reason}>{reason}</option>)}</select><p className="text-xs text-[var(--muted-foreground)]">이동하는 {completionTargets.move.length}건에 같은 사유가 기록됩니다.</p></div>
      {completeError ? <p className="text-xs text-[var(--destructive)]">{completeError}</p> : null}
    </DialogBody><DialogFooter><Button variant="outline" disabled={completing} onClick={() => setCompleteOpen(false)}>취소</Button><Button disabled={completing || !completionTargets.move.length} onClick={() => void runCompletion()}>{completing ? <Loader2 className="size-4 animate-spin" /> : null}확정하고 이력으로 옮기기</Button></DialogFooter></DialogContent></Dialog>
  </div>
}

function StatusBadge({ status }: { status: DisposalRound["status"] }) {
  return <Badge variant="secondary" style={{ color: status === "검토" ? "var(--chart-1)" : status === "창고 전달" ? "var(--warning)" : "var(--muted-foreground)" }}>{status}</Badge>
}
