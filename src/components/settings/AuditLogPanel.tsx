/**
 * 작업 이력 조회와 선택적 되돌리기.
 *
 * 일자 통째로 되돌리는 방식은 실무에서 못 쓴다. 한 사람의 잘못된 붙여넣기를 고치려다
 * 같은 날 다른 사람이 정상으로 한 작업까지 날아가기 때문이다. 그래서 **사람·기간·작업 단위**로 고른다.
 *
 * 되돌리기는 관리자만 쓴다. 팀원이 남의 작업을 되돌릴 수 있으면 사고가 커진다.
 */
import { Fragment, useCallback, useEffect, useMemo, useState } from "react"
import { ChevronRight, Loader2, RotateCcw, Undo2 } from "lucide-react"

import { SectionCard } from "@/components/dashboard/SectionCard"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  AUDIT_RETENTION_DAYS,
  AUDIT_SCREENS,
  auditKindLabel,
  auditScreenLabel,
  isRevertableScreen,
  isRowChange,
  listActions,
  type AuditAction,
  type AuditScreen,
} from "@/data/audit"
import { useAuthStore } from "@/data/auth"
import { fmtDateFull, fmtTime } from "@/data/format"
import { cn } from "@/lib/utils"
import { applyAuditRevert, planAuditRevert, useAppStore } from "@/store/useAppStore"

const ALL = "__all"
const PAGE_SIZE = 400
const MAX_PAGE_SIZE = 2000
const DETAIL_LIMIT = 200
const VALUE_LIMIT = 200
const short = (value: string): string => value.length > VALUE_LIMIT ? `${value.slice(0, VALUE_LIMIT)}…` : value

const pad = (value: number) => String(value).padStart(2, "0")
const isoDay = (offset = 0): string => {
  const day = new Date()
  day.setDate(day.getDate() + offset)
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

export function AuditLogPanel() {
  const isOwner = useAuthStore((state) => state.isOwner)
  const [from, setFrom] = useState(() => isoDay(-6))
  const [to, setTo] = useState(() => isoDay())
  const [who, setWho] = useState(ALL)
  const [screen, setScreen] = useState(ALL)
  const [actions, setActions] = useState<AuditAction[]>([])
  const [max, setMax] = useState(PAGE_SIZE)
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const records = useAppStore((state) => state.records)
  const ddLabel = useMemo(() => {
    const map = new Map<string, string>()
    records.forEach((record) => {
      const parts = [record.styleNo, record.opt ? `opt ${record.opt}` : "", record.flNo].filter(Boolean)
      map.set(`${record._src.sheet}::${record._src.row}`, parts.join(" · "))
    })
    return map
  }, [records])
  /**
   * 변경 대상을 사람이 읽을 수 있게 바꾼다. DD는 저장 키가 `sheet::row`라 그대로는 뜻이 없다.
   * 인자 이름을 `screen`으로 두지 말 것. 화면 필터 state와 같은 이름이라 가려진다.
   */
  const targetLabel = (auditScreen: AuditScreen, key: string): string =>
    (auditScreen === "dd" ? ddLabel.get(key) : undefined) || key

  const load = useCallback(async () => {
    setLoading(true)
    setMessage(null)
    try {
      const rows = await listActions({ from, to, max })
      setActions(rows)
      setTruncated(rows.length >= max)
      setPicked(new Set())
      setExpanded(new Set())
    } finally {
      setLoading(false)
    }
  }, [from, to, max])

  useEffect(() => { void load() }, [load])

  const people = useMemo(
    () => [...new Set(actions.map((action) => action.by))].sort((a, b) => a.localeCompare(b)),
    [actions],
  )
  const visible = useMemo(
    () => actions.filter((action) => (who === ALL || action.by === who) && (screen === ALL || action.screen === screen)),
    [actions, who, screen],
  )
  const chosen = useMemo(
    () => visible.filter((action) => picked.has(action.id) && isRevertableScreen(action.screen)),
    [visible, picked],
  )
  const preview = useMemo(() => {
    if (!chosen.length) return null
    const rows = planAuditRevert(chosen).flatMap((plan) => plan.rows)
    const applicable = rows.filter((row) => row.ok).length
    // 행 추가·삭제는 칸 값이 아니라 행의 존재라 되돌릴 수 없다. 충돌과 따로 센다.
    const rowLevel = rows.filter((row) => !row.ok && isRowChange(row.change)).length
    return { total: rows.length, applicable, rowLevel, conflicted: rows.length - applicable - rowLevel }
    // planAuditRevert는 스토어를 직접 읽는다. records를 의존성에 둬야 남이 고친 뒤 계획이 다시 선다.
  }, [chosen, records])

  const toggle = (id: string) => setPicked((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const toggleExpanded = (id: string) => setExpanded((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  const revert = async () => {
    if (!chosen.length || !preview) return
    if (!preview.applicable) {
      setMessage("선택한 작업에 지금 되돌릴 수 있는 칸이 없습니다. 이후 다른 사람이 고쳤거나 행 추가·삭제입니다.")
      return
    }
    const notes = [
      preview.conflicted ? `이후 다른 사람이 고쳐 건너뛸 칸 ${preview.conflicted.toLocaleString("ko-KR")}개` : "",
      preview.rowLevel ? `행 추가·삭제라 되돌릴 수 없는 칸 ${preview.rowLevel.toLocaleString("ko-KR")}개` : "",
    ].filter(Boolean)
    const question = [
      `선택한 작업 ${chosen.length}건에서 칸 ${preview.applicable.toLocaleString("ko-KR")}개를 되돌립니다.`,
      ...notes,
      "진행할까요?",
    ].join("\n")
    if (!window.confirm(question)) return
    setBusy(true)
    setMessage(null)
    try {
      const result = await applyAuditRevert(chosen)
      setMessage(result.conflicted
        ? `${result.applied}개 칸을 되돌렸습니다. ${result.conflicted}개는 되돌릴 수 없어 건너뛰었습니다.`
        : `${result.applied}개 칸을 되돌렸습니다.`)
      setPicked(new Set())
      await load()
    } catch {
      setMessage("되돌리기에 실패했습니다. 잠시 후 다시 시도해 주세요.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <SectionCard
      title="작업 이력"
      subtitle={`최근 ${AUDIT_RETENTION_DAYS}일까지 남습니다. 되돌리기는 관리자가 DD MASTER 작업에만 쓸 수 있습니다.`}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--muted-foreground)]">시작</span>
          <Input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} className="h-8 w-36 text-xs" />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--muted-foreground)]">끝</span>
          <Input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} className="h-8 w-36 text-xs" />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--muted-foreground)]">작업자</span>
          <Select value={who} onValueChange={setWho}>
            <SelectTrigger className="h-8 w-44 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>전체</SelectItem>
              {people.map((email) => <SelectItem key={email} value={email}>{email}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--muted-foreground)]">화면</span>
          <Select value={screen} onValueChange={setScreen}>
            <SelectTrigger className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>전체</SelectItem>
              {AUDIT_SCREENS.map((key) => <SelectItem key={key} value={key}>{auditScreenLabel(key)}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}새로 읽기
        </Button>
        {isOwner ? (
          <Button type="button" size="sm" onClick={() => void revert()} disabled={!chosen.length || busy} className="ml-auto">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />}
            선택 {chosen.length}건{preview ? ` · ${preview.applicable.toLocaleString("ko-KR")}칸` : ""} 되돌리기
          </Button>
        ) : null}
      </div>

      {preview && (preview.conflicted || preview.rowLevel) ? <p className="mt-2 text-xs text-[var(--muted-foreground)]">
        고른 칸 {preview.total.toLocaleString("ko-KR")}개 중 {preview.applicable.toLocaleString("ko-KR")}개를 되돌립니다.
        {preview.conflicted ? ` 이후 다른 사람이 고친 칸 ${preview.conflicted.toLocaleString("ko-KR")}개` : ""}
        {preview.rowLevel ? ` 행 추가·삭제라 되돌릴 수 없는 칸 ${preview.rowLevel.toLocaleString("ko-KR")}개` : ""}는 건너뜁니다.
      </p> : null}

      {truncated ? <div className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-xs text-[var(--foreground)]">
        <p>이 기간에 작업이 많아 최신 {max.toLocaleString("ko-KR")}건까지만 읽었습니다. 작업자·화면 필터는 읽어 온 것 안에서만 거릅니다.</p>
        {max < MAX_PAGE_SIZE
          ? <Button type="button" size="sm" variant="outline" className="mt-2" disabled={loading} onClick={() => setMax(Math.min(MAX_PAGE_SIZE, max * 2))}>
              {Math.min(MAX_PAGE_SIZE, max * 2).toLocaleString("ko-KR")}건까지 읽기
            </Button>
          : <p className="mt-1 text-[var(--muted-foreground)]">더 보려면 기간을 좁히세요.</p>}
      </div> : null}

      {message ? <p role="status" className="mt-3 text-sm font-medium text-[var(--foreground)]">{message}</p> : null}

      <div className="mt-4 overflow-x-auto">
        {visible.length === 0 ? (
          <p className="py-10 text-center text-sm text-[var(--muted-foreground)]">
            {loading ? "읽는 중입니다." : "이 조건에 남은 작업이 없습니다."}
          </p>
        ) : (
          <table className="w-full text-xs">
            <thead className="bg-[var(--muted)] text-left text-[var(--muted-foreground)]">
              <tr>
                {isOwner ? <th className="w-8 px-2 py-2" /> : null}
                <th className="whitespace-nowrap px-3 py-2">시각</th>
                <th className="whitespace-nowrap px-3 py-2">작업자</th>
                <th className="whitespace-nowrap px-3 py-2">작업</th>
                <th className="whitespace-nowrap px-3 py-2">화면</th>
                <th className="whitespace-nowrap px-3 py-2 text-right">변경</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((action) => (
                <Fragment key={action.id}>
                <tr className="border-t border-[var(--border)]">
                  {isOwner ? (
                    <td className="px-2 py-2">
                      <span title={isRevertableScreen(action.screen) ? undefined : "DD MASTER 작업만 되돌릴 수 있습니다"}>
                        <Checkbox checked={picked.has(action.id)} disabled={!isRevertableScreen(action.screen)}
                          onCheckedChange={() => toggle(action.id)} aria-label={`${action.name} 작업 선택`} />
                      </span>
                    </td>
                  ) : null}
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtDateFull(action.at)} {fmtTime(action.at)}</td>
                  <td className="whitespace-nowrap px-3 py-2">{action.name}</td>
                  <td className="whitespace-nowrap px-3 py-2"><Badge variant="outline">{auditKindLabel(action.kind)}</Badge></td>
                  <td className="whitespace-nowrap px-3 py-2 text-[var(--muted-foreground)]">{auditScreenLabel(action.screen)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    <button type="button" aria-expanded={expanded.has(action.id)} onClick={() => toggleExpanded(action.id)}
                      className="inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 hover:bg-[var(--muted)]">
                      <ChevronRight className={cn("size-3.5 transition-transform", expanded.has(action.id) && "rotate-90")} aria-hidden="true" />
                      {action.ch.length.toLocaleString("ko-KR")}칸
                    </button>
                  </td>
                </tr>
                {expanded.has(action.id) ? <tr className="border-t border-[var(--border)] bg-[var(--muted)]">
                  <td colSpan={isOwner ? 6 : 5} className="px-3 py-2">
                    <table className="w-full text-[11px]">
                      <thead className="text-[var(--muted-foreground)]">
                        <tr>
                          <th className="py-1 pr-3 text-left font-medium">대상</th>
                          <th className="py-1 pr-3 text-left font-medium">필드</th>
                          <th className="py-1 pr-3 text-left font-medium">이전</th>
                          <th className="py-1 text-left font-medium">이후</th>
                        </tr>
                      </thead>
                      <tbody>
                        {action.ch.slice(0, DETAIL_LIMIT).map((change, index) => <tr key={`${change.k}:${change.c}:${index}`} className="align-top">
                          <td className="py-0.5 pr-3">{targetLabel(action.screen, change.k)}</td>
                          <td className="py-0.5 pr-3 text-[var(--muted-foreground)]">{isRowChange(change) ? "행 전체" : change.c}</td>
                          <td className="py-0.5 pr-3 whitespace-pre-wrap break-all">{short(change.b) || "(빈 칸)"}</td>
                          <td className="py-0.5 whitespace-pre-wrap break-all">{short(change.a) || "(빈 칸)"}</td>
                        </tr>)}
                      </tbody>
                    </table>
                    {action.ch.length > DETAIL_LIMIT
                      ? <p className="mt-1 text-[var(--muted-foreground)]">외 {(action.ch.length - DETAIL_LIMIT).toLocaleString("ko-KR")}칸 더 있습니다.</p>
                      : null}
                  </td>
                </tr> : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </SectionCard>
  )
}
