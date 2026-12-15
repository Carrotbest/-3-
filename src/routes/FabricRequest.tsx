/**
 * FABRIC REQUEST — 통합원단부 1팀이 보내는 소싱 의뢰 원장.
 *
 * 엑셀 소싱 차트(27열 4밴드)를 웹으로 옮긴 화면이다. 엑셀에서 한 셀에 "1. / 2. / 3."으로
 * 눌러 담던 옵션을 스타일 병합 블럭 안의 옵션 라인으로 푼다.
 * 옵션 라인 하나가 나중에 DD MASTER 행 하나와 1대1로 연결된다(R104 예정).
 *
 * 행 높이는 사용자가 조절하되 글자 길이에 따라 자동으로 늘리지는 않는다.
 * 넘치는 셀 안에서만 세로 스크롤한다.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { FlPerfMark } from "@/components/fabric/PerfBadge"
import { Archive, ChevronDown, ChevronRight, ClipboardPaste, Copy, Download, Eraser, Flame, ImagePlus, Loader2, Pencil, Plus, Redo2, RotateCcw, Rows3, Scissors, Search, Trash2, Undo2, Upload, X } from "lucide-react"
import * as XLSX from "xlsx"
import { useNavigate, useSearchParams } from "react-router-dom"
import { buildRequestStyleFromAnalysis, hasLiveRequestLink } from "@/data/analysis-to-request"
import { CONSTRUCTIONS, matchConstruction } from "@/data/constructions"
import { DD_COMPANY_OPTIONS, matchCompany } from "@/data/dd-workflow"
import { currentUserCanEditKey, useAuthStore } from "@/data/auth"
import { buildFabricLedger } from "@/data/fabric-ledger"
import { applyRequestLinks, clearRequestLinksByLineId, ddRecordsByLineId, ensureRequestLineIds, liveRequestLineIds, requestDdStatus } from "@/data/request-link"
import { isDroppedStage, isFlCompletedStage, requestProcessStage, type ProcessStage } from "@/data/request-process-stage"
import { ALL_BOARDS, ARCHIVE_VIEW, appendRequestHistory, boardEvent, boardKindColor, buildBoardArchive, canDeleteBoard, canEditTeam1Only, canLinkDdProcess, canManageBoard, closeBoard, migrateChartsToBoards, nextBoardSeq, removeBoardWithStyles, reopenBoard, resultOf } from "@/data/request-board"
import type { AuditKind } from "@/data/audit"

import { ProcessStageChip } from "@/components/request/ProcessStageChip"
import { ReadOnlyBanner } from "@/components/layout/ReadOnlyBanner"
import { AnalysisImportDialog } from "@/components/request/AnalysisImportDialog"
import { DdCandidateDialog } from "@/components/request/DdCandidateDialog"
import { ProcessStageDialog } from "@/components/request/ProcessStageDialog"
import { RequestBoardHeader } from "@/components/request/RequestBoardHeader"
import { RequestBoardCloseDialog } from "@/components/request/RequestBoardCloseDialog"
import { BoardDeleteDialog } from "@/components/request/BoardDeleteDialog"
import { RequestArchiveView } from "@/components/request/RequestArchiveView"
import { MoveStyleDialog, RequestBoardDialog, type RequestBoardValues } from "@/components/request/RequestBoardDialog"
import { Button } from "@/components/ui/button"
import { CenterFlash } from "@/components/ui/CenterFlash"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { ColumnFilterMenu } from "@/components/data-table/ColumnFilterMenu"
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { ShinyActionButton } from "@/components/ui/shiny-action-button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { FillHandle, selectionShadow, type CellMove, type CellRect, type CellRef } from "@/components/data-table/grid-selection"
import { downloadBlob } from "@/data/dd-export"
import { deleteRequestImage, loadExportImages, requestImageUrl, uploadRequestImage, validateRequestImage } from "@/data/request-image"
import { buildRequestWorkbook, mergeRequestStyles, parseRequestWorkbook, requestTemplateFileName } from "@/data/request-template"
import { applyOptionPlan, buildOptionWorkbook, optionSheetFileName, parseOptionWorkbook, planOptionUpdate, type OptionPlan } from "@/data/request-option-sheet"
import { parseTsvGrid, tsvCell } from "@/data/range-tsv"
import { MEMBERS, REQUEST_RESULTS, styleRemarkText, type AnalysisRequest, type DevRecord, type RequestArchive, type RequestBoard, type RequestOption, type RequestResult, type RequestStyle } from "@/data/schema"
import { loadViewGroups, loadViewNumbers, saveViewPref } from "@/data/view-prefs"
import { saveAnalysisRequests, saveRequestArchive, saveRequestBoards, saveRequests, saveRequestsAndBoards, useAppStore, writeDevelopmentRecords } from "@/store/useAppStore"
import { dragScrollSpeed, dragScrollStep } from "@/lib/drag-scroll"
import { attachGridClipboard } from "@/lib/grid-clipboard"
import { useViewportAnchor } from "@/lib/useViewportAnchor"

// ─────────────────────────────────────────────── 열 정의

type ColumnScope = "style" | "option"

interface RequestColumn {
  id: string
  label: string
  width: number
  scope: ColumnScope
  align?: "center" | "right"
}

interface RequestGroup {
  key: string
  label: string
  color: string
  columns: readonly RequestColumn[]
}

/** 좌측 고정 열. 사진과 Garment No.는 가로 스크롤에서도 남는다. */
const FIXED_COLUMNS: readonly RequestColumn[] = [
  { id: "image", label: "사진", width: 88, scope: "style", align: "center" },
  { id: "garmentNo", label: "Garment No.", width: 120, scope: "style" },
]

const COLUMN_GROUPS: readonly RequestGroup[] = [
  { key: "original", label: "ORIGINAL", color: "var(--chart-1)", columns: [
    { id: "brand", label: "Brand", width: 100, scope: "style" },
    { id: "contents", label: "Contents", width: 150, scope: "style" },
    { id: "origConstruction", label: "Cons.", width: 120, scope: "style" },
    { id: "origWeight", label: "Weight", width: 80, scope: "style", align: "right" },
  ] },
  { key: "analysis", label: "분석", color: "var(--chart-2)", columns: [
    { id: "yarnAnalysis", label: "Yarn analysis", width: 180, scope: "style" },
    { id: "devConstruction", label: "Cons.(개발)", width: 120, scope: "style" },
    { id: "analyst", label: "분석 담당", width: 90, scope: "style" },
    { id: "comment", label: "Comment", width: 160, scope: "style" },
  ] },
  { key: "request", label: "의뢰", color: "var(--chart-3)", columns: [
    { id: "requester", label: "의뢰자", width: 90, scope: "style" },
    { id: "developer", label: "개발 담당", width: 90, scope: "style" },
    { id: "result", label: "결과", width: 76, scope: "style", align: "center" },
  ] },
  // R388. URGENT와 개발 POINT(devPlan)를 의뢰 밴드에서 옮겨 왔다. 필드명은 그대로다.
  { key: "development", label: "개발", color: "var(--req-band-development)", columns: [
    { id: "urgent", label: "URGENT", width: 64, scope: "style", align: "center" },
    { id: "devPlan", label: "개발요청", width: 200, scope: "style" },
    { id: "keyPoint", label: "Key point", width: 180, scope: "style" },
    { id: "teamOpinion", label: "3팀 의견", width: 200, scope: "style" },
  ] },
  { key: "option", label: "옵션", color: "var(--warning)", columns: [
    { id: "optNo", label: "Opt", width: 50, scope: "option", align: "center" },
    { id: "yarnDetail", label: "Yarn Detail", width: 180, scope: "option" },
    // 원단 FULL DETAIL을 원사, 조직, 중량으로 나눈 열. 조직은 목록에서만 고른다.
    { id: "construction", label: "Cons.", width: 130, scope: "option" },
    { id: "weight", label: "W'T", width: 64, scope: "option", align: "right" },
    { id: "color", label: "Color", width: 120, scope: "option" },
    { id: "dyeingMethod", label: "Dyeing", width: 90, scope: "option" },
    // R423. 가공(PRINT, BRUSH)과 편직 사양(FEEDER STP)을 한 칸에 적는다. 자유 입력이다.
    { id: "finish", label: "Finish", width: 140, scope: "option" },
    // R291에서 스타일 단위로 옮겼다. 옵션 사이에 세로로 병합된 한 칸이 되고, 여러 줄 기록을 받는다.
    { id: "remark", label: "Remark", width: 220, scope: "style" },
    // R389. 옵션마다 개발처가 다를 수 있어 스타일이 아니라 옵션 단위다. 목록은 DD와 공유한다.
    { id: "co", label: "CO", width: 76, scope: "option", align: "center" },
    // 보기 전용 두 열. DD 행의 tech.requestLink를 읽어 계산하며 요청 데이터나 엑셀 양식에는 없다.
    { id: "ddStage", label: "공정", width: 96, scope: "option", align: "center" },
    { id: "ddLink", label: "FL no.", width: 150, scope: "option" },
  ] },
]

const ACTION_WIDTH = 72
/** 보기 전용 안내 문구. 저장 차단 알림도 같은 문장으로 쓴다(R295). */
const READ_ONLY_HINT = "전체 탭은 보기 전용입니다. 고치려면 위에서 보드 탭을 고르십시오."
/** 엑셀 행 머리처럼 왼쪽 끝에 붙는 행 번호 칸. 너비 조절 대상이 아니라 상수로 둔다. */
const ROW_NO_WIDTH = 44
const STYLE_ROW_HEIGHT = 84
const OPTION_ROW_HEIGHT = 28
const ADD_ROW_HEIGHT = 24
const MIN_COLUMN_WIDTH = 56
/** 완료(FL#) 또는 종료(DROP·REJECT) 칸 배경. 선택 강조보다 약해야 해서 연하게 쓴다. */
const CLOSED_CELL_BG = "bg-[color-mix(in_srgb,var(--muted-foreground)_14%,var(--card))] text-[var(--muted-foreground)]"
const COL_WIDTHS_KEY = "fabric.request.colWidths"
const OPEN_GROUPS_KEY = "fabric.request.openGroups"
const ROW_HEIGHTS_KEY = "fabric.request.rowHeights"
const HIDDEN_COLS_KEY = "fabric.request.hiddenCols"
const MAX_ROW_HEIGHT = 800

const ALL_COLUMNS = [...FIXED_COLUMNS, ...COLUMN_GROUPS.flatMap((group) => group.columns)]
const BOARD_COLUMN: RequestColumn = { id: "boardName", label: "보드", width: 120, scope: "style" }
const KO_COLLATOR_NUMERIC = new Intl.Collator("ko-KR", { numeric: true })
const COLUMN_IDS = new Set(ALL_COLUMNS.map((column) => column.id))
const GROUP_COLUMNS = COLUMN_GROUPS.flatMap((group) => group.columns)
/** 숨김 기본값. loadViewGroups가 여기에 있는 키만 되살리므로 모든 열을 적어 둬야 한다. */
const DEFAULT_HIDDEN: Record<string, boolean> = Object.fromEntries(GROUP_COLUMNS.map((column) => [column.id, false]))

type GroupKey = (typeof COLUMN_GROUPS)[number]["key"]
const ALL_OPEN = Object.fromEntries(COLUMN_GROUPS.map((group) => [group.key, true])) as Record<string, boolean>

/** 열 너비는 사용자가 끌어 조절하고 브라우저에 남는다. 손상된 값은 기본 너비로 되돌린다. */
function loadColumnWidths(): Record<string, number> {
  const defaults = Object.fromEntries(ALL_COLUMNS.map((column) => [column.id, column.width]))
  if (typeof window === "undefined") return defaults
  try {
    const raw = window.localStorage.getItem(COL_WIDTHS_KEY)
    if (!raw) return defaults
    const stored = JSON.parse(raw) as Record<string, unknown>
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return defaults
    Object.entries(stored).forEach(([id, width]) => {
      if (COLUMN_IDS.has(id) && typeof width === "number" && Number.isFinite(width) && width >= MIN_COLUMN_WIDTH) defaults[id] = width
    })
  } catch {
    // 저장소를 못 쓰면 기본 너비로 간다.
  }
  return defaults
}

function saveColumnWidths(widths: Record<string, number>): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(COL_WIDTHS_KEY, JSON.stringify(widths))
  } catch {
    // 저장 못해도 이번 세션의 조절은 유지된다.
  }
}

function loadOpenGroups(): Record<string, boolean> {
  if (typeof window === "undefined") return { ...ALL_OPEN }
  try {
    const raw = window.localStorage.getItem(OPEN_GROUPS_KEY)
    if (!raw) return { ...ALL_OPEN }
    const stored = JSON.parse(raw) as Record<string, unknown>
    const next = { ...ALL_OPEN }
    Object.entries(stored).forEach(([key, value]) => {
      if (key in next && typeof value === "boolean") next[key] = value
    })
    return next
  } catch {
    return { ...ALL_OPEN }
  }
}

// ─────────────────────────────────────────────── 행 모델

type Line =
  | { kind: "style"; style: RequestStyle }
  | { kind: "option"; style: RequestStyle; option: RequestOption }

type StageFilter = "전체" | "분석" | "개발"
type SortKey = "seq" | "requester" | "developer" | "analyst"
type SearchScope = "board" | "all"

/**
 * 클릭 지점에 띄우는 확인 상자(R294).
 * 브라우저 기본 confirm 은 창 맨 위 가운데에 떠서 표 아래쪽을 누르면 시선이 멀리 간다.
 * 좌표는 누른 지점이고 `danger`는 지우는 동작에만 준다.
 */
interface ConfirmPrompt {
  x: number
  y: number
  message: string
  confirmLabel: string
  danger: boolean
  run: () => void
}

const SORT_LABEL: Record<SortKey, string> = {
  seq: "순번",
  requester: "의뢰자",
  developer: "개발 담당",
  analyst: "분석 담당",
}

/**
 * 개발 담당은 여러 명을 `/`로 적는다(R391). 저장할 때 조각마다 앞뒤 공백을 떼고 빈 조각을 버린다.
 * 검사해서 거부하지는 않는다. 거부하면 붙여넣기가 조용히 비어 원인을 못 찾는다.
 */
const splitMembers = (value: string): string[] => value.split("/").map((name) => name.trim()).filter(Boolean)
const normalizeMembers = (value: string): string => splitMembers(value).join("/")

const newId = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`

const blankStyle = (): RequestStyle => {
  const reqId = newId()
  return {
    reqId,
    chart: "",
    stage: "분석",
    seq: 0,
    garmentNo: "",
    brand: "",
    contents: "",
    origConstruction: "",
    origWeight: "",
    yarnAnalysis: "",
    devConstruction: "",
    comment: "",
    analyst: "",
    urgent: false,
    requester: "",
    developer: "",
    devPlan: "",
    keyPoint: "",
    teamOpinion: "",
    options: blankOptions(reqId),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

/** 옵션 번호는 삭제 후에도 1부터 다시 매긴다. optId는 그 번호를 따라간다. */
const renumber = (reqId: string, options: RequestOption[]): RequestOption[] =>
  options.map((option, index) => ({ ...option, no: index + 1, optId: `${reqId}#${index + 1}` }))

const blankOption = (reqId: string, no: number): RequestOption => ({
  optId: `${reqId}#${no}`,
  lineId: crypto.randomUUID(),
  no,
  yarnDetail: "",
  construction: "",
  weight: "",
  co: "",
  color: "",
  dyeingMethod: "",
  finish: "",
})

/** 새 스타일은 옵션 4줄로 시작한다(R370, 2026-10-29 박향근 확정). */
const DEFAULT_OPTION_COUNT = 4
const blankOptions = (reqId: string, count = DEFAULT_OPTION_COUNT): RequestOption[] =>
  Array.from({ length: count }, (_, index) => blankOption(reqId, index + 1))

const text = (value: string | number | undefined): string =>
  value === undefined || value === "" ? "" : String(value)

const OPTION_CHANGE_LABEL: Record<string, string> = {
  yarnDetail: "YARN DETAIL",
  construction: "CONS",
  weight: "W'T",
  color: "COLOR",
  dyeingMethod: "DYEING METHOD",
  finish: "FINISH",
  co: "CO",
}

const replaceText = (source: string, find: string, replacement: string, matchCase: boolean): string => {
  if (!find) return source
  if (matchCase) return source.split(find).join(replacement)
  return source.replace(new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), replacement)
}

// ─────────────────────────────────────────────── 사진

/** Storage 경로를 다운로드 URL로 바꾼다. requestImageUrl이 모듈 캐시를 갖고 있어 경로당 한 번만 나간다. */
function useRequestImageUrl(path: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!path) {
      setUrl(null)
      return
    }
    let alive = true
    void requestImageUrl(path).then((value) => {
      if (alive) setUrl(value)
    })
    return () => {
      alive = false
    }
  }, [path])
  return url
}

interface ImageCellProps {
  style: RequestStyle
  readOnly: boolean
  onUploaded: (paths: { imagePath: string; imageThumbPath: string }) => void
  onOpen: () => void
  onDelete: (anchor: { x: number; y: number }) => void
}

function ImageCell({ style, readOnly, onUploaded, onOpen, onDelete: deleteImage }: ImageCellProps) {
  const thumbUrl = useRequestImageUrl(style.imageThumbPath)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)

  const pick = async (file: File | undefined) => {
    if (!file) return
    if (readOnly) {
      // 보기 전용에서는 올려도 기록에서 거부된다. Storage에는 파일만 남기지 않는다.
      setError("보기 전용입니다. 보드 탭을 골라 주세요.")
      return
    }
    const invalid = validateRequestImage(file)
    if (invalid) {
      setError(invalid)
      return
    }
    setError(null)
    setBusy(true)
    try {
      const paths = await uploadRequestImage(style.reqId, file)
      onUploaded(paths)
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "사진을 올리지 못했습니다.")
    } finally {
      setBusy(false)
    }
  }

  /**
   * 끌어 놓기로 사진을 받는다. 파일 여러 개를 놓으면 첫 장만 쓴다.
   * `onDragOver`에서 `preventDefault`를 해야 브라우저가 놓기를 허용한다. 안 하면 파일이 새 탭으로 열린다.
   */
  const dragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (readOnly || busy || !event.dataTransfer.types.includes("Files")) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = "copy"
    if (!dropping) setDropping(true)
  }
  const dragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    // 자식 요소로 들어갈 때도 leave가 오므로 칸 밖으로 나간 경우만 끈다.
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setDropping(false)
  }
  const drop = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return
    event.preventDefault()
    event.stopPropagation()
    setDropping(false)
    if (busy) return
    void pick(event.dataTransfer.files?.[0])
  }

  return (
    <div
      onDragOver={dragOver}
      onDragEnter={dragOver}
      onDragLeave={dragLeave}
      onDrop={drop}
      className={`group relative flex h-full w-full flex-col items-center justify-center gap-0.5 rounded ${dropping ? "outline outline-2 outline-[var(--primary)] -outline-offset-2 bg-[color-mix(in_srgb,var(--primary)_10%,transparent)]" : ""}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(event) => {
          void pick(event.target.files?.[0])
          event.target.value = ""
        }}
      />
      {busy ? (
        <Loader2 className="size-4 animate-spin text-[var(--muted-foreground)]" aria-label="사진 올리는 중" />
      ) : thumbUrl ? (
        <>
          {!readOnly ? (
            <button
              type="button"
              aria-label="사진 삭제"
              title="사진 삭제"
              onMouseDown={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onClick={(event) => { event.stopPropagation(); deleteImage({ x: event.clientX, y: event.clientY }) }}
              className="absolute right-0.5 top-0.5 z-20 inline-flex size-4 items-center justify-center rounded border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] opacity-0 shadow-sm transition-opacity hover:bg-[var(--destructive)] hover:text-white group-hover:opacity-100"
            >
              <Trash2 className="size-2.5" />
            </button>
          ) : null}
          <button type="button" className="min-h-0 flex-1" title="크게 보기" onClick={onOpen}>
            <img src={thumbUrl} alt={`${style.garmentNo || "의뢰"} garment 사진`} className="h-full w-full rounded object-cover" />
          </button>
          <button
            type="button"
            disabled={readOnly}
            title={readOnly ? "보기 전용입니다." : "눌러서 고르거나 사진을 끌어 놓으세요"}
            onClick={() => inputRef.current?.click()}
            className="text-[9px] text-[var(--muted-foreground)] underline-offset-2 hover:underline disabled:opacity-50"
          >
            교체
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={readOnly}
          title={readOnly ? "보기 전용입니다." : "눌러서 고르거나 사진을 끌어 놓으세요"}
          onClick={() => inputRef.current?.click()}
          className="flex h-full w-full flex-col items-center justify-center gap-0.5 rounded border border-dashed border-[var(--border)] text-[10px] text-[var(--muted-foreground)] hover:bg-[var(--muted)] disabled:opacity-50 disabled:hover:bg-transparent"
        >
          <ImagePlus className="size-3.5" />
          {dropping ? "놓으세요" : "사진 추가"}
        </button>
      )}
      {error ? <span className="px-0.5 text-center text-[9px] leading-tight text-[var(--destructive)]">{error}</span> : null}
    </div>
  )
}

// ─────────────────────────────────────────────── 편집 모달

interface EditorProps {
  open: boolean
  draft: RequestStyle | null
  ownerOptions: string[]
  boardName: string
  onClose: () => void
  onSave: (style: RequestStyle) => void
}

function RequestEditor({ open, draft, ownerOptions, boardName, onClose, onSave }: EditorProps) {
  const [value, setValue] = useState<RequestStyle | null>(draft)

  useEffect(() => {
    setValue(draft)
  }, [draft])

  if (!value) return null

  const set = <K extends keyof RequestStyle>(key: K, next: RequestStyle[K]) =>
    setValue((current) => (current ? { ...current, [key]: next } : current))

  const setOption = (index: number, key: "yarnDetail" | "construction" | "color" | "dyeingMethod" | "finish" | "co", next: string) =>
    setValue((current) => {
      if (!current) return current
      return { ...current, options: current.options.map((option, i) => (i === index ? { ...option, [key]: next } : option)) }
    })
  const setOptionWeight = (index: number, raw: string) =>
    setValue((current) => {
      if (!current) return current
      const weight: number | "" = raw === "" ? "" : Number(raw)
      return { ...current, options: current.options.map((option, i) => (i === index ? { ...option, weight } : option)) }
    })

  const field = (label: string, node: ReactNode) => (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-medium text-[var(--muted-foreground)]">{label}</span>
      {node}
    </label>
  )

  const areaClass = "h-16 rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs"

  const memberSelect = (label: string, key: "analyst") =>
    field(label, (
      <Select value={value[key] || "__none"} onValueChange={(next) => set(key, next === "__none" ? "" : next)}>
        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="선택" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none">미지정</SelectItem>
          {ownerOptions.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
        </SelectContent>
      </Select>
    ))

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{draft && draft.garmentNo ? `의뢰 수정 — ${draft.garmentNo}` : "신규 의뢰"}</DialogTitle>
        </DialogHeader>
        <DialogBody className="max-h-[70vh] overflow-y-auto">
          <div className="grid grid-cols-4 gap-3">
            {field("보드", <Input className="h-8 text-xs" value={boardName} readOnly />)}
            {field("단계", (
              <Select value={value.stage} onValueChange={(next) => set("stage", next as RequestStyle["stage"])}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="분석">분석</SelectItem>
                  <SelectItem value="개발">개발</SelectItem>
                </SelectContent>
              </Select>
            ))}
            {field("순번", (
              <Input className="h-8 text-xs" type="number" value={value.seq || ""} onChange={(event) => set("seq", Number(event.target.value) || 0)} />
            ))}
            {field("Garment No.", (
              <Input className="h-8 text-xs" value={value.garmentNo} onChange={(event) => set("garmentNo", event.target.value)} />
            ))}
            {field("Brand", <Input className="h-8 text-xs" value={value.brand} onChange={(event) => set("brand", event.target.value)} />)}
            {field("Contents", <Input className="h-8 text-xs" value={value.contents} onChange={(event) => set("contents", event.target.value)} />)}
            {field("Cons.", <Input className="h-8 text-xs" value={value.origConstruction} onChange={(event) => set("origConstruction", event.target.value)} />)}
            {field("Weight (g/m2)", (
              <Input
                className="h-8 text-xs"
                type="number"
                value={value.origWeight === "" ? "" : value.origWeight}
                onChange={(event) => set("origWeight", event.target.value === "" ? "" : Number(event.target.value))}
              />
            ))}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            {field("Yarn analysis", <textarea className={areaClass} value={value.yarnAnalysis} onChange={(event) => set("yarnAnalysis", event.target.value)} />)}
            {field("Cons.(개발)", <textarea className={areaClass} value={value.devConstruction} onChange={(event) => set("devConstruction", event.target.value)} />)}
            {field("Comment", <textarea className={areaClass} value={value.comment} onChange={(event) => set("comment", event.target.value)} />)}
          </div>

          <div className="mt-4 grid grid-cols-4 items-end gap-3">
            <label className="flex items-center gap-2 text-xs">
              <Checkbox checked={value.urgent} onCheckedChange={(next) => set("urgent", next === true)} />
              <span className="font-medium">URGENT</span>
            </label>
            {field("의뢰자 (1팀)", <Input className="h-8 text-xs" value={value.requester} onChange={(event) => set("requester", event.target.value)} />)}
            {field("개발 담당", (
              <>
                <Input
                  className="h-8 text-xs"
                  list="request-developer-suggest"
                  placeholder="여러 명이면 / 로 구분"
                  value={value.developer}
                  onChange={(event) => set("developer", event.target.value)}
                />
                <datalist id="request-developer-suggest">{ownerOptions.map((name) => <option key={name} value={name} />)}</datalist>
              </>
            ))}
            {memberSelect("분석 담당", "analyst")}
          </div>

          <div className="mt-4 rounded border border-[var(--border)] p-3">
            <p className="mb-2 text-xs font-semibold">개발</p>
            <div className="grid gap-3">
              {field("개발요청", <textarea className="h-20 w-full rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs" placeholder="무엇을 개발해 달라는 요청인지 적습니다" value={value.devPlan} onChange={(event) => set("devPlan", event.target.value)} />)}
              {field("Key point", <textarea className="h-20 w-full rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs" placeholder="이 개발에서 반드시 맞춰야 할 점을 적습니다" value={value.keyPoint ?? ""} onChange={(event) => set("keyPoint", event.target.value)} />)}
              {field("3팀 의견", <textarea className="h-20 w-full rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs" placeholder="보드 작성이 끝난 뒤 원단 R&D팀이 적는 칸입니다. 지금 비워 둬도 됩니다" value={value.teamOpinion ?? ""} onChange={(event) => set("teamOpinion", event.target.value)} />)}
            </div>
          </div>

          <div className="mt-3">
            {field("Remark", <textarea className="h-20 w-full rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs" placeholder="스타일 코멘트. 여러 줄로 적습니다" value={styleRemarkText(value)} onChange={(event) => set("remark", event.target.value)} />)}
          </div>

          <div className="mt-5 rounded border border-[var(--border)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2">
              <span className="text-xs font-semibold">옵션 {value.options.length}건</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setValue((current) => current
                  ? { ...current, options: renumber(current.reqId, [...current.options, blankOption(current.reqId, current.options.length + 1)]) }
                  : current)}
              >
                <Plus className="size-3.5" />옵션 추가
              </Button>
            </div>
            {value.options.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-[var(--muted-foreground)]">
                옵션을 추가하면 라인이 생깁니다. 라인 하나가 DD MASTER 한 행과 짝이 됩니다.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {value.options.map((option, index) => (
                  <div key={option.optId} className="grid grid-cols-[36px_minmax(0,1.4fr)_140px_64px_minmax(0,1fr)_90px_120px_90px_44px] items-center gap-2 px-3 py-2">
                    <span className="text-center text-xs font-semibold text-[var(--muted-foreground)]">{option.no}</span>
                    <Input className="h-8 text-xs" placeholder="Yarn Detail" value={option.yarnDetail} onChange={(event) => setOption(index, "yarnDetail", event.target.value)} />
                    <Select value={option.construction || "__none"} onValueChange={(next) => setOption(index, "construction", next === "__none" ? "" : next)}>
                      <SelectTrigger className="h-8 text-xs" aria-label={`옵션 ${option.no} Cons.`}><SelectValue placeholder="Cons." /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">선택 안함</SelectItem>
                        {option.construction && !CONSTRUCTIONS.includes(option.construction) ? <SelectItem value={option.construction}>(목록 외) {option.construction}</SelectItem> : null}
                        {CONSTRUCTIONS.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Input className="h-8 text-right text-xs" type="number" min="0" placeholder="W'T" aria-label={`옵션 ${option.no} W'T`} value={option.weight ?? ""} onChange={(event) => setOptionWeight(index, event.target.value)} />
                    <Input className="h-8 text-xs" placeholder="Color" value={option.color} onChange={(event) => setOption(index, "color", event.target.value)} />
                    <Input className="h-8 text-xs" placeholder="Dyeing" value={option.dyeingMethod} onChange={(event) => setOption(index, "dyeingMethod", event.target.value)} />
                    <Input className="h-8 text-xs" placeholder="Finish" value={option.finish ?? ""} onChange={(event) => setOption(index, "finish", event.target.value)} />
                    <Select value={option.co || "__none"} onValueChange={(next) => setOption(index, "co", next === "__none" ? "" : next)}>
                      <SelectTrigger className="h-8 text-xs" aria-label={`옵션 ${option.no} CO`}><SelectValue placeholder="CO" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">선택 안함</SelectItem>
                        {DD_COMPANY_OPTIONS.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`옵션 ${option.no} 삭제`}
                      onClick={() => setValue((current) => current
                        ? { ...current, options: renumber(current.reqId, current.options.filter((_, i) => i !== index)) }
                        : current)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>취소</Button>
          <Button type="button" onClick={() => onSave({ ...value, updatedAt: new Date().toISOString() })}>저장</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─────────────────────────────────────────────── 사진 크게 보기

function PreviewDialog({ style, onClose }: { style: RequestStyle | null; onClose: () => void }) {
  const url = useRequestImageUrl(style?.imagePath)
  return (
    <Dialog open={style !== null} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{style?.garmentNo || "garment 사진"}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {url ? (
            <img src={url} alt={`${style?.garmentNo ?? ""} garment 사진`} className="max-h-[70vh] w-full object-contain" />
          ) : (
            <p className="py-10 text-center text-sm text-[var(--muted-foreground)]">사진을 불러오는 중입니다.</p>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

// ─────────────────────────────────────────────── 셀 편집

type EditKind = "text" | "area" | "number" | "member" | "suggest" | "construction" | "company" | "result" | "toggle" | null

/** 1팀만 고칠 수 있다(2026-11-23 박향근 확정). Remark와 결과 열. */
const TEAM1_ONLY_COLUMNS = new Set(["remark", "result"])

/** 더블클릭으로 고칠 수 있는 열과 그 입력 방식. 사진과 옵션 번호는 자동 값이라 막는다. */
function editKindOf(columnId: string, team1: boolean): EditKind {
  if (!team1 && TEAM1_ONLY_COLUMNS.has(columnId)) return null
  switch (columnId) {
    case "garmentNo": case "brand": case "origConstruction": case "devConstruction":
    case "requester": case "color": case "dyeingMethod": case "finish":
      return "text"
    case "contents": case "yarnAnalysis": case "comment":
    case "devPlan": case "keyPoint": case "teamOpinion":
    case "yarnDetail": case "remark":
      return "area"
    case "origWeight": case "weight":
      return "number"
    case "analyst":
      return "member"
    case "developer":
      return "suggest"
    case "construction":
      return "construction"
    case "co":
      return "company"
    case "result":
      return "result"
    case "urgent":
      return "toggle"
    default:
      return null
  }
}

interface CellEditorProps {
  kind: Exclude<EditKind, "toggle" | null>
  initial: string
  members: string[]
  onCommit: (value: string, move?: CellMove, fillRange?: boolean) => void
  onCancel: () => void
}

/** 셀 안에서 바로 고친다. Enter 저장, Esc 취소, 포커스가 빠져도 저장한다. */
function CellEditor({ kind, initial, members, onCommit, onCancel }: CellEditorProps) {
  const [value, setValue] = useState(initial)
  const done = useRef(false)

  const commit = (move?: CellMove, fillRange?: boolean) => {
    if (done.current) return
    done.current = true
    onCommit(value, move, fillRange)
  }
  const cancel = () => {
    if (done.current) return
    done.current = true
    onCancel()
  }

  if (kind === "member") {
    return (
      <Select
        defaultOpen
        value={value || "__none"}
        onValueChange={(next) => { done.current = true; onCommit(next === "__none" ? "" : next) }}
      >
        <SelectTrigger className="h-7 w-full text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none">미지정</SelectItem>
          {members.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
        </SelectContent>
      </Select>
    )
  }

  if (kind === "construction") {
    // 표기 통일용 목록이라 자유 입력을 받지 않는다. 목록 밖 옛 값은 보이게만 남긴다.
    return (
      <Select
        defaultOpen
        value={value || "__none"}
        onValueChange={(next) => { done.current = true; onCommit(next === "__none" ? "" : next) }}
      >
        <SelectTrigger className="h-7 w-full text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none">선택 안함</SelectItem>
          {value && !CONSTRUCTIONS.includes(value) ? <SelectItem value={value}>(목록 외) {value}</SelectItem> : null}
          {CONSTRUCTIONS.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
        </SelectContent>
      </Select>
    )
  }

  if (kind === "company") {
    // 개발처는 세 값뿐이다. DD와 같은 목록을 쓴다.
    return (
      <Select
        defaultOpen
        value={value || "__none"}
        onValueChange={(next) => { done.current = true; onCommit(next === "__none" ? "" : next) }}
      >
        <SelectTrigger className="h-7 w-full text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none">선택 안함</SelectItem>
          {value && !DD_COMPANY_OPTIONS.includes(value as (typeof DD_COMPANY_OPTIONS)[number]) ? <SelectItem value={value}>(목록 외) {value}</SelectItem> : null}
          {DD_COMPANY_OPTIONS.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
        </SelectContent>
      </Select>
    )
  }

  if (kind === "result") {
    return <Select defaultOpen value={value || "진행중"} onValueChange={(next) => { done.current = true; onCommit(next) }}><SelectTrigger className="h-7 w-full text-xs"><SelectValue /></SelectTrigger><SelectContent>{REQUEST_RESULTS.map((result) => <SelectItem key={result} value={result}>{result}</SelectItem>)}</SelectContent></Select>
  }

  const shared = {
    autoFocus: true,
    value,
    onBlur: () => commit(),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === "Tab") event.stopPropagation()
      if (event.key === "Escape") { event.preventDefault(); cancel() }
      else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); commit(undefined, true) }
      // Alt+Enter 는 칸 안 줄바꿈이다. 크롬이 수식키 조합을 삼키는 경우가 있어 직접 넣는다.
      else if (event.key === "Enter" && kind === "area" && event.altKey) {
        event.preventDefault()
        const el = event.currentTarget as HTMLTextAreaElement
        const start = el.selectionStart ?? el.value.length
        const end = el.selectionEnd ?? start
        const next = `${el.value.slice(0, start)}\n${el.value.slice(end)}`
        setValue(next)
        requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = start + 1 })
      }
      else if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault()
        commit(event.key === "Enter" ? event.shiftKey ? "up" : "down" : event.shiftKey ? "left" : "right")
      }
    },
  }

  if (kind === "area") {
    return (
      <textarea
        {...shared}
        onChange={(event) => setValue(event.target.value)}
        className="h-full w-full resize-none rounded-none border border-[var(--primary)] bg-[var(--card)] px-1 py-0.5 text-xs outline-none"
      />
    )
  }
  return (
    <>
      <input
        {...shared}
        type={kind === "number" ? "number" : "text"}
        list={kind === "suggest" ? "request-cell-suggest" : undefined}
        placeholder={kind === "suggest" ? "여러 명이면 / 로 구분" : undefined}
        onChange={(event) => setValue(event.target.value)}
        className="h-7 w-full rounded-none border border-[var(--primary)] bg-[var(--card)] px-1 text-xs outline-none"
      />
      {kind === "suggest" ? <datalist id="request-cell-suggest">{members.map((name) => <option key={name} value={name} />)}</datalist> : null}
    </>
  )
}

// ─────────────────────────────────────────────── 화면

export function FabricRequest() {
  const requests = useAppStore((state) => state.requests)
  const requestBoards = useAppStore((state) => state.requestBoards)
  const requestArchive = useAppStore((state) => state.requestArchive)
  const analysisRequests = useAppStore((state) => state.analysisRequests)
  const authUser = useAuthStore((state) => state.user)
  const isOwner = useAuthStore((state) => state.isOwner)
  const department = useAuthStore((state) => state.department)
  const team1 = canEditTeam1Only(department, isOwner)
  // DD 공정 연결은 3팀만 한다(2026-12-15 박향근 확정). 연결 정보가 DD 행에 저장되므로 DD 편집 권한도 함께 본다.
  // 게이트가 둘(미연결 더블클릭, 공정 팝업)이라 판정을 여기 한 곳에 둔다. 화면마다 따로 세우지 말 것.
  const ddLinkDenyReason = !canLinkDdProcess(department, isOwner)
    ? "DD 공정 연결은 3팀만 할 수 있습니다."
    : !currentUserCanEditKey("records") ? "DD MASTER 편집 권한이 필요합니다." : undefined
  const canLinkDd = ddLinkDenyReason === undefined
  const boardMigrationRef = useRef(false)
  useEffect(() => {
    if (boardMigrationRef.current || !currentUserCanEditKey("requests") || requests.length === 0 || requests.every((request) => request.boardId)) return
    const actor = {
      email: authUser?.email ?? authUser?.uid ?? "unknown",
      name: authUser?.displayName?.trim() || authUser?.email?.split("@")[0] || "알 수 없음",
    }
    const result = migrateChartsToBoards(requests, requestBoards, actor)
    if (!result.changed) return
    boardMigrationRef.current = true
    try {
      saveRequestsAndBoards(result.requests, result.boards, "edit")
    } finally {
      boardMigrationRef.current = false
    }
  }, [authUser, requestBoards, requests])
  const [searchParams, setSearchParams] = useSearchParams()
  // DD 공정과 Link 열. 요청에 저장하지 않고 DD 행의 tech.requestLink를 읽어 매번 계산한다.
  const navigate = useNavigate()
  const ddRecords = useAppStore((state) => state.records)
  const ddCompletedSamples = useAppStore((state) => state.completed)
  const ddFabricOverrides = useAppStore((state) => state.fabricOverrides)
  const ddByLine = useMemo(() => ddRecordsByLineId(ddRecords), [ddRecords])
  /** 편집기에 넣을 원본 문자열. 열 id가 필드명과 같아 그대로 집는다. */
  const rawValue = useCallback((line: Line, columnId: string): string => {
    // 보기 전용 계산 열. 복사할 때도 DD 행의 현재 값으로 만든다.
    if (columnId === "ddStage") {
      if (line.kind !== "option") return ""
      const stage = requestProcessStage(ddByLine, line.option)
      return stage.linked ? stage.label : "미연결"
    }
    if (columnId === "ddLink") {
      if (line.kind !== "option") return ""
      return requestDdStatus(ddByLine, line.option).flNo ?? ""
    }
    // 옛 옵션별 REMARK를 합친 값까지 보이게 한다. 그 칸을 고치면 style.remark로 굳는다(R291).
    if (columnId === "remark") return styleRemarkText(line.style)
    const source = (line.kind === "style" ? line.style : line.option) as unknown as Record<string, unknown>
    const value = source[columnId]
    return value === undefined || value === null || value === "" ? "" : String(value)
  }, [ddByLine])
  const liveLineIds = useMemo(() => liveRequestLineIds(requests), [requests])
  // 원단 상세 링크 키는 DD MASTER(ledgerByRecord)와 같은 원장 구성으로 만든다.
  const ddLedgerKeyByRow = useMemo(() => new Map<string, string>(
    buildFabricLedger(ddRecords, ddCompletedSamples, ddFabricOverrides)
      .flatMap((item) => item.record ? [[`${item.record._src.sheet}::${item.record._src.row}`, item.key] as const] : []),
  ), [ddCompletedSamples, ddFabricOverrides, ddRecords])
  const [stageTarget, setStageTarget] = useState<{ stage: ProcessStage; title: string; rowId?: string; style: RequestStyle; option: RequestOption } | null>(null)
  // FL no. 열은 FL#만 보인다(2026-10-07 박향근 확정). 연결 여부는 왼쪽 공정 열이 말한다.
  // 공정 상태가 보이면 그 자체로 연결된 것이라 체크 표시를 따로 두지 않는다. 미연결 표시는 공정 열로 옮겼다.
  const renderDdLink = (_style: RequestStyle, option: RequestOption): ReactNode => {
    const status = requestDdStatus(ddByLine, option)
    if (!status.flNo) return null
    // 버튼 누름이 셀 선택·편집으로 번지지 않게 막는다.
    const stop = (event: React.MouseEvent) => event.stopPropagation()
    const openDd = () => navigate(`/development/workspace?focus=${encodeURIComponent(status.rowId ?? "")}`)
    const ledgerKey = status.rowId ? ddLedgerKeyByRow.get(status.rowId) : undefined
    return <span className="inline-flex flex-wrap items-center gap-1">
      <button type="button" title={`${status.label} · 원단 상세 열기`} onMouseDown={stop} onDoubleClick={stop} onClick={(event) => { event.stopPropagation(); if (ledgerKey) navigate(`/fabric/${encodeURIComponent(ledgerKey)}`); else openDd() }} className="font-mono text-[11px] text-[var(--primary)] underline-offset-2 hover:underline">{status.flNo}</button>
      <FlPerfMark flNo={status.flNo} />
      {status.extra > 0 ? <span title={`같은 옵션에 연결된 DD 행이 ${status.extra}개 더 있습니다`} className="text-[10px] text-[var(--muted-foreground)]">+{status.extra}</span> : null}
    </span>
  }
  const renderDdStage = (style: RequestStyle, option: RequestOption): ReactNode => {
    const stage = requestProcessStage(ddByLine, option)
    // 미연결은 이 열에서 말한다. 더블클릭하면 연결할 DD 행 후보 창이 열린다.
    // REQUEST 화면의 유일한 연결 진입점이라 없애지 말 것.
    if (!stage.linked) return <button
      type="button"
      title="더블클릭하면 연결할 DD 행 후보를 보여줍니다"
      onMouseDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => { event.stopPropagation(); if (!canLinkDd) { setNotice({ kind: "error", text: ddLinkDenyReason }); return } setDdPick({ style, option }) }}
      className="whitespace-nowrap text-[10px] font-medium text-[var(--destructive)] underline-offset-2 hover:underline"
    >미연결</button>
    const status = requestDdStatus(ddByLine, option)
    return <ProcessStageChip
      stage={stage}
      onOpen={() => setStageTarget({ stage, title: `${style.garmentNo || "스타일"} Opt ${option.no}`, rowId: status.rowId, style, option })}
    />
  }

  const [stage, setStage] = useState<StageFilter>("전체")
  const [sortKey, setSortKey] = useState<SortKey>("seq")
  const [sortBy, setSortBy] = useState<{ col: string; dir: "asc" | "desc" } | null>(null)
  const [columnFilters, setColumnFilters] = useState<Record<string, string[]>>({})
  const [search, setSearch] = useState("")
  const [searchScope, setSearchScope] = useState<SearchScope>("board")
  const searchRef = useRef<HTMLInputElement>(null)
  const [urgentOnly, setUrgentOnly] = useState(false)
  const [activeBoard, setActiveBoard] = useState<string>(() => { try { return window.localStorage.getItem("fabric.request.activeBoard") || ALL_BOARDS } catch { return ALL_BOARDS } })
  const searchTerms = useMemo(() => (
    search.split(/[\n\t]+/).map((term) => term.trim().toLowerCase()).filter(Boolean)
  ), [search])
  /** 보드 탭을 보는 중에 전체 보드를 검색하는 상태. */
  const crossBoard = searchTerms.length > 0 && searchScope === "all"
    && activeBoard !== ALL_BOARDS && activeBoard !== ARCHIVE_VIEW
  const readOnly = activeBoard === ALL_BOARDS || activeBoard === ARCHIVE_VIEW || crossBoard
  const [boardDialog, setBoardDialog] = useState<"create" | "edit" | null>(null)
  /** 분석 화면에서 넘어온 가져오기 대상(R352). 비어 있으면 팝업이 닫힌다. */
  const [analysisImport, setAnalysisImport] = useState<AnalysisRequest[]>([])
  const [analysisBusy, setAnalysisBusy] = useState(false)
  const [closeOpen, setCloseOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [archiveSelected, setArchiveSelected] = useState<string | null>(null)
  const [moveStyle, setMoveStyle] = useState<RequestStyle | null>(null)
  const [draft, setDraft] = useState<RequestStyle | null>(null)
  const [preview, setPreview] = useState<RequestStyle | null>(null)
  const [editCell, setEditCell] = useState<(CellRef & { seed?: string }) | null>(null)
  const [range, setRange] = useState<{ anchor: CellRef; focus: CellRef } | null>(null)
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; cell: CellRef } | null>(null)
  const menuAnchor = useMemo(() => rowMenu ? { x: rowMenu.x, y: rowMenu.y } : null, [rowMenu])
  const rowMenuPos = useViewportAnchor(menuAnchor)
  const [confirmPrompt, setConfirmPrompt] = useState<ConfirmPrompt | null>(null)
  const confirmAnchor = useMemo(() => confirmPrompt ? { x: confirmPrompt.x - 24, y: confirmPrompt.y - 12 } : null, [confirmPrompt])
  const confirmPos = useViewportAnchor(confirmAnchor)
  // 보기 전용이면 묻지 않고 바로 알린다. 확인까지 받아 놓고 저장에서 막으면 두 번 속게 된다(R295).
  const askConfirm = (anchor: { x: number; y: number }, message: string, run: () => void, options?: { confirmLabel?: string; danger?: boolean }) => {
    if (readOnly) { setNotice({ kind: "error", text: READ_ONLY_HINT }); return }
    setConfirmPrompt({ x: anchor.x, y: anchor.y, message, run, confirmLabel: options?.confirmLabel ?? "확인", danger: options?.danger ?? false })
  }
  const [bottomMenu, setBottomMenu] = useState<{ x: number; y: number } | null>(null)
  const bottomMenuPos = useViewportAnchor(bottomMenu)
  const [undoStack, setUndoStack] = useState<RequestStyle[][]>([])
  const [redoStack, setRedoStack] = useState<RequestStyle[][]>([])
  const [replaceOpen, setReplaceOpen] = useState(false)
  const [findValue, setFindValue] = useState("")
  const [replaceValue, setReplaceValue] = useState("")
  const [replaceScope, setReplaceScope] = useState<"selection" | "all">("selection")
  const [replaceMatchCase, setReplaceMatchCase] = useState(false)
  const dragRef = useRef(false)
  const fillRef = useRef<CellRect | null>(null)
  const fillPreviewRef = useRef<CellRect | null>(null)
  const [fillPreview, setFillPreview] = useState<CellRect | null>(null)
  const commitFillRef = useRef<(source: CellRect, target: CellRect) => void>(() => undefined)
  const clipRef = useRef<{ text: string; cut: boolean; rect: CellRect; inOs: boolean } | null>(null)
  const nativeClipPendingRef = useRef<"copy" | "cut" | "paste" | null>(null)
  const [colWidths, setColWidths] = useState<Record<string, number>>(loadColumnWidths)
  const [rowHeights, setRowHeights] = useState<Record<string, number>>(() => loadViewNumbers(ROW_HEIGHTS_KEY, 0, MAX_ROW_HEIGHT))
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(loadOpenGroups)
  const [hiddenColumns, setHiddenColumns] = useState<Record<string, boolean>>(() => loadViewGroups(HIDDEN_COLS_KEY, DEFAULT_HIDDEN))
  const resizeCleanupRef = useRef<(() => void) | null>(null)
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const [flashMessage, setFlashMessage] = useState<string | null>(null)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flashNotify = (message: string) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
    setFlashMessage(message)
    flashTimerRef.current = setTimeout(() => { setFlashMessage(null); flashTimerRef.current = null }, 1000)
  }
  useEffect(() => () => { if (flashTimerRef.current) clearTimeout(flashTimerRef.current) }, [])
  const [optionPlan, setOptionPlan] = useState<OptionPlan | null>(null)
  // Link 열 미연결 칩을 더블클릭하면 그 옵션에 맞는 DD 행 후보를 고른다(R262).
  const [ddPick, setDdPick] = useState<{ style: RequestStyle; option: RequestOption } | null>(null)
  const [focusedReqId, setFocusedReqId] = useState<string | null>(null)
  const uploadRef = useRef<HTMLInputElement | null>(null)
  const optionUploadRef = useRef<HTMLInputElement | null>(null)

  const openBoards = useMemo(() => requestBoards.filter((board) => board.status === "진행").sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "ko-KR")), [requestBoards])
  const activeBoardInfo = activeBoard === ALL_BOARDS || activeBoard === ARCHIVE_VIEW ? null : openBoards.find((board) => board.boardId === activeBoard) ?? null
  // 보드 목록이 캐시나 동기화로 들어오기 전(빈 배열)에는 되돌리지 않는다. 되돌리면 새로고침마다 마지막 탭 기억이 전체로 덮인다.
  useEffect(() => { if (requestBoards.length > 0 && activeBoard !== ALL_BOARDS && activeBoard !== ARCHIVE_VIEW && !activeBoardInfo) setActiveBoard(ALL_BOARDS) }, [activeBoard, activeBoardInfo, requestBoards.length])
  useEffect(() => { try { window.localStorage.setItem("fabric.request.activeBoard", activeBoard) } catch { /* 현재 세션만 유지한다. */ } }, [activeBoard])
  const scoped = useMemo(() => activeBoard === ALL_BOARDS ? requests : requests.filter((item) => item.boardId === activeBoard), [activeBoard, requests])
  const boardNameById = useMemo(
    () => new Map(requestBoards.map((board) => [board.boardId, board.name])),
    [requestBoards],
  )
  const menuColumns = useMemo(
    () => [...ALL_COLUMNS, BOARD_COLUMN].filter((column) => column.id !== "image"),
    [],
  )
  const searchBase = crossBoard ? requests : scoped
  const deleteStats = useMemo(() => {
    if (!activeBoardInfo) return { styles: 0, options: 0, linked: 0 }
    const styles = requests.filter((style) => style.boardId === activeBoardInfo.boardId)
    const reqIds = new Set(styles.map((style) => style.reqId))
    return {
      styles: styles.length,
      options: styles.reduce((sum, style) => sum + style.options.length, 0),
      linked: ddRecords.filter((record) => reqIds.has(record.tech?.requestLink?.reqId ?? "")).length,
    }
  }, [activeBoardInfo, ddRecords, requests])

  const ownerOptions = useMemo(() => {
    // 개발 담당은 `/`로 여러 명이 들어 있다(R391). 쪼개서 모으지 않으면 합쳐진 글자가 목록에 뜬다.
    const fromData = requests.flatMap((item) => [item.analyst, ...splitMembers(item.developer)]).filter(Boolean)
    return [...new Set([...MEMBERS.map((member) => member.name), ...fromData])]
  }, [requests])

  /** 스타일 한 건의 검색 건초더미. 숨긴 열과 접은 그룹까지 전부 넣는다. */
  const haystackOf = useCallback((style: RequestStyle): string => {
    const parts: string[] = [boardNameById.get(style.boardId ?? "") ?? ""]
    const styleLine: Line = { kind: "style", style }
    for (const column of ALL_COLUMNS) {
      if (column.id === "image") continue
      if (column.scope === "style") parts.push(rawValue(styleLine, column.id))
    }
    parts.push(style.urgent ? "URGENT" : "")
    for (const option of style.options) {
      const optionLine: Line = { kind: "option", style, option }
      for (const column of ALL_COLUMNS) {
        if (column.scope === "option") parts.push(rawValue(optionLine, column.id))
      }
    }
    return parts.join("\u0001").toLowerCase()
  }, [boardNameById, rawValue])

  /** 정렬에 쓰는 대표값. 옵션 열은 첫 옵션 값을 쓴다. */
  const sortValueOf = useCallback((style: RequestStyle, column: RequestColumn): string => {
    if (column.id === "boardName") return boardNameById.get(style.boardId ?? "") ?? ""
    if (column.scope === "style") return rawValue({ kind: "style", style }, column.id)
    const option = style.options[0]
    return option ? rawValue({ kind: "option", style, option }, column.id) : ""
  }, [boardNameById, rawValue])

  /** 필터 후보. 옵션 열은 그 스타일의 옵션 값을 전부 돌려준다. */
  const filterValuesOf = useCallback((style: RequestStyle, column: RequestColumn): string[] => {
    if (column.id === "boardName") return [(boardNameById.get(style.boardId ?? "") ?? "").trim()]
    if (column.scope === "style") return [rawValue({ kind: "style", style }, column.id).trim()]
    if (!style.options.length) return [""]
    return style.options.map((option) => rawValue({ kind: "option", style, option }, column.id).trim())
  }, [boardNameById, rawValue])

  const passesColumnFilters = useCallback((style: RequestStyle, exceptColumnId?: string): boolean =>
    Object.entries(columnFilters).every(([columnId, selected]) => {
      if (columnId === exceptColumnId) return true
      const column = menuColumns.find((candidate) => candidate.id === columnId)
      if (!column) return true
      return filterValuesOf(style, column).some((value) => selected.includes(value))
    }), [columnFilters, filterValuesOf, menuColumns])

  const loadColumnOptions = (column: RequestColumn) => {
    const keys = new Set<string>()
    for (const style of searchBase) {
      if (stage !== "전체" && style.stage !== stage) continue
      if (urgentOnly && !style.urgent) continue
      if (searchTerms.length && !searchTerms.some((term) => haystackOf(style).includes(term))) continue
      if (!passesColumnFilters(style, column.id)) continue
      for (const value of filterValuesOf(style, column)) keys.add(value)
    }
    return [...keys]
      .sort((left, right) => KO_COLLATOR_NUMERIC.compare(left, right))
      .map((key) => ({ key, label: key === "" ? "(빈 칸)" : key }))
  }

  const compareStyles = useCallback((a: RequestStyle, b: RequestStyle): number => {
    if (sortBy) {
      const column = menuColumns.find((candidate) => candidate.id === sortBy.col)
      if (column) {
        const order = KO_COLLATOR_NUMERIC.compare(sortValueOf(a, column), sortValueOf(b, column))
        if (order) return sortBy.dir === "asc" ? order : -order
      }
    }
    if (sortKey === "seq") return a.seq - b.seq || a.garmentNo.localeCompare(b.garmentNo, "ko-KR")
    return (a[sortKey] || "").localeCompare(b[sortKey] || "", "ko-KR") || a.seq - b.seq
  }, [menuColumns, sortBy, sortKey, sortValueOf])

  const visible = useMemo(() => {
    const filtered = searchBase.filter((item) => {
      if (stage !== "전체" && item.stage !== stage) return false
      if (urgentOnly && !item.urgent) return false
      if (searchTerms.length) {
        const hay = haystackOf(item)
        if (!searchTerms.some((term) => hay.includes(term))) return false
      }
      if (!passesColumnFilters(item)) return false
      return true
    })
    // 정렬은 스타일 단위다. 옵션 라인은 부모에 붙어 함께 움직인다.
    return [...filtered].sort(compareStyles)
  }, [compareStyles, haystackOf, passesColumnFilters, searchBase, searchTerms, stage, urgentOnly])

  const optionCount = visible.reduce((sum, style) => sum + style.options.length, 0)

  const actor = { email: authUser?.email ?? authUser?.uid ?? "unknown", name: authUser?.displayName?.trim() || authUser?.email?.split("@")[0] || "알 수 없음" }
  function commitRequests(next: RequestStyle[], kind: AuditKind = "edit"): boolean {
    if (readOnly) { setNotice({ kind: "error", text: READ_ONLY_HINT }); return false }
    if (next === requests) return false
    const history = appendRequestHistory(requests, next, requestBoards, actor)
    if (history.changed) saveRequestsAndBoards(next, history.boards, kind); else saveRequests(next, kind)
    return true
  }

  /**
   * 옵션이 모두 끝나면 결과를 완료로 올린다(R359, R362).
   * 끝난 옵션은 FL완료이거나 회색(DROP·REJECT)이다. HOLD와 미연결은 아니다.
   *
   * 한 방향이다. 올리기만 하고 되돌리지 않는다. DD 연결이 잠깐 끊겨도 결과가 진행중으로 돌아가면
   * 사람이 정리해 둔 보드가 흔들린다.
   * 사람이 고른 드롭·보류는 건드리지 않는다. 진행중인 건만 대상이다.
   * 활성 보드만 본다. 보고 있지 않은 보드까지 고치면 그 보드 이력에 영문 모를 결과 변경이 쌓인다.
   */
  useEffect(() => {
    if (readOnly || !activeBoardInfo || !currentUserCanEditKey("requests")) return
    const now = new Date().toISOString()
    let changed = 0
    const next = requests.map((style) => {
      if (style.boardId !== activeBoard || resultOf(style) !== "진행중" || style.options.length === 0) return style
      // FL완료이거나 회색(DROP·REJECT)이면 그 옵션은 끝난 것이다(R362).
      // 전부 회색인 건도 완료로 올린다. 결과 열에서 종결로 보여야 보드를 닫을 수 있다.
      const closed = style.options.every((option) => {
        const stage = requestProcessStage(ddByLine, option)
        return isFlCompletedStage(stage) || isDroppedStage(stage)
      })
      if (!closed) return style
      changed += 1
      return { ...style, result: "완료" as const, resultAt: now, updatedAt: now }
    })
    if (!changed) return
    if (commitRequests(next)) setNotice({ kind: "ok", text: `옵션이 모두 끝나 결과를 완료로 바꿨습니다. ${changed}건` })
    // commitRequests는 매 렌더 새로 만들어지는 함수라 의존성에 넣지 않는다. 넣으면 effect가 끝없이 돈다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requests, ddByLine, activeBoard, activeBoardInfo, readOnly])

  /**
   * 요청 옵션 하나를 DD 행 하나에 묶는다. 연결 정보는 DD 행 tech.requestLink 에만 저장한다.
   * 되돌리기는 이 화면 스택에 넣지 않는다. SETTING 작업 이력에 남고, 해제는 DD MASTER 팝업에서 한다.
   */
  const linkDdRecord = async (record: DevRecord, fillEmpty: boolean) => {
    const target = ddPick
    if (!target) return
    if (!currentUserCanEditKey("records")) { setNotice({ kind: "error", text: "DD MASTER 편집 권한이 필요합니다." }); return }
    let styles = requests
    // lineId가 없는 옛 옵션이면 먼저 만들어 저장한다. 요청 저장은 commitRequests 하나를 지난다.
    if (!target.style.options.find((option) => option.optId === target.option.optId)?.lineId) {
      const prepared = ensureRequestLineIds(requests)
      if (prepared.changed && !commitRequests(prepared.next)) return
      styles = prepared.next
    }
    const style = styles.find((item) => item.reqId === target.style.reqId)
    const option = style?.options.find((item) => item.optId === target.option.optId)
    if (!style || !option?.lineId) { setNotice({ kind: "error", text: "옵션을 찾지 못했습니다. 새로 고친 뒤 다시 시도하세요." }); return }
    const before = useAppStore.getState().records
    const targetRowId = `${record._src.sheet}::${record._src.row}`
    // 이 옵션에 이미 붙어 있는 다른 DD 행의 연결을 먼저 푼다. 안 풀면 옵션 하나에 행이 여럿 붙는다.
    const cleared = clearRequestLinksByLineId(before, new Set([option.lineId]))
    const replaced = cleared.next.filter((row, index) => row !== before[index] && `${row._src.sheet}::${row._src.row}` !== targetRowId).length
    const { next, linked } = applyRequestLinks(cleared.next, style, [{ rowId: targetRowId, optId: option.optId }], fillEmpty)
    if (!linked) { setNotice({ kind: "error", text: "연결하지 못했습니다." }); return }
    await writeDevelopmentRecords(next, false, "edit")
    setDdPick(null)
    setNotice({ kind: "ok", text: replaced > 0
      ? `${record.styleNo || "DD 행"} Opt ${record.opt || "-"}에 연결했습니다. 기존 연결 ${replaced}건은 해제했습니다.`
      : `${record.styleNo || "DD 행"} Opt ${record.opt || "-"}에 연결했습니다.` })
  }
  const unlinkOption = async (option: RequestOption): Promise<boolean> => {
    if (!currentUserCanEditKey("records")) { setNotice({ kind: "error", text: "DD MASTER 편집 권한이 필요합니다." }); return false }
    if (!option.lineId) { setNotice({ kind: "error", text: "연결 정보를 찾지 못했습니다." }); return false }
    const before = useAppStore.getState().records
    const { next, removed } = clearRequestLinksByLineId(before, new Set([option.lineId]))
    if (!removed) { setNotice({ kind: "error", text: "해제할 연결이 없습니다." }); return false }
    await writeDevelopmentRecords(next, false, "edit")
    setNotice({ kind: "ok", text: `DD 행 ${removed}개의 연결을 해제했습니다.` })
    return true
  }
  function saveMutation(next: RequestStyle[]) { if (next === requests || readOnly) { if (readOnly) commitRequests(next); return } pushSnapshot(); commitRequests(next) }

  /*
   * 분석 건을 스타일로 만든다(R352).
   * 되돌리기 스택에 넣지 않는다. 되돌리면 스타일만 사라지고 분석 쪽 `requestReqId`는 남아
   * 그 건을 다시 넘길 수 없게 된다. 보드 종결이 스냅샷을 쌓지 않는 것과 같은 이유다.
   */
  const importFromAnalysis = async () => {
    if (!analysisImport.length || analysisBusy) return
    if (readOnly || !activeBoardInfo) { setNotice({ kind: "error", text: "받을 보드를 먼저 고르세요." }); return }
    setAnalysisBusy(true)
    try {
      const base = nextBoardSeq(requests, activeBoard)
      const pairs = analysisImport.map((item, index) => ({
        analysis: item,
        style: buildRequestStyleFromAnalysis(item, { boardId: activeBoard, chart: activeBoardInfo.name, seq: base + index }),
      }))
      // 작업 이력에는 신규 접수(intake)로 남긴다. AuditKind에 "가져오기"는 없다.
      if (!commitRequests([...requests, ...pairs.map((pair) => pair.style)], "intake")) return
      // 분석 쪽에 되돌아올 길을 남긴다. 요청 저장이 성공한 뒤에만 기록한다.
      const linkById = new Map(pairs.map((pair) => [pair.analysis.id, pair.style.reqId]))
      const now = new Date().toISOString()
      saveAnalysisRequests(useAppStore.getState().analysisRequests.map((item) => {
        const reqId = linkById.get(item.id)
        return reqId ? { ...item, requestReqId: reqId, updatedAt: now } : item
      }))
      setAnalysisImport([])
      setNotice({ kind: "ok", text: `분석 ${pairs.length}건을 「${activeBoardInfo.name}」 보드로 가져왔습니다. 옵션 사양을 채우세요.` })
    } finally {
      setAnalysisBusy(false)
    }
  }

  const upsert = (next: RequestStyle) => {
    const exists = requests.some((item) => item.reqId === next.reqId)
    const prepared = exists ? next : { ...next, boardId: activeBoard, chart: activeBoardInfo?.name ?? "", seq: next.seq || nextBoardSeq(requests, activeBoard) }
    commitRequests(exists ? requests.map((item) => (item.reqId === next.reqId ? prepared : item)) : [...requests, prepared])
    setDraft(null)
  }

  const patchStyle = (reqId: string, patch: Partial<RequestStyle>) => {
    commitRequests(requests.map((item) => (item.reqId === reqId ? { ...item, ...patch, updatedAt: new Date().toISOString() } : item)))
  }

  /**
   * 요청 옵션을 지울 때 DD 행에 남는 연결을 같이 끊는다.
   * 안 끊으면 그 DD 행은 `REQ?`가 되고, 가리키는 곳이 없는데도 "다른 요청에 연결됨"으로 읽혀
   * 요청 쪽 후보 목록에서 사라진다(R314).
   * DD 쓰기 권한이 없으면 요청 삭제는 그대로 하고 남은 연결만 알린다.
   * 1팀 사용자가 DD 권한 때문에 자기 보드를 못 고치면 안 된다. 남은 것은 DD MASTER에서 정리한다.
   */
  const dropDdLinks = async (lineIds: readonly (string | undefined)[]) => {
    const targets = new Set(lineIds.filter((id): id is string => Boolean(id)))
    if (!targets.size) return
    const before = useAppStore.getState().records
    const hit = before.filter((record) => { const id = record.tech?.requestLink?.lineId; return id ? targets.has(id) : false }).length
    if (!hit) return
    if (!currentUserCanEditKey("records")) {
      setNotice({ kind: "error", text: `DD 연결 ${hit}건이 남았습니다. DD MASTER 편집 권한이 없어 정리하지 못했습니다.` })
      return
    }
    const { next, removed } = clearRequestLinksByLineId(before, targets)
    if (!removed) return
    await writeDevelopmentRecords(next, false, "edit")
    setNotice({ kind: "ok", text: `DD 연결 ${removed}건을 함께 끊었습니다.` })
  }

  /**
   * 지워진 스타일을 가리키던 분석 건의 `requestReqId`를 끊는다(R360).
   * 안 끊으면 분석 화면에 REQ 딱지가 남고 그 건을 다시 넘길 수 없다.
   * 분석 편집 권한이 없으면 조용히 넘어간다. 분석 화면은 살아 있는 스타일만 REQ로 치므로(2절)
   * 끊지 못한 값이 남아도 사람에게는 잘못 보이지 않는다.
   */
  const unlinkAnalysis = (reqIds: readonly string[]) => {
    const gone = new Set(reqIds)
    if (!gone.size || !currentUserCanEditKey("analysisRequests")) return
    const now = new Date().toISOString()
    let changed = false
    const next = useAppStore.getState().analysisRequests.map((item) => {
      if (!item.requestReqId || !gone.has(item.requestReqId)) return item
      changed = true
      const { requestReqId: _unused, ...rest } = item
      return { ...rest, updatedAt: now }
    })
    if (changed) saveAnalysisRequests(next)
  }

  /**
   * 고른 스타일을 통째로 지운다(R355). 옵션, DD 연결, 사진이 함께 사라진다.
   * 되돌리기 스택에 넣지 않는다. 사진 파일은 되돌릴 수 없어 스택에 넣으면 반쪽만 되살아난다.
   */
  const removeStyles = (targets: readonly RequestStyle[], anchor: { x: number; y: number }) => {
    setRowMenu(null)
    if (!targets.length) return
    const ids = new Set(targets.map((style) => style.reqId))
    const optionCount = targets.reduce((sum, style) => sum + style.options.length, 0)
    const message = targets.length === 1
      ? `${targets[0].garmentNo || "이 의뢰"} 건을 삭제할까요?\n옵션 ${optionCount}건이 함께 지워집니다.`
      : `고른 ${targets.length}건을 삭제할까요?\n옵션 ${optionCount}건이 함께 지워집니다.`
    askConfirm(anchor, message, () => {
      commitRequests(requests.filter((item) => !ids.has(item.reqId)))
      unlinkAnalysis(targets.map((style) => style.reqId))
      void dropDdLinks(targets.flatMap((style) => style.options.map((option) => option.lineId)))
      // 사진은 없으면 조용히 넘어간다. 실패해도 원장 삭제는 그대로 둔다.
      targets.forEach((style) => { void deleteRequestImage(style.reqId).catch(() => undefined) })
    }, { confirmLabel: "삭제", danger: true })
  }

  const remove = (style: RequestStyle, anchor: { x: number; y: number }) => removeStyles([style], anchor)

  /**
   * 스타일 맨 아래에 옵션 라인을 한 줄 붙인다. 편집 팝업을 열지 않고 표에서 바로 만든다.
   * 버튼이 표 안에 있어 잘못 누르기 쉬워 확인을 한 번 받는다(R293).
   */
  const addOption = (style: RequestStyle, anchor: { x: number; y: number }) => {
    setRowMenu(null)
    askConfirm(anchor, `${style.garmentNo || "이 의뢰"}에 옵션 ${style.options.length + 1}번을 추가할까요?`, () => {
      saveMutation(requests.map((item) => item.reqId === style.reqId ? { ...item, options: renumber(style.reqId, [...style.options, blankOption(style.reqId, style.options.length + 1)]), updatedAt: new Date().toISOString() } : item))
    }, { confirmLabel: "추가" })
  }

  /**
   * 옵션 라인 한 줄을 지운다.
   *
   * 지운 뒤 `renumber`로 번호를 1부터 다시 매긴다. `optId`가 번호를 따라가므로
   * 인덱스로 지우면 뒤 옵션의 식별자가 밀린다. 반드시 `optId`로 찾아 지운다.
   * R293부터 빈 줄도 되묻는다. 휴지통 버튼이 Opt 칸 안에 있어 잘못 누르기 쉽다.
   */
  const removeOption = (style: RequestStyle, option: RequestOption, anchor: { x: number; y: number }) => {
    const filled = [option.yarnDetail, option.construction, option.weight, option.color, option.dyeingMethod, option.finish].some((value) => text(value).trim())
    const warning = filled ? "\n적어 둔 값이 함께 지워집니다." : ""
    setRowMenu(null)
    askConfirm(anchor, `옵션 ${option.no}번을 삭제할까요?${warning}`, () => {
      saveMutation(requests.map((item) => item.reqId === style.reqId ? { ...item, options: renumber(style.reqId, style.options.filter((item) => item.optId !== option.optId)), updatedAt: new Date().toISOString() } : item))
      void dropDdLinks([option.lineId])
    }, { confirmLabel: "삭제", danger: true })
  }

  const widthOf = (column: RequestColumn): number => colWidths[column.id] ?? column.width
  const hiddenColumnList = GROUP_COLUMNS.filter((column) => hiddenColumns[column.id])
  const setHidden = (next: Record<string, boolean>) => { setHiddenColumns(next); saveViewPref(HIDDEN_COLS_KEY, next) }
  const hideColumn = (columnId: string) => setHidden({ ...hiddenColumns, [columnId]: true })
  const showColumn = (columnId: string) => setHidden({ ...hiddenColumns, [columnId]: false })
  const showAllColumns = () => setHidden({ ...DEFAULT_HIDDEN })
  const visibleGroups: RequestGroup[] = COLUMN_GROUPS
    .filter((group) => openGroups[group.key])
    .map((group) => ({ ...group, columns: group.columns.filter((column) => !hiddenColumns[column.id]) }))
    .filter((group) => group.columns.length > 0)
  const visibleColumns = readOnly ? [...FIXED_COLUMNS, BOARD_COLUMN, ...visibleGroups.flatMap((group) => group.columns)] : [...FIXED_COLUMNS, ...visibleGroups.flatMap((group) => group.columns)]
  const tableWidth = visibleColumns.reduce((sum, column) => sum + widthOf(column), 0) + ACTION_WIDTH + ROW_NO_WIDTH
  const slots = visible.flatMap((style) => Array.from({ length: Math.max(1, style.options.length) }, (_, optionIndex) => ({ style, optionIndex, option: style.options[optionIndex] })))
  // 스타일별 시작 슬롯 번호. 렌더당 한 번만 만든다.
  // 스타일마다 slots.findIndex 를 돌리면 비교가 스타일 수의 제곱으로 는다(R449).
  const styleStartByReqId = new Map<string, number>()
  slots.forEach((slot, index) => {
    if (!styleStartByReqId.has(slot.style.reqId)) styleStartByReqId.set(slot.style.reqId, index)
  })
  const optionColumns = visibleColumns.filter((column) => column.scope === "option")
  const hasOptionColumns = optionColumns.length > 0
  // 옵션 사이에 세로 병합된 스타일 열(Remark)이 있으므로 옵션 추가 줄은 연속 구간마다 칸을 나눈다(R291).
  const addRowSpans = visibleColumns.reduce<number[]>((runs, column) => {
    if (column.scope === "option") runs.push((runs.pop() ?? 0) + 1)
    else if (runs.at(-1) !== 0) runs.push(0)
    return runs
  }, []).filter((run) => run > 0)

  /**
   * 흐림 판정 색인. 렌더당 한 번만 만든다.
   * `closed`는 FL# 완료이거나 DROP·REJECT로 끝난 옵션 id다. 더 할 일이 없는 줄이라 흐리게 한다.
   * `allFl`은 모든 옵션이 FL# 완료라는 뜻이고 초록 `DD n/m` 라벨에만 쓴다. 종료는 완료가 아니다.
   * HOLD는 되살아날 수 있어 어느 쪽에도 넣지 않는다. 옵션이 없는 스타일은 둘 다 거짓이다.
   */
  const closedByStyle = useMemo(() => {
    const map = new Map<string, { allClosed: boolean; allFl: boolean; closed: Set<string> }>()
    for (const style of visible) {
      const closed = new Set<string>()
      let fl = 0
      for (const option of style.options) {
        const tone = requestDdStatus(ddByLine, option).tone
        if (tone === "done") fl += 1
        if (tone === "done" || tone === "drop") closed.add(option.optId)
      }
      const total = style.options.length
      map.set(style.reqId, { allClosed: total > 0 && closed.size === total, allFl: total > 0 && fl === total, closed })
    }
    return map
  }, [ddByLine, visible])

  /*
   * 분석 화면에서 넘어온 건을 받는다(R352). 여기서 바로 만들지 않고 팝업으로 확인받는다.
   * 어느 보드에 들어가는지 사람이 보고 정해야 한다.
   * 파라미터는 읽자마자 지운다. 남겨 두면 새로 고칠 때마다 팝업이 다시 뜬다.
   */
  useEffect(() => {
    const raw = searchParams.get("fromAnalysis")
    if (!raw) return
    const ids = new Set(raw.split(",").filter(Boolean))
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete("fromAnalysis")
    setSearchParams(nextParams, { replace: true })
    // 지워진 스타일을 가리키는 링크는 끊긴 것으로 본다(R360). 분석 화면의 넘기기 판정과 같아야 한다.
    // 같지 않으면 분석 화면은 넘길 수 있다고 보내 놓고 여기서 "찾지 못했습니다"로 막는다.
    const live = new Set(requests.map((style) => style.reqId))
    const targets = analysisRequests.filter((item) => ids.has(item.id) && item.state === "완료" && !hasLiveRequestLink(item, live))
    if (!targets.length) { setNotice({ kind: "error", text: "가져올 분석 건을 찾지 못했습니다. 이미 넘겼거나 완료 상태가 아닙니다." }); return }
    setAnalysisImport(targets)
  }, [searchParams, setSearchParams, analysisRequests, requests])

  useEffect(() => {
    const reqId = searchParams.get("focus")
    if (!reqId) return
    const style = requests.find((item) => item.reqId === reqId)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete("focus")
    if (!style) {
      setNotice({ kind: "error", text: "연결된 요청 스타일을 찾을 수 없습니다." })
      setSearchParams(nextParams, { replace: true })
      return
    }
    if (stage !== "전체") setStage("전체")
    const board = style.boardId ? requestBoards.find((item) => item.boardId === style.boardId && item.status === "진행") : undefined
    setActiveBoard(board?.boardId ?? ALL_BOARDS)
    if (urgentOnly) setUrgentOnly(false)
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const row = [...document.querySelectorAll<HTMLElement>("tr[data-req-id]")].find((item) => item.dataset.reqId === reqId)
      const cell = row?.querySelector<HTMLElement>('td[data-col-id="garmentNo"]')
      const slotIndex = Number(cell?.dataset.slotIndex)
      setSearchParams(nextParams, { replace: true })
      if (!cell || !Number.isInteger(slotIndex)) return
      setRange({ anchor: { row: slotIndex, col: "garmentNo" }, focus: { row: slotIndex, col: "garmentNo" } })
      cell.scrollIntoView({ block: "center", inline: "nearest" })
      setFocusedReqId(reqId)
      window.setTimeout(() => setFocusedReqId(null), 1200)
    }))
  }, [searchParams, setSearchParams])
  const colIndexOf = new Map(visibleColumns.map((column, index) => [column.id, index]))
  const rect = useMemo(() => {
    if (!range) return null
    const a = colIndexOf.get(range.anchor.col), f = colIndexOf.get(range.focus.col)
    if (a === undefined || f === undefined || !slots[range.anchor.row] || !slots[range.focus.row]) return null
    return { top: Math.min(range.anchor.row, range.focus.row), bottom: Math.max(range.anchor.row, range.focus.row), left: Math.min(a, f), right: Math.max(a, f) } satisfies CellRect
  }, [range, visibleColumns, visible])

  const pushSnapshot = () => { setUndoStack((stack) => [...stack, requests].slice(-50)); setRedoStack([]) }
  const appendBlankStyles = (count: number) => {
    if (readOnly || !activeBoardInfo) { commitRequests(requests); return }
    const nextChart = activeBoardInfo.name
    const nextStage = stage === "전체" ? "분석" : stage
    const firstSeq = nextBoardSeq(requests, activeBoard)
    const added = Array.from({ length: count }, (_, index) => {
      const style = blankStyle()
      return { ...style, boardId: activeBoard, chart: nextChart, stage: nextStage, seq: firstSeq + index, options: renumber(style.reqId, blankOptions(style.reqId)) }
    })
    saveMutation([...requests, ...added])
    setBottomMenu(null)
    if (urgentOnly) {
      setUrgentOnly(false)
      setNotice({ kind: "ok", text: "URGENT만 보기를 해제하고 추가했습니다." })
    }
    const firstId = added[0]?.reqId
    if (!firstId) return
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const row = [...document.querySelectorAll<HTMLElement>("tr[data-req-id]")].find((item) => item.dataset.reqId === firstId)
      const cell = row?.querySelector<HTMLElement>('td[data-col-id="garmentNo"]')
      const slotIndex = Number(cell?.dataset.slotIndex)
      if (!cell || !Number.isInteger(slotIndex)) return
      setRange({ anchor: { row: slotIndex, col: "garmentNo" }, focus: { row: slotIndex, col: "garmentNo" } })
      cell.scrollIntoView({ block: "nearest", inline: "nearest" })
    }))
  }
  const undoLast = () => { const snapshot = undoStack.at(-1); if (!snapshot) return; setUndoStack((s) => s.slice(0, -1)); setRedoStack((s) => [...s, requests].slice(-50)); commitRequests(snapshot) }
  const redoLast = () => { const snapshot = redoStack.at(-1); if (!snapshot) return; setRedoStack((s) => s.slice(0, -1)); setUndoStack((s) => [...s, requests].slice(-50)); commitRequests(snapshot) }

  const cellLine = (cell: CellRef): Line | null => {
    const slot = slots[cell.row], column = visibleColumns[colIndexOf.get(cell.col) ?? -1]
    if (!slot || !column) return null
    if (column.scope === "style") return { kind: "style", style: slot.style }
    return slot.option ? { kind: "option", style: slot.style, option: slot.option } : null
  }
  /** 지금 선택 범위가 걸친 스타일 묶음. 위에서 아래 순서를 지키고 같은 스타일은 한 번만 담는다. */
  const selectedStyles = useMemo(() => {
    if (!range) return []
    const from = Math.min(range.anchor.row, range.focus.row)
    const to = Math.max(range.anchor.row, range.focus.row)
    const seen = new Set<string>()
    const picked: RequestStyle[] = []
    for (let row = from; row <= to; row += 1) {
      const style = slots[row]?.style
      if (!style || seen.has(style.reqId)) continue
      seen.add(style.reqId)
      picked.push(style)
    }
    return picked
  }, [range, slots])
  const editableCell = (cell: CellRef) => cell.col !== "image" && editKindOf(cell.col, team1) !== null && (cellLine(cell) !== null || visibleColumns[colIndexOf.get(cell.col) ?? -1]?.scope === "option")
  const setCellAnchor = (cell: CellRef, extend = false) => setRange((current) => extend && current ? { ...current, focus: cell } : { anchor: cell, focus: cell })
  const selectWholeRow = (row: number, extend = false) => {
    const first = visibleColumns[0]?.id, last = visibleColumns.at(-1)?.id
    if (!first || !last) return
    setRange((current) => extend && current ? { anchor: { row: current.anchor.row, col: first }, focus: { row, col: last } } : { anchor: { row, col: first }, focus: { row, col: last } })
  }
  const selectionFor = (row: number, column: RequestColumn) => {
    if (!rect) return { inRange: false, isActive: false, top: false, bottom: false, left: false, right: false, handle: false }
    const c = colIndexOf.get(column.id) ?? -1
    const slot = slots[row]
    let top = row, bottom = row
    if (column.scope === "style" && slot) {
      while (top > 0 && slots[top - 1]?.style.reqId === slot.style.reqId) top -= 1
      while (bottom + 1 < slots.length && slots[bottom + 1]?.style.reqId === slot.style.reqId) bottom += 1
    }
    const inRange = c >= rect.left && c <= rect.right && bottom >= rect.top && top <= rect.bottom
    const activeSlot = range ? slots[range.focus.row] : null
    const isActive = Boolean(inRange && range && c === (colIndexOf.get(range.focus.col) ?? -2) && (column.scope === "style" ? activeSlot?.style.reqId === slot?.style.reqId : range.focus.row === row))
    return { inRange, isActive, top: inRange && top <= rect.top, bottom: inRange && bottom >= rect.bottom, left: inRange && c === rect.left, right: inRange && c === rect.right, handle: isActive }
  }
  // 드래그 중 표 가장자리에 가까이 가면 DD MASTER처럼 표를 굴린다(`DevelopmentMasterSheet` startDragAutoScroll과 같은 규칙).
  // 마우스가 멈춰도 매 프레임 포인터 아래 칸을 다시 찾아 선택을 넓힌다.
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const rowDragRef = useRef(false)
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  const autoScrollFrameRef = useRef<number | null>(null)
  const lastExtendRef = useRef("")
  const extendAtPointerRef = useRef<(x: number, y: number) => void>(() => undefined)
  /** 채우기 핸들 드래그 시작. 선택 영역을 원본으로 잡고 한 방향으로 값을 복사한다. */
  const startFill = (event: React.MouseEvent) => {
    if (readOnly || !rect) return
    event.preventDefault()
    event.stopPropagation()
    dragRef.current = true
    rowDragRef.current = false
    lastExtendRef.current = ""
    fillRef.current = { ...rect }
    fillPreviewRef.current = { ...rect }
    setFillPreview({ ...rect })
  }

  /**
   * 사진만 지운다. 스타일과 옵션은 그대로 둔다. 잘못 올린 사진을 되돌리는 길이다.
   * 기록에서 경로를 비우고 Storage 파일도 지운다. 파일이 이미 없으면 조용히 넘어간다.
   */
  const removeImage = (style: RequestStyle, anchor: { x: number; y: number }) => {
    if (readOnly) { setNotice({ kind: "error", text: READ_ONLY_HINT }); return }
    askConfirm(anchor, `${style.garmentNo || "이 의뢰"}의 사진을 지울까요?`, () => {
      patchStyle(style.reqId, { imagePath: undefined, imageThumbPath: undefined })
      void deleteRequestImage(style.reqId).catch(() => undefined)
    }, { confirmLabel: "삭제", danger: true })
  }
  const onCellMouseDown = (event: React.MouseEvent, cell: CellRef) => {
    if ((event.target as HTMLElement).closest("button,input,textarea,select,[role=menu]")) return
    event.preventDefault(); dragRef.current = true; rowDragRef.current = false; lastExtendRef.current = ""; setCellAnchor(cell, event.shiftKey)
  }
  const onCellEnter = (cell: CellRef) => { if (dragRef.current) setRange((current) => current ? { ...current, focus: cell } : current) }
  // 렌더마다 최신 slots·선택 함수를 쓰도록 ref에 다시 담는다. 프레임 루프는 한 번만 등록한다.
  extendAtPointerRef.current = (x, y) => {
    const target = document.elementFromPoint(x, y)
    if (!(target instanceof Element) || !scrollRef.current?.contains(target)) return
    const cellEl = target.closest<HTMLElement>("[data-slot-index][data-col-id]")
    if (fillRef.current) {
      if (!cellEl) return
      const row = Number(cellEl.dataset.slotIndex)
      const col = colIndexOf.get(cellEl.dataset.colId ?? "")
      if (!Number.isInteger(row) || col === undefined) return
      const source = fillRef.current
      // 원본과 같다. 아래로 더 멀었으면 아래로만, 오른쪽으로 더 멀었으면 오른쪽으로만 넓힌다.
      const down = Math.max(0, row - source.bottom)
      const right = Math.max(0, col - source.right)
      const next = !down && !right ? source : down >= right ? { ...source, bottom: row } : { ...source, right: col }
      const key = `fill:${next.top}:${next.bottom}:${next.left}:${next.right}`
      if (lastExtendRef.current === key) return
      lastExtendRef.current = key
      fillPreviewRef.current = next
      setFillPreview(next)
      return
    }
    if (rowDragRef.current) {
      const rowHead = target.closest<HTMLElement>("[data-row-start]")
      const slotIndex = cellEl ? Number(cellEl.dataset.slotIndex) : -1
      const start = rowHead ? Number(rowHead.dataset.rowStart) : slotIndex >= 0 && slots[slotIndex] ? (styleStartByReqId.get(slots[slotIndex].style.reqId) ?? -1) : -1
      const key = `row:${start}`
      if (start < 0 || lastExtendRef.current === key) return
      lastExtendRef.current = key
      selectWholeRow(start, true)
      return
    }
    if (!cellEl) return
    const cell = { row: Number(cellEl.dataset.slotIndex), col: cellEl.dataset.colId ?? "" } as CellRef
    const key = `cell:${cell.row}:${cell.col}`
    if (lastExtendRef.current === key) return
    lastExtendRef.current = key
    onCellEnter(cell)
  }
  useEffect(() => {
    const stopAutoScroll = () => {
      if (autoScrollFrameRef.current !== null) window.cancelAnimationFrame(autoScrollFrameRef.current)
      autoScrollFrameRef.current = null
      pointerRef.current = null
      lastExtendRef.current = ""
    }
    let lastAt = performance.now()
    const tick = (now: number) => {
      autoScrollFrameRef.current = null
      const pointer = pointerRef.current
      const scroller = scrollRef.current
      if (!pointer || !scroller || !dragRef.current) return
      // 프레임 간격을 직접 재서 px/초로 민다. 프레임이 늦어도 속도가 유지된다(R454).
      const step = dragScrollStep(now, lastAt)
      lastAt = now
      const box = scroller.getBoundingClientRect()
      // 머리글은 sticky라 표 위쪽 가장자리는 머리글 아래 선으로 본다.
      const headBottom = Math.max(box.top, scroller.querySelector("thead")?.getBoundingClientRect().bottom ?? box.top)
      const up = dragScrollSpeed(pointer.y - headBottom, 24)
      const down = dragScrollSpeed(box.bottom - pointer.y, 48)
      if (up > 0) scroller.scrollTop -= up * step
      else if (down > 0) scroller.scrollTop += down * step
      if (!rowDragRef.current) {
        const left = dragScrollSpeed(pointer.x - box.left, 80)
        const right = dragScrollSpeed(box.right - pointer.x, 48)
        if (left > 0) scroller.scrollLeft -= left * step
        else if (right > 0) scroller.scrollLeft += right * step
      }
      // 포인터가 표 밖으로 나가도 가장 가까운 안쪽 칸으로 선택을 넓힌다. 스크롤바 폭만큼 안으로 당긴다.
      const x = Math.min(Math.max(pointer.x, box.left + 2), box.right - 14)
      const y = Math.min(Math.max(pointer.y, headBottom + 2), box.bottom - 14)
      extendAtPointerRef.current(x, y)
      autoScrollFrameRef.current = window.requestAnimationFrame(tick)
    }
    const move = (event: MouseEvent) => {
      if (!dragRef.current) return
      pointerRef.current = { x: event.clientX, y: event.clientY }
      if (autoScrollFrameRef.current === null) {
        // 드래그가 새로 시작할 때 기준 시각을 다시 잡는다. 안 잡으면 지난 드래그와의 간격이 섞여 들어간다(R454).
        lastAt = performance.now()
        autoScrollFrameRef.current = window.requestAnimationFrame(tick)
      }
    }
    const up = () => {
      const fillSource = fillRef.current
      const fillTarget = fillPreviewRef.current
      dragRef.current = false
      rowDragRef.current = false
      fillRef.current = null
      fillPreviewRef.current = null
      stopAutoScroll()
      if (fillSource && fillTarget) {
        setFillPreview(null)
        commitFillRef.current(fillSource, fillTarget)
      }
    }
    window.addEventListener("mousemove", move)
    window.addEventListener("mouseup", up)
    return () => {
      window.removeEventListener("mousemove", move)
      window.removeEventListener("mouseup", up)
      stopAutoScroll()
    }
  }, [])

  type SkipReason = false | "number" | "construction" | "company" | "result"
  type SkipCounts = { number: number; construction: number; company: number; result: number }
  const countSkip = (counts: SkipCounts, reason: SkipReason) => { if (reason) counts[reason] += 1 }
  const noticeSkips = (counts: SkipCounts) => {
    const parts = [
      counts.number ? `숫자로 바꿀 수 없는 ${counts.number}칸` : "",
      counts.construction ? `조직 목록에 없는 ${counts.construction}칸` : "",
      counts.company ? `개발처 목록에 없는 ${counts.company}칸` : "",
      counts.result ? `결과 목록에 없는 ${counts.result}칸` : "",
    ].filter(Boolean)
    if (parts.length) setNotice({ kind: "error", text: `${parts.join(", ")}을 건너뛰었습니다.` })
  }
  const updateCell = (list: RequestStyle[], cell: CellRef, raw: string): { next: RequestStyle[]; skipped: SkipReason } => {
    const slot = slots[cell.row], column = visibleColumns[colIndexOf.get(cell.col) ?? -1]
    if (!slot || !column || column.id === "image" || editKindOf(column.id, team1) === null) return { next: list, skipped: false }
    const index = list.findIndex((item) => item.reqId === slot.style.reqId)
    if (index < 0) return { next: list, skipped: false }
    const current = list[index]
    let nextStyle = current
    if (column.scope === "style") {
      let value: string | number | boolean = raw
      if (column.id === "result") { if (!REQUEST_RESULTS.includes(raw as (typeof REQUEST_RESULTS)[number])) return { next: list, skipped: "result" }; nextStyle = { ...current, result: raw as (typeof REQUEST_RESULTS)[number], resultAt: new Date().toISOString(), updatedAt: new Date().toISOString() }; const next = [...list]; next[index] = nextStyle; return { next, skipped: false } }
      if (column.id === "urgent") value = /^(y|yes|true|1|urgent|o)$/i.test(raw.trim())
      if (column.id === "origWeight") { const trimmed = raw.trim(); value = trimmed === "" ? "" : Number(trimmed); if (value !== "" && !Number.isFinite(value)) return { next: list, skipped: "number" } }
      if (column.id === "developer") value = normalizeMembers(raw)
      nextStyle = { ...current, [column.id]: value, updatedAt: new Date().toISOString() }
    } else {
      let optionValue: string | number = raw
      if (column.id === "weight") {
        // 붙여넣기에 단위가 섞여 와도 숫자만 받는다.
        const trimmed = raw.trim().replace(/\s*(g\/m2|gsm|g)$/i, "")
        const parsed = trimmed === "" ? "" : Number(trimmed)
        if (parsed !== "" && !Number.isFinite(parsed)) return { next: list, skipped: "number" }
        optionValue = parsed
      }
      if (column.id === "construction") {
        const matched = matchConstruction(raw)
        if (matched === null) return { next: list, skipped: "construction" }
        optionValue = matched
      }
      if (column.id === "co") {
        const matched = matchCompany(raw)
        if (matched === null) return { next: list, skipped: "company" }
        optionValue = matched
      }
      let options = current.options
      if (!options[slot.optionIndex]) {
        if (options.length !== 0 || slot.optionIndex !== 0) return { next: list, skipped: false }
        options = [blankOption(current.reqId, 1)]
      }
      options = options.map((option, i) => i === slot.optionIndex ? { ...option, [column.id]: optionValue } : option)
      nextStyle = { ...current, options: renumber(current.reqId, options), updatedAt: new Date().toISOString() }
    }
    const next = [...list]; next[index] = nextStyle; return { next, skipped: false }
  }
  const applyCells = (cells: CellRef[], raw: string) => { let next = requests; const skipCounts: SkipCounts = { number: 0, construction: 0, company: 0, result: 0 }; cells.forEach((cell) => { const result = updateCell(next, cell, raw); next = result.next; countSkip(skipCounts, result.skipped) }); if (next !== requests) saveMutation(next); noticeSkips(skipCounts) }
  const cellsInRect = (area = rect) => { const cells: CellRef[] = []; if (!area) return cells; for (let r = area.top; r <= area.bottom; r += 1) for (let c = area.left; c <= area.right; c += 1) cells.push({ row: r, col: visibleColumns[c].id }); return cells }
  const clearRange = () => { if (!rect) return; let next = requests; cellsInRect().forEach((cell) => { if (!editableCell(cell)) return; next = updateCell(next, cell, "").next }); if (next !== requests) saveMutation(next) }
  const fillDown = () => { if (!rect || rect.bottom <= rect.top) return; let next = requests; for (let r = rect.top + 1; r <= rect.bottom; r += 1) for (let c = rect.left; c <= rect.right; c += 1) { const source = cellLine({ row: rect.top, col: visibleColumns[c].id }); if (source) next = updateCell(next, { row: r, col: visibleColumns[c].id }, rawValue(source, visibleColumns[c].id)).next } if (next !== requests) saveMutation(next) }

  /**
   * 채우기 핸들로 늘어난 범위에 원본 값을 반복해서 넣는다.
   * 아래로 늘면 원본 높이로 반복하고, 오른쪽으로 늘면 원본 너비로 반복한다.
   * 스타일 값은 스타일의 첫 줄에만 쓴다. 아래 옵션 줄까지 같은 값을 가리킬 뿐 여러 번 쓸 필요가 없다.
   */
  const commitFill = (source: CellRect, target: CellRect) => {
    if (readOnly) { commitRequests(requests); return }
    if (target.bottom === source.bottom && target.right === source.right) return
    let next = requests
    const skipCounts: SkipCounts = { number: 0, construction: 0, company: 0, result: 0 }
    const write = (row: number, col: number, sourceRow: number, sourceCol: number) => {
      const column = visibleColumns[col], fromColumn = visibleColumns[sourceCol]
      if (!column || !fromColumn || !slots[row]) return
      if (column.scope === "style" && row > 0 && slots[row - 1]?.style.reqId === slots[row]?.style.reqId) return
      const cell = { row, col: column.id }
      if (!editableCell(cell)) return
      const from = cellLine({ row: sourceRow, col: fromColumn.id })
      if (!from) return
      const raw = fromColumn.id === "urgent" ? (from.style.urgent ? "Y" : "") : rawValue(from, fromColumn.id)
      const result = updateCell(next, cell, raw)
      next = result.next
      countSkip(skipCounts, result.skipped)
    }
    if (target.bottom > source.bottom) {
      const height = source.bottom - source.top + 1
      for (let row = source.bottom + 1; row <= target.bottom; row += 1) {
        const sourceRow = source.top + ((row - source.top) % height)
        for (let col = source.left; col <= source.right; col += 1) write(row, col, sourceRow, col)
      }
    } else if (target.right > source.right) {
      const width = source.right - source.left + 1
      for (let row = source.top; row <= source.bottom; row += 1) {
        for (let col = source.right + 1; col <= target.right; col += 1) {
          write(row, col, row, source.left + ((col - source.left) % width))
        }
      }
    }
    if (next !== requests) saveMutation(next)
    noticeSkips(skipCounts)
    const firstCol = visibleColumns[target.left], lastCol = visibleColumns[target.right]
    if (firstCol && lastCol) setRange({ anchor: { row: target.top, col: firstCol.id }, focus: { row: target.bottom, col: lastCol.id } })
  }
  commitFillRef.current = commitFill

  /** 채우기 미리보기 중 원본 선택 밖으로 늘어난 칸에 점선 테두리를 둘러 어디까지 채울지 보여 준다. */
  const inFillPreview = (row: number, colId: string): boolean => {
    if (!fillPreview) return false
    const col = colIndexOf.get(colId)
    if (col === undefined) return false
    const inside = row >= fillPreview.top && row <= fillPreview.bottom && col >= fillPreview.left && col <= fillPreview.right
    return inside && (!rect || row < rect.top || row > rect.bottom || col < rect.left || col > rect.right)
  }

  /** 좌측 고정 열의 누적 left 값. 조절된 너비를 따라간다. 행 번호 칸이 맨 왼쪽에 먼저 붙는다. */
  const fixedLeft = (id: string): number => {
    let left = ROW_NO_WIDTH
    for (const column of FIXED_COLUMNS) {
      if (column.id === id) return left
      left += widthOf(column)
    }
    return 0
  }

  const toggleGroup = (key: GroupKey) => {
    setOpenGroups((current) => {
      const next = { ...current, [key]: !current[key] }
      try { window.localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify(next)) } catch { /* 저장 실패는 무시한다. */ }
      return next
    })
  }

  /** 열 머리 오른쪽 끝을 끌어 그 열 하나의 너비를 바꾼다. */
  const startColumnResize = (column: RequestColumn, event: React.MouseEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    resizeCleanupRef.current?.()
    const startX = event.clientX
    const startWidth = widthOf(column)
    const previousUserSelect = document.body.style.userSelect
    let nextWidths = { ...colWidths }
    const onMouseMove = (moveEvent: globalThis.MouseEvent) => {
      nextWidths = { ...nextWidths, [column.id]: Math.max(MIN_COLUMN_WIDTH, startWidth + moveEvent.clientX - startX) }
      setColWidths(nextWidths)
    }
    const cleanup = () => {
      window.removeEventListener("mousemove", onMouseMove)
      window.removeEventListener("mouseup", cleanup)
      document.body.style.userSelect = previousUserSelect
      saveColumnWidths(nextWidths)
      if (resizeCleanupRef.current === cleanup) resizeCleanupRef.current = null
    }
    document.body.style.userSelect = "none"
    window.addEventListener("mousemove", onMouseMove)
    window.addEventListener("mouseup", cleanup)
    resizeCleanupRef.current = cleanup
  }

  /** 밴드 머리 오른쪽 끝을 끌면 그 밴드의 열들이 비율대로 함께 늘고 준다. */
  const startGroupResize = (columns: readonly RequestColumn[], event: React.MouseEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    resizeCleanupRef.current?.()
    const startX = event.clientX
    const startWidths = columns.map((column) => widthOf(column))
    const startTotal = startWidths.reduce((sum, width) => sum + width, 0)
    const minTotal = columns.length * MIN_COLUMN_WIDTH
    const previousUserSelect = document.body.style.userSelect
    let nextWidths = { ...colWidths }
    const onMouseMove = (moveEvent: globalThis.MouseEvent) => {
      const targetTotal = Math.max(minTotal, startTotal + moveEvent.clientX - startX)
      const factor = targetTotal / startTotal
      const patch: Record<string, number> = {}
      columns.forEach((column, index) => { patch[column.id] = Math.max(MIN_COLUMN_WIDTH, Math.round(startWidths[index] * factor)) })
      nextWidths = { ...nextWidths, ...patch }
      setColWidths(nextWidths)
    }
    const cleanup = () => {
      window.removeEventListener("mousemove", onMouseMove)
      window.removeEventListener("mouseup", cleanup)
      document.body.style.userSelect = previousUserSelect
      saveColumnWidths(nextWidths)
      if (resizeCleanupRef.current === cleanup) resizeCleanupRef.current = null
    }
    document.body.style.userSelect = "none"
    window.addEventListener("mousemove", onMouseMove)
    window.addEventListener("mouseup", cleanup)
    resizeCleanupRef.current = cleanup
  }

  const resetColumnWidths = () => {
    const defaults = Object.fromEntries(ALL_COLUMNS.map((column) => [column.id, column.width]))
    setColWidths(defaults)
    saveColumnWidths(defaults)
  }

  const commitCell = (line: Line, columnId: string, raw: string) => {
    if (line.kind === "style") {
      if (columnId === "origWeight") {
        const trimmed = raw.trim()
        const parsed = trimmed === "" ? "" : Number(trimmed)
        if (parsed !== "" && !Number.isFinite(parsed)) return
        patchStyle(line.style.reqId, { origWeight: parsed })
        return
      }
      patchStyle(line.style.reqId, { [columnId]: raw } as Partial<RequestStyle>)
      return
    }
    const { style, option } = line
    let optionValue: string | number = raw
    if (columnId === "weight") {
      const trimmed = raw.trim()
      const parsed = trimmed === "" ? "" : Number(trimmed)
      if (parsed !== "" && !Number.isFinite(parsed)) return
      optionValue = parsed
    }
    if (columnId === "construction") {
      const matched = matchConstruction(raw)
      if (matched === null) return
      optionValue = matched
    }
    if (columnId === "co") {
      const matched = matchCompany(raw)
      if (matched === null) return
      optionValue = matched
    }
    commitRequests(requests.map((item) => item.reqId !== style.reqId ? item : {
      ...item,
      options: item.options.map((current) => current.optId === option.optId ? { ...current, [columnId]: optionValue } : current),
      updatedAt: new Date().toISOString(),
    }))
  }

  const resetRowHeights = () => {
    setRowHeights({})
    saveViewPref(ROW_HEIGHTS_KEY, {})
  }

  const startRowResize = (reqId: string, startHeight: number, minimumHeight: number, event: React.MouseEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    resizeCleanupRef.current?.()
    const startY = event.clientY
    const previousUserSelect = document.body.style.userSelect
    const previousCursor = document.body.style.cursor
    let nextHeight = startHeight
    let nextHeights = { ...rowHeights }
    let frame: number | null = null
    const applyHeight = () => {
      frame = null
      nextHeights = { ...nextHeights, [reqId]: nextHeight }
      setRowHeights(nextHeights)
    }
    const onMouseMove = (moveEvent: globalThis.MouseEvent) => {
      nextHeight = Math.min(MAX_ROW_HEIGHT, Math.max(minimumHeight, startHeight + moveEvent.clientY - startY))
      if (frame === null) frame = window.requestAnimationFrame(applyHeight)
    }
    const cleanup = () => {
      window.removeEventListener("mousemove", onMouseMove)
      window.removeEventListener("mouseup", cleanup)
      if (frame !== null) window.cancelAnimationFrame(frame)
      nextHeights = { ...nextHeights, [reqId]: nextHeight }
      setRowHeights(nextHeights)
      saveViewPref(ROW_HEIGHTS_KEY, nextHeights)
      document.body.style.userSelect = previousUserSelect
      document.body.style.cursor = previousCursor
      if (resizeCleanupRef.current === cleanup) resizeCleanupRef.current = null
    }
    document.body.style.userSelect = "none"
    document.body.style.cursor = "row-resize"
    window.addEventListener("mousemove", onMouseMove)
    window.addEventListener("mouseup", cleanup)
    resizeCleanupRef.current = cleanup
  }

  const resetRowHeight = (reqId: string) => {
    const next = { ...rowHeights }
    delete next[reqId]
    setRowHeights(next)
    saveViewPref(ROW_HEIGHTS_KEY, next)
  }

  /**
   * 포커스 셀을 화면 안으로 굴린다.
   * 스타일 값은 rowSpan으로 묶여 있어 그 줄에 td가 없을 수 있다. 위로 올라가며 묶음의 첫 칸을 찾는다.
   */
  const scrollCellIntoView = (cell: CellRef) => {
    window.requestAnimationFrame(() => {
      const root = scrollRef.current
      if (!root) return
      for (let row = cell.row; row >= 0; row -= 1) {
        const found = root.querySelector<HTMLElement>(`td[data-slot-index="${row}"][data-col-id="${CSS.escape(cell.col)}"]`)
        if (found) { found.scrollIntoView({ block: "nearest", inline: "nearest" }); return }
      }
    })
  }

  const moveSelection = (direction: CellMove, extend = false, wrap = false) => {
    if (!range || !visibleColumns.length || !slots.length) return
    let row = range.focus.row, col = colIndexOf.get(range.focus.col) ?? 0
    if (direction === "left" || direction === "right") {
      col += direction === "left" ? -1 : 1
      if (wrap && col < 0) { col = visibleColumns.length - 1; row -= 1 }
      if (wrap && col >= visibleColumns.length) { col = 0; row += 1 }
    } else {
      const column = visibleColumns[col]
      if (column.scope === "style") {
        const reqId = slots[row]?.style.reqId
        if (direction === "up") { while (row >= 0 && slots[row]?.style.reqId === reqId) row -= 1 }
        else { while (row < slots.length && slots[row]?.style.reqId === reqId) row += 1 }
      } else row += direction === "up" ? -1 : 1
    }
    row = Math.max(0, Math.min(slots.length - 1, row)); col = Math.max(0, Math.min(visibleColumns.length - 1, col))
    setCellAnchor({ row, col: visibleColumns[col].id }, extend)
    scrollCellIntoView({ row, col: visibleColumns[col].id })
  }
  const beginCellEdit = (cell: CellRef, seed?: string) => { if (readOnly) { commitRequests(requests); return } if (editableCell(cell)) setEditCell({ ...cell, seed }) }
  const buildCopyText = (cut = false): string | null => {
    if (!rect) return null
    const lines: string[] = []
    for (let r = rect.top; r <= rect.bottom; r += 1) {
      const values: string[] = []
      for (let c = rect.left; c <= rect.right; c += 1) {
        const column = visibleColumns[c], slot = slots[r], line = cellLine({ row: r, col: column.id })
        const firstSlot = r === 0 || slots[r - 1]?.style.reqId !== slot?.style.reqId
        values.push(tsvCell(line && (column.scope === "option" || firstSlot) ? column.id === "urgent" ? (line.style.urgent ? "Y" : "") : rawValue(line, column.id) : ""))
      }
      lines.push(values.join("\t"))
    }
    const value = lines.join("\n"); clipRef.current = { text: value, cut, rect, inOs: false }
    const count = (rect.bottom - rect.top + 1) * (rect.right - rect.left + 1)
    flashNotify(cut ? `${count}개 셀 잘라내기` : `${count}개 셀 복사`)
    return value
  }
  const copyRange = async (cut = false) => {
    const value = buildCopyText(cut)
    if (value === null) return
    try {
      await navigator.clipboard.writeText(value)
      if (clipRef.current?.text === value) clipRef.current.inOs = true
    } catch {
      setNotice({ kind: "error", text: "브라우저 클립보드에 넣지 못했습니다. 이 화면 안에서는 붙여넣을 수 있습니다." })
      if (clipRef.current?.text === value) clipRef.current.inOs = false
    }
  }
  const clipboardText = async (): Promise<string> => {
    const mine = clipRef.current
    if (mine && !mine.inOs) return mine.text
    try { const os = await navigator.clipboard.readText(); if (os) return os } catch { /* 권한 없음 */ }
    return mine?.text ?? ""
  }
  const pasteRange = async (nativeText?: string) => {
    if (!rect) return
    const value = nativeText ?? await clipboardText(); if (!value) return
    let next = requests
    const skipCounts: SkipCounts = { number: 0, construction: 0, company: 0, result: 0 }
    if (clipRef.current?.cut) cellsInRect(clipRef.current.rect).forEach((cell) => { if (editableCell(cell)) next = updateCell(next, cell, "").next })
    const grid = parseTsvGrid(value)
    const singleFill = grid.length === 1 && grid[0].length === 1 && (rect.top !== rect.bottom || rect.left !== rect.right)
    if (singleFill) cellsInRect().forEach((cell) => { const result = updateCell(next, cell, grid[0][0]); next = result.next; countSkip(skipCounts, result.skipped) })
    else grid.forEach((line, r) => line.forEach((raw, c) => { const row = rect.top + r, column = visibleColumns[rect.left + c]; if (!column || !slots[row]) return; const slot = slots[row]; if (column.scope === "style" && row > 0 && slots[row - 1]?.style.reqId === slot.style.reqId) return; const result = updateCell(next, { row, col: column.id }, raw); next = result.next; countSkip(skipCounts, result.skipped) }))
    if (next !== requests) saveMutation(next); if (clipRef.current) clipRef.current.cut = false
    noticeSkips(skipCounts)
  }
  const changeOptions = (mode: "above" | "below" | "delete", anchor: { x: number; y: number }) => {
    if (!rect) return
    const targets = new Map<string, Set<number>>()
    for (let r = rect.top; r <= rect.bottom; r += 1) { const slot = slots[r]; if (!slot) continue; const set = targets.get(slot.style.reqId) ?? new Set<number>(); set.add(slot.optionIndex); targets.set(slot.style.reqId, set) }
    // 선택 영역이 여러 스타일에 걸칠 수 있어 건수를 세어 되묻는다(R293).
    const lineCount = [...targets.values()].reduce((sum, set) => sum + set.size, 0)
    if (lineCount === 0) { setRowMenu(null); return }
    const scope = targets.size > 1 ? `스타일 ${targets.size}건의 ` : ""
    const question = mode === "delete"
      ? `${scope}옵션 ${lineCount}줄을 삭제할까요?\n적어 둔 값이 함께 지워집니다.`
      : `${scope}선택한 ${lineCount}줄 ${mode === "below" ? "아래" : "위"}에 빈 옵션을 넣을까요?`
    setRowMenu(null)
    askConfirm(anchor, question, () => {
      const now = new Date().toISOString()
      const next = requests.map((style) => { const indices = targets.get(style.reqId); if (!indices) return style; let options = [...style.options]; if (mode === "delete") options = options.filter((_, i) => !indices.has(i)); else [...indices].sort((a,b) => b-a).forEach((i) => options.splice(i + (mode === "below" ? 1 : 0), 0, blankOption(style.reqId, 1))); return { ...style, options: renumber(style.reqId, options), updatedAt: now } })
      saveMutation(next)
      if (mode === "delete") {
        const gone: (string | undefined)[] = []
        requests.forEach((style) => { const indices = targets.get(style.reqId); if (indices) indices.forEach((index) => gone.push(style.options[index]?.lineId)) })
        void dropDdLinks(gone)
      }
    }, { confirmLabel: mode === "delete" ? "삭제" : "삽입", danger: mode === "delete" })
  }
  const replaceAllMatches = () => {
    if (!findValue) return
    const targets = replaceScope === "selection" ? cellsInRect() : slots.flatMap((_, row) => visibleColumns.map((column) => ({ row, col: column.id })))
    let next = requests
    targets.forEach((cell) => { if (!editableCell(cell) || cell.col === "urgent") return; const line = cellLine(cell); if (!line) return; const before = rawValue(line, cell.col), after = replaceText(before, findValue, replaceValue, replaceMatchCase); if (after !== before) next = updateCell(next, cell, after).next })
    if (next !== requests) saveMutation(next); setReplaceOpen(false)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.isComposing) return
    // 확인 상자가 열려 있는 동안에는 표 단축키를 막는다. Esc 는 취소다(R294).
    if (confirmPrompt) {
      if (event.key === "Escape") { event.preventDefault(); setConfirmPrompt(null) }
      return
    }
    const active = document.activeElement
    if (active instanceof HTMLElement && active.closest("input,textarea,select,[contenteditable=true],[role=dialog]")) return
    const mod = event.ctrlKey || event.metaKey, key = event.key.toLowerCase()
    if (mod && key === "h") { event.preventDefault(); setReplaceScope(rect ? "selection" : "all"); setReplaceOpen(true); return }
    if (mod && key === "c") { nativeClipPendingRef.current = "copy"; setTimeout(() => { if (nativeClipPendingRef.current === "copy") { nativeClipPendingRef.current = null; void copyRange() } }, 0); return }
    if (mod && key === "x") { nativeClipPendingRef.current = "cut"; setTimeout(() => { if (nativeClipPendingRef.current === "cut") { nativeClipPendingRef.current = null; void copyRange(true) } }, 0); return }
    if (mod && key === "v") { nativeClipPendingRef.current = "paste"; setTimeout(() => { if (nativeClipPendingRef.current === "paste") { nativeClipPendingRef.current = null; void pasteRange() } }, 0); return }
    if (mod && key === "d") { event.preventDefault(); fillDown(); return }
    if (mod && key === "z" && event.shiftKey) { event.preventDefault(); redoLast(); return }
    if (mod && key === "z") { event.preventDefault(); undoLast(); return }
    if (mod && key === "y") { event.preventDefault(); redoLast(); return }
    if (mod && key === "f") { event.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); return }
    if (event.key === "Escape") { setRange(null); setRowMenu(null); return }
    if (event.key === "Delete" || event.key === "Backspace") { if (rect) { event.preventDefault(); clearRange() }; return }
    if (event.shiftKey && event.code === "Space") { if (range) { event.preventDefault(); selectWholeRow(range.focus.row) }; return }
    if (event.key.startsWith("Arrow")) { event.preventDefault(); moveSelection(event.key.slice(5).toLowerCase() as CellMove, event.shiftKey); return }
    if (event.key === "Tab") { event.preventDefault(); moveSelection(event.shiftKey ? "left" : "right", false, true); return }
    if (event.key === "Enter") { event.preventDefault(); moveSelection(event.shiftKey ? "up" : "down"); return }
    if (event.key === "F2") { if (range) { event.preventDefault(); beginCellEdit(range.focus) }; return }
    if (event.key.length === 1 && !mod && !event.altKey && range) { event.preventDefault(); beginCellEdit(range.focus, event.key) }
  }
  const keyHandlerRef = useRef(onKey); keyHandlerRef.current = onKey
  useEffect(() => { const listener = (event: KeyboardEvent) => keyHandlerRef.current(event); window.addEventListener("keydown", listener); return () => window.removeEventListener("keydown", listener) }, [])
  const clipboardHandlerRef = useRef({ buildCopyText, pasteRange, hasRect: Boolean(rect), confirmPrompt })
  clipboardHandlerRef.current = { buildCopyText, pasteRange, hasRect: Boolean(rect), confirmPrompt }
  useEffect(() => attachGridClipboard({
    onCopy: (cut) => {
      nativeClipPendingRef.current = null
      if (clipboardHandlerRef.current.confirmPrompt) return null
      const text = clipboardHandlerRef.current.buildCopyText(cut)
      if (text !== null && clipRef.current) clipRef.current.inOs = true
      return text
    },
    onPaste: (text) => {
      nativeClipPendingRef.current = null
      if (clipboardHandlerRef.current.confirmPrompt || !clipboardHandlerRef.current.hasRect) return false
      void clipboardHandlerRef.current.pasteRange(text)
      return true
    },
  }), [])
  const menuLine = rowMenu ? cellLine(rowMenu.cell) : null

  /** 양식 내려받기. 원장이 있으면 현재 값을 채워 준다. 받아서 고쳐 올리기 쉽다. */
  const downloadTemplate = async () => {
    setNotice(null)
    try {
      const images = await loadExportImages(visible
        .filter((style) => style.imageThumbPath || style.imagePath)
        .map((style) => ({ key: style.reqId, path: (style.imageThumbPath ?? style.imagePath) as string })))
      downloadBlob(await buildRequestWorkbook(visible, { minOptionRows: 4, mergeStyleCells: true, matchScreenWidths: true, images }), requestTemplateFileName())
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "양식을 만들지 못했습니다." })
    }
  }

  const ingest = async (file: File | undefined) => {
    if (!file) return
    if (readOnly || !activeBoardInfo) { commitRequests(requests); return }
    setNotice(null)
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true })
      const parsed = parseRequestWorkbook(workbook)
      const ignored = parsed.styles.filter((style) => style.chart.trim() && style.chart.trim() !== activeBoardInfo.name).length
      // 스타일 열이 없는 파일(분석 내려받기)은 번호를 보드 기준으로 다시 매긴다.
      // 이미 있는 Garment No.는 그 스타일의 번호를 그대로 쓴다. 재업로드로 순서가 흔들리지 않게 하려는 것이다.
      const renumber = parsed.derivedColumns.includes("seq")
      const seqByGarment = new Map(requests
        .filter((style) => style.boardId === activeBoard)
        .map((style) => [style.garmentNo.trim().toLocaleUpperCase("en-US"), style.seq]))
      let nextSeq = nextBoardSeq(requests, activeBoard)
      const incoming = parsed.styles.map((style) => {
        const base = { ...style, boardId: activeBoard, chart: activeBoardInfo.name }
        if (!renumber) return base
        const found = seqByGarment.get(style.garmentNo.trim().toLocaleUpperCase("en-US"))
        return { ...base, seq: found ?? nextSeq++ }
      })
      const { merged, added, updated, droppedLineIds } = mergeRequestStyles(requests, incoming, parsed.missingColumns)
      commitRequests(merged, "upload")
      // 파일에서 빠진 옵션에 DD 행이 연결돼 있으면 알리기만 한다. 업로드로 DD 연결을 자동으로 풀지 않는다.
      // 일부만 담긴 파일을 잘못 올려도 DD MASTER 쪽이 흐트러지지 않게 하려는 것이다(2026-10-13).
      const dropped = new Set(droppedLineIds)
      const orphaned = dropped.size ? useAppStore.getState().records.filter((record) => { const id = record.tech?.requestLink?.lineId; return id ? dropped.has(id) : false }).length : 0
      const skipped = parsed.warnings.length ? ` 확인할 내용 ${parsed.warnings.length}건: ${parsed.warnings.slice(0, 3).join(" / ")}${parsed.warnings.length > 3 ? " 외" : ""}` : ""
      setNotice({ kind: "ok", text: `추가 ${added}건, 갱신 ${updated}건을 반영했습니다.${skipped}${ignored ? ` 차트 열 값 ${ignored}건은 무시하고 현재 보드로 올렸습니다.` : ""}${orphaned ? ` 파일에서 빠진 옵션에 연결된 DD 행 ${orphaned}건이 있습니다. 연결은 그대로 두었으니 공정 칸에서 확인하십시오.` : ""}` })
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "파일을 읽지 못했습니다." })
    }
  }

  const downloadOptionTemplate = async () => {
    if (!activeBoardInfo) return
    setNotice(null)
    try {
      const prepared = ensureRequestLineIds(requests)
      if (prepared.changed && !commitRequests(prepared.next)) return
      const boardStyles = prepared.next.filter((style) => style.boardId === activeBoard)
      downloadBlob(await buildOptionWorkbook(boardStyles), optionSheetFileName(activeBoardInfo.name))
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "옵션 양식을 만들지 못했습니다." })
    }
  }

  const ingestOptions = async (file: File | undefined) => {
    if (!file || readOnly || !activeBoardInfo) return
    setNotice(null)
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true })
      const parsed = parseOptionWorkbook(workbook)
      const plan = planOptionUpdate(requests, activeBoard, parsed.rows)
      setOptionPlan({ ...plan, warnings: [...parsed.warnings, ...plan.warnings] })
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "옵션 파일을 읽지 못했습니다." })
    }
  }

  const applyOptions = () => {
    if (!optionPlan) return
    const result = applyOptionPlan(requests, optionPlan)
    const changed = result.next.some((style, index) => style !== requests[index])
    const saved = changed ? commitRequests(result.next, "upload") : false
    if (changed && !saved) return
    const conflictNotice = result.conflicts.length
      ? ` 그 사이 팀원이 고친 스타일 ${result.conflicts.length}건은 적용하지 않았습니다. 파일을 다시 올려 주세요.`
      : ""
    setNotice({
      kind: result.conflicts.length && !changed ? "error" : "ok",
      text: `${changed ? "화면에 반영했습니다. 서버 저장은 상단 동기화 표시로 확인하십시오." : "적용할 변경이 없습니다."}${conflictNotice}`,
    })
    setOptionPlan(null)
  }

  const cellValue = (line: Line, column: RequestColumn): ReactNode => {
    if (line.kind === "style") {
      if (column.scope === "option") return null
      const style = line.style
      switch (column.id) {
        case "image":
          return <ImageCell style={style} readOnly={readOnly} onUploaded={(paths) => patchStyle(style.reqId, { ...paths, imageFrom: undefined })} onOpen={() => setPreview(style)} onDelete={(anchor) => removeImage(style, anchor)} />
        case "garmentNo": return <span className="font-mono">{style.garmentNo}</span>
        case "boardName": {
          const board = requestBoards.find((item) => item.boardId === style.boardId)
          return board ? <button type="button" className="inline-flex items-center gap-1 rounded-full bg-[var(--muted)] px-1.5 py-0.5 text-[10px]" onClick={(event) => { event.stopPropagation(); if (board.status === "종결") { setArchiveSelected(requestArchive.filter((archive) => archive.boardId === board.boardId).sort((a, b) => b.closedAt.localeCompare(a.closedAt))[0]?.archiveId ?? null); setActiveBoard(ARCHIVE_VIEW) } else setActiveBoard(board.boardId) }}><span className="size-1.5 rounded-full" style={{ backgroundColor: boardKindColor(board.kind) }} />{board.name}{board.status === "종결" ? <span className="text-[var(--muted-foreground)]">종결</span> : null}</button> : <span className="text-[var(--muted-foreground)]">미분류</span>
        }
        case "brand": return style.brand
        case "contents": return style.contents
        case "origConstruction": return style.origConstruction
        case "origWeight": return text(style.origWeight)
        case "yarnAnalysis": return style.yarnAnalysis
        case "devConstruction": return style.devConstruction
        case "comment": return style.comment
        case "analyst": return style.analyst
        case "result": {
          const result = resultOf(style)
          const tone = result === "진행중" ? "bg-[color-mix(in_srgb,var(--chart-1)_14%,transparent)] text-[var(--chart-1)]" : result === "완료" ? "bg-[color-mix(in_srgb,var(--chart-2)_16%,transparent)] text-[var(--chart-2)]" : result === "드롭" ? "bg-[var(--muted)] text-[var(--muted-foreground)] line-through" : result === "묶음" ? "bg-[var(--muted)] text-[var(--muted-foreground)]" : "bg-[color-mix(in_srgb,var(--warning)_16%,transparent)] text-[var(--warning)]"
          return <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${tone}`}>{result}</span>
        }
        case "urgent": return style.urgent
          ? <span className="rounded-full bg-[color-mix(in_srgb,var(--destructive)_12%,transparent)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--destructive)]">URGENT</span>
          : null
        case "requester": return style.requester
        case "developer": return style.developer
        case "devPlan": return style.devPlan
        case "keyPoint": return style.keyPoint ?? ""
        case "teamOpinion": return style.teamOpinion ?? ""
        case "remark": return styleRemarkText(style)
        default: return null
      }
    }
    if (column.scope === "style") return null
    const option = line.option
    if (column.id === "ddStage") return renderDdStage(line.style, option)
    if (column.id === "ddLink") return renderDdLink(line.style, option)
    switch (column.id) {
      case "optNo": return <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--muted)] px-1.5 text-[10px] font-medium tabular-nums text-[var(--foreground)]">{option.no}</span>
      case "yarnDetail": return option.yarnDetail
      case "construction": return option.construction ?? ""
      case "co": return option.co ?? ""
      case "weight": return text(option.weight)
      case "color": return option.color
      case "dyeingMethod": return option.dyeingMethod
      case "finish": return option.finish ?? ""
      default: return null
    }
  }

  const renderDataCell = (
    line: Line,
    column: RequestColumn,
    slotIndex: number,
    height: number,
    maxHeight: number,
    rowSpan?: number,
  ): ReactNode => {
    const fixed = FIXED_COLUMNS.some((item) => item.id === column.id)
    const kind = editKindOf(column.id, team1)
    const editable = kind !== null
    const cellRef = { row: slotIndex, col: column.id }
    const editing = editable && editCell?.row === slotIndex && editCell.col === column.id && kind !== "toggle"
    const isOption = line.kind === "option"
    const sel = selectionFor(slotIndex, column)
    // 전부 끝났으면 병합된 스타일 칸까지, 일부만 끝났으면 그 옵션 줄의 옵션 칸만 흐리게 한다.
    const closed = closedByStyle.get(line.style.reqId)
    // 묶음은 다른 스타일에 합쳐 진행하는 건이라 옵션 공정과 무관하게 블럭 전체를 덮는다(R392).
    const bundled = resultOf(line.style) === "묶음"
    const dimmed = bundled || Boolean(closed && (closed.allClosed || (line.kind === "option" && closed.closed.has(line.option.optId))))
    return (
      <TableCell
        key={column.id}
        rowSpan={rowSpan}
        data-col-id={column.id}
        data-slot-index={slotIndex}
        className={`relative min-w-0 overflow-hidden border-b border-r border-[var(--border)] p-0 align-top text-xs ${sel.inRange ? "bg-[color-mix(in_srgb,var(--grid-selection)_8%,var(--card))]" : dimmed ? CLOSED_CELL_BG : column.id === "remark" ? "bg-[color-mix(in_srgb,var(--warning)_7%,var(--card))]" : "bg-[var(--card)]"} ${isOption ? "" : "border-b-[color-mix(in_srgb,var(--foreground)_16%,var(--border))]"} ${fixed ? "sticky z-10" : ""} ${readOnly ? "cursor-default" : "cursor-cell"} ${inFillPreview(slotIndex, column.id) ? "outline outline-1 outline-dashed outline-[var(--grid-selection)] -outline-offset-1" : ""}`}
        style={{ height, width: widthOf(column), boxShadow: selectionShadow(sel), ...(fixed ? { left: fixedLeft(column.id) } : null) }}
        title={isOption ? String(rawValue(line, column.id) ?? "") : editable ? "더블클릭해서 수정" : !team1 && TEAM1_ONLY_COLUMNS.has(column.id) ? "Remark와 결과는 1팀만 고칠 수 있습니다." : undefined}
        onMouseDown={(event) => onCellMouseDown(event, cellRef)}
        onMouseEnter={() => onCellEnter(cellRef)}
        onContextMenu={(event) => { event.preventDefault(); setCellAnchor(cellRef); setRowMenu({ x: event.clientX, y: event.clientY, cell: cellRef }) }}
        onDoubleClick={() => {
          if (!editable) return
          if (kind === "toggle") { const result = updateCell(requests, cellRef, line.style.urgent ? "" : "Y"); if (result.next !== requests) saveMutation(result.next); return }
          setEditCell(cellRef)
        }}
      >
        {editing ? (
          <CellEditor
            kind={kind}
            initial={editCell?.seed ?? rawValue(line, column.id)}
            members={ownerOptions}
            onCommit={(next, move, fillRange) => { fillRange && rect ? applyCells(cellsInRect(), next) : applyCells([cellRef], next); setEditCell(null); if (move) moveSelection(move) }}
            onCancel={() => setEditCell(null)}
          />
        ) : (
          <div
            className={`h-full overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] [scrollbar-width:thin] px-2 py-1 leading-snug ${column.align === "center" ? "text-center" : column.align === "right" ? "text-right tabular-nums" : ""}`}
            style={{ maxHeight }}
            title={isOption ? String(rawValue(line, column.id) ?? "") : undefined}
          >
            {cellValue(line, column)}
          </div>
        )}
        <FillHandle visible={sel.handle && !readOnly} onMouseDown={startFill} />
        {isOption && column.id === "optNo" ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={`옵션 ${line.option.no} 삭제`}
            title="옵션 삭제"
            className="absolute right-0 top-1/2 size-5 -translate-y-1/2 p-0 opacity-0 group-hover/opt:opacity-100"
            onClick={(event) => { event.stopPropagation(); removeOption(line.style, line.option, { x: event.clientX, y: event.clientY }) }}
          >
            <Trash2 className="size-3" />
          </Button>
        ) : null}
      </TableCell>
    )
  }

  const submitBoard = (values: RequestBoardValues) => {
    const now = new Date().toISOString()
    if (boardDialog === "create") {
      const board: RequestBoard = { ...values, boardId: crypto.randomUUID(), status: "진행", order: openBoards.reduce((max, item) => Math.max(max, item.order), 0) + 1, createdAt: now, updatedAt: now, createdBy: actor.email, createdByName: actor.name, history: [boardEvent(actor, "create", { to: values.name }, now)] }
      saveRequestBoards([...requestBoards, board]); setActiveBoard(board.boardId)
    } else if (activeBoardInfo) {
      const fields = ["name", "kind", "team", "note", "createdBy", "createdByName"] as const
      const history = fields.filter((field) => activeBoardInfo[field] !== values[field]).map((field) => boardEvent(actor, "update", { target: field, from: String(activeBoardInfo[field]), to: String(values[field]) }, now))
      const nextBoard = { ...activeBoardInfo, ...values, updatedAt: now, history: [...activeBoardInfo.history, ...history] }
      const boards = requestBoards.map((item) => item.boardId === nextBoard.boardId ? nextBoard : item)
      if (values.name !== activeBoardInfo.name) saveRequestsAndBoards(requests.map((style) => style.boardId === nextBoard.boardId ? { ...style, chart: values.name, updatedAt: now } : style), boards)
      else saveRequestBoards(boards)
    }
    setBoardDialog(null)
  }
  const deleteBoard = () => {
    if (!activeBoardInfo || !isOwner) return
    const boardName = activeBoardInfo.name
    const removedReqIds = requests.filter((style) => style.boardId === activeBoardInfo.boardId).map((style) => style.reqId)
    const next = removeBoardWithStyles(requests, requestBoards, activeBoardInfo.boardId)
    saveRequestsAndBoards(next.requests, next.boards, "clear")
    unlinkAnalysis(removedReqIds)
    setUndoStack([]); setRedoStack([]); setActiveBoard(ALL_BOARDS); setBoardDialog(null); setDeleteOpen(false)
    setNotice({ kind: "ok", text: `보드 "${boardName}"와 스타일 ${next.removedStyles}건을 삭제했습니다.` })
  }
  const closeActiveBoard = ({ memo, fillResult }: { memo: string; fillResult?: Exclude<RequestResult, "진행중"> }) => {
    if (!activeBoardInfo || !canManageBoard(activeBoardInfo, authUser?.email, isOwner)) return
    const now = new Date().toISOString()
    const nextRequests = requests.map((style) => style.boardId === activeBoardInfo.boardId && resultOf(style) === "진행중" && fillResult ? { ...style, result: fillResult, resultAt: now, updatedAt: now } : style)
    const history = appendRequestHistory(requests, nextRequests, requestBoards, actor, now)
    const boards = closeBoard(history.boards, activeBoardInfo.boardId, actor, memo, now)
    const closed = boards.find((board) => board.boardId === activeBoardInfo.boardId)
    if (!closed) return
    const archive = buildBoardArchive(closed, nextRequests.filter((style) => style.boardId === closed.boardId), (option) => requestProcessStage(ddByLine, option), (option) => requestDdStatus(ddByLine, option).flNo)
    saveRequestsAndBoards(nextRequests, boards, "edit")
    saveRequestArchive([...requestArchive, archive])
    setUndoStack([]); setRedoStack([]); setCloseOpen(false); setArchiveSelected(archive.archiveId); setActiveBoard(ARCHIVE_VIEW)
  }
  const reopenArchivedBoard = (boardId: string) => { saveRequestBoards(reopenBoard(requestBoards, boardId, actor)); setActiveBoard(boardId) }
  const downloadArchive = async (archive: RequestArchive) => {
    try {
      const images = await loadExportImages(archive.styles
        .filter((style) => style.imageThumbPath || style.imagePath)
        .map((style) => ({ key: style.reqId, path: (style.imageThumbPath ?? style.imagePath) as string })))
      downloadBlob(await buildRequestWorkbook(archive.styles, { minOptionRows: 4, mergeStyleCells: true, matchScreenWidths: true, images }), requestTemplateFileName())
    }
    catch (error) { setNotice({ kind: "error", text: error instanceof Error ? error.message : "엑셀을 만들지 못했습니다." }) }
  }

  return (
    // --grid-selection 은 선택 테두리(selectionShadow)와 선택 배경, 채우기 핸들 색이 모두 쓴다.
    // 없으면 box-shadow 와 color-mix 가 무효가 되어 선택이 하나도 안 보인다. DD MASTER, WAREHOUSE 와 같은 값이다.
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-4" style={{ "--grid-selection": "#217346" } as CSSProperties}>
      <CenterFlash message={flashMessage} />
      <div className="flex shrink-0 items-center gap-2 overflow-x-auto">
        {/* 보드 탭 레일. 전체와 보드 묶음을 구분선으로 가르고, 보드마다 종류 색 막대와 건수 배지로 구분한다. */}
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--muted)_55%,transparent)] p-1">
          <button type="button" title="모든 보드의 스타일을 모아 봅니다(보기 전용)" onClick={() => setActiveBoard(ALL_BOARDS)} className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-[background-color,box-shadow,color] duration-150 ${activeBoard === ALL_BOARDS ? "bg-[var(--card)] font-semibold text-[var(--foreground)] shadow-sm ring-1 ring-[var(--border)]" : "text-[var(--muted-foreground)] hover:bg-[color-mix(in_srgb,var(--card)_70%,transparent)]"}`} style={activeBoard === ALL_BOARDS ? { boxShadow: "inset 0 -2px 0 var(--primary)" } : undefined}><span className="size-2 rounded-full bg-[var(--primary)]" />전체<Badge variant="secondary" className="h-5 px-1.5 tabular-nums">{requests.length}</Badge><span className="text-[10px] font-normal text-[var(--muted-foreground)]">보기 전용</span></button>
          {openBoards.length ? <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-[var(--border)]" /> : null}
          {openBoards.map((board) => {
            const color = boardKindColor(board.kind)
            const active = activeBoard === board.boardId
            return <button key={board.boardId} type="button" title={`${board.name}, ${board.kind}${board.team ? `, ${board.team}` : ""}`} onClick={() => setActiveBoard(board.boardId)}
              className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-[background-color,box-shadow,color,border-color] duration-150 ${active ? "border-[var(--border)] bg-[var(--card)] font-semibold text-[var(--foreground)] shadow-sm" : "border-transparent text-[var(--muted-foreground)] hover:border-[var(--border)] hover:bg-[color-mix(in_srgb,var(--card)_70%,transparent)]"}`}
              style={{ boxShadow: active ? `inset 3px 0 0 ${color}, inset 0 -2px 0 ${color}` : `inset 3px 0 0 color-mix(in srgb, ${color} 55%, transparent)` }}>
              <span className="max-w-40 truncate">{board.name}</span>
              <span className="h-5 min-w-5 rounded-full px-1.5 text-[10px] font-semibold leading-5 tabular-nums" style={{ color, background: `color-mix(in srgb, ${color} ${active ? 18 : 12}%, transparent)` }}>{requests.filter((style) => style.boardId === board.boardId).length}</span>
            </button>
          })}
        </div>
        <Button type="button" size="sm" disabled={!currentUserCanEditKey("requestBoards")} onClick={() => setBoardDialog("create")} className="shrink-0 gap-1 rounded-lg shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_2px_6px_color-mix(in_srgb,var(--primary)_35%,transparent)] transition-transform active:translate-y-px"><Plus className="size-4" />새 보드</Button>
        <Button type="button" size="sm" variant={activeBoard === ARCHIVE_VIEW ? "secondary" : "outline"} className="shrink-0 rounded-lg" onClick={() => setActiveBoard(ARCHIVE_VIEW)}><Archive className="size-3.5" />보관함<Badge variant="secondary" className="h-5 px-1.5 tabular-nums">{requestBoards.filter((board) => board.status === "종결").length}</Badge></Button>
        {activeBoard !== ARCHIVE_VIEW ? (
          <div className="ml-2 flex min-w-0 flex-1 items-center gap-1.5">
            <Select value={searchScope} onValueChange={(next) => setSearchScope(next as SearchScope)}>
              <SelectTrigger className="h-8 w-36 shrink-0 text-[11px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="board">현재 보드에서 검색</SelectItem>
                <SelectItem value="all">전체 보드에서 검색</SelectItem>
              </SelectContent>
            </Select>
            <label className="relative block min-w-0 flex-1">
              <span className="sr-only">의뢰 전체 열 검색</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
              <Input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="전체 열 검색 (Ctrl+F)"
                className="h-8 pl-8 pr-8 text-[11px]"
              />
              {search ? (
                <button type="button" aria-label="검색어 지우기" onClick={() => { setSearch(""); searchRef.current?.focus() }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
                  <X className="size-3.5" />
                </button>
              ) : null}
            </label>
          </div>
        ) : null}
        {activeBoard !== ARCHIVE_VIEW ? <div className="flex shrink-0 items-center gap-2">
          <input
            ref={uploadRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(event) => { void ingest(event.target.files?.[0]); event.target.value = "" }}
          />
          <input
            ref={optionUploadRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(event) => { void ingestOptions(event.target.files?.[0]); event.target.value = "" }}
          />
          <Button type="button" size="sm" variant="outline" onClick={() => void downloadTemplate()}>
            <Download className="size-4" />양식 내려받기
          </Button>
          {!readOnly ? <Button type="button" size="sm" variant="outline" onClick={() => uploadRef.current?.click()}>
            <Upload className="size-4" />업로드
          </Button> : null}
          {activeBoard !== ALL_BOARDS ? <Button type="button" size="sm" variant="outline" onClick={() => void downloadOptionTemplate()}>
            <Download className="size-4" />옵션 양식
          </Button> : null}
          {activeBoard !== ALL_BOARDS && !readOnly ? <Button type="button" size="sm" variant="outline" onClick={() => optionUploadRef.current?.click()}>
            <Upload className="size-4" />옵션 채우기
          </Button> : null}
        </div> : null}
      </div>

      {activeBoard === ARCHIVE_VIEW ? <RequestArchiveView archives={requestArchive} boards={requestBoards} selectedId={archiveSelected} onSelect={setArchiveSelected} canManage={(board) => canManageBoard(board, authUser?.email, isOwner)} onReopen={reopenArchivedBoard} onDownload={(archive) => void downloadArchive(archive)} /> : <>
      {activeBoardInfo ? <RequestBoardHeader board={activeBoardInfo} styles={scoped} stageOf={(option) => requestProcessStage(ddByLine, option)} canManage={canManageBoard(activeBoardInfo, authUser?.email, isOwner)} canDelete={canDeleteBoard(activeBoardInfo, isOwner)} onEdit={() => setBoardDialog("edit")} onCloseBoard={() => setCloseOpen(true)} onDelete={() => setDeleteOpen(true)} /> : null}

      <div
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--radius)] border border-t-4 border-[var(--border)] bg-[var(--card)]"
        style={{ borderTopColor: activeBoardInfo ? boardKindColor(activeBoardInfo.kind) : "var(--primary)" }}
      >
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-[var(--border)] p-2">
          <Select value={sortKey} onValueChange={(next) => setSortKey(next as SortKey)}>
            <SelectTrigger className="h-7 w-32 text-[11px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(SORT_LABEL) as SortKey[]).map((key) => (
                <SelectItem key={key} value={key}>{SORT_LABEL[key]} 순</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {sortBy ? <Button type="button" size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-[11px] text-[var(--muted-foreground)]" onClick={() => setSortBy(null)}><X className="size-3.5" />정렬 해제</Button> : null}
          {Object.keys(columnFilters).length ? <Button type="button" size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-[11px] text-[var(--muted-foreground)]" onClick={() => setColumnFilters({})}><X className="size-3.5" />필터 해제 {Object.keys(columnFilters).length}</Button> : null}
          <Tabs value={stage} onValueChange={(next) => setStage(next as StageFilter)}><TabsList>{(["전체", "분석", "개발"] as StageFilter[]).map((key) => <TabsTrigger key={key} value={key} className="h-6 px-2 text-[10px]">{key} {key === "전체" ? searchBase.length : searchBase.filter((item) => item.stage === key).length}</TabsTrigger>)}</TabsList></Tabs>
          <Button type="button" size="sm" variant={urgentOnly ? "default" : "outline"} className="h-7 shrink-0 px-2 text-[11px]" aria-pressed={urgentOnly} onClick={() => setUrgentOnly(!urgentOnly)}>
            <Flame className="size-3.5" />URGENT만
          </Button>
          <span className="shrink-0 text-xs text-[var(--muted-foreground)]">
            스타일 <strong className="text-[var(--foreground)]">{visible.length.toLocaleString("ko-KR")}</strong> · 옵션 <strong className="text-[var(--foreground)]">{optionCount.toLocaleString("ko-KR")}</strong>
          </span>
          {!readOnly ? (
            <ShinyActionButton tone="aurora" size="xs" rounded="full" className="ml-3" icon={<Plus />} onClick={() => setDraft(blankStyle())}>신규 의뢰</ShinyActionButton>
          ) : null}
          <div className="ml-auto flex items-center gap-1">
            {COLUMN_GROUPS.map((group) => (
              <button
                type="button"
                key={group.key}
                aria-pressed={openGroups[group.key]}
                title={openGroups[group.key] ? `${group.label} 열 접기` : `${group.label} 열 펼치기`}
                onClick={() => toggleGroup(group.key)}
                className={`flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[11px] font-normal transition-colors ${openGroups[group.key]
                  ? "border-transparent text-white"
                  : "border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)]"}`}
                style={openGroups[group.key] ? { backgroundColor: group.color } : undefined}
              >
                {openGroups[group.key] ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                {group.label}
                <span className="opacity-75">{group.columns.length}</span>
              </button>
            ))}
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[11px] text-[var(--muted-foreground)]" onClick={resetColumnWidths} title="열 너비를 기본값으로 되돌립니다">
              <RotateCcw className="size-3.5" />너비 초기화
            </Button>
            {hiddenColumnList.length ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
                    숨긴 열 <span className="tabular-nums">{hiddenColumnList.length}</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={4} collisionPadding={8} className="z-[80] max-h-64 w-44 overflow-auto">
                  <DropdownMenuItem onSelect={() => showAllColumns()} className="text-[11px] font-medium">모두 다시 보이기</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {hiddenColumnList.map((column) => (
                    <DropdownMenuItem key={column.id} onSelect={() => showColumn(column.id)} className="truncate text-[11px]">{column.label}</DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[11px] text-[var(--muted-foreground)]" onClick={resetRowHeights} title="행 높이를 기본값으로 되돌립니다">
              <RotateCcw className="size-3.5" />높이 초기화
            </Button>
          </div>
        </div>
        {notice ? (
          <div role="status" className={`mx-2 mt-2 rounded-full bg-[var(--muted)] px-3 py-1 text-xs ${notice.kind === "error" ? "text-[var(--destructive)]" : "text-[var(--muted-foreground)]"}`}>
            {notice.text}
            <button type="button" className="ml-2 underline underline-offset-2" onClick={() => setNotice(null)}>닫기</button>
          </div>
        ) : null}
        {/* 원장 자체가 빈 것과 검색·필터에 아무것도 안 걸린 것은 다른 상태다. 섞으면 "자료가 사라졌다"로 읽힌다. */}
        {searchBase.length > 0 && visible.length === 0 ? (
          <div className="flex flex-1 items-center justify-center p-10">
            <p className="text-center text-sm text-[var(--muted-foreground)]">
              조건에 맞는 의뢰가 없습니다.
              <br />
              {searchTerms.length && searchScope === "board" ? "다른 보드에 있을 수 있습니다. 검색 범위를 전체 보드로 바꿔 보십시오." : "검색어나 머리글 필터를 지우면 다시 보입니다."}
            </p>
          </div>
        ) : searchBase.length === 0 ? (
          <div onContextMenu={(event) => { if (readOnly) return; event.preventDefault(); setRowMenu(null); setBottomMenu({ x: event.clientX, y: event.clientY }) }} className="flex flex-1 items-center justify-center p-10">
          <p className="text-center text-sm text-[var(--muted-foreground)]">
            {readOnly ? "아직 등록된 의뢰가 없습니다. 보드 탭에서 추가하세요." : "이 보드에 아직 스타일이 없습니다. 신규 의뢰나 빈 곳 우클릭으로 추가하세요."}
            <br />
            {!readOnly ? "양식 내려받기로 엑셀을 받아 채운 뒤 업로드할 수 있습니다." : null}
          </p>
          </div>
      ) : (
        <>
        {readOnly ? <ReadOnlyBanner reason="보기 전용" hint={crossBoard
          ? "전체 보드 검색 결과입니다. 고치려면 검색 범위를 현재 보드로 바꾸십시오."
          : activeBoard === ARCHIVE_VIEW ? "종결된 보드의 기록입니다. 고칠 수 없습니다." : "고치려면 위에서 보드 탭을 고르십시오."} /> : null}
        <div ref={scrollRef} onContextMenu={(event) => { if (readOnly || (event.target as HTMLElement).closest("table")) return; event.preventDefault(); setRowMenu(null); setBottomMenu({ x: event.clientX, y: event.clientY }) }} className="min-h-0 flex-1 overflow-auto">
          <table
            className="table-fixed border-separate border-spacing-0 text-xs"
            style={{ width: tableWidth, minWidth: tableWidth }}
          >
            <colgroup>
              <col style={{ width: ROW_NO_WIDTH }} />
              {visibleColumns.map((column) => <col key={column.id} style={{ width: widthOf(column) }} />)}
              <col style={{ width: ACTION_WIDTH }} />
            </colgroup>
            <TableHeader className="sticky top-0 z-30 bg-[var(--card)] shadow-sm">
              <TableRow>
                <TableHead
                  rowSpan={2}
                  title="행 번호. 행을 우클릭하면 옵션 추가와 삭제를 할 수 있습니다."
                  className="sticky left-0 top-0 z-50 border-b border-r border-[var(--border)] bg-[var(--muted)] px-2 text-center text-[10px] font-normal text-[var(--muted-foreground)]"
                  style={{ width: ROW_NO_WIDTH }}
                >
                  #
                </TableHead>
                {FIXED_COLUMNS.map((column) => (
                  <TableHead
                    key={column.id}
                    rowSpan={2}
                    className="relative sticky top-0 z-40 border-b border-r border-[var(--border)] bg-[var(--muted)] px-2 text-center text-xs font-normal text-[var(--muted-foreground)]"
                    style={{ left: fixedLeft(column.id), width: widthOf(column) }}
                  >
                    <span className="block truncate px-3">{column.label}</span>
                    {column.id !== "image" ? <ColumnFilterMenu
                      label={column.label}
                      active={Boolean(columnFilters[column.id])}
                      sortDir={sortBy?.col === column.id ? sortBy.dir : null}
                      loadOptions={() => loadColumnOptions(column)}
                      selected={columnFilters[column.id] ?? null}
                      onSort={(dir) => setSortBy({ col: column.id, dir })}
                      onApply={(next) => setColumnFilters((current) => {
                        const copy = { ...current }
                        if (next) copy[column.id] = next
                        else delete copy[column.id]
                        return copy
                      })}
                    /> : null}
                    <span
                      aria-hidden="true"
                      title={`${column.label} 너비 조절`}
                      onMouseDown={(event) => startColumnResize(column, event)}
                      className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize select-none transition-colors hover:bg-[var(--primary)]"
                    />
                  </TableHead>
                ))}
                {readOnly ? (
                  <TableHead
                    rowSpan={2}
                    className="relative sticky top-0 z-30 border-b border-r border-[var(--border)] bg-[var(--muted)] px-2 text-center text-xs font-normal text-[var(--muted-foreground)]"
                    style={{ width: widthOf(BOARD_COLUMN) }}
                  >
                    <span className="block truncate px-3">보드</span>
                    <ColumnFilterMenu
                      label={BOARD_COLUMN.label}
                      active={Boolean(columnFilters[BOARD_COLUMN.id])}
                      sortDir={sortBy?.col === BOARD_COLUMN.id ? sortBy.dir : null}
                      loadOptions={() => loadColumnOptions(BOARD_COLUMN)}
                      selected={columnFilters[BOARD_COLUMN.id] ?? null}
                      onSort={(dir) => setSortBy({ col: BOARD_COLUMN.id, dir })}
                      onApply={(next) => setColumnFilters((current) => {
                        const copy = { ...current }
                        if (next) copy[BOARD_COLUMN.id] = next
                        else delete copy[BOARD_COLUMN.id]
                        return copy
                      })}
                    />
                  </TableHead>
                ) : null}
                {visibleGroups.map((group) => (
                  <TableHead
                    key={group.key}
                    colSpan={group.columns.length}
                    className="relative sticky top-0 z-30 h-6 border-b border-r border-[var(--border)] px-2 text-center text-[11px] font-semibold"
                    style={{ color: group.color, background: `color-mix(in srgb, ${group.color} 12%, var(--card))` }}
                  >
                    <span>{group.label}</span>
                    <button
                      type="button"
                      aria-label={`${group.label} 열 접기`}
                      aria-pressed={true}
                      title={`${group.label} 열 접기`}
                      onClick={() => toggleGroup(group.key)}
                      className="absolute right-3 top-1/2 inline-flex size-4 -translate-y-1/2 items-center justify-center rounded border border-current bg-[var(--card)] text-[10px] leading-none hover:bg-[var(--muted)]"
                    >
                      -
                    </button>
                    <span
                      aria-hidden="true"
                      title={`${group.label} 너비 조절`}
                      onMouseDown={(event) => startGroupResize(group.columns, event)}
                      className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize select-none transition-colors hover:bg-[var(--primary)]"
                    />
                  </TableHead>
                ))}
                <TableHead
                  rowSpan={2}
                  className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--muted)] px-2"
                  style={{ width: ACTION_WIDTH }}
                />
              </TableRow>
              <TableRow>
                {visibleGroups.flatMap((group) => group.columns.map((column) => (
                  <TableHead
                    key={column.id}
                    className={`group/col relative sticky top-6 z-30 h-8 truncate border-b border-r border-[var(--border)] bg-[var(--muted)] px-2 text-center text-xs font-normal text-[var(--muted-foreground)]`}
                    style={{ width: widthOf(column) }}
                    title={column.label}
                  >
                    <span className="block truncate px-3">{column.label}</span>
                    <button
                      type="button"
                      aria-label={`${column.label} 열 숨기기`}
                      title={`${column.label} 열 숨기기`}
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={(event) => { event.stopPropagation(); hideColumn(column.id) }}
                      className="absolute left-0.5 top-1/2 inline-flex size-4 -translate-y-1/2 items-center justify-center rounded border border-current bg-[var(--card)] text-[10px] leading-none opacity-0 transition-opacity hover:bg-[var(--muted)] group-hover/col:opacity-100"
                    >
                      −
                    </button>
                    <ColumnFilterMenu
                      label={column.label}
                      active={Boolean(columnFilters[column.id])}
                      sortDir={sortBy?.col === column.id ? sortBy.dir : null}
                      loadOptions={() => loadColumnOptions(column)}
                      selected={columnFilters[column.id] ?? null}
                      onSort={(dir) => setSortBy({ col: column.id, dir })}
                      onApply={(next) => setColumnFilters((current) => {
                        const copy = { ...current }
                        if (next) copy[column.id] = next
                        else delete copy[column.id]
                        return copy
                      })}
                    />
                    <span
                      aria-hidden="true"
                      title={`${column.label} 너비 조절`}
                      onMouseDown={(event) => startColumnResize(column, event)}
                      className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize select-none transition-colors hover:bg-[var(--primary)]"
                    />
                  </TableHead>
                )))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.flatMap((style, styleIndex) => {
                const styleLine: Line = { kind: "style", style }
                const optionSlots = Math.max(1, style.options.length)
                const rowSpan = hasOptionColumns ? optionSlots + 1 : 1
                const defaultOptionRowHeight = Math.max(OPTION_ROW_HEIGHT, Math.floor((STYLE_ROW_HEIGHT - ADD_ROW_HEIGHT) / optionSlots))
                const defaultBlockHeight = hasOptionColumns ? defaultOptionRowHeight * optionSlots + ADD_ROW_HEIGHT : STYLE_ROW_HEIGHT
                const requestedBlockHeight = Math.min(MAX_ROW_HEIGHT, Math.max(defaultBlockHeight, rowHeights[style.reqId] ?? 0))
                const optionRowHeight = hasOptionColumns ? Math.max(OPTION_ROW_HEIGHT, Math.floor((requestedBlockHeight - ADD_ROW_HEIGHT) / optionSlots)) : requestedBlockHeight
                const blockHeight = hasOptionColumns ? optionRowHeight * optionSlots + ADD_ROW_HEIGHT : requestedBlockHeight
                const firstOption = style.options[0]
                const styleStart = styleStartByReqId.get(style.reqId) ?? -1
                const rows: ReactNode[] = []
                // 스타일의 모든 옵션이 끝났으면 블록의 모든 칸을 흐리게 한다. 액션 칸과 옵션 추가 줄도 포함이다.
                const blockClosed = (closedByStyle.get(style.reqId)?.allClosed ?? false) || resultOf(style) === "묶음"

                rows.push(
                  <TableRow key={`s:${style.reqId}`} data-req-id={style.reqId} className={firstOption ? "group/opt hover:bg-[var(--accent)]" : undefined} style={{ height: hasOptionColumns ? optionRowHeight : blockHeight }}>
                    <TableCell
                      rowSpan={rowSpan}
                      className={`relative sticky left-0 z-20 select-none border-b border-r border-b-[color-mix(in_srgb,var(--foreground)_16%,var(--border))] p-0 text-center align-top text-[10px] font-medium tabular-nums text-[var(--muted-foreground)] ${blockClosed ? "bg-[color-mix(in_srgb,var(--muted-foreground)_18%,var(--muted))]" : "bg-[var(--muted)]"}`}
                      style={{ width: ROW_NO_WIDTH, height: blockHeight, ...(focusedReqId === style.reqId ? { outline: "2px solid var(--primary)", outlineOffset: "-2px" } : null) }}
                      title="우클릭: 옵션 추가·삭제"
                      data-row-start={styleStart}
                      onMouseDown={(event) => { if ((event.target as HTMLElement).closest("button,input")) return; event.preventDefault(); dragRef.current = true; rowDragRef.current = true; lastExtendRef.current = ""; selectWholeRow(styleStart, event.shiftKey) }}
                      onMouseEnter={() => { if (dragRef.current) selectWholeRow(styleStart, true) }}
                      onContextMenu={(event) => { event.preventDefault(); selectWholeRow(styleStart); setRowMenu({ x: event.clientX, y: event.clientY, cell: { row: styleStart, col: visibleColumns[0].id } }) }}
                    >
                      <div className="pt-1.5">{styleIndex + 1}</div>
                      {style.options.length ? (() => {
                        const statuses = style.options.map((option) => requestDdStatus(ddByLine, option))
                        const linkedCount = statuses.filter((status) => status.tone !== "none").length
                        const allDone = closedByStyle.get(style.reqId)?.allFl ?? false
                        return <div title="DD에 연결된 옵션 수 / 전체 옵션 수" className={`mt-0.5 text-[9px] tabular-nums ${allDone ? "text-[var(--chart-2)]" : "text-[var(--muted-foreground)]"}`}>DD {linkedCount}/{style.options.length}</div>
                      })() : null}
                      {/* 분석에서 넘어온 건은 되돌아갈 길을 둔다(R352). 격자 칸이라 글라스 효과를 쓰지 않는다. */}
                      {style.analysisAnNo ? <button
                        type="button"
                        title={`분석 ${style.analysisAnNo}에서 넘어온 건입니다`}
                        className="mt-0.5 rounded-sm bg-sky-500/15 px-1 text-[9px] font-medium text-sky-700 hover:bg-sky-500/25 dark:text-sky-300"
                        onClick={(event) => { event.stopPropagation(); navigate(`/fabric-analysis?q=${encodeURIComponent(style.analysisAnNo ?? "")}`) }}
                      >AN</button> : null}
                      <span
                        aria-hidden="true"
                        title="끌어서 행 높이 조절 · 더블클릭: 기본 높이"
                        onMouseDown={(event) => startRowResize(style.reqId, blockHeight, defaultBlockHeight, event)}
                        onDoubleClick={(event) => { event.preventDefault(); event.stopPropagation(); resetRowHeight(style.reqId) }}
                        className="absolute inset-x-0 bottom-0 h-1.5 cursor-row-resize select-none hover:bg-[var(--primary)]"
                      />
                    </TableCell>
                    {/* 머리글과 같은 순서로 그린다. 스타일 열은 세로 병합, 옵션 열은 첫 옵션 값이다(R291). */}
                    {visibleColumns.map((column) => column.scope === "style"
                      ? renderDataCell(styleLine, column, styleStart, blockHeight, blockHeight, rowSpan)
                      : firstOption
                        ? renderDataCell({ kind: "option", style, option: firstOption }, column, styleStart, optionRowHeight, optionRowHeight)
                        : renderDataCell(styleLine, column, styleStart, optionRowHeight, optionRowHeight))}
                    <TableCell
                      rowSpan={rowSpan}
                      className={`border-b border-b-[color-mix(in_srgb,var(--foreground)_16%,var(--border))] p-0 align-top ${blockClosed ? CLOSED_CELL_BG : "bg-[var(--card)]"}`}
                      style={{ height: blockHeight, width: ACTION_WIDTH }}
                    >
                      <div className="flex items-start justify-center gap-0.5 pt-1">
                        <Button type="button" size="sm" variant="ghost" className="size-6 p-0 text-[var(--muted-foreground)] hover:text-[var(--foreground)]" aria-label={`${style.garmentNo || "의뢰"} 수정`} title="수정" onClick={() => setDraft(style)}>
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button type="button" size="sm" variant="ghost" className="size-6 p-0 text-[var(--muted-foreground)] hover:text-[var(--foreground)]" aria-label={`${style.garmentNo || "의뢰"} 삭제`} title="스타일 삭제" onClick={(event) => remove(style, { x: event.clientX, y: event.clientY })}>
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>,
                )

                if (hasOptionColumns) {
                  style.options.slice(1).forEach((option, optionOffset) => {
                    const optionLine: Line = { kind: "option", style, option }
                    rows.push(
                      <TableRow key={`o:${option.optId}`} className="group/opt hover:bg-[var(--accent)]" style={{ height: optionRowHeight }}>
                        {optionColumns.map((column) => renderDataCell(optionLine, column, styleStart + optionOffset + 1, optionRowHeight, optionRowHeight))}
                      </TableRow>,
                    )
                  })
                  rows.push(
                    // 옵션 추가 줄은 항상 자리를 지키되 버튼은 그 줄에 마우스를 올리거나 키보드로 오면 보인다.
                    // 스타일마다 버튼이 떠 있으면 옵션 값보다 버튼이 먼저 눈에 든다. 우클릭 메뉴에도 같은 동작이 있다.
                    <TableRow key={`a:${style.reqId}`} className="group/add border-b border-b-[color-mix(in_srgb,var(--foreground)_16%,var(--border))]" style={{ height: ADD_ROW_HEIGHT }}>
                      {addRowSpans.map((span, runIndex) => (
                        <TableCell key={`add-run-${runIndex}`} colSpan={span} className={`border-b border-r border-[var(--border)] border-b-[color-mix(in_srgb,var(--foreground)_16%,var(--border))] p-0 ${blockClosed ? CLOSED_CELL_BG : "bg-[var(--card)]"}`}>
                          {runIndex === 0 ? (
                            <Button type="button" variant="ghost" aria-label={`${style.garmentNo || "스타일"} 옵션 추가`} className="h-5 w-full justify-start gap-1 px-2 text-[11px] font-normal text-[var(--muted-foreground)] opacity-0 transition-opacity duration-150 hover:text-[var(--foreground)] focus-visible:opacity-100 group-hover/add:opacity-100 motion-reduce:transition-none" onClick={(event) => addOption(style, { x: event.clientX, y: event.clientY })}>
                              <Plus className="size-3" />옵션 추가
                            </Button>
                          ) : null}
                        </TableCell>
                      ))}
                    </TableRow>,
                  )
                }
                return rows
              })}
            </TableBody>
          </table>
        </div>
        </>
      )}
      </div>
      </>}

      {rowMenu ? <>
        {/* 덮개가 먼저 클릭을 받아 메뉴를 닫는다. 우클릭으로도 닫힌다. */}
        <div className="fixed inset-0 z-[85]" onMouseDown={() => setRowMenu(null)} onContextMenu={(event) => { event.preventDefault(); setRowMenu(null) }} />
        <div
          role="menu"
          ref={rowMenuPos.ref}
          className="fixed z-[90] w-44 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-1 text-xs shadow-lg"
          style={{ left: rowMenuPos.pos?.left ?? rowMenu.x, top: rowMenuPos.pos?.top ?? rowMenu.y, visibility: rowMenuPos.pos ? "visible" : "hidden" }}
        >
          <p className="truncate px-2 py-1 text-[10px] text-[var(--muted-foreground)]">{menuLine?.style.garmentNo || "선택 영역"}</p>
          {[
            { key: "copy", label: "복사", hint: "Ctrl+C", icon: <Copy className="size-3.5" />, run: () => void copyRange() },
            { key: "cut", label: "잘라내기", hint: "Ctrl+X", icon: <Scissors className="size-3.5" />, run: () => void copyRange(true) },
            { key: "paste", label: "붙여넣기", hint: "Ctrl+V", icon: <ClipboardPaste className="size-3.5" />, run: () => void pasteRange() },
            { key: "clear", label: "내용 지우기", hint: "Delete", icon: <Eraser className="size-3.5" />, run: clearRange },
            { key: "above", label: "옵션 위에 삽입", hint: "", icon: <Plus className="size-3.5" />, run: () => changeOptions("above", { x: rowMenu.x, y: rowMenu.y }) },
            { key: "below", label: "옵션 아래에 삽입", hint: "", icon: <Plus className="size-3.5" />, run: () => changeOptions("below", { x: rowMenu.x, y: rowMenu.y }) },
            { key: "delete-option", label: "옵션 삭제", hint: "", icon: <Trash2 className="size-3.5" />, run: () => changeOptions("delete", { x: rowMenu.x, y: rowMenu.y }) },
            { key: "row", label: "줄 전체 선택", hint: "Shift+Space", icon: <Rows3 className="size-3.5" />, run: () => selectWholeRow(rowMenu.cell.row) },
          ].filter((item) => !readOnly || item.key === "copy" || item.key === "row").map((item) => <button key={item.key} type="button" role="menuitem" onClick={() => { setRowMenu(null); item.run() }} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--muted)]"><span className="text-[var(--muted-foreground)]">{item.icon}</span><span className="flex-1">{item.label}</span><span className="text-[10px] text-[var(--muted-foreground)]">{item.hint}</span></button>)}
          <div className="my-1 h-px bg-[var(--border)]" />
          {readOnly ? (() => {
            // 전체 탭은 보기 전용이라 편집 항목 대신 그 스타일의 보드 탭으로 보내는 길만 둔다.
            const targetBoard = menuLine ? openBoards.find((board) => board.boardId === menuLine.style.boardId) : undefined
            return <button type="button" role="menuitem" disabled={!targetBoard} title={targetBoard ? undefined : "진행 중인 보드가 없는 스타일입니다."} onClick={() => { if (targetBoard) setActiveBoard(targetBoard.boardId); setRowMenu(null) }} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--muted)] disabled:opacity-40"><Pencil className="size-3.5" /><span className="flex-1">보드 탭에서 열기</span>{targetBoard ? <span className="max-w-20 truncate text-[10px] text-[var(--muted-foreground)]">{targetBoard.name}</span> : null}</button>
          })() : <>
          <button type="button" role="menuitem" disabled={!undoStack.length} onClick={() => { setRowMenu(null); undoLast() }} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--muted)] disabled:opacity-40"><Undo2 className="size-3.5" /><span className="flex-1">되돌리기</span><span className="text-[10px]">Ctrl+Z</span></button>
          <button type="button" role="menuitem" disabled={!redoStack.length} onClick={() => { setRowMenu(null); redoLast() }} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--muted)] disabled:opacity-40"><Redo2 className="size-3.5" /><span className="flex-1">다시 실행</span><span className="text-[10px]">Ctrl+Y</span></button>
          </>}
          {menuLine && !readOnly ? <><button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--muted)]" onClick={() => { setMoveStyle(menuLine.style); setRowMenu(null) }}><Rows3 className="size-3.5" />다른 보드로 옮기기</button><button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--muted)]" onClick={() => { setDraft(menuLine.style); setRowMenu(null) }}><Pencil className="size-3.5" />스타일 수정</button>{selectedStyles.length > 1 ? <button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--destructive)] hover:bg-[var(--muted)]" onClick={() => removeStyles(selectedStyles, { x: rowMenu.x, y: rowMenu.y })}><Trash2 className="size-3.5" />고른 행 {selectedStyles.length}건 삭제</button> : null}<button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--destructive)] hover:bg-[var(--muted)]" onClick={() => remove(menuLine.style, { x: rowMenu.x, y: rowMenu.y })}><Trash2 className="size-3.5" />스타일 삭제</button></> : null}
        </div>
      </> : null}

      {/* Dialog가 열린 상태에서 askConfirm을 부르지 말 것. Radix modal이 body에 pointer-events: none을 걸어 이 팝업이 안 눌린다. */}
      {confirmPrompt ? <>
        {/* 덮개가 먼저 클릭을 받아 취소로 닫는다. 바깥을 누르면 아무 일도 일어나지 않는다. */}
        <div className="fixed inset-0 z-[95]" onMouseDown={() => setConfirmPrompt(null)} onContextMenu={(event) => { event.preventDefault(); setConfirmPrompt(null) }} />
        <div
          role="alertdialog"
          aria-label="확인"
          ref={confirmPos.ref}
          className="fixed z-[100] w-64 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-3 text-xs shadow-lg"
          style={{ left: confirmPos.pos?.left ?? confirmPrompt.x, top: confirmPos.pos?.top ?? confirmPrompt.y, visibility: confirmPos.pos ? "visible" : "hidden" }}
        >
          <p className="whitespace-pre-wrap leading-snug">{confirmPrompt.message}</p>
          <div className="mt-3 flex justify-end gap-1.5">
            <Button type="button" size="sm" variant="outline" className="h-7 px-3" onClick={() => setConfirmPrompt(null)}>취소</Button>
            <Button
              type="button"
              size="sm"
              className="h-7 px-3"
              autoFocus
              style={confirmPrompt.danger ? { backgroundColor: "var(--destructive)", color: "var(--card)" } : undefined}
              onClick={() => { const run = confirmPrompt.run; setConfirmPrompt(null); run() }}
            >
              {confirmPrompt.confirmLabel}
            </Button>
          </div>
        </div>
      </> : null}

      {bottomMenu ? <>
        <div className="fixed inset-0 z-[85]" onMouseDown={() => setBottomMenu(null)} onContextMenu={(event) => { event.preventDefault(); setBottomMenu(null) }} />
        <div role="menu" ref={bottomMenuPos.ref} className="fixed z-[90] min-w-44 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-1 text-xs shadow-lg" style={{ left: bottomMenuPos.pos?.left ?? bottomMenu.x, top: bottomMenuPos.pos?.top ?? bottomMenu.y, visibility: bottomMenuPos.pos ? "visible" : "hidden" }}>
          {[
            { key: "append-one", label: "스타일 1개 추가", hint: "목록 맨 아래", icon: <Plus className="size-3.5" />, run: () => appendBlankStyles(1) },
            { key: "append-five", label: "스타일 5개 추가", hint: "목록 맨 아래", icon: <Rows3 className="size-3.5" />, run: () => appendBlankStyles(5) },
            { key: "new-dialog", label: "신규 의뢰 창으로 추가", hint: "", icon: <Pencil className="size-3.5" />, run: () => { setBottomMenu(null); setDraft(blankStyle()) } },
          ].map((item) => <button key={item.key} type="button" role="menuitem" onClick={item.run} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--muted)]"><span className="text-[var(--muted-foreground)]">{item.icon}</span><span className="flex-1">{item.label}</span><span className="text-[10px] text-[var(--muted-foreground)]">{item.hint}</span></button>)}
        </div>
      </> : null}

      <Dialog open={optionPlan !== null} onOpenChange={(open) => { if (!open) setOptionPlan(null) }}>
        <DialogContent className="w-[94vw] max-w-3xl">
          <DialogHeader><DialogTitle>옵션 채우기 미리보기</DialogTitle></DialogHeader>
          <DialogBody className="grid max-h-[70vh] gap-4 overflow-y-auto text-sm">
            <p className="rounded-lg bg-[var(--muted)] px-3 py-2 font-medium">
              스타일 {optionPlan?.styles.length ?? 0}건, 칸 {optionPlan?.changedFields ?? 0}개를 바꾸고 옵션 {optionPlan?.appendedLines ?? 0}줄을 새로 넣습니다.
            </p>
            <div className="grid gap-2">
              {optionPlan?.styles.map((style) => <div key={style.reqId} className="grid gap-2 rounded-lg border border-[var(--border)] p-3 sm:grid-cols-[160px_1fr]">
                <div className="font-mono text-xs font-semibold">{style.garmentNo}</div>
                <div className="grid gap-2">
                  {style.lines.map((line, index) => <div key={`${line.lineId ?? "new"}-${line.no}-${index}`} className="rounded-md bg-[color-mix(in_srgb,var(--muted)_55%,transparent)] px-2.5 py-2 text-xs">
                    <div className="mb-1 flex items-center gap-2 font-semibold">
                      <span>Opt {line.no}</span>
                      {line.kind === "append" ? <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">새 옵션</Badge> : null}
                    </div>
                    <div className="grid gap-1 text-[var(--muted-foreground)]">
                      {line.changes.map((change) => <span key={change.key}><strong className="text-[var(--foreground)]">{OPTION_CHANGE_LABEL[change.key]}:</strong> {change.before || "(빈칸)"} 에서 {change.after}</span>)}
                    </div>
                  </div>)}
                </div>
              </div>)}
            </div>
            <details className="rounded-lg border border-[var(--border)] px-3 py-2">
              <summary className="cursor-pointer font-medium">건너뜀 {optionPlan?.skipped.length ?? 0}건</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[var(--muted-foreground)]">{optionPlan?.skipped.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
            </details>
            <details className="rounded-lg border border-[var(--border)] px-3 py-2">
              <summary className="cursor-pointer font-medium">경고 {optionPlan?.warnings.length ?? 0}건</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[var(--muted-foreground)]">{optionPlan?.warnings.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
            </details>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOptionPlan(null)}>취소</Button>
            <Button type="button" disabled={!optionPlan || optionPlan.changedFields === 0} onClick={applyOptions}>적용</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={replaceOpen} onOpenChange={setReplaceOpen}>
        <DialogContent className="w-[92vw] max-w-lg">
          <DialogHeader><DialogTitle>찾기 · 바꾸기</DialogTitle></DialogHeader>
          <DialogBody className="grid gap-3">
            <label className="grid gap-1 text-xs">찾을 내용<Input autoFocus value={findValue} onChange={(event) => setFindValue(event.target.value)} /></label>
            <label className="grid gap-1 text-xs">바꿀 내용<Input value={replaceValue} onChange={(event) => setReplaceValue(event.target.value)} /></label>
            <label className="grid gap-1 text-xs">대상<Select value={replaceScope} onValueChange={(value) => setReplaceScope(value as "selection" | "all")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="selection" disabled={!rect}>선택 영역</SelectItem><SelectItem value="all">전체</SelectItem></SelectContent></Select></label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={replaceMatchCase} onChange={(event) => setReplaceMatchCase(event.target.checked)} />대소문자 구분</label>
          </DialogBody>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setReplaceOpen(false)}>닫기</Button><Button type="button" disabled={!findValue} onClick={replaceAllMatches}>모두 바꾸기</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <ProcessStageDialog
        open={stageTarget !== null}
        onOpenChange={(open) => { if (!open) setStageTarget(null) }}
        stage={stageTarget?.stage ?? null}
        title={stageTarget?.title ?? ""}
        linkedCount={stageTarget ? 1 + requestDdStatus(ddByLine, stageTarget.option).extra : 0}
        canEdit={canLinkDd}
        denyReason={ddLinkDenyReason}
        onOpenDd={() => {
          if (!stageTarget?.rowId) return
          navigate(`/development/workspace?focus=${encodeURIComponent(stageTarget.rowId)}`)
          setStageTarget(null)
        }}
        onUnlink={() => {
          const target = stageTarget
          if (!target) return
          void (async () => { if (await unlinkOption(target.option)) setStageTarget(null) })()
        }}
        onRelink={() => {
          const target = stageTarget
          if (!target) return
          setStageTarget(null)
          setDdPick({ style: target.style, option: target.option })
        }}
      />

      <DdCandidateDialog
        open={Boolean(ddPick)}
        onOpenChange={(open) => { if (!open) setDdPick(null) }}
        style={ddPick?.style ?? null}
        option={ddPick?.option ?? null}
        records={ddRecords}
        liveLineIds={liveLineIds}
        canLink={currentUserCanEditKey("records")}
        onConfirm={(record, fillEmpty) => void linkDdRecord(record, fillEmpty)}
      />

      <RequestEditor
        open={draft !== null}
        draft={draft}
        ownerOptions={ownerOptions}
        boardName={activeBoardInfo?.name ?? "전체"}
        onClose={() => setDraft(null)}
        onSave={upsert}
      />

      <RequestBoardDialog open={boardDialog !== null} mode={boardDialog ?? "create"} board={boardDialog === "edit" ? activeBoardInfo ?? undefined : undefined} boards={requestBoards} teams={[...new Set(requestBoards.map((board) => board.team).filter(Boolean))]} isOwner={isOwner} canDelete={Boolean(activeBoardInfo && canDeleteBoard(activeBoardInfo, isOwner))} onSubmit={submitBoard} onDelete={() => { setBoardDialog(null); setDeleteOpen(true) }} onOpenChange={(open) => { if (!open) setBoardDialog(null) }} />
      <RequestBoardCloseDialog open={closeOpen} board={activeBoardInfo} styles={scoped} onConfirm={closeActiveBoard} onOpenChange={setCloseOpen} />
      <BoardDeleteDialog open={deleteOpen} board={activeBoardInfo} styleCount={deleteStats.styles} optionCount={deleteStats.options} linkedCount={deleteStats.linked} onConfirm={deleteBoard} onOpenChange={setDeleteOpen} />
      <AnalysisImportDialog
        targets={analysisImport}
        boards={openBoards.map((board) => ({ boardId: board.boardId, name: board.name }))}
        boardId={activeBoardInfo?.boardId ?? null}
        blockedReason={openBoards.length === 0
          ? "진행 중인 보드가 없습니다. 새 보드를 먼저 만드세요."
          : null}
        canCreateBoard={currentUserCanEditKey("requestBoards")}
        busy={analysisBusy}
        onSelectBoard={(boardId) => setActiveBoard(boardId)}
        onCreateBoard={() => setBoardDialog("create")}
        onConfirm={() => void importFromAnalysis()}
        onClose={() => setAnalysisImport([])}
      />
      <MoveStyleDialog open={moveStyle !== null} boards={openBoards.filter((board) => board.boardId !== activeBoard)} onOpenChange={(open) => { if (!open) setMoveStyle(null) }} onMove={(boardId) => { if (!moveStyle) return; const board = openBoards.find((item) => item.boardId === boardId); if (!board) return; saveMutation(requests.map((style) => style.reqId === moveStyle.reqId ? { ...style, boardId, chart: board.name, seq: nextBoardSeq(requests, boardId), updatedAt: new Date().toISOString() } : style)); setMoveStyle(null) }} />

      <PreviewDialog style={preview} onClose={() => setPreview(null)} />
    </div>
  )
}
