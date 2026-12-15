import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react"
import { Check, ChevronUp, Download, ExternalLink, Loader2, Pencil, Plus, Trash2 } from "lucide-react"
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts"
import * as XLSX from "xlsx"

import { MaterialDeckSection } from "@/components/cards/MaterialDeck"
import { TsTrendCard } from "@/components/charts/TsTrendCard"
import { SectionCard } from "@/components/dashboard/SectionCard"
import { DataTable, type DataTableColumn } from "@/components/data-table/DataTable"
import { StatusBadge } from "@/components/data-table/StatusBadge"
import { PageHeader } from "@/components/layout/PageHeader"
import { Reveal } from "@/components/motion/Reveal"
import { Button } from "@/components/ui/button"
import { ShinyActionButton } from "@/components/ui/shiny-action-button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { materialsOf, tsMaterials } from "@/data/derive"
import { currentUserCanEditKey } from "@/data/auth"
import { fmtDate, toDate, tsRequester } from "@/data/format"
import { deleteRequestImage, requestImageUrl, uploadRequestImage, validateRequestImage } from "@/data/request-image"
import { httpsMaterialLink, MEMBERS, ownerDisplayName } from "@/data/schema"
import { type TsRecord, type TsState } from "@/data/sample"
import { saveTsRecords, useAppStore } from "@/store/useAppStore"

const ALL = "전체"
// 등록 단계는 쓰지 않는다(웹에서 접수하면 곧바로 처리중). 선택지는 처리중·완료 둘뿐이다.
const TS_STATES: TsState[] = ["처리중", "완료"]
const MAX_TS_PHOTOS = 6
const MAX_TS_IMAGE_SIZE = 20 * 1024 * 1024
type TsPhoto = NonNullable<TsRecord["photos"]>[number]

/** TS 번호는 합쳐질 수 있으므로 사진마다 독립된 Storage 폴더키를 쓴다. */
const newTsPhotoKey = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`

function TsRemoteImage({ path, alt }: { path: string; alt: string }) {
  const [url, setUrl] = useState("")
  useEffect(() => {
    let live = true
    setUrl("")
    void requestImageUrl(path).then((next) => { if (live) setUrl(next ?? "") })
    return () => { live = false }
  }, [path])
  return url
    ? <img src={url} alt={alt} className="size-20 rounded-[var(--radius)] object-cover" />
    : <span className="flex size-20 items-center justify-center rounded-[var(--radius)] bg-[var(--muted)] text-xs text-[var(--muted-foreground)]">불러오는 중…</span>
}

function TsPhotoField({ photos, editable, onChange, onNotice }: {
  photos: readonly TsPhoto[]
  editable: boolean
  onChange: (next: TsPhoto[]) => void
  onNotice: (message: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const photosRef = useRef(photos)
  const [working, setWorking] = useState(false)
  photosRef.current = photos

  const addFiles = async (files: File[]) => {
    if (!editable || working || !files.length) return
    setWorking(true)
    try {
      for (const file of files) {
        if (photosRef.current.length >= MAX_TS_PHOTOS) {
          onNotice("사진은 6장까지 붙일 수 있습니다.")
          break
        }
        const invalid = validateRequestImage(file, MAX_TS_IMAGE_SIZE)
        if (invalid) { onNotice(invalid); continue }
        const key = newTsPhotoKey()
        try {
          const paths = await uploadRequestImage(`ts-${key}`, file, { maxSourceBytes: MAX_TS_IMAGE_SIZE })
          const next = [...photosRef.current, { key, ...paths }]
          photosRef.current = next
          onChange(next)
        } catch (error) {
          onNotice(error instanceof Error ? error.message : "사진을 올리지 못했습니다.")
        }
      }
    } finally { setWorking(false) }
  }

  const removePhoto = (key: string) => {
    if (!editable || working) return
    if (!window.confirm("이 사진을 지울까요? 되돌릴 수 없습니다.")) return
    const next = photosRef.current.filter((item) => item.key !== key)
    photosRef.current = next
    onChange(next)
    void deleteRequestImage(`ts-${key}`).catch(() => undefined)
  }

  const dragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!editable || !event.dataTransfer.types.includes("Files")) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = "copy"
  }
  const drop = (event: DragEvent<HTMLDivElement>) => {
    if (!editable || !event.dataTransfer.types.includes("Files")) return
    event.preventDefault()
    event.stopPropagation()
    void addFiles(Array.from(event.dataTransfer.files))
  }

  if (!photos.length && !editable) return null
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] p-3" onDragOver={dragOver} onDragEnter={dragOver} onDrop={drop}>
      <div className="flex flex-wrap items-center gap-3">
        {photos.map((photo, index) => (
          <div key={photo.key} className="group relative">
            <button type="button" aria-label={`사진 ${index + 1} 원본 열기`} onClick={() => void requestImageUrl(photo.imagePath).then((url) => { if (url) window.open(url, "_blank", "noopener") })}>
              <TsRemoteImage path={photo.imageThumbPath} alt={`TS 사진 ${index + 1}`} />
            </button>
            {editable ? <button type="button" aria-label={`사진 ${index + 1} 삭제`} disabled={working} onClick={() => removePhoto(photo.key)} className="absolute right-1 top-1 rounded bg-[var(--background)] p-1 text-[var(--destructive)] shadow opacity-0 focus:opacity-100 group-hover:opacity-100 disabled:opacity-50"><Trash2 className="size-3.5" /></button> : null}
          </div>
        ))}
        {editable ? <>
          <input ref={inputRef} className="hidden" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => { void addFiles(Array.from(event.target.files ?? [])); event.target.value = "" }} />
          <Button type="button" size="sm" variant="outline" disabled={working || photos.length >= MAX_TS_PHOTOS} onClick={() => inputRef.current?.click()}>{working ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}사진 추가</Button>
        </> : null}
      </div>
      {editable ? <p className="mt-2 text-xs text-[var(--muted-foreground)]">사진을 끌어 놓아 추가할 수도 있습니다. ({photos.length}/{MAX_TS_PHOTOS})</p> : null}
    </div>
  )
}

// 기간 프리셋 id. 연도는 "y2026" 꼴로 데이터에서 만들어 붙인다.
const PERIOD_ALL = "all"
const MONTH_PRESETS = [
  { id: "m1", label: "최근 1개월", months: 1 },
  { id: "m3", label: "최근 3개월", months: 3 },
  { id: "m6", label: "최근 6개월", months: 6 },
] as const

/** 날짜를 YYYYMMDD 정수로 만든다. 시간대 경계 문제를 피하려고 시각을 쓰지 않는다. */
function dayKeyOf(date: Date): number {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate()
}

/** input[type=date] 값(YYYY-MM-DD)을 dayKey로. 형식이 아니면 null. */
function dayKeyOfInput(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  return Number(value.replace(/-/g, ""))
}

/**
 * 지금 걸린 기간을 dayKey 구간으로 돌려준다. 거를 필요가 없으면 null.
 * 직접 지정(from·to) 중 하나라도 값이 있으면 그쪽이 프리셋을 이긴다.
 */
function tsPeriodRange(preset: string, from: string, to: string): { start: number; end: number } | null {
  const fromKey = dayKeyOfInput(from)
  const toKey = dayKeyOfInput(to)
  if (from.trim() || to.trim()) {
    if (fromKey === null && toKey === null) return null
    return { start: fromKey ?? 0, end: toKey ?? 99999999 }
  }
  if (preset === PERIOD_ALL) return null
  const month = MONTH_PRESETS.find((item) => item.id === preset)
  if (month) {
    const today = new Date()
    // new Date(y, m - N, d)는 월말 넘침을 자동 보정한다(5/31의 3개월 전은 3/3).
    const start = new Date(today.getFullYear(), today.getMonth() - month.months, today.getDate())
    return { start: dayKeyOf(start), end: dayKeyOf(today) }
  }
  const year = Number(preset.replace(/^y/, ""))
  if (!Number.isFinite(year) || year <= 0) return null
  return { start: year * 10000 + 101, end: year * 10000 + 1231 }
}

/** 엑셀 파일명에 붙일 기간 조각. 한글과 공백을 쓰지 않는다. */
function tsPeriodSlug(preset: string, from: string, to: string): string {
  const fromKey = dayKeyOfInput(from)
  const toKey = dayKeyOfInput(to)
  if (from.trim() || to.trim()) {
    if (fromKey !== null && toKey !== null) return `${fromKey}-${toKey}`
    if (fromKey !== null) return `FROM${fromKey}`
    if (toKey !== null) return `TO${toKey}`
    return "ALL"
  }
  if (preset === PERIOD_ALL) return "ALL"
  const month = MONTH_PRESETS.find((item) => item.id === preset)
  if (month) return `M${month.months}`
  const year = Number(preset.replace(/^y/, ""))
  return Number.isFinite(year) && year > 0 ? `Y${year}` : "ALL"
}

// DD 마스터 상태 칩(ddStatusStyle)과 동일한 톤앤매너.
const TS_STATE_STYLE: Record<TsState, string> = {
  등록: "bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/30",
  처리중: "bg-amber-500/18 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/35",
  완료: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/30",
}
const TS_STATE_DOT: Record<TsState, string> = {
  등록: "bg-sky-500",
  처리중: "bg-amber-500",
  완료: "bg-emerald-500",
}

/** 정렬용 접수일. 날짜를 못 읽는 행은 맨 아래로 보낸다(R366). */
function tsReceivedTime(row: TsRecord): number {
  const date = toDate(row.receivedAt)
  return date ? date.getTime() : Number.NEGATIVE_INFINITY
}

function TsStateChip({ state }: { state: TsState }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[calc(var(--radius)-2px)] px-2 py-0.5 text-xs font-semibold ${TS_STATE_STYLE[state]}`}>
      <span aria-hidden="true" className={`size-1.5 rounded-full ${TS_STATE_DOT[state]}`} />{state}
    </span>
  )
}

interface TsStageCounts {
  received: number
  processing: number
  done: number
}

function TsStagePanel({ counts, activeState, onSelect }: {
  counts: TsStageCounts
  activeState: TsState | null
  onSelect: (state: TsState | null) => void
}) {
  const total = counts.received + counts.processing + counts.done
  const steps: { state: TsState | null; label: string; count: number; caption: string; dot: string }[] = [
    { state: null, label: ALL, count: total, caption: "모든 요청", dot: "bg-[var(--muted-foreground)]" },
    { state: "처리중", label: "처리중", count: counts.processing, caption: "분석·해결 진행", dot: TS_STATE_DOT.처리중 },
    { state: "완료", label: "완료", count: counts.done, caption: "결과 정리 완료", dot: TS_STATE_DOT.완료 },
  ]
  const chartData = total > 0
    ? [
        { name: "처리중", value: counts.processing, fill: "#f59e0b" },
        { name: "완료", value: counts.done, fill: "#10b981" },
      ]
    : [{ name: "데이터 없음", value: 1, fill: "var(--muted)" }]

  return (
    <Reveal className="h-full">
      <Card className="h-full">
        <CardHeader>
          <CardTitle>처리 단계</CardTitle>
          <CardDescription>단계를 선택하면 목록이 좁혀집니다</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col">
          <div className="flex flex-1 items-center gap-4">
            <div className="relative h-40 w-40 shrink-0" role="img" aria-label={`TS 처리 단계 분포, 전체 ${total}건`}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="value"
                    innerRadius={48}
                    outerRadius={70}
                    startAngle={90}
                    endAngle={-270}
                    paddingAngle={2}
                    stroke="var(--card)"
                    isAnimationActive={false}
                  >
                    {chartData.map((item) => <Cell key={item.name} fill={item.fill} />)}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <strong className="text-2xl font-semibold text-[var(--foreground)]">{total}건</strong>
                <span className="text-xs text-[var(--muted-foreground)]">전체</span>
              </div>
            </div>
            <ol className="min-w-0 flex-1 space-y-2" aria-label="TS 처리 단계">
              {steps.map((step) => {
                const active = activeState === step.state
                return (
                  <li key={step.label}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelect(step.state)}
                      className={`flex w-full items-center gap-3 rounded-[var(--radius)] border p-3 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] motion-reduce:transition-none ${active ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]" : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--accent)]"}`}
                    >
                      <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${step.dot}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{step.label}</span>
                        <span className={`block truncate text-xs ${active ? "text-[var(--primary-foreground)]" : "text-[var(--muted-foreground)]"}`}>{step.caption}</span>
                      </span>
                      <span className={`inline-flex shrink-0 items-center rounded-[calc(var(--radius)-2px)] border px-2.5 py-0.5 text-xs font-semibold ${active ? "border-transparent bg-[var(--secondary)] text-[var(--secondary-foreground)]" : "border-[var(--border)] text-[var(--foreground)]"}`}>{step.count}건</span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>
        </CardContent>
      </Card>
    </Reveal>
  )
}

interface FormValues {
  receivedAt: string
  subject: string
  fromDept: string
  from: string
  advisor: string
  relatedDepartment: string
  attn: string
  productionSite: string
  inquiry: string
  analysis: string
  causes: string
  action: string
  result: string
  state: TsState
  orderVolume: string
  attachment: string
  photos: TsPhoto[]
}

type ActionNotice = { tone: "success" | "error"; message: string }
type FormErrorKey = "receivedAt" | "subject" | "fromDept" | "from" | "advisor" | "attachment"
type FormErrors = Partial<Record<FormErrorKey, string>>

function localDate(): string {
  const today = new Date()
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
}

const initialForm = (): FormValues => ({
  receivedAt: localDate(),
  subject: "",
  fromDept: "",
  from: "",
  advisor: MEMBERS[0].name,
  relatedDepartment: "",
  attn: "",
  productionSite: "",
  inquiry: "",
  analysis: "",
  causes: "",
  action: "",
  result: "",
  state: "처리중",
  orderVolume: "",
  attachment: "",
  photos: [],
})

function nextTsId(rows: readonly TsRecord[]): string {
  const yy = String(new Date().getFullYear()).slice(2)
  const prefix = `TS${yy}-`
  const max = rows.reduce((v, r) => r.id.startsWith(prefix)
    ? Math.max(v, Number(r.id.slice(prefix.length)) || 0) : v, 0)
  return `${prefix}${String(max + 1).padStart(3, "0")}`
}

function exportTechnicalServices(rows: readonly TsRecord[], periodSlug: string): string {
  const exportRows = rows.map((row) => {
    const requester = tsRequester(row)
    return {
    "# T/S": row.id,
    Date: row.receivedAt,
    의뢰부서: requester.dept,
    From: requester.name,
    유관부서: row.relatedDepartment,
    Attn: row.attn,
    Advisor: row.advisor,
    Subject: row.subject,
    Inquiry: row.inquiry,
    Analysis: row.analysis,
    Causes: row.causes,
    Action: row.action,
    Result: row.result,
    생산처: row.productionSite,
    "Order Volume": row.orderVolume,
    상태: row.state,
    첨부: row.attachment ?? "",
  }
  })
  const worksheet = XLSX.utils.json_to_sheet(exportRows)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, "TS")
  const fileName = `Technical_Services_export_${periodSlug}_${localDate().replace(/-/g, "")}.xlsx`
  XLSX.writeFile(workbook, fileName, { compression: true })
  return fileName
}

const textareaClassName = "flex min-h-28 w-full resize-y rounded-[var(--radius)] border border-[var(--input)] bg-transparent px-3 py-2 text-sm text-[var(--foreground)] shadow-sm outline-none transition-colors placeholder:text-[var(--muted-foreground)] focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"

function DetailRows({ rows }: { rows: ReadonlyArray<readonly [string, string]> }) {
  const filled = rows.filter(([, value]) => Boolean(value && value.trim()))
  if (!filled.length) return null
  return (
    <dl className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)]">
      {filled.map(([label, value]) => (
        <div key={label} className="grid gap-1 border-b border-[var(--border)] p-4 last:border-b-0 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-xs font-semibold text-[var(--muted-foreground)]">{label}</dt>
          <dd className="whitespace-pre-wrap text-sm leading-6 text-[var(--foreground)]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function DetailSection({ id, title, rows }: { id: string; title: string; rows: ReadonlyArray<readonly [string, string]> }) {
  if (!rows.some(([, value]) => Boolean(value && value.trim()))) return null
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="mb-3 text-sm font-semibold text-[var(--foreground)]">{title}</h3>
      <DetailRows rows={rows} />
    </section>
  )
}

/** 편집 진입 시 legacy `from`(부서+이름 혼합)을 의뢰 부서·이름으로 분리해 둔다. */
function withRequesterSplit(record: TsRecord): TsRecord {
  if ((record.fromDept ?? "").trim()) return record
  const { dept, name } = tsRequester(record)
  if (!dept) return record
  return { ...record, fromDept: dept, from: name }
}

function TsDetailDialog({ record, startInEdit, onOpenChange, onSave, onDelete, onPhotosChange }: {
  record: TsRecord | null
  startInEdit: boolean
  onOpenChange: (open: boolean) => void
  onSave: (record: TsRecord) => void
  onDelete: (record: TsRecord) => void
  onPhotosChange: (recordId: string, photos: TsPhoto[]) => void
}) {
  const canEdit = currentUserCanEditKey("ts")
  const [editing, setEditing] = useState(startInEdit)
  const [draft, setDraft] = useState<TsRecord | null>(record ? withRequesterSplit(record) : record)
  const [error, setError] = useState<string | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const savedTimer = useRef<number | null>(null)

  // 다른 행을 열 때만 편집 상태를 초기화한다. 사진 즉시 저장은 같은 행 객체를 갱신한다.
  useEffect(() => {
    setDraft(record ? withRequesterSplit(record) : record)
    setEditing(startInEdit)
    setError(null)
  }, [record?.id, startInEdit])

  // 저장 완료 표시 타이머는 팝업이 닫혀도 남지 않도록 정리한다.
  useEffect(() => () => { if (savedTimer.current) window.clearTimeout(savedTimer.current) }, [])

  const attachment = httpsMaterialLink(record?.attachment)
  const setField = <K extends keyof TsRecord>(key: K, value: TsRecord[K]) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current))
  const changePhotos = (next: TsPhoto[]) => {
    if (!record || !canEdit) return
    setField("photos", next)
    onPhotosChange(record.id, next)
  }

  const handleSave = () => {
    if (!draft) return
    if (!draft.subject.trim()) { setError("Subject 건명을 입력해 주세요."); return }
    if (!draft.receivedAt.trim()) { setError("접수일을 입력해 주세요."); return }
    const normalizedAttachment = httpsMaterialLink(draft.attachment)
    if (draft.attachment && draft.attachment.trim() && !normalizedAttachment) {
      setError("첨부는 https://로 시작하는 SharePoint 공유 링크여야 합니다."); return
    }
    onSave({
      ...draft,
      subject: draft.subject.trim(),
      fromDept: (draft.fromDept ?? "").trim(),
      from: draft.from.trim(),
      relatedDepartment: draft.relatedDepartment.trim(),
      attn: draft.attn.trim(),
      advisor: draft.advisor.trim(),
      productionSite: draft.productionSite.trim(),
      orderVolume: draft.orderVolume.trim(),
      inquiry: draft.inquiry.trim(),
      analysis: draft.analysis.trim(),
      causes: draft.causes.trim(),
      action: draft.action.trim(),
      result: draft.result.trim(),
      attachment: normalizedAttachment,
    })
    setError(null)
    // 저장이 먹혔다는 걸 눈으로 확인할 수 있게 잠깐 완료 상태를 보여준 뒤 보기 모드로 돌아간다.
    setJustSaved(true)
    if (savedTimer.current) window.clearTimeout(savedTimer.current)
    savedTimer.current = window.setTimeout(() => {
      setJustSaved(false)
      setEditing(false)
      savedTimer.current = null
    }, 900)
  }

  return (
    <Dialog open={Boolean(record)} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        {record && draft ? (
          <>
            <DialogHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2"><StatusBadge status={record.state} /><span className="text-xs font-medium text-[var(--muted-foreground)]">{record.id}</span></div>
                {editing ? null : (
                  <Button type="button" size="sm" variant="outline" className="mr-8" onClick={() => setEditing(true)}><Pencil aria-hidden="true" />수정</Button>
                )}
              </div>
              <DialogTitle className="pt-2">{editing ? "TS 수정" : record.subject}</DialogTitle>
              <DialogDescription>접수일 {fmtDate(record.receivedAt)}</DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-6">
              {editing ? (
                <div className="space-y-5">
                  {error ? <p role="alert" className="rounded-[var(--radius)] border border-[var(--destructive)] px-3 py-2 text-xs text-[var(--destructive)]">{error}</p> : null}
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    <div className="space-y-2"><Label htmlFor="ts-edit-received">접수일</Label><Input id="ts-edit-received" type="date" value={draft.receivedAt} onChange={(e) => setField("receivedAt", e.target.value)} /></div>
                    <div className="space-y-2 sm:col-span-2"><Label htmlFor="ts-edit-subject">Subject 건명</Label><Input id="ts-edit-subject" value={draft.subject} onChange={(e) => setField("subject", e.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-edit-from-dept">의뢰 부서</Label><Input id="ts-edit-from-dept" value={draft.fromDept ?? ""} onChange={(e) => setField("fromDept", e.target.value)} placeholder="예: 사업4부 1팀" /></div>
                    <div className="space-y-2"><Label htmlFor="ts-edit-from">요청자 이름</Label><Input id="ts-edit-from" value={draft.from} onChange={(e) => setField("from", e.target.value)} placeholder="예: 이인옥" /></div>
                    <div className="space-y-2"><Label htmlFor="ts-edit-dept">유관부서</Label><Input id="ts-edit-dept" value={draft.relatedDepartment} onChange={(e) => setField("relatedDepartment", e.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-edit-attn">수신자 Attn</Label><Input id="ts-edit-attn" value={draft.attn} onChange={(e) => setField("attn", e.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-edit-advisor">담당 Advisor</Label><Input id="ts-edit-advisor" value={draft.advisor} onChange={(e) => setField("advisor", e.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-edit-site">생산처</Label><Input id="ts-edit-site" value={draft.productionSite} onChange={(e) => setField("productionSite", e.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-edit-state">상태</Label><Select value={draft.state} onValueChange={(v) => setField("state", v as TsState)}><SelectTrigger id="ts-edit-state"><SelectValue /></SelectTrigger><SelectContent>{TS_STATES.map((state) => <SelectItem key={state} value={state}>{state}</SelectItem>)}</SelectContent></Select></div>
                    <div className="space-y-2"><Label htmlFor="ts-edit-volume">발주량</Label><Input id="ts-edit-volume" value={draft.orderVolume} onChange={(e) => setField("orderVolume", e.target.value)} /></div>
                    <div className="space-y-2 sm:col-span-2 xl:col-span-3"><Label htmlFor="ts-edit-attachment">첨부 SharePoint 링크</Label><Input id="ts-edit-attachment" type="url" placeholder="https://" value={draft.attachment ?? ""} onChange={(e) => setField("attachment", e.target.value)} /></div>
                  </div>
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="space-y-2"><Label htmlFor="ts-edit-inquiry">의뢰 내용 Inquiry</Label><textarea id="ts-edit-inquiry" className={textareaClassName} value={draft.inquiry} onChange={(e) => setField("inquiry", e.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-edit-analysis">현황 분석 Analysis</Label><textarea id="ts-edit-analysis" className={textareaClassName} value={draft.analysis} onChange={(e) => setField("analysis", e.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-edit-causes">원인 Causes</Label><textarea id="ts-edit-causes" className={textareaClassName} value={draft.causes} onChange={(e) => setField("causes", e.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-edit-action">해결 방안 Action</Label><textarea id="ts-edit-action" className={textareaClassName} value={draft.action} onChange={(e) => setField("action", e.target.value)} /></div>
                    <div className="space-y-2 lg:col-span-2"><Label htmlFor="ts-edit-result">결과 Result</Label><textarea id="ts-edit-result" className={textareaClassName} value={draft.result} onChange={(e) => setField("result", e.target.value)} /></div>
                  </div>
                  <TsPhotoField photos={draft.photos ?? []} editable={canEdit} onChange={changePhotos} onNotice={setError} />
                  {canEdit ? <p className="text-xs text-[var(--muted-foreground)]">사진은 고르는 즉시 저장됩니다. 취소를 눌러도 사진은 되돌아가지 않습니다.</p> : null}
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" disabled={justSaved} onClick={() => { setDraft(withRequesterSplit(record)); setEditing(false); setError(null) }}>취소</Button>
                    <Button
                      type="button"
                      disabled={justSaved}
                      aria-live="polite"
                      onClick={handleSave}
                      className={justSaved
                        ? "bg-[var(--status-normal,#10b981)] text-white animate-[save-pop_0.45s_ease-out] motion-reduce:animate-none"
                        : "transition-transform duration-150 active:scale-[0.96] motion-reduce:transition-none"}
                    >
                      {justSaved ? <><Check aria-hidden="true" />저장됨</> : "저장"}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <DetailSection id="ts-detail-people" title="의뢰 주체" rows={[["의뢰 부서", tsRequester(record).dept], ["요청자 이름", tsRequester(record).name], ["유관부서", record.relatedDepartment], ["수신자 Attn", record.attn], ["담당 Advisor", ownerDisplayName(record.advisor)]]} />
                  <DetailSection id="ts-detail-workflow" title="Trouble shooting 내용" rows={[["의뢰 내용", record.inquiry], ["현황 분석", record.analysis], ["원인", record.causes], ["해결 방안", record.action], ["결과", record.result]]} />
                  <DetailSection id="ts-detail-etc" title="상태·기타" rows={[["생산처", record.productionSite], ["발주량", record.orderVolume]]} />
                  <TsPhotoField photos={record.photos ?? []} editable={false} onChange={() => undefined} onNotice={setError} />
                  {attachment ? <Button asChild className="w-full"><a href={attachment} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />SharePoint에서 열기</a></Button> : null}
                  {/* 삭제는 닫기(X)와 멀리 떨어진 우측 맨 아래에 둔다 — 실수로 눌리지 않게. */}
                  <div className="flex justify-end border-t border-[var(--border)] pt-4">
                    <Button
                      type="button"
                      variant="outline"
                      className="border-[var(--destructive)] text-[var(--destructive)] hover:bg-[var(--destructive)] hover:text-[var(--destructive-foreground)]"
                      onClick={() => onDelete(record)}
                    >
                      <Trash2 aria-hidden="true" />이 건 삭제
                    </Button>
                  </div>
                </>
              )}
            </DialogBody>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

export function TS() {
  const canEditTs = currentUserCanEditKey("ts")
  const rows = useAppStore((state) => state.ts)
  const materialsManual = useAppStore((state) => state.materialsManual)
  const materialItems = useMemo(() => materialsOf("TS", tsMaterials(rows), materialsManual), [materialsManual, rows])
  const peopleOptions = useMemo(() => {
    const set = new Set<string>()
    const push = (value?: string) => value?.split("/").map((part) => part.trim()).filter(Boolean).forEach((part) => set.add(part))
    rows.forEach((row) => { push(row.advisor); push(row.from) })
    MEMBERS.forEach((member) => set.add(member.name))
    return [...set].sort((a, b) => a.localeCompare(b, "ko-KR"))
  }, [rows])
  const [activeState, setActiveState] = useState<TsState | null>(null)
  const [search, setSearch] = useState("")
  const [selectedRow, setSelectedRow] = useState<TsRecord | null>(null)
  const [openInEdit, setOpenInEdit] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState<FormValues>(initialForm)
  const [formErrors, setFormErrors] = useState<FormErrors>({})
  const [exporting, setExporting] = useState(false)
  const [actionNotice, setActionNotice] = useState<ActionNotice | null>(null)

  // 기간 필터. 프리셋과 직접 지정을 따로 들고, 직접 지정에 값이 있으면 그쪽이 이긴다.
  // 되맞추는 useEffect를 두지 않는다(R297).
  const [period, setPeriod] = useState<string>(PERIOD_ALL)
  const [periodFrom, setPeriodFrom] = useState("")
  const [periodTo, setPeriodTo] = useState("")

  // 데이터에 실제로 있는 연도만 버튼으로 세운다. 최신 연도가 왼쪽이다.
  const yearOptions = useMemo(() => {
    const set = new Set<number>()
    rows.forEach((row) => {
      const date = toDate(row.receivedAt)
      if (date) set.add(date.getFullYear())
    })
    return [...set].sort((left, right) => right - left)
  }, [rows])
  const periodCustom = Boolean(periodFrom.trim() || periodTo.trim())

  const counts = useMemo(() => ({
    received: rows.filter((row) => row.state === "등록").length,
    processing: rows.filter((row) => row.state === "처리중").length,
    done: rows.filter((row) => row.state === "완료").length,
  }), [rows])
  const filteredRows = useMemo(() => {
    const query = search.normalize("NFKC").trim().toLocaleLowerCase("ko-KR")
    const range = tsPeriodRange(period, periodFrom, periodTo)
    const matched = rows.filter((row) => {
      if (range) {
        const date = toDate(row.receivedAt)
        // 접수일을 못 읽는 행은 어느 기간에도 속하지 않는다. 기간을 걸면 빠진다.
        if (!date) return false
        const key = dayKeyOf(date)
        if (key < range.start || key > range.end) return false
      }
      if (activeState && row.state !== activeState) return false
      if (!query) return true
      return [row.subject, row.from, tsRequester(row).dept, row.advisor, row.inquiry]
        .some((value) => value.normalize("NFKC").toLocaleLowerCase("ko-KR").includes(query))
    })
    // 최근 접수일이 맨 위다. 세 탭이 이 배열 하나를 쓴다(R366).
    return matched.sort((left, right) => {
      const gap = tsReceivedTime(right) - tsReceivedTime(left)
      if (gap !== 0) return gap
      // 같은 날이면 번호가 큰 쪽이 위다.
      return right.id.localeCompare(left.id, "en")
    })
  }, [activeState, period, periodFrom, periodTo, rows, search])
  const columns: DataTableColumn<TsRecord>[] = [
    { id: "id", header: "# T/S", accessor: (r) => r.id, headerClassName: "w-24" },
    { id: "receivedAt", header: "Date", accessor: (r) => r.receivedAt, cell: (r) => fmtDate(r.receivedAt), headerClassName: "w-28" },
    { id: "fromDept", header: "의뢰 부서", accessor: (r) => tsRequester(r).dept, cell: (r) => tsRequester(r).dept || "—", headerClassName: "w-36" },
    { id: "subject", header: "Subject", accessor: (r) => r.subject, headerClassName: "w-80" },
    { id: "analysis", header: "Analysis", accessor: (r) => r.analysis, cell: (r) => r.analysis || "—", headerClassName: "w-64" },
    { id: "action", header: "Action", accessor: (r) => r.action, cell: (r) => r.action || "—", headerClassName: "w-64" },
    { id: "productionSite", header: "CO", accessor: (r) => r.productionSite, cell: (r) => r.productionSite || "—", headerClassName: "w-32" },
    {
      id: "state",
      header: "상태",
      accessor: (r) => r.state,
      headerClassName: "w-32",
      // 목록에서 바로 처리중/완료를 바꾼다. 행 클릭(상세 열기)과 겹치지 않게 전파를 멈춘다.
      cell: (record) => (
        <div onClick={(event) => event.stopPropagation()}>
          <Select value={record.state} onValueChange={(value) => changeRowState(record, value as TsState)}>
            <SelectTrigger className="h-8 w-full" aria-label={`${record.id} 상태 변경`}>
              <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${TS_STATE_DOT[record.state]}`} />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TS_STATES.map((state) => <SelectItem key={state} value={state}><TsStateChip state={state} /></SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      ),
    },
    {
      id: "manage",
      header: "관리",
      accessor: () => "",
      sortable: false,
      headerClassName: "w-28",
      // 행 클릭(상세 열기)과 겹치지 않도록 버튼에서 이벤트 전파를 멈춘다.
      cell: (record) => (
        <div className="flex items-center gap-1" onClick={(event) => event.stopPropagation()}>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={`${record.id} 수정`}
            onClick={() => { setSelectedRow(record); setOpenInEdit(true) }}
          >
            <Pencil aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-[var(--destructive)] hover:bg-[var(--destructive)] hover:text-[var(--destructive-foreground)]"
            aria-label={`${record.id} 삭제`}
            onClick={() => deleteRow(record)}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ]

  const setField = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
    if (key === "receivedAt" || key === "subject" || key === "fromDept" || key === "from" || key === "advisor" || key === "attachment") {
      setFormErrors((current) => ({ ...current, [key]: undefined }))
    }
  }

  const changeRowState = (record: TsRecord, state: TsState) => {
    if (record.state === state) return
    const next = useAppStore.getState().ts.map((row) => (row.id === record.id ? { ...row, state } : row))
    saveTsRecords(next)
    setSelectedRow((current) => (current && current.id === record.id ? { ...current, state } : current))
    setActionNotice({ tone: "success", message: `${record.id} 상태를 ${state}(으)로 변경했습니다.` })
  }

  const saveRow = (updated: TsRecord) => {
    const next = useAppStore.getState().ts.map((row) => (row.id === updated.id ? updated : row))
    saveTsRecords(next)
    setSelectedRow(updated)
    setActionNotice({ tone: "success", message: `${updated.id} 수정 내용을 저장했습니다. 팀원 화면에 실시간 반영됩니다.` })
  }

  const savePhotos = (recordId: string, photos: TsPhoto[]) => {
    const next = useAppStore.getState().ts.map((row) => (row.id === recordId ? { ...row, photos } : row))
    saveTsRecords(next)
    setSelectedRow((current) => (current && current.id === recordId ? { ...current, photos } : current))
  }

  const deleteRow = (record: TsRecord) => {
    if (!window.confirm(`${record.id} · ${record.subject}\n\n이 TS 건을 삭제할까요? 되돌릴 수 없습니다.`)) return
    const next = useAppStore.getState().ts.filter((row) => row.id !== record.id)
    saveTsRecords(next)
    ;(record.photos ?? []).forEach((photo) => { void deleteRequestImage(`ts-${photo.key}`).catch(() => undefined) })
    setSelectedRow(null)
    setOpenInEdit(false)
    setActionNotice({ tone: "success", message: `${record.id} 건을 삭제했습니다.` })
  }

  const exportRows = () => {
    setExporting(true)
    setActionNotice(null)
    try {
      const fileName = exportTechnicalServices(filteredRows, tsPeriodSlug(period, periodFrom, periodTo))
      setActionNotice({ tone: "success", message: `${fileName} 새 파일 다운로드를 시작했습니다.` })
    } catch (error) {
      setActionNotice({ tone: "error", message: error instanceof Error ? error.message : "TS 엑셀을 내보내지 못했습니다." })
    } finally {
      setExporting(false)
    }
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const errors: FormErrors = {}
    if (!form.receivedAt.trim()) errors.receivedAt = "접수일을 입력해 주세요."
    if (!form.subject.trim()) errors.subject = "Subject 건명을 입력해 주세요."
    if (!form.fromDept.trim()) errors.fromDept = "의뢰 부서를 입력해 주세요."
    if (!form.from.trim()) errors.from = "요청자를 입력해 주세요."
    if (!form.advisor.trim()) errors.advisor = "담당자를 입력해 주세요."
    const attachment = httpsMaterialLink(form.attachment)
    if (form.attachment.trim() && !attachment) errors.attachment = "https://로 시작하는 SharePoint 공유 링크를 입력해 주세요."
    setFormErrors(errors)
    if (Object.keys(errors).length) return

    // 화면이 들고 있던 rows가 아니라 지금 저장 값으로 번호와 목록을 만든다. 다른 저장 경로와 같다.
    const latest = useAppStore.getState().ts
    const newRow: TsRecord = {
      id: nextTsId(latest),
      receivedAt: form.receivedAt,
      subject: form.subject.trim(),
      fromDept: form.fromDept.trim(),
      from: form.from.trim(),
      relatedDepartment: form.relatedDepartment.trim(),
      attn: form.attn.trim(),
      advisor: form.advisor,
      inquiry: form.inquiry.trim(),
      analysis: form.analysis.trim(),
      causes: form.causes.trim(),
      action: form.action.trim(),
      result: form.result.trim(),
      productionSite: form.productionSite.trim(),
      orderVolume: form.orderVolume.trim(),
      attachment,
      ...(form.photos.length ? { photos: form.photos } : {}),
      state: form.state,
      source: "web",
      // 신규 뱃지 판정용(R341). 접수일은 사람이 과거로 고를 수 있어 쓸 수 없다.
      // 엑셀 들여오기(mergeTsRecords)에는 찍지 않는다. 찍으면 옛 행 전부가 신규가 된다.
      createdAt: new Date().toISOString(),
    }
    saveTsRecords([newRow, ...latest])
    setForm(initialForm())
    setFormOpen(false)
  }

  return (
    <section className="min-w-0 space-y-6">
      <PageHeader
        title="TS 관리"
        subtitle="Technical Service 등록부터 Trouble shooting 결과까지 웹에서 관리합니다."
        actions={(
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" disabled={exporting || filteredRows.length === 0} onClick={exportRows}>
              <Download aria-hidden="true" />
              {exporting ? "내보내는 중" : "엑셀 내보내기"}
            </Button>
          </div>
        )}
      />

      <MaterialDeckSection kind="TS" title="TS 자료 덱" description="사고사례·Trouble shooting 자료" emptyMessage="SETTING에서 TS 엑셀을 업로드하면 사고사례가 카드로 표시됩니다." items={materialItems} allowAdd={false} visibleCards={7} hideBadges deepPerspective />

      {actionNotice ? (
        <p role={actionNotice.tone === "error" ? "alert" : "status"} aria-live="polite" className={`rounded-[var(--radius)] border px-4 py-3 text-sm ${actionNotice.tone === "error" ? "border-[var(--destructive)] text-[var(--destructive)]" : "border-[var(--border)] bg-[var(--muted)] text-[var(--foreground)]"}`}>
          {actionNotice.message}
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2"><TsTrendCard ts={rows} /></div>
        <aside className="xl:col-span-1"><TsStagePanel counts={counts} activeState={activeState} onSelect={setActiveState} /></aside>
      </div>

      {formOpen ? (
      <Reveal delay={75}>
        <Card className="border-[var(--primary)] bg-[var(--accent)]/40 shadow-lg ring-1 ring-[var(--ring)]">
            <CardContent id="ts-intake-form" className="pt-4">
              <form className="space-y-7" noValidate onSubmit={submit}>
                <datalist id="ts-people">{peopleOptions.map((person) => <option key={person} value={person} />)}</datalist>
                <fieldset>
                  <legend className="mb-3 text-sm font-semibold text-[var(--foreground)]">필수 항목</legend>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="space-y-2"><Label htmlFor="ts-received-at">접수일 <span aria-hidden="true" className="text-[var(--destructive)]">*</span></Label><Input id="ts-received-at" type="date" required aria-invalid={Boolean(formErrors.receivedAt) || undefined} aria-describedby={formErrors.receivedAt ? "ts-received-at-error" : undefined} value={form.receivedAt} onChange={(event) => setField("receivedAt", event.target.value)} />{formErrors.receivedAt ? <p id="ts-received-at-error" role="alert" className="text-xs text-[var(--destructive)]">{formErrors.receivedAt}</p> : null}</div>
                    <div className="space-y-2"><Label htmlFor="ts-subject">Subject 건명 <span aria-hidden="true" className="text-[var(--destructive)]">*</span></Label><Input id="ts-subject" required value={form.subject} aria-invalid={Boolean(formErrors.subject) || undefined} aria-describedby={formErrors.subject ? "ts-subject-error" : undefined} onChange={(event) => setField("subject", event.target.value)} placeholder="의뢰 건명을 입력하세요" />{formErrors.subject ? <p id="ts-subject-error" role="alert" className="text-xs text-[var(--destructive)]">{formErrors.subject}</p> : null}</div>
                    <div className="space-y-2"><Label htmlFor="ts-from-dept">의뢰 부서 <span aria-hidden="true" className="text-[var(--destructive)]">*</span></Label><Input id="ts-from-dept" required value={form.fromDept} aria-invalid={Boolean(formErrors.fromDept) || undefined} aria-describedby={formErrors.fromDept ? "ts-from-dept-error" : undefined} onChange={(event) => setField("fromDept", event.target.value)} placeholder="예: 사업4부 1팀" />{formErrors.fromDept ? <p id="ts-from-dept-error" role="alert" className="text-xs text-[var(--destructive)]">{formErrors.fromDept}</p> : null}</div>
                    <div className="space-y-2"><Label htmlFor="ts-from">요청자 이름 <span aria-hidden="true" className="text-[var(--destructive)]">*</span></Label><Input id="ts-from" list="ts-people" required value={form.from} aria-invalid={Boolean(formErrors.from) || undefined} aria-describedby={formErrors.from ? "ts-from-error" : undefined} onChange={(event) => setField("from", event.target.value)} placeholder="예: 이인옥" />{formErrors.from ? <p id="ts-from-error" role="alert" className="text-xs text-[var(--destructive)]">{formErrors.from}</p> : null}</div>
                    <div className="space-y-2"><Label htmlFor="ts-advisor">담당 Advisor <span aria-hidden="true" className="text-[var(--destructive)]">*</span></Label><Input id="ts-advisor" list="ts-people" required value={form.advisor} aria-invalid={Boolean(formErrors.advisor) || undefined} aria-describedby={formErrors.advisor ? "ts-advisor-error" : undefined} onChange={(event) => setField("advisor", event.target.value)} />{formErrors.advisor ? <p id="ts-advisor-error" role="alert" className="text-xs text-[var(--destructive)]">{formErrors.advisor}</p> : null}</div>
                  </div>
                </fieldset>

                <fieldset>
                  <legend className="mb-3 text-sm font-semibold text-[var(--foreground)]">의뢰 정보 <span className="text-xs font-normal text-[var(--muted-foreground)]">선택</span></legend>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    <div className="space-y-2"><Label htmlFor="ts-related-department">유관부서</Label><Input id="ts-related-department" value={form.relatedDepartment} onChange={(event) => setField("relatedDepartment", event.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-attn">수신자 Attn</Label><Input id="ts-attn" value={form.attn} onChange={(event) => setField("attn", event.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-production-site">생산처</Label><Input id="ts-production-site" value={form.productionSite} onChange={(event) => setField("productionSite", event.target.value)} /></div>
                  </div>
                </fieldset>

                <fieldset>
                  <legend className="mb-3 text-sm font-semibold text-[var(--foreground)]">Trouble shooting 내용 <span className="text-xs font-normal text-[var(--muted-foreground)]">선택 · 의뢰 → 분석 → 원인 → 해결 → 결과</span></legend>
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="space-y-2"><Label htmlFor="ts-inquiry">의뢰 내용 Inquiry</Label><textarea id="ts-inquiry" className={textareaClassName} value={form.inquiry} onChange={(event) => setField("inquiry", event.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-analysis">현황 분석 Analysis</Label><textarea id="ts-analysis" className={textareaClassName} value={form.analysis} onChange={(event) => setField("analysis", event.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-causes">원인 Causes</Label><textarea id="ts-causes" className={textareaClassName} value={form.causes} onChange={(event) => setField("causes", event.target.value)} /></div>
                    <div className="space-y-2"><Label htmlFor="ts-action">해결 방안 Action</Label><textarea id="ts-action" className={textareaClassName} value={form.action} onChange={(event) => setField("action", event.target.value)} /></div>
                    <div className="space-y-2 lg:col-span-2"><Label htmlFor="ts-result">결과 Result</Label><textarea id="ts-result" className={textareaClassName} value={form.result} onChange={(event) => setField("result", event.target.value)} /></div>
                  </div>
                </fieldset>

                <fieldset>
                  <legend className="mb-3 text-sm font-semibold text-[var(--foreground)]">상태·기타</legend>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    <div className="space-y-2"><Label htmlFor="ts-state">상태</Label><Select value={form.state} onValueChange={(value) => setField("state", value as TsState)}><SelectTrigger id="ts-state"><SelectValue /></SelectTrigger><SelectContent>{TS_STATES.map((state) => <SelectItem key={state} value={state}>{state}</SelectItem>)}</SelectContent></Select></div>
                    <div className="space-y-2"><Label htmlFor="ts-order-volume">발주량</Label><Input id="ts-order-volume" value={form.orderVolume} onChange={(event) => setField("orderVolume", event.target.value)} placeholder="예: 약 40만장 연속 오더" /></div>
                    <div className="space-y-2"><Label htmlFor="ts-attachment">첨부 SharePoint 링크</Label><Input id="ts-attachment" type="url" value={form.attachment} onChange={(event) => setField("attachment", event.target.value)} placeholder="https://" aria-invalid={Boolean(formErrors.attachment) || undefined} aria-describedby="ts-attachment-hint ts-attachment-error" /><p id="ts-attachment-hint" className="text-xs text-[var(--muted-foreground)]">Teams의 SharePoint 공유 링크를 붙여 넣으세요.</p>{formErrors.attachment ? <p id="ts-attachment-error" role="alert" className="text-xs text-[var(--destructive)]">{formErrors.attachment}</p> : null}</div>
                  </div>
                </fieldset>

                {canEditTs || form.photos.length ? (
                <fieldset>
                  <legend className="mb-3 text-sm font-semibold text-[var(--foreground)]">사진 <span className="text-xs font-normal text-[var(--muted-foreground)]">선택 · 최대 6장</span></legend>
                  <TsPhotoField photos={form.photos} editable={canEditTs} onChange={(next) => setField("photos", next)} onNotice={(message) => setActionNotice({ tone: "error", message })} />
                  <p className="mt-2 text-xs text-[var(--muted-foreground)]">사진은 고르는 즉시 올라갑니다. 등록하지 않고 나가면 쓰이지 않습니다.</p>
                </fieldset>
                ) : null}

                <div className="flex justify-start"><Button type="submit">등록</Button></div>
              </form>
            </CardContent>
        </Card>
      </Reveal>
      ) : null}

      <SectionCard
        title="TS 목록"
        subtitle={`현재 보기 ${filteredRows.length}건`}
        contentClassName="p-0"
        actions={(
          <ShinyActionButton
            tone="violet"
            size="sm"
            rounded="full"
            iconMotion={formOpen ? "none" : "rotate"}
            icon={formOpen ? <ChevronUp aria-hidden="true" /> : <Plus aria-hidden="true" />}
            aria-expanded={formOpen}
            aria-controls="ts-intake-form"
            onClick={() => setFormOpen((open) => !open)}
          >{formOpen ? "접기" : "신규 등록 입력"}</ShinyActionButton>
        )}
      >
        <DataTable
          columns={columns}
          rows={filteredRows}
          getRowId={(row) => row.id}
          pageSize={10}
          resizableColumns
          fitContainer
          storageKey="ts-list-v4"
          fillToPageSize
          onRowClick={(record) => { setSelectedRow(record); setOpenInEdit(false) }}
          toolbar={(
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <Tabs value={activeState ?? ALL} onValueChange={(value) => setActiveState(value === ALL ? null : value as TsState)}>
                  <TabsList aria-label="TS 상태 필터">
                    {[ALL, ...TS_STATES].map((state) => <TabsTrigger key={state} value={state}>{state}</TabsTrigger>)}
                  </TabsList>
                </Tabs>
                <Input className="lg:max-w-sm" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Subject · 요청자 · 담당 · 의뢰 내용 검색" aria-label="TS 목록 검색" />
              </div>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="TS 기간 필터">
                <span className="text-xs font-semibold text-[var(--muted-foreground)]">기간</span>
                {[{ id: PERIOD_ALL, label: ALL }, ...MONTH_PRESETS.map((item) => ({ id: item.id as string, label: item.label as string })), ...yearOptions.map((year) => ({ id: `y${year}`, label: String(year) }))].map((option) => {
                  const active = !periodCustom && period === option.id
                  return (
                    <Button
                      key={option.id}
                      type="button"
                      size="sm"
                      variant={active ? "default" : "outline"}
                      aria-pressed={active}
                      onClick={() => { setPeriod(option.id); setPeriodFrom(""); setPeriodTo("") }}
                    >{option.label}</Button>
                  )
                })}
                <span aria-hidden="true" className="mx-1 h-5 w-px bg-[var(--border)]" />
                <Input
                  className="h-8 w-[9.5rem] text-xs"
                  type="date"
                  value={periodFrom}
                  max={periodTo || undefined}
                  onChange={(event) => setPeriodFrom(event.target.value)}
                  aria-label="기간 시작일"
                />
                <span aria-hidden="true" className="text-xs text-[var(--muted-foreground)]">~</span>
                <Input
                  className="h-8 w-[9.5rem] text-xs"
                  type="date"
                  value={periodTo}
                  min={periodFrom || undefined}
                  onChange={(event) => setPeriodTo(event.target.value)}
                  aria-label="기간 종료일"
                />
                {periodCustom ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => { setPeriod(PERIOD_ALL); setPeriodFrom(""); setPeriodTo("") }}
                  >기간 해제</Button>
                ) : null}
              </div>
            </div>
          )}
        />
      </SectionCard>
      <TsDetailDialog
        record={selectedRow}
        startInEdit={openInEdit}
        onOpenChange={(open) => { if (!open) { setSelectedRow(null); setOpenInEdit(false) } }}
        onSave={saveRow}
        onDelete={deleteRow}
        onPhotosChange={savePhotos}
      />
    </section>
  )
}
