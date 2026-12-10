import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { GdFillChange, GdFillPlan } from "@/data/gd-fabric"
import { GD_SYNC_ALERT_DAYS, GD_SYNC_WARN_DAYS, gdSyncStaleDays, type GdSyncStatus } from "@/data/gd-sync-status"

interface GdFillDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  loadPlan: () => Promise<GdFillPlan>
  loadStatus: () => Promise<GdSyncStatus | null>
  onApply: (changes: readonly GdFillChange[]) => Promise<void>
}

const shownValue = (value: string | number): string => String(value)

export function GdFillDialog({ open, onOpenChange, loadPlan, loadStatus, onApply }: GdFillDialogProps) {
  const [plan, setPlan] = useState<GdFillPlan | null>(null)
  const [status, setStatus] = useState<GdSyncStatus | null>(null)
  const [checked, setChecked] = useState<Set<string>>(() => new Set())
  const [loading, setLoading] = useState(false)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!open) return
    let active = true
    const load = async () => {
      setPlan(null)
      setStatus(null)
      setChecked(new Set())
      setError("")
      setLoading(true)
      try {
        const [next, status] = await Promise.all([loadPlan(), loadStatus().catch(() => null)])
        if (!active) return
        setPlan(next)
        setStatus(status)
        setChecked(new Set(next.rows.filter((row) => row.changes.length > 0).map((row) => row.key)))
      } catch {
        if (active) setError("GD 데이터를 읽지 못했습니다. 잠시 뒤 다시 시도하십시오.")
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [open])

  const rows = plan?.rows ?? []
  const statusDays = status ? gdSyncStaleDays(status.collectionLatestInputDate, new Date()) : null
  const statusWarning = statusDays !== null && statusDays >= GD_SYNC_WARN_DAYS
  const statusAge = statusDays === 0 ? "오늘" : statusDays === 1 ? "어제" : statusDays === null ? "날짜 확인 불가" : `${statusDays}일 전`
  const selectable = rows.filter((row) => row.changes.length > 0)
  const selected = selectable.filter((row) => checked.has(row.key))
  const selectedChanges = selected.flatMap((row) => row.changes)
  const allSelected = selectable.length > 0 && selectable.every((row) => checked.has(row.key))
  const toggle = (key: string, value: boolean) => setChecked((current) => {
    const next = new Set(current)
    if (value) next.add(key); else next.delete(key)
    return next
  })
  const selectAll = (value: boolean) => setChecked(new Set(value ? selectable.map((row) => row.key) : []))
  const apply = async () => {
    if (!selectedChanges.length) return
    setApplying(true)
    try {
      await onApply(selectedChanges)
      onOpenChange(false)
    } finally {
      setApplying(false)
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="w-[94vw] max-w-6xl">
      <DialogHeader>
        <DialogTitle>GD 데이터 채우기</DialogTitle>
        <p className="text-sm text-[var(--muted-foreground)]">Arrange#로 GD Hanger Tag와 대조해 DD의 빈칸만 채웁니다. 기존 값은 덮지 않습니다.</p>
        {status ? <p className={`text-xs ${statusDays !== null && statusDays >= GD_SYNC_ALERT_DAYS ? "text-[var(--destructive)]" : statusWarning ? "text-amber-600 dark:text-amber-500" : "text-[var(--muted-foreground)]"}`}>{statusWarning ? "GD 수집이 밀려 있습니다. 새로 발행된 Arrange#는 아직 채울 수 없습니다. " : ""}GD 수집 {status.collectionLatestInputDate}까지, {statusAge}. 적재 문서 {status.documentCount.toLocaleString("ko-KR")}건.{status.failedCount > 0 ? ` 적재 실패 ${status.failedCount.toLocaleString("ko-KR")}건.` : ""}</p> : null}
      </DialogHeader>
      <DialogBody>
        {loading ? <p className="flex items-center justify-center gap-2 py-12 text-sm text-[var(--muted-foreground)]"><Loader2 className="size-4 animate-spin" />GD 데이터를 읽는 중입니다.</p>
          : error ? <p role="alert" className="py-12 text-center text-sm text-[var(--destructive)]">{error}</p>
          : plan ? <>
            <p className="mb-3 text-xs text-[var(--muted-foreground)]">대조 {plan.comparedRows.toLocaleString("ko-KR")}행 · 붙은 {plan.matchedRows.toLocaleString("ko-KR")}행 · GD 미수집 {plan.missingRows.toLocaleString("ko-KR")}행 · 채울 {plan.fillCells.toLocaleString("ko-KR")}칸 · 다른 {plan.differenceCells.toLocaleString("ko-KR")}칸 · GD에도 없는 빈칸 {plan.noSourceCells.toLocaleString("ko-KR")}칸{plan.lockedCells > 0 ? ` · 잠긴 빈칸 ${plan.lockedCells.toLocaleString("ko-KR")}칸` : ""}{plan.duplicateRows ? ` · 중복 문서 ${plan.duplicateRows.toLocaleString("ko-KR")}행` : ""} · Arrange# 없음 {plan.blankArrangeRows.toLocaleString("ko-KR")}행</p>
            {!rows.length ? <p className="py-12 text-center text-sm text-[var(--muted-foreground)]">Arrange#가 있는 DD 행이 없습니다.</p> : <div className="max-h-[62vh] overflow-auto rounded-md border">
              <table className="w-full min-w-[840px] text-xs">
                <thead className="sticky top-0 bg-[var(--card)]">
                  <tr className="border-b text-left">
                    <th className="px-2 py-2"><label className="flex items-center gap-1.5 whitespace-nowrap"><Checkbox checked={allSelected} onCheckedChange={(value) => selectAll(value === true)} />모두 선택</label></th>
                    <th className="px-2 py-2">담당</th><th className="px-2 py-2">Style No.</th><th className="px-2 py-2">Arrange#</th><th className="px-2 py-2">채울 칸</th><th className="px-2 py-2">값이 다른 칸</th>
                  </tr>
                </thead>
                <tbody>{rows.map((row) => <tr key={row.key} className="border-b align-top last:border-b-0">
                  <td className="px-2 py-1.5"><Checkbox checked={checked.has(row.key)} disabled={!row.changes.length} onCheckedChange={(value) => toggle(row.key, value === true)} /></td>
                  <td className="px-2 py-1.5">{row.owner}</td><td className="px-2 py-1.5 font-medium">{row.styleNo}</td><td className="px-2 py-1.5 font-mono">{row.arrangeNo}</td>
                  <td className="px-2 py-1.5 tabular-nums">{row.status === "missing" ? <Badge variant="outline" title="GD MES에 이 Arrange#의 Hanger Tag이 아직 없습니다.">GD 미수집</Badge> : row.status === "duplicate" ? <Badge variant="outline">중복 문서</Badge> : row.changes.length > 0 ? row.changes.length.toLocaleString("ko-KR") : row.lockedCells > 0 ? <Badge variant="outline">잠긴 칸 {row.lockedCells.toLocaleString("ko-KR")}</Badge> : row.noSourceCells > 0 ? <Badge variant="outline" title={`빈 칸 ${row.blankCells.toLocaleString("ko-KR")}개가 GD에서도 비어 있습니다.`}>GD에 값 없음</Badge> : <span className="text-[var(--muted-foreground)]">다 찼음</span>}</td>
                  <td className="px-2 py-1.5">{row.differences.length ? <details><summary className="cursor-pointer tabular-nums">{row.differences.length.toLocaleString("ko-KR")}칸</summary><ul className="mt-1 space-y-1 text-[11px] text-[var(--muted-foreground)]">{row.differences.map((difference) => <li key={difference.columnId}><span className="font-medium text-[var(--foreground)]">{difference.label}</span> · DD {shownValue(difference.before)} / GD {shownValue(difference.value)}</li>)}</ul></details> : <span className="text-[var(--muted-foreground)]">-</span>}</td>
                </tr>)}</tbody>
              </table>
            </div>}
          </> : null}
      </DialogBody>
      <DialogFooter><span className="mr-auto text-xs text-[var(--muted-foreground)]">선택 {selected.length.toLocaleString("ko-KR")}행 · {selectedChanges.length.toLocaleString("ko-KR")}칸</span><Button type="button" size="sm" variant="outline" disabled={applying} onClick={() => onOpenChange(false)}>취소</Button><Button type="button" size="sm" disabled={applying || selectedChanges.length === 0} onClick={() => void apply()}>{applying ? <Loader2 className="size-4 animate-spin" /> : null}{selectedChanges.length.toLocaleString("ko-KR")}칸 채우기</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
