import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react"
import { FlPerfMark } from "@/components/fabric/PerfBadge"
import { CalendarDays, Calculator, ClipboardList, Database, DatabaseBackup, Eye, EyeOff, Download, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ClipboardPaste, Columns3, Copy, Eraser, ExternalLink, FilterX, Loader2, Mail, Maximize2, Paperclip, Plus, Redo2, RotateCcw, Rows3, Save, Scissors, Search, Trash2, TriangleAlert, Undo2, Unlink, X } from "lucide-react"
import { Popover } from "radix-ui"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { collection, getDocs, query, where } from "firebase/firestore"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CenterFlash } from "@/components/ui/CenterFlash"
import { ReadOnlyBanner } from "@/components/layout/ReadOnlyBanner"
import { ShinyActionButton } from "@/components/ui/shiny-action-button"
import { ColumnFilterMenu } from "@/components/data-table/ColumnFilterMenu"
import { RequestPickerDialog } from "@/components/dd/RequestPickerDialog"
import { LegacyFieldCleanupDialog } from "@/components/dd/LegacyFieldCleanupDialog"
import { GdFillDialog } from "@/components/dd/GdFillDialog"
import { CostSheetDialog } from "@/components/dd/CostSheetDialog"
import { StyleHoverLayer, type StyleHoverLayerHandle } from "@/components/data-table/StyleHoverLayer"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { backupFileName, buildExcelBackup } from "@/data/backup-export"
import { currentUserCanEditKey, useAuthStore } from "@/data/auth"
import { FABRIC_STATUS_META, buildFabricLedger, storageNoLabel, type FabricLedgerItem } from "@/data/fabric-ledger"
import { createBlankDevRecord, DD_CATEGORY_OPTIONS, DD_COMPANY_OPTIONS, DD_DYEING_OPTIONS, DD_PASS_FAIL_OPTIONS, DD_PROCESSES, DD_SEASON_OPTIONS, DD_STATUS_OPTIONS, ddCategoryTextClass, ddProcessLabel, ddStatusStyle, ddWarnings, developmentNoOf, isCompletedFlNo, isGdRecord, isStoppedRecord, processDateOf, processOrderConflicts, stoppedStatusLabel, type DdProcess, type ProcessOrderConflict } from "@/data/dd-workflow"
import { buildDdWorkbook, ddExportFileName, downloadBlob, type DdExportSheet } from "@/data/dd-export"
import { countLegacyFields, stripLegacyFields } from "@/data/dd-legacy-cleanup"
import { optionSequenceText, styleTimeline } from "@/data/derive"
import { bodyLabel, buildFdsYdsWorkbook, collectFdsYdsRows, copyFdsYdsTable, FDS_YDS_COLUMNS, fdsYdsFileName } from "@/data/fds-yds-request"
import { fillSeriesValues } from "@/data/fill-series"
import { fmtDate, fmtDateMd, isDateValue, normalizeDateInput, toDate } from "@/data/format"
import { loadViewFlag, loadViewGroups, loadViewNumbers, loadViewText, saveViewPref } from "@/data/view-prefs"
import { ensureRequestLineIds, removeRequestLinks, requestCandidates, requestLinkIndex, requestToIntakeRecords, resolveRequestLink } from "@/data/request-link"
import { combineRangeTsv, formatStatNumber, MULTI_RANGE_COPY_BLOCKED, parseTsvGrid, tsvCell } from "@/data/range-tsv"
import { dayToneText, holidayName } from "@/data/holidays"
import { COST_STALE_DAYS } from "@/data/cost-sheets"
import { buildGdFillPlan, type GdFillChange } from "@/data/gd-fabric"
import { GD_SYNC_ALERT_DAYS, GD_SYNC_WARN_DAYS, gdSyncStaleDays, readGdSyncStatus } from "@/data/gd-sync-status"
import { db } from "@/data/firebase"
import type { AuditKind } from "@/data/audit"
import { applyZajiHeader, applyZajiOption, fillZajiHeaderBlanks, parseZaji, zajiToRecord, type Zaji } from "@/data/zaji"
import { MEMBERS, ownerDisplayName, ownerIncludes, ownerNames, type DevRecord, type DevTechnical, type RequestOption, type RequestStyle } from "@/data/schema"
import { buildWeeklyReport, reportOwnerNames as reportOwnersOf, weeklyReportText, type ReportDetailLevel } from "@/data/weekly-report"
import { saveDevelopmentIntakeRecords, saveDevelopmentRecord, saveRequests, useAppStore, flushDevelopmentRecords, writeDevelopmentRecords } from "@/store/useAppStore"
import { buildRowOffsets, mergeRowHeights, pruneRowHeights, rowWindow, scrollTopToReveal } from "@/data/row-offsets"
import { dragScrollSpeed, dragScrollStep } from "@/lib/drag-scroll"
import { attachGridClipboard, clipboardTargetBlocked } from "@/lib/grid-clipboard"
import { useViewportAnchor } from "@/lib/useViewportAnchor"

const ALL = "__all__"
const GD_PROCESS_FIELDS = ["arrangement", "preSetting", "pDyeing", "cDyeing", "netDry", "tenter", "tumble", "inspection", "lastStep", "route"] as const
type GdProcessValues = Record<(typeof GD_PROCESS_FIELDS)[number], string>
/**
 * 정렬 비교용 Collator. 모듈 전역에서 한 번만 만들어 반복 생성 비용을 피한다.
 */
const KO_COLLATOR_NUMERIC = new Intl.Collator("ko-KR", { numeric: true })
const KO_COLLATOR = new Intl.Collator("ko-KR")
const EDIT_DISABLED_MESSAGE = "담당을 선택한 뒤 수정할 수 있습니다. 담당 칸이 비었거나 명단 밖인 행은 담당 드롭다운에서 그 값을 고르십시오."
/**
 * 담당 탭의 담당 값과 로그인한 계정 이름을 맞춘다(R319).
 * "진영은/박근후"처럼 슬래시로 이어진 값은 토큰마다 본다. 공백은 무시한다.
 * 계정 이름이 비어 있으면 어느 탭도 고치지 못한다. 관리자만 예외다.
 * 집계와 필터는 실이름을 쓰므로 여기서도 표시명(ownerDisplayName)이 아니라 원문으로 맞춘다.
 */
const matchesOwnerName = (ownerValue: string, userName: string): boolean => ownerIncludes(ownerValue, userName)
const COL_WIDTHS_STORAGE_KEY = "dd-col-widths-v2"
const OPEN_GROUPS_STORAGE_KEY = "dd-open-groups-v1"
/** 마지막으로 GD 채우기 창을 열었을 때의 수집 시각. 개인 브라우저 값이다. */
const GD_FILL_SEEN_STORAGE_KEY = "dd-gd-fill-seen-v1"
/** 열 하나씩 숨기기(R264). 개인 브라우저에만 남는 값이며 key는 열 id, 값은 숨김 여부다. */
const HIDDEN_COLUMNS_STORAGE_KEY = "dd-hidden-cols-v1"
const FINISHING_OPEN_STORAGE_KEY = "dd-finishing-open-v1"
const FREEZE_STORAGE_KEY = "dd-freeze-v1"
const FREEZE_EDGE = "color-mix(in srgb, var(--foreground) 32%, transparent)"
/**
 * 가상 스크롤에서 창 위아래로 더 그려 두는 행 수(R476).
 *
 * **이 값과 `ROW_WINDOW_GUARD` 는 같이 움직인다.** 창을 다시 잡는 간격이 둘의 차이로 정해진다.
 * 키우면 스크롤 중 다시 그리는 횟수가 줄고 대신 늘 그려 두는 칸이 늘어 진입이 느려진다.
 */
const ROW_OVERSCAN = 16
/**
 * 스크롤 위치를 상태에 다시 넣는 문턱(px).
 *
 * **이 문턱이 없으면 스크롤 한 틱마다 화면 전체가 다시 그려진다.** 2026-12-07 실측에서
 * 그 렌더 하나가 118~130ms 였고, 2px 만 밀어 창이 거의 안 움직여도 같은 값이 나왔다.
 * 비용은 창 이동이 아니라 렌더 횟수에 붙어 있다.
 *
 * **`ROW_OVERSCAN * DEFAULT_ROW_HEIGHT` 보다 작아야 한다.** 더 크면 아직 그리지 않은 행이
 * 화면에 들어와 흰 줄이 보인다. 지금은 여유 512px 에 문턱 320px 다.
 *
 * **창 계산을 상태로 빼지 말 것.** 그렇게 고쳐 봤다가(`setRowWin` 을 레이아웃 효과에서 부르는
 * 형태) 높이 실측이 오프셋을 바꾸고 그것이 다시 창을 바꾸는 왕복이 생겨 스텝당 644ms 가 됐다.
 * 창은 렌더 안에서 `useMemo` 로 뽑는다.
 */
const ROW_SCROLL_SLACK = 320
type Freeze = { rows: number; cols: number }
const MIN_COLUMN_WIDTH = 56
/** 더 이상 진행하지 않는 상태. 전체 탭에서는 감추고, 담당 탭에서는 위로 올려 흐리게 보여 준다. */
const CLOSED_STATUSES = new Set(["완료", "DROP", "REJECT"])
/** 더 진행되지 않는 행. 받을 것이 없으니 미수취로 몰아세우지 않는다. 완료는 여기 넣지 않는다. */
/** 종료된 행의 회색. DD MASTER 에서 쓰는 회색 중 가장 진하다. */
const DIMMED_ROW_BG = "color-mix(in srgb, var(--foreground) 24%, var(--card))"
const isClosedRecord = (record: DevRecord): boolean => CLOSED_STATUSES.has(String(record.devStatus || record.stage || "").trim())
const isDomesticCostRecord = (record: DevRecord): boolean => {
  const co = String(record.tech?.development?.co || record.devType || "").trim()
  return co === "국내" || co === "생산"
}
/** 엑셀의 행 머리글에 해당하는 좌측 번호 칸. 데이터 열이 아니므로 복사·붙여넣기 대상에서 빠진다. */
const ROW_HEADER_WIDTH = 40

/** 현재 재직 중인 메인 개발 담당(팀장 제외). 본인 개발건 우선 확인용 네임카드에 쓴다. */
const MAIN_DEVELOPERS: string[] = MEMBERS.filter((member) => member.role !== "팀장").map((member) => member.name)

/** 담당 네임카드 색. 이름 순서가 아니라 조직 순서(MEMBERS)를 따라 고정한다. */
const OWNER_COLORS = ["#2f6fed", "#8b5cf6", "#0d9488", "#d97706", "#db2777", "#0891b2"]
const ownerColor = (name: string): string => {
  const index = MAIN_DEVELOPERS.indexOf(name)
  return index < 0 ? "var(--muted-foreground)" : OWNER_COLORS[index % OWNER_COLORS.length]
}

interface CellRef { row: string; col: string }
/** `rowStart`·`rowEnd` 는 Home·End 로 그 행의 양 끝 칸, `sheetStart`·`sheetEnd` 는 Ctrl 을 함께 눌러 표의 양 끝 칸이다(R456).
 *  `block*` 은 Ctrl+방향키로 데이터 블록 끝, `page*` 는 PageUp·PageDown 으로 한 화면이다(R457). */
type CellMove =
  | "up" | "down" | "left" | "right"
  | "rowStart" | "rowEnd" | "sheetStart" | "sheetEnd"
  | "blockUp" | "blockDown" | "blockLeft" | "blockRight"
  | "pageUp" | "pageDown"

interface CellRect {
  top: number
  bottom: number
  left: number
  right: number
}

interface CellSel {
  inRange: boolean
  isActive: boolean
  top: boolean
  bottom: boolean
  left: boolean
  right: boolean
  handle: boolean
  moveEdge: boolean
}

interface MoveDrag {
  source: CellRect
  wholeRows: boolean
  grabRow: number
  grabCol: number
}

type GroupKey = "request" | "original" | "detail" | "schedule" | "gdProcess" | "result" | "data" | "history" | "ledger" | "cost"
type CellValue = string | number | null | undefined

interface MasterColumn {
  id: string
  label: string
  width: number
  value: (record: DevRecord, ledger: FabricLedgerItem | null) => CellValue
  date?: boolean
  mono?: boolean
  align?: "center" | "right"
  render?: (record: DevRecord, ledger: FabricLedgerItem | null) => ReactNode
  options?: readonly string[]
  number?: boolean
  /** 엑셀 병합셀 단위(공정·단계). 같은 sub 는 헤더·에디터에서 하나로 묶는다. */
  sub?: string
  /** 에디터에서 목록 제안 + 자유 입력(datalist). 값이 늘어나는 인명·바이어 등. */
  suggest?: boolean
}

interface MasterGroup {
  key: GroupKey
  label: string
  color: string
  columns: MasterColumn[]
  /** 에디터 전용 레이아웃. schedule=공정별 라벨 좌측+축소 카드, data=한 줄 배열+라벨 상단. */
  editorLayout?: "schedule" | "data"
}

const text = (value: CellValue): string => value === null || value === undefined || value === "" ? "" : String(value)
const dateText = (value: CellValue): string => value ? fmtDateMd(String(value)) : ""

/**
 * 값이 비면 `-`로 보여 주는 열(2026-12-03 김지현 요구, R462). 지금은 축률 두 열뿐이다.
 * **표시 전용이다. 이 문자열을 셀 값으로 저장하지 말 것.** 복사(`rawCellText`), 정렬,
 * 열 필터, 엑셀 내보내기는 원래 `column.value`를 보므로 빈 값 그대로 남는다.
 * 편집기 초기값도 `column.value`라서 빈 셀을 고치기 시작할 때 `-`가 미리 들어가지 않는다.
 */
const EMPTY_DASH_COLUMN_IDS = new Set(["shrinkageLength", "shrinkageWidth"])
const cellDisplayText = (column: MasterColumn, value: CellValue): string => {
  const shown = text(value)
  return shown === "" && EMPTY_DASH_COLUMN_IDS.has(column.id) ? "-" : shown
}
/**
 * 받을 것도 채울 것도 없는 칸. 멈춘 행(HOLD·DROP·REJECT)과 공정 자체가 없는 국내 FDS·YDS 등에
 * 색을 주지 않는다. 같은 글자가 칸마다 다른 색이면 결함으로 보인다.
 * 표시 전용이다. 이 글자를 셀 값으로 저장하지 말 것.
 */
const NotApplicable = () => <span>N/A</span>
/**
 * 멈춘 행의 FL# 칸. 번호가 왜 없는지 그 자리에 적는다(2026-10-07 박향근 확정).
 * **붉은 글자도 같은 날 확정이다.** 위 `NotApplicable`의 "색을 주지 않는다"는 N/A 에만 해당한다.
 * 고정폭이 아니라 FL# 번호와 모양이 다르다. 색을 빼는 쪽으로 되돌리지 말 것.
 * 표시 전용이다. 이 글자를 셀 값으로 저장하지 말 것. 창고 FL 칸이 같은 글자를 비춘다.
 */
const StoppedStatusMark = ({ record }: { record: DevRecord }) => <span className="text-[var(--destructive)]">{stoppedStatusLabel(record)}</span>
/**
 * FDS·YDS 전용. 국내 작업은 이 공정 자체가 없으므로 미수취로 몰아세우지 않고 N/A로 비운다.
 * 멈춘 행도 같다. 날짜가 이미 있으면 그 값을 그대로 보인다. 멈추기 전에 받은 기록이다.
 * 셀 편집도 `isLockedCell`에서 함께 막는다.
 */
const gdReceiptDateRender = (value: (record: DevRecord) => CellValue): NonNullable<MasterColumn["render"]> => (record) => {
  if (!isGdRecord(record)) return <NotApplicable />
  const date = value(record)
  if (date) return dateText(date)
  if (isStoppedRecord(record)) return <NotApplicable />
  return <span className="text-[var(--destructive)]">미수취</span>
}

/** GD MES 전용 공정일. 국내·생산 건에는 공정 자체가 없음을 표시한다(R490). */
const gdProcessDateRender = (value: (record: DevRecord) => CellValue): NonNullable<MasterColumn["render"]> => (record) =>
  isGdRecord(record) ? dateText(value(record)) : <NotApplicable />

/**
 * Received date 전용.
 *
 * DROP·REJECT·HOLD 는 받을 것이 없는 행이다. 붉은 미수취로 칠하면 아직 기다리는 건과 섞여
 * 진짜 미수취 건이 안 보인다. GD·국내 모두 실물을 받는 공정이라 개발처로는 가르지 않는다.
 * 국내 입고 판정이 이 날짜를 쓰는 것과 같은 이유다(CLAUDE.md 창고 입고 대기).
 */
const receiptDateRender = (value: (record: DevRecord) => CellValue): NonNullable<MasterColumn["render"]> => (record) => {
  const date = value(record)
  if (date) return dateText(date)
  if (isStoppedRecord(record)) return <NotApplicable />
  return <span className="text-[var(--destructive)]">미수취</span>
}

/** 공정 일정 칸. 목표/완료 구분 없이 저장된 날짜 하나만 보여 준다(R492). 사람이 넣는 값이다. */
/**
 * 순서를 어긴 공정 완료일 칸의 우측 상단 표시(R518). 칸이 좁아 글자 대신 삼각형이다.
 * 자세한 내용은 `title` 로 띄운다.
 */
const ScheduleOrderMark = ({ conflict }: { conflict: ProcessOrderConflict }) => (
  <span
    aria-label={`${ddProcessLabel(conflict.blockedBy)} 완료일 ${conflict.earliest} 보다 빠릅니다`}
    title={`${ddProcessLabel(conflict.blockedBy)} 완료일(${conflict.earliest})보다 빠릅니다.\n공정 순서는 원사, 편직, 염색, 가공입니다.`}
    className="absolute -right-0.5 top-0 size-0 border-l-[7px] border-t-[7px] border-l-transparent border-t-[var(--destructive)]"
  />
)

const scheduleCellRender = (process: DdProcess): NonNullable<MasterColumn["render"]> => (record) => {
  const conflict = processOrderConflicts(record).get(process)
  // 어김이 없는 칸이 대다수다. 그 길은 예전과 똑같은 것을 돌려준다.
  if (!conflict) return <>{dateText(processDateOf(record, process))}</>
  return (
    <span className="relative block min-w-0">
      <span className="block truncate font-semibold text-[var(--destructive)]">{dateText(processDateOf(record, process))}</span>
      <ScheduleOrderMark conflict={conflict} />
    </span>
  )
}

/**
 * 스크롤바 위에서 누른 mousedown 인지 본다(R318).
 * 스크롤바는 요소의 클라이언트 영역(clientWidth·clientHeight) 밖에 있다. 거기서 온 누름은
 * "다른 곳을 클릭했다"로 세지 않는다. 테두리 한두 픽셀이 걸려도 선택을 지키는 쪽이라 안전하다.
 */
function isScrollbarMouseDown(event: MouseEvent, target: Element): boolean {
  if (!(target instanceof HTMLElement)) return false
  const box = target.getBoundingClientRect()
  return event.clientX > box.left + target.clientWidth || event.clientY > box.top + target.clientHeight
}

function selectionShadow(sel: CellSel): string | undefined {
  if (!sel.inRange) return undefined
  const parts: string[] = []
  if (sel.top) parts.push("inset 0 1.5px 0 0 var(--grid-selection)")
  if (sel.bottom) parts.push("inset 0 -1.5px 0 0 var(--grid-selection)")
  if (sel.left) parts.push("inset 1.5px 0 0 0 var(--grid-selection)")
  if (sel.right) parts.push("inset -1.5px 0 0 0 var(--grid-selection)")
  return parts.length ? parts.join(", ") : undefined
}

function replaceText(source: string, find: string, replacement: string, matchCase: boolean): string {
  if (!find) return source
  if (matchCase) return source.split(find).join(replacement)
  const sourceKey = source.toLocaleLowerCase("ko-KR")
  const findKey = find.toLocaleLowerCase("ko-KR")
  let cursor = 0
  let result = ""
  while (cursor < source.length) {
    const index = sourceKey.indexOf(findKey, cursor)
    if (index === -1) return result + source.slice(cursor)
    result += source.slice(cursor, index) + replacement
    cursor = index + find.length
  }
  return result
}

function FillHandle({ visible, onMouseDown, onDoubleClick }: { visible: boolean; onMouseDown: (event: ReactMouseEvent<HTMLSpanElement>) => void; onDoubleClick: (event: ReactMouseEvent<HTMLSpanElement>) => void }) {
  if (!visible) return null
  return <span data-fill-handle aria-hidden="true" onMouseDown={onMouseDown} onDoubleClick={onDoubleClick} className="absolute -bottom-1 -right-1 z-30 size-[7px] cursor-crosshair border border-white bg-[var(--grid-selection)]" />
}

function ledgerStatus(ledger: FabricLedgerItem | null): ReactNode {
  if (!ledger) return <span className="text-[var(--muted-foreground)]">미연결</span>
  const meta = FABRIC_STATUS_META[ledger.status]
  return <Badge variant="outline" className="gap-1.5 whitespace-nowrap bg-[var(--background)] font-normal"><span className={`size-2 rounded-full ${meta.tone}`} />{meta.label}</Badge>
}

const PINNED_COLUMNS: MasterColumn[] = [
  { id: "owner", label: "담당", width: 118, suggest: true, value: (row) => row.owner },
  { id: "status", label: "Status", width: 108, options: DD_STATUS_OPTIONS, value: (row) => row.devStatus || row.stage },
  { id: "styleNo", label: "Style No.", width: 140, mono: true, value: (row) => row.styleNo },
]
/** 담당·Status·Style No. 는 늘 고정이다. 사용자가 고르는 경계는 이 값 아래로 못 내려간다. */
const MIN_FREEZE_COLS = PINNED_COLUMNS.length

/** COST 칸의 단가 표기. 반올림해 소수점 둘째 자리까지만 보인다(2026-10-21 박향근 지시). */
/** 잘못 저장된 시각이 렌더 중 RangeError 로 DD 를 통째로 죽이지 않게 막는다(R517). */
const costDateText = (at: number | null | undefined): string => {
  // `!at` 가 undefined, null, 0, NaN 을 함께 막는다. 0 은 예전 코드도 빈칸이었다.
  if (!at || !Number.isFinite(at)) return ""
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10)
}

const costMoney = (value: number | undefined | null): string =>
  typeof value === "number" && Number.isFinite(value)
    ? value.toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : ""

const GROUPS: MasterGroup[] = [
  {
    key: "request", label: "개발 REQUEST", color: "var(--chart-1)", columns: [
      // 개발 건 별칭. 사람이 정하고 같은 이름을 여러 행에 쓴다. suggest로 이미 쓴 이름을 제안한다.
      { id: "project", label: "Project", width: 132, suggest: true, value: (row) => row.tech?.project ?? "" },
      { id: "opt", label: "# of Opt", width: 68, mono: true, align: "center", value: (row) => row.opt, render: (row) => optionSequenceText(row) },
      { id: "season", label: "Season", width: 82, value: (row) => row.season, options: DD_SEASON_OPTIONS },
      { id: "buyer", label: "Buyer", width: 104, suggest: true, value: (row) => row.buyer },
      { id: "category", label: "Category", width: 104, value: (row) => row.category, options: DD_CATEGORY_OPTIONS, render: (row) => <span className={ddCategoryTextClass(row.category)}>{text(row.category)}</span> },
      { id: "planner", label: "Planner", width: 92, suggest: true, value: (row) => row.planner },
      { id: "requestDate", label: "Request Date", width: 76, date: true, value: (row) => row.requestDate },
      { id: "dueDate", label: "Due Date", width: 76, date: true, value: (row) => row.dueDate, render: (row) => <span className={`${ddWarnings(row).some((item) => item.key === "due") ? "text-[var(--destructive)]" : ""} ${row.tech?.dueDateFixed === "지정" ? "font-semibold" : ""}`} title={row.tech?.dueDateFixed === "지정" ? "지정 납기입니다" : undefined}>{dateText(row.dueDate)}</span> },
    ],
  },
  {
    key: "original", label: "ORIGINAL 분석", color: "var(--chart-2)", columns: [
      { id: "origBrand", label: "Brand", width: 104, value: (row) => row.tech?.original?.brand },
      { id: "origContents", label: "Contents", width: 148, value: (row) => row.tech?.original?.contents },
      { id: "origConstruction", label: "Cons.", width: 128, value: (row) => row.tech?.original?.construction },
      { id: "origWeight", label: "Org. Weight", width: 100, align: "right", number: true, value: (row) => row.tech?.original?.weight },
      { id: "origYarn", label: "Yarn (분석)", width: 184, value: (row) => row.tech?.original?.yarn },
      { id: "origComments", label: "Comments", width: 176, value: (row) => row.tech?.original?.comments },
    ],
  },
  {
    key: "detail", label: "개발 DETAIL", color: "var(--chart-3)", columns: [
      { id: "co", label: "Co", width: 62, align: "center", value: (row) => row.tech?.development?.co || row.devType, options: DD_COMPANY_OPTIONS },
      { id: "developmentNo", label: "GD#/SA#", width: 108, mono: true, value: (row) => developmentNoOf(row) },
      { id: "arrangeNo", label: "Arrange#", width: 100, mono: true, value: (row) => row.tech?.arrangeNo },
      { id: "yarnDetail", label: "Yarn Detail", width: 200, value: (row) => row.tech?.yarnDetail },
      { id: "construction", label: "Cons.", width: 128, value: (row) => row.construction },
      { id: "targetWeight", label: "T.Weight", width: 92, align: "right", number: true, value: (row) => row.weight },
      { id: "color", label: "Color", width: 96, value: (row) => row.color },
      { id: "dyeing", label: "Dyeing Side", width: 104, value: (row) => row.dyeing, options: DD_DYEING_OPTIONS },
      { id: "finishingA", label: "A", width: 96, sub: "Finishing", value: (row) => row.tech?.finishingSlots?.a },
      { id: "finishingB", label: "B", width: 96, sub: "Finishing", value: (row) => row.tech?.finishingSlots?.b },
      { id: "finishingC", label: "C", width: 96, sub: "Finishing", value: (row) => row.tech?.finishingSlots?.c },
      { id: "finishingD", label: "D", width: 96, sub: "Finishing", value: (row) => row.tech?.finishingSlots?.d },
      { id: "remark", label: "Remark", width: 210, value: (row) => row.note },
    ],
  },
  {
    key: "schedule", label: "공정 SCHEDULE", color: "var(--warning)", editorLayout: "schedule", columns: [
      // 공정마다 업체와 일정 두 칸이다(R492). 일정은 processDates 한 곳에만 저장한다.
      { id: "yarnMill", label: "업체", width: 62, sub: "원사", value: (row) => row.tech?.mills?.yarn },
      { id: "yarnStatus", label: "완료", width: 86, date: true, sub: "원사", value: (row) => processDateOf(row, "yarn"), render: scheduleCellRender("yarn") },
      { id: "knittingMill", label: "업체", width: 62, sub: "편직", value: (row) => row.tech?.mills?.knitting },
      { id: "knittingStatus", label: "완료", width: 86, date: true, sub: "편직", value: (row) => processDateOf(row, "knitting"), render: scheduleCellRender("knitting") },
      { id: "dyeingMill", label: "업체", width: 62, sub: "염색", value: (row) => row.tech?.mills?.dyeing },
      { id: "dyeingStatus", label: "완료", width: 86, date: true, sub: "염색", value: (row) => processDateOf(row, "dyeing"), render: scheduleCellRender("dyeing") },
      { id: "finishingMill", label: "업체", width: 62, sub: "가공", value: (row) => row.tech?.mills?.finishing },
      { id: "finishingStatus", label: "완료", width: 86, date: true, sub: "가공", value: (row) => processDateOf(row, "finishing"), render: scheduleCellRender("finishing") },
    ],
  },
  {
    key: "gdProcess", label: "GD 공정", color: "var(--chart-3)", columns: [
      { id: "gdArrangement", label: "Arrangement", width: 86, date: true, value: (row) => row.tech?.gdProcess?.arrangement ?? "", render: gdProcessDateRender((row) => row.tech?.gdProcess?.arrangement ?? "") },
      { id: "gdPreSetting", label: "Pre Setting", width: 86, date: true, value: (row) => row.tech?.gdProcess?.preSetting ?? "", render: gdProcessDateRender((row) => row.tech?.gdProcess?.preSetting ?? "") },
      { id: "gdPDyeing", label: "P-Dyeing", width: 86, date: true, value: (row) => row.tech?.gdProcess?.pDyeing ?? "", render: gdProcessDateRender((row) => row.tech?.gdProcess?.pDyeing ?? "") },
      { id: "gdCDyeing", label: "C-Dyeing", width: 86, date: true, value: (row) => row.tech?.gdProcess?.cDyeing ?? "", render: gdProcessDateRender((row) => row.tech?.gdProcess?.cDyeing ?? "") },
      { id: "gdNetDry", label: "Net Dry", width: 86, date: true, value: (row) => row.tech?.gdProcess?.netDry ?? "", render: gdProcessDateRender((row) => row.tech?.gdProcess?.netDry ?? "") },
      { id: "gdTenter", label: "Tenter", width: 86, date: true, value: (row) => row.tech?.gdProcess?.tenter ?? "", render: gdProcessDateRender((row) => row.tech?.gdProcess?.tenter ?? "") },
      { id: "gdTumble", label: "Tumble", width: 86, date: true, value: (row) => row.tech?.gdProcess?.tumble ?? "", render: gdProcessDateRender((row) => row.tech?.gdProcess?.tumble ?? "") },
      { id: "gdInspection", label: "Inspection", width: 86, date: true, value: (row) => row.tech?.gdProcess?.inspection ?? "", render: gdProcessDateRender((row) => row.tech?.gdProcess?.inspection ?? "") },
    ],
  },
  {
    key: "result", label: "결과 RESULT", color: "var(--chart-2)", columns: [
      { id: "receivedDate", label: "Received date", width: 96, date: true, value: (row) => row.receivedDate, render: receiptDateRender((row) => row.receivedDate) },
      { id: "fds", label: "FDS", width: 76, date: true, value: (row) => row.tech?.sampleDates?.fds, render: gdReceiptDateRender((row) => row.tech?.sampleDates?.fds) },
      { id: "yds", label: "YDS", width: 76, date: true, value: (row) => row.tech?.sampleDates?.yds, render: gdReceiptDateRender((row) => row.tech?.sampleDates?.yds) },
      { id: "flNo", label: "FL#", width: 81, mono: true, value: (row) => row.flNo, render: (row) => row.flNo.trim() ? <span className={`inline-flex items-center font-mono ${isCompletedFlNo(row.flNo) ? "" : "text-[var(--destructive)]"}`} title={isCompletedFlNo(row.flNo) ? undefined : "FL + 숫자 8자리 형식만 완료로 인정합니다"}>{row.flNo}{isCompletedFlNo(row.flNo) ? <FlPerfMark flNo={row.flNo} /> : null}</span> : isStoppedRecord(row) ? <StoppedStatusMark record={row} /> : ddWarnings(row).some((item) => item.key === "fl") ? <span className="text-[var(--destructive)]">FL 미등록</span> : "" },
      { id: "optionProgress", label: "옵션 완료", width: 67, align: "center", value: (row) => row.tech?.optionProgress },
      { id: "review", label: "Review", width: 123, value: (row) => row.tech?.review },
    ],
  },
  {
    key: "data", label: "DATA", color: "var(--chart-4)", editorLayout: "data", columns: [
      { id: "actualWidth", label: "폭", width: 84, sub: "실측", align: "right", number: true, value: (row) => row.tech?.actual?.width },
      { id: "actualWeight", label: "중량", width: 84, sub: "실측", align: "right", number: true, value: (row) => row.tech?.actual?.weight },
      { id: "actualBalance", label: "Balance", width: 92, sub: "실측", align: "right", number: true, value: (row) => row.tech?.actual?.balance, render: (row) => { const balance = row.tech?.actual?.balance; return balance === null || balance === undefined ? "" : `${balance >= 0 ? "+" : ""}${balance.toFixed(1)}%` } },
      { id: "knitInch", label: "Inch", width: 84, sub: "편직 사양", value: (row) => row.tech?.knitSpec?.inch },
      { id: "knitGauge", label: "Gauge", width: 88, sub: "편직 사양", value: (row) => row.tech?.knitSpec?.gauge },
      { id: "knitNeedles", label: "Needles", width: 96, sub: "편직 사양", value: (row) => row.tech?.knitSpec?.needles },
      { id: "loopF", label: "Loop F", width: 78, sub: "편직 사양", value: (row) => row.tech?.knitSpec?.loopF },
      { id: "loopT", label: "Loop T", width: 78, sub: "편직 사양", value: (row) => row.tech?.knitSpec?.loopT },
      { id: "loopB", label: "Loop B", width: 78, sub: "편직 사양", value: (row) => row.tech?.knitSpec?.loopB },
      { id: "greigeWidth", label: "폭", width: 84, sub: "Greige", align: "right", number: true, value: (row) => row.tech?.stageData?.greige?.width },
      { id: "greigeWeight", label: "중량", width: 84, sub: "Greige", align: "right", number: true, value: (row) => row.tech?.stageData?.greige?.weight },
      { id: "dryWidth", label: "폭", width: 84, sub: "Dry", align: "right", number: true, value: (row) => row.tech?.stageData?.dry?.width },
      { id: "dryWeight", label: "중량", width: 84, sub: "Dry", align: "right", number: true, value: (row) => row.tech?.stageData?.dry?.weight },
      { id: "dryShrinkageLength", label: "축률L%", width: 84, sub: "Dry", align: "right", number: true, value: (row) => row.tech?.stageData?.dry?.shrinkageLength },
      { id: "dryShrinkageWidth", label: "축률W%", width: 84, sub: "Dry", align: "right", number: true, value: (row) => row.tech?.stageData?.dry?.shrinkageWidth },
      { id: "tenterWidth", label: "폭", width: 84, sub: "Tenter", align: "right", number: true, value: (row) => row.tech?.stageData?.tenter?.width },
      { id: "tenterWeight", label: "중량", width: 84, sub: "Tenter", align: "right", number: true, value: (row) => row.tech?.stageData?.tenter?.weight },
      { id: "tenterTemp", label: "Temp", width: 84, sub: "Tenter", align: "right", number: true, value: (row) => row.tech?.stageData?.tenter?.temp },
      { id: "tenterSpeed", label: "Speed", width: 84, sub: "Tenter", align: "right", number: true, value: (row) => row.tech?.stageData?.tenter?.speed },
      { id: "tenterOverFeed", label: "Over Feed", width: 92, sub: "Tenter", align: "right", number: true, value: (row) => row.tech?.stageData?.tenter?.overFeed },
      { id: "finishWidth", label: "폭", width: 84, sub: "Finish", align: "right", number: true, value: (row) => row.tech?.stageData?.finish?.width },
      { id: "finishWeight", label: "중량", width: 84, sub: "Finish", align: "right", number: true, value: (row) => row.tech?.stageData?.finish?.weight },
      { id: "shrinkageLength", label: "축률L%", width: 84, sub: "Finish", align: "right", number: true, value: (row) => row.tech?.actual?.shrinkageLength },
      { id: "shrinkageWidth", label: "축률W%", width: 84, sub: "Finish", align: "right", number: true, value: (row) => row.tech?.actual?.shrinkageWidth },
      { id: "gdRemark", label: "GD Remark", width: 240, sub: "GD Remark", value: (row) => row.gdRemark },
    ],
  },
  {
    key: "history", label: "REVIEW & HISTORY", color: "var(--destructive)", columns: [
      { id: "passFail", label: "Pass/Fail", width: 96, value: (row) => row.tech?.passFail, options: DD_PASS_FAIL_OPTIONS },
      { id: "failReason", label: "Fail 사유", width: 176, value: (row) => row.tech?.failReason },
      { id: "styleHistory", label: "Style History", width: 210, value: (row) => row.tech?.styleHistory },
    ],
  },
  {
    key: "ledger", label: "샘플관리대장 연결", color: "var(--chart-1)", columns: [
      { id: "ledgerStatus", label: "대장 상태", width: 116, value: (_row, ledger) => ledger ? FABRIC_STATUS_META[ledger.status].label : "", render: (_row, ledger) => ledgerStatus(ledger) },
      { id: "storageNo", label: "넘버링", width: 104, mono: true, value: (_row, ledger) => ledger?.storageNo },
      { id: "sourceSheet", label: "대장 시트", width: 108, value: (_row, ledger) => ledger?.sample?.sourceSheet },
      { id: "ledgerUpdated", label: "웹 최종 변경", width: 136, value: (_row, ledger) => ledger?.updatedAt, render: (_row, ledger) => ledger?.updatedAt ? new Date(ledger.updatedAt).toLocaleString("ko-KR") : "" },
    ],
  },
  {
    key: "cost", label: "COST", color: "var(--chart-3)", columns: [
      // 2026-10-21 박향근 지시로 ₩/yd 를 빼고 $/yd, $/kg, UPDATED 셋으로 맞췄다.
      // 단가는 반올림해 소수점 둘째 자리까지만 보인다. 원래 값은 원가계산서에 그대로 있다.
      { id: "costUsdPerYd", label: "$/yd", width: 84, align: "right", number: true, value: (row) => row.tech?.costRef?.netPerYd ?? null, render: (row) => <span>{costMoney(row.tech?.costRef?.netPerYd)}</span> },
      // netPerKg 는 2026-10-21에 costRef 에 더한 값이다. 그 전에 저장된 행은 비어 있다.
      // 짐작으로 채우지 않는다. 그 행의 계산서를 다시 저장하면 값이 들어온다.
      { id: "costUsdPerKg", label: "$/kg", width: 84, align: "right", number: true, value: (row) => row.tech?.costRef?.netPerKg ?? null, render: (row) => <span>{costMoney(row.tech?.costRef?.netPerKg)}</span> },
      { id: "costAt", label: "UPDATED", width: 92, value: (row) => costDateText(row.tech?.costRef?.at), render: (row) => {
        const at = row.tech?.costRef?.at
        const stale = at ? Date.now() - at > COST_STALE_DAYS * 86400000 : false
        return <span className={stale ? "text-[var(--warning)]" : ""}>{costDateText(at)}</span>
      } },
    ],
  },
]

const DEFAULT_OPEN: Record<GroupKey, boolean> = { request: true, original: false, detail: true, schedule: false, gdProcess: false, result: true, data: false, history: false, ledger: false, cost: false }
const FINISHING_COLUMN_IDS = new Set(["finishingA", "finishingB", "finishingC", "finishingD", "remark"])
const COMPANY_COLOR_COLUMN_IDS = new Set(["co", "yarnMill", "knittingMill", "dyeingMill", "finishingMill"])
/** 공정 SCHEDULE 완료일 열과 그 공정. 회색 덮기와 순서 검사(R518) 둘 다 이 표로 돈다. */
const SCHEDULE_PROCESS_BY_COLUMN: Record<string, DdProcess | undefined> = {
  yarnStatus: "yarn", knittingStatus: "knitting", dyeingStatus: "dyeing", finishingStatus: "finishing",
}
/** 회색 농도 50%. 30행 DIMMED_ROW_BG(24%)보다 진하다. 글자는 그대로 두고 배경만 덮는다. */
const PAST_SCHEDULE_BG = "color-mix(in srgb, var(--muted-foreground) 50%, var(--card))"
/** 순서를 어긴 공정 완료일(R518). 회색보다 먼저다. 지나간 날짜라도 빨강으로 보여야 고친다. */
const ORDER_BREAK_BG = "color-mix(in srgb, var(--destructive) 20%, var(--card))"

/**
 * GD 공정 날짜 열 여덟. 왼쪽에서 오른쪽으로 공정이 흐른다(R519).
 * `GD_PROCESS_FIELDS` 의 `lastStep` 과 `route` 는 날짜가 아니라 여기 없다.
 */
const GD_STAGE_BY_COLUMN: Record<string, number | undefined> = {
  gdArrangement: 0, gdPreSetting: 1, gdPDyeing: 2, gdCDyeing: 3,
  gdNetDry: 4, gdTenter: 5, gdTumble: 6, gdInspection: 7,
}
const GD_STAGE_FIELDS = ["arrangement", "preSetting", "pDyeing", "cDyeing", "netDry", "tenter", "tumble", "inspection"] as const

/** 지나온 구간. 날짜가 있는 첫 칸과 마지막 칸이다. */
interface GdSpan { first: number; last: number }
// 레코드는 고칠 때마다 새 객체다. 참조로 캐시하면 저절로 비워진다.
const gdSpanCache = new WeakMap<DevRecord, GdSpan | null>()

/**
 * GD 공정에서 지나온 구간을 찾는다(R519).
 *
 * **가운데 빈 칸도 구간 안이다.** 그 오른쪽에 날짜가 있으면 그 공정을 거쳤든 안 거쳤든
 * 다음으로 넘어간 것이다. 텀블을 안 거치는 원단이 43% 라 빈 칸이 흔하다(`route` 주석).
 * 빈 칸에서 띠를 끊으면 대다수 행이 토막 난다.
 */
const gdSpanOf = (record: DevRecord): GdSpan | null => {
  const cached = gdSpanCache.get(record)
  if (cached !== undefined) return cached
  let first = -1
  let last = -1
  GD_STAGE_FIELDS.forEach((field, index) => {
    if (!String(record.tech?.gdProcess?.[field] ?? "").trim()) return
    if (first < 0) first = index
    last = index
  })
  const span = first < 0 ? null : { first, last }
  gdSpanCache.set(record, span)
  return span
}

/**
 * 띠 색. 그룹 머리와 같은 `--chart-3` 을 카드 배경에 섞는다.
 * **고정 색을 쓰지 마라.** 다크 모드에서 둘 다 뒤집혀야 띠가 따라온다.
 */
const GD_SPAN_MIN = 7
const GD_SPAN_MAX = 30
const gdSpanMix = (ratio: number): string =>
  `color-mix(in srgb, var(--chart-3) ${(GD_SPAN_MIN + (GD_SPAN_MAX - GD_SPAN_MIN) * ratio).toFixed(1)}%, var(--card))`

/**
 * 칸 하나가 맡을 그라데이션 조각(R519).
 * CSS 그라데이션은 칸을 넘지 못한다. 띠 전체를 먼저 정하고 칸마다 제 몫만 칠한다.
 * 앞 칸이 끝나는 색과 뒤 칸이 시작하는 색이 같아 이어 붙으면 이음매가 안 보인다.
 */
const gdSpanStyle = (stage: number, span: GdSpan): { backgroundImage: string } => {
  const width = span.last - span.first + 1
  const offset = stage - span.first
  return { backgroundImage: `linear-gradient(90deg, ${gdSpanMix(offset / width)}, ${gdSpanMix((offset + 1) / width)})` }
}
/**
 * 자정 기준 일 단위 값. `toDate`는 값이 이미 Date면 원본을 그대로 돌려주므로
 * `setHours`로 비교하면 레코드의 날짜를 자정으로 덮어쓴다. 복사본으로 계산한다.
 */
const dayStamp = (date: Date): number => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
const GROUP_COLUMNS = GROUPS.flatMap((group) => group.columns)
/** 숨길 수 있는 열은 그룹 열뿐이다. 담당·Status·Style No. 고정 열은 숨기지 않는다. */
const DEFAULT_HIDDEN: Record<string, boolean> = Object.fromEntries(
  GROUP_COLUMNS.map((column) => [column.id, false]),
)
const GROUP_COLUMN_IDS = new Set(GROUP_COLUMNS.map((column) => column.id))
// 핀 고정 열도 그룹(고정 핵심)처럼 너비 조절·저장 대상에 포함한다.
const RESIZABLE_COLUMNS = [...PINNED_COLUMNS, ...GROUP_COLUMNS]
const RESIZABLE_COLUMN_IDS = new Set(RESIZABLE_COLUMNS.map((column) => column.id))
const LEFT_ALIGN_IDS = new Set([
  "styleNo", "project", "developmentNo", "arrangeNo", "yarnDetail", "construction", "color", "remark",
  "failReason", "styleHistory", "gdRemark",
  "origBrand", "origContents", "origConstruction", "origWeight", "origYarn", "origComments",
])

const alignOf = (column: MasterColumn): "left" | "center" => LEFT_ALIGN_IDS.has(column.id) ? "left" : "center"

function loadColumnWidths(): Record<string, number> {
  const defaults = Object.fromEntries(RESIZABLE_COLUMNS.map((column) => [column.id, column.width]))
  if (typeof window === "undefined") return defaults
  try {
    const raw = window.localStorage.getItem(COL_WIDTHS_STORAGE_KEY)
    if (!raw) return defaults
    const stored = JSON.parse(raw) as Record<string, unknown>
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return defaults
    Object.entries(stored).forEach(([id, width]) => {
      if (RESIZABLE_COLUMN_IDS.has(id) && typeof width === "number" && Number.isFinite(width) && width >= MIN_COLUMN_WIDTH) defaults[id] = width
    })
  } catch {
    // 손상되었거나 사용할 수 없는 저장소 값은 기본 너비로 대체한다.
  }
  return defaults
}

function saveColumnWidths(widths: Record<string, number>): void {
  if (typeof window === "undefined") return
  const stored = Object.fromEntries(Object.entries(widths).filter(([id, width]) => RESIZABLE_COLUMN_IDS.has(id) && Number.isFinite(width) && width >= MIN_COLUMN_WIDTH))
  try {
    window.localStorage.setItem(COL_WIDTHS_STORAGE_KEY, JSON.stringify(stored))
  } catch {
    // 저장 공간이 차단되거나 부족해도 현재 세션의 열 조절은 유지한다.
  }
}

/** 접수일 오래된 순(위가 과거). 등록 시각이 있으면 그것을, 없으면 Request Date 를 쓴다. */
function compareRequestDate(a: DevRecord, b: DevRecord): number {
  const sortable = (record: DevRecord) => {
    const registeredAt = Date.parse(String(record.registeredAt ?? ""))
    if (!Number.isNaN(registeredAt)) return { rank: 0, time: registeredAt, text: "" }
    // registeredAt 도입 전 웹 접수 행은 timestamp 기반 _src.row 에서 실제 등록 시각을 복원한다.
    if (record._src.sheet === "웹 접수" && record._src.row > 10_000_000_000) {
      return { rank: 0, time: Math.floor(record._src.row / 1000), text: "" }
    }
    const raw = String(record.requestDate ?? "").trim()
    if (!raw) return { rank: 2, time: Number.POSITIVE_INFINITY, text: "" }
    const time = Date.parse(raw.replace(/[.\/-]/g, "-"))
    return Number.isNaN(time) ? { rank: 1, time: Number.POSITIVE_INFINITY, text: raw } : { rank: 0, time, text: raw }
  }
  const left = sortable(a)
  const right = sortable(b)
  if (left.rank !== right.rank) return left.rank - right.rank
  if (left.rank === 0 && left.time !== right.time) return left.time - right.time
  if (left.rank === 1 && left.text !== right.text) return KO_COLLATOR_NUMERIC.compare(left.text, right.text)
  const styleOrder = KO_COLLATOR_NUMERIC.compare(a.styleNo, b.styleNo)
  if (styleOrder) return styleOrder
  const optionOrder = KO_COLLATOR_NUMERIC.compare(String(a.opt), String(b.opt))
  if (optionOrder) return optionOrder
  return a._src.row - b._src.row
}

/**
 * 기본 정렬. 드래그로 지정한 수동 순서(sortOrder)가 있으면 그것을 따르고, 없으면 접수일 오래된 순.
 * 수동 순서가 없는 행(=새로 접수된 행)은 아래로 내려 기존 배치를 흔들지 않는다.
 */
function compareManualOrder(a: DevRecord, b: DevRecord): number {
  const ao = a.sortOrder
  const bo = b.sortOrder
  const aHas = typeof ao === "number" && Number.isFinite(ao)
  const bHas = typeof bo === "number" && Number.isFinite(bo)
  if (aHas && bHas) return (ao as number) - (bo as number)
  if (aHas !== bHas) return aHas ? -1 : 1
  return compareRequestDate(a, b)
}

// 신규 작지 접수 전용 구성: 결과/DATA/REVIEW 제외. REQUEST·ORIGINAL은 옵션 공통, DETAIL·SCHEDULE은 옵션별.
const groupByKey = (key: GroupKey) => GROUPS.find((group) => group.key === key)!
const INTAKE_CORE = PINNED_COLUMNS.filter((column) => column.id !== "status") // 담당·Style No.
/**
 * 접수 창 전용 납기 칸 둘(R377). 표에는 서지 않는다.
 *
 * 어느 칸에 적었는지가 곧 납기 종류다. 둘은 같은 `dueDate` 하나를 보고,
 * 한쪽에 적으면 다른 쪽은 저절로 빈다. `GROUPS`에 넣지 말 것. 표에 열이 는다.
 */
const INTAKE_DUE_COLUMNS: MasterColumn[] = [
  { id: "intakeDueGiven", label: "지정 납기", width: 76, date: true, value: (row) => row.tech?.dueDateFixed === "지정" ? row.dueDate : "" },
  { id: "intakeDueOwn", label: "일반 납기", width: 76, date: true, value: (row) => row.tech?.dueDateFixed === "지정" ? "" : row.dueDate },
]
// Due Date는 접수 창에서 종류별 칸 둘로 받는다(R377). 그 자리에 끼워 넣는다.
const INTAKE_REQUEST = groupByKey("request").columns
  .filter((column) => column.id !== "opt")
  .flatMap((column) => column.id === "dueDate" ? INTAKE_DUE_COLUMNS : [column])
const INTAKE_ORIGINAL = groupByKey("original").columns
/**
 * 신규 접수에서 반드시 받아야 하는 항목. 라벨의 `*`, 빈 칸 붉은 테두리, 저장 차단이 모두 이 목록을 본다.
 *
 * Due Date가 비면 HOME 스케줄의 임박·지연 집계에서 그 건이 통째로 빠진다(daysLeft가 null).
 * 어디에도 안 뜨는 건을 만들지 않으려고 접수 단계에서 막는다.
 * 납기 검사는 종류별 칸을 합친 sharedDraft.dueDate에서 따로 한다.
 * 엑셀 업로드는 과거 시트를 그대로 들여오는 길목이라 여기에 걸지 않는다.
 */
const INTAKE_REQUIRED_IDS = new Set(["owner", "styleNo", "season", "category", "buyer", "planner"])
const DETAIL_GROUP = groupByKey("detail")
const SCHEDULE_GROUP = groupByKey("schedule")

/** 옵션 공통(REQUEST·ORIGINAL·담당·Style) 필드를 from → to 로 복사한다. DETAIL·SCHEDULE 등 옵션별 필드는 유지. */
function applySharedFields(from: DevRecord, to: DevRecord): DevRecord {
  const tech = { ...to.tech, original: { ...from.tech?.original } }
  if (from.tech?.dueDateFixed) tech.dueDateFixed = from.tech.dueDateFixed
  else delete tech.dueDateFixed
  return {
    ...to,
    owner: from.owner, styleNo: from.styleNo, season: from.season, buyer: from.buyer,
    category: from.category, planner: from.planner, requestDate: from.requestDate, dueDate: from.dueDate,
    tech,
  }
}

// ─────────────────────────────────────────────── 신규 작지 접수: 옵션 그리드
const INTAKE_GRID_ROW_H = 32
const INTAKE_GRID_HEAD_H = 26
/** 기본으로 보이는 옵션 줄 수. 이보다 많으면 표 안에서만 스크롤한다. 적으면 그만큼 상자가 줄어 팝업 아래에 빈 자리가 남지 않는다(R378). */
const INTAKE_GRID_ROWS = 8
const INTAKE_GRID_HEIGHT = INTAKE_GRID_HEAD_H * 2 + INTAKE_GRID_ROW_H * INTAKE_GRID_ROWS
const INTAKE_NO_WIDTH = 34
const INTAKE_DEL_WIDTH = 36

/**
 * 옵션 그리드 열 순서. 앞의 여섯 개와 공정 여덟 개가 가로 스크롤 없이 들어간다.
 * 나머지(Co, GD#/SA#, Arrange#, Finishing, Remark)는 오른쪽으로 밀어 두고 필요할 때 끌어서 본다.
 */
const INTAKE_GRID_ORDER = [
  "yarnDetail", "construction", "targetWeight", "color", "dyeing",
  "yarnMill", "yarnStatus", "knittingMill", "knittingStatus",
  "dyeingMill", "dyeingStatus", "finishingMill", "finishingStatus",
  "co", "developmentNo", "arrangeNo", "finishingA", "finishingB", "finishingC", "finishingD", "remark",
]
/**
 * 접수 그리드 기본 너비. Yarn 은 원사 사양을 여러 줄로 읽어야 해서 가장 넓다(R261).
 * 공정 업체·완료일은 줄였지만 완료일은 날짜 입력과 달력 아이콘이 들어가므로 94 아래로 내리지 않는다. 글자가 잘리면
 * 사용자가 열 끝을 끌어 바꾼 값이 localStorage(INTAKE_WIDTH_KEY)에 남고 이 기본값을 덮는다.
 */
const INTAKE_GRID_WIDTHS: Record<string, number> = {
  yarnDetail: 300, construction: 112, targetWeight: 72, color: 112, dyeing: 96,
  yarnMill: 64, yarnStatus: 94, knittingMill: 64, knittingStatus: 94,
  dyeingMill: 64, dyeingStatus: 94, finishingMill: 64, finishingStatus: 94,
  co: 66, developmentNo: 110, arrangeNo: 100,
  finishingA: 84, finishingB: 84, finishingC: 84, finishingD: 84, remark: 200,
}
/** 접수 그리드의 열 너비 설정. 개인 브라우저에만 남는다. Firestore로 올라가지 않는다. */
const INTAKE_WIDTH_KEY = "dd-intake-col-widths-v1"
const INTAKE_MIN_WIDTH = 56
const INTAKE_MAX_WIDTH = 600
const INTAKE_GRID_LABELS: Record<string, string> = { yarnDetail: "Yarn", targetWeight: "Target wt'" }
/**
 * 맨 윗줄에 적으면 아래 옵션까지 같이 채우는 열. 한 작지의 옵션은 대개 같은 날 같은 공정을 끝낸다.
 * 아래 줄에서 따로 고친 값은 건드리지 않는다. 윗줄의 예전 값과 같은 줄만 따라 내려간다.
 */
const INTAKE_FILLDOWN_IDS = new Set([
  "yarnStatus", "knittingStatus", "dyeingStatus", "finishingStatus",
])

/** Body 는 DD 열에 없다. FDS/YDS 요청서의 BODY 와 같은 값(tech.bodyNo)이고, 비면 opt 로 만든다. */
const INTAKE_BODY_COLUMN: MasterColumn = {
  id: "bodyNo", label: "Body", width: 62, mono: true, align: "center", value: (record) => bodyLabel(record),
}

const INTAKE_OPTION_COLUMNS: MasterColumn[] = [
  INTAKE_BODY_COLUMN,
  ...INTAKE_GRID_ORDER
    .map((id) => [...DETAIL_GROUP.columns, ...SCHEDULE_GROUP.columns].find((column) => column.id === id))
    .filter((column): column is MasterColumn => Boolean(column))
    .map((column) => ({ ...column, width: INTAKE_GRID_WIDTHS[column.id] ?? column.width, label: INTAKE_GRID_LABELS[column.id] ?? column.label })),
]

/**
 * 수정 모달과 접수 그리드가 함께 쓰는 여러 줄 입력칸.
 * Alt+Enter 로 줄을 바꾸고 그냥 Enter 는 칸을 떠난다. `GuardedTextInput` 과 같은 약속이다.
 * 이 앱에서 Enter 는 언제나 확정이다. textarea 기본 동작(Enter 가 줄바꿈)에 맡기지 않는다.
 * 높이는 내용을 따라가고 상한을 넘으면 칸 안에서 구른다.
 */
function AutoGrowTextarea({ value, disabled, className, maxHeight = 160, onChange }: { value: string; disabled?: boolean; className?: string; maxHeight?: number; onChange: (raw: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`
  }, [value, maxHeight])
  return <textarea
    ref={ref}
    rows={1}
    value={value}
    disabled={disabled}
    onChange={(event) => onChange(event.target.value)}
    onKeyDown={(event) => {
      if (event.key !== "Enter") return
      event.stopPropagation()
      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        const el = event.currentTarget
        const start = el.selectionStart ?? el.value.length
        const end = el.selectionEnd ?? start
        onChange(`${el.value.slice(0, start)}\n${el.value.slice(end)}`)
        // 제어 입력이라 값이 부모를 거쳐 돌아온 뒤에 커서를 되돌려야 한다.
        requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = start + 1 })
        return
      }
      event.preventDefault()
      event.currentTarget.blur()
    }}
    className={`resize-none overflow-y-auto ${className ?? ""}`}
  />
}

/** 옵션 그리드의 한 칸. 라벨 없이 입력만 넣는다. 항상 편집 상태라 더블클릭이 필요 없다. */
function IntakeCell({ column, record, optionsById, onChange }: { column: MasterColumn; record: DevRecord; optionsById: Record<string, readonly string[]>; onChange: (next: DevRecord) => void }) {
  const value = String(column.value(record, null) ?? "")
  const disabled = COMPUTED_COLUMN_IDS.has(column.id)
  const set = (raw: string) => onChange(updateRecordCell(record, column, raw, allowedFor(column, optionsById)))
  const baseOptions = optionsById[column.id] ?? column.options
  // 작지 자동 채움 값이 정규 목록에 없어도 드롭다운에 보이도록 앞에 끼워 넣는다. EditorField 와 같은 규칙이다.
  const options = baseOptions && value && !baseOptions.includes(value) ? [value, ...baseOptions] : baseOptions
  const box = `h-7 w-full min-w-0 rounded border border-[var(--border)] bg-[var(--background)] px-1.5 text-xs outline-none focus:ring-2 focus:ring-[var(--ring)] disabled:bg-[var(--muted)] disabled:opacity-60 ${column.mono ? "font-mono" : ""} ${column.number || column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : ""}`
  if (column.date) return <DateInput value={value} disabled={disabled} onChange={set} compact />
  if (options && options.length && !column.suggest) return <Select value={value || ALL} onValueChange={(next) => set(next === ALL ? "" : next)} disabled={disabled}>
    <SelectTrigger className="h-7 min-w-0 px-1.5 text-xs"><SelectValue placeholder="선택" /></SelectTrigger>
    <SelectContent><SelectItem value={ALL}>미입력</SelectItem>{options.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent>
  </Select>
  if (column.suggest) return <>
    <input list={`dl-intake-${column.id}`} value={value} disabled={disabled} onChange={(event) => set(event.target.value)} className={box} />
    <datalist id={`dl-intake-${column.id}`}>{(options ?? []).map((option) => <option key={option} value={option} />)}</datalist>
  </>
  if (column.id === "flNo" || column.id === "color") return <GuardedTextInput column={column} value={value} disabled={disabled} className={box} floatingHint onCommit={set} />
  if (isMultilineColumn(column)) return <AutoGrowTextarea value={value} disabled={disabled} onChange={set} className={`${box} min-h-7 py-1 leading-snug`} maxHeight={120} />
  return <input type={column.number ? "number" : "text"} value={value} disabled={disabled} onChange={(event) => set(event.target.value)} className={box} />
}

/**
 * 접수 옵션 전체 목록. 창고 그리드와 같은 표 형태다.
 * 탭으로 한 건씩 보던 것을 바꿨다. 12건이면 12줄이 한눈에 보여야 색상과 공정을 비교할 수 있다.
 */
function IntakeOptionGrid({ records, optionsById, onChangeRow, onRemoveRow }: { records: DevRecord[]; optionsById: Record<string, readonly string[]>; onChangeRow: (index: number, next: DevRecord, column: MasterColumn) => void; onRemoveRow: (index: number) => void }) {
  const columns = INTAKE_OPTION_COLUMNS
  // 열 너비는 개인 브라우저에만 남는다. 저장된 값이 없으면 INTAKE_GRID_WIDTHS 기본값을 쓴다.
  const [widths, setWidths] = useState<Record<string, number>>(() => loadViewNumbers(INTAKE_WIDTH_KEY, INTAKE_MIN_WIDTH, INTAKE_MAX_WIDTH))
  const resizeCleanup = useRef<(() => void) | null>(null)
  useEffect(() => () => resizeCleanup.current?.(), [])
  const widthOf = (column: MasterColumn) => widths[column.id] ?? column.width
  const startResize = (column: MasterColumn, event: ReactMouseEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    resizeCleanup.current?.()
    const startX = event.clientX
    const startWidth = widthOf(column)
    const previousUserSelect = document.body.style.userSelect
    let next = { ...widths }
    const onMouseMove = (moveEvent: MouseEvent) => {
      const width = Math.min(INTAKE_MAX_WIDTH, Math.max(INTAKE_MIN_WIDTH, startWidth + moveEvent.clientX - startX))
      next = { ...next, [column.id]: width }
      setWidths(next)
    }
    const cleanup = () => {
      window.removeEventListener("mousemove", onMouseMove)
      window.removeEventListener("mouseup", cleanup)
      document.body.style.userSelect = previousUserSelect
      saveViewPref(INTAKE_WIDTH_KEY, next)
      if (resizeCleanup.current === cleanup) resizeCleanup.current = null
    }
    document.body.style.userSelect = "none"
    window.addEventListener("mousemove", onMouseMove)
    window.addEventListener("mouseup", cleanup)
    resizeCleanup.current = cleanup
  }
  /** 손잡이를 더블클릭하면 그 열만 기본 너비로 되돌린다. */
  const resetWidth = (column: MasterColumn) => setWidths((current) => {
    const next = { ...current }
    delete next[column.id]
    saveViewPref(INTAKE_WIDTH_KEY, next)
    return next
  })
  const runs = subRuns(columns)
  const tableWidth = INTAKE_NO_WIDTH + columns.reduce((sum, column) => sum + widthOf(column), 0) + INTAKE_DEL_WIDTH
  const headCell = "border-b border-r border-[var(--border)] px-1.5 text-[11px] font-normal text-[var(--muted-foreground)]"
  const handle = (column: MasterColumn) => <span
    aria-hidden="true"
    title={`${column.label} 너비 조절 · 더블클릭하면 기본값`}
    onMouseDown={(event) => startResize(column, event)}
    onDoubleClick={() => resetWidth(column)}
    className="absolute right-0 top-0 h-full w-1 cursor-col-resize select-none transition-colors hover:bg-[var(--primary)]"
  />
  // 상단 헤더는 배열로 먼저 만든다. map 안에서 배열을 되돌리면 key 경고가 난다.
  const headTop: ReactNode[] = []
  let cursor = 0
  for (const run of runs) {
    const start = cursor
    cursor += run.span
    if (!run.key) {
      columns.slice(start, start + run.span).forEach((column) => headTop.push(
        <th key={column.id} rowSpan={2} title={column.label} className={`relative sticky top-0 z-30 truncate bg-[var(--muted)] ${headCell}`}>{column.label}{handle(column)}</th>,
      ))
      continue
    }
    headTop.push(<th key={`sub-${run.key}-${start}`} colSpan={run.span} className={`sticky top-0 z-30 bg-[var(--muted)] text-center ${headCell}`}>{run.label}</th>)
  }
  return <div className="overflow-x-scroll overflow-y-auto rounded-[var(--radius)] border border-[var(--border)]" style={{ maxHeight: INTAKE_GRID_HEIGHT }}>
    <table className="table-fixed border-separate border-spacing-0" style={{ width: tableWidth, minWidth: tableWidth }}>
      <colgroup>
        <col style={{ width: INTAKE_NO_WIDTH }} />
        {columns.map((column) => <col key={column.id} style={{ width: widthOf(column) }} />)}
        <col style={{ width: INTAKE_DEL_WIDTH }} />
      </colgroup>
      <thead>
        <tr style={{ height: INTAKE_GRID_HEAD_H }}>
          <th rowSpan={2} className={`sticky left-0 top-0 z-40 bg-[var(--muted)] ${headCell}`}>#</th>
          {headTop}
          <th rowSpan={2} className={`sticky right-0 top-0 z-40 bg-[var(--muted)] ${headCell}`}><span className="sr-only">옵션 삭제</span></th>
        </tr>
        <tr style={{ height: INTAKE_GRID_HEAD_H }}>
          {columns.filter((column) => column.sub).map((column) => (
            <th key={column.id} title={column.label} style={{ top: INTAKE_GRID_HEAD_H }} className={`relative sticky z-30 truncate bg-[var(--muted)] ${headCell}`}>{column.label}{handle(column)}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {records.map((record, index) => <tr key={index} style={{ height: INTAKE_GRID_ROW_H }}>
          <td className="sticky left-0 z-20 border-b border-r border-[var(--border)] bg-[var(--card)] text-center text-[11px] tabular-nums text-[var(--muted-foreground)]">{index + 1}</td>
          {columns.map((column) => {
            const fillsDown = index === 0 && INTAKE_FILLDOWN_IDS.has(column.id)
            return <td key={column.id} title={fillsDown ? "여기 적으면 아래 옵션에도 같이 채워집니다. 아래에서 따로 고친 값은 그대로 둡니다." : undefined} className={`border-b border-r border-[var(--border)] p-0.5 align-middle ${fillsDown ? "bg-[color-mix(in_srgb,var(--warning)_8%,transparent)]" : ""}`}>
              <IntakeCell column={column} record={record} optionsById={optionsById} onChange={(next) => onChangeRow(index, next, column)} />
            </td>
          })}
          <td className="sticky right-0 z-20 border-b border-[var(--border)] bg-[var(--card)] p-0 text-center">
            <button type="button" title="옵션 삭제" aria-label={`옵션 ${index + 1} 삭제`} disabled={records.length <= 1} onClick={() => onRemoveRow(index)} className="mx-auto flex size-6 items-center justify-center rounded text-[var(--muted-foreground)] transition-colors hover:bg-[var(--destructive)] hover:text-white disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-[var(--muted-foreground)]"><X className="size-3.5" /></button>
          </td>
        </tr>)}
      </tbody>
    </table>
  </div>
}

/** 연속된 같은 sub 를 하나의 병합 헤더로 묶는다(엑셀 상위 열머리 병합 재현). */
function subRuns(columns: MasterColumn[]): { key: string; label: string; span: number }[] {
  const runs: { key: string; label: string; span: number }[] = []
  columns.forEach((column) => {
    const key = column.sub ?? ""
    const last = runs.at(-1)
    if (last && last.key === key) last.span += 1
    else runs.push({ key, label: column.sub ?? "", span: 1 })
  })
  return runs
}

/** 에디터용: 그룹 컬럼을 sub 버킷(병합 단위)으로 나눈다. sub 없는 컬럼은 null 버킷. */
function groupSubBlocks(columns: MasterColumn[]): { sub: string | null; columns: MasterColumn[] }[] {
  const blocks: { sub: string | null; columns: MasterColumn[] }[] = []
  columns.forEach((column) => {
    const sub = column.sub ?? null
    const last = blocks.at(-1)
    if (last && last.sub === sub) last.columns.push(column)
    else blocks.push({ sub, columns: [column] })
  })
  return blocks
}

function recordIdentity(record: DevRecord): string {
  return `${record._src.sheet}::${record._src.row}`
}

interface UndoRow {
  key: string
  /** 작업 전 값. null이면 그 작업이 새로 만든 행이다. */
  before: DevRecord | null
  /** 작업 후 값. null이면 그 작업이 지운 행이다. */
  after: DevRecord | null
}
interface UndoEntry { rows: UndoRow[] }

/**
 * 적용 전후를 행 단위로 비교해 내가 건드린 행만 추린다(R338).
 * 수식 재계산과 sortOrder 고정이 직접 편집하지 않은 행도 바꾸므로 **적용 결과**와 비교해야 한다.
 */
function diffRows(before: readonly DevRecord[], after: readonly DevRecord[]): UndoRow[] {
  const prev = new Map(before.map((record) => [recordIdentity(record), record]))
  const next = new Map(after.map((record) => [recordIdentity(record), record]))
  const rows: UndoRow[] = []
  next.forEach((record, key) => {
    const old = prev.get(key) ?? null
    if (!old) { rows.push({ key, before: null, after: record }); return }
    if (JSON.stringify(old) !== JSON.stringify(record)) rows.push({ key, before: old, after: record })
  })
  prev.forEach((record, key) => { if (!next.has(key)) rows.push({ key, before: record, after: null }) })
  return rows
}

/** 그리드에 추가하는 행은 접수 화면의 기본값도 비워 엑셀의 새 빈 행처럼 시작한다. */
function createEmptyGridRecord(owner = ""): DevRecord {
  return { ...createBlankDevRecord(owner), opt: "", stage: "", devStatus: "", requestDate: "" }
}

function cloneRowForInsert(row: DevRecord): DevRecord {
  const blank = createBlankDevRecord(row.owner)
  const tech = structuredClone(row.tech ?? {}) as DevTechnical
  delete tech.requestLink
  delete tech.costRef
  delete tech.bodyNo
  delete tech.intakeSource
  delete tech.optionProgress
  // 아직 아무것도 안 한 새 줄이라 날짜를 가져오면 하지도 않은 공정이 완료로 잡힌다(R384).
  delete tech.processDates
  delete tech.sampleDates
  return { ...row, _src: blank._src, flNo: "", tech, dueDate: "", receivedDate: "", requestDate: blank.requestDate, devStatus: blank.devStatus }
}

const COMPUTED_COLUMN_IDS = new Set(["opt", "optionProgress", "actualBalance", "costUsdPerYd", "costUsdPerKg", "costAt", "gdArrangement", "gdPreSetting", "gdPDyeing", "gdCDyeing", "gdNetDry", "gdTenter", "gdTumble", "gdInspection"])

/** Columns whose identifiers or option values must never be invented by series fill. */
const SERIES_BLOCKED_IDS = new Set(["flNo", "styleNo"])
const seriesAllowed = (column: MasterColumn): boolean => !SERIES_BLOCKED_IDS.has(column.id) && !column.options

const TECH_PATHS: Record<string, string[]> = {
  project: ["project"],
  origBrand: ["original", "brand"], origContents: ["original", "contents"], origConstruction: ["original", "construction"], origWeight: ["original", "weight"], origYarn: ["original", "yarn"], origComments: ["original", "comments"],
  developer: ["development", "developer"], co: ["development", "co"], developmentNo: ["development", "developmentNo"], arrangeNo: ["arrangeNo"], yarnDetail: ["yarnDetail"], bodyNo: ["bodyNo"],
  finishingA: ["finishingSlots", "a"], finishingB: ["finishingSlots", "b"], finishingC: ["finishingSlots", "c"], finishingD: ["finishingSlots", "d"],
  yarnMill: ["mills", "yarn"], yarnStatus: ["processDates", "yarn"], knittingMill: ["mills", "knitting"], knittingStatus: ["processDates", "knitting"], dyeingMill: ["mills", "dyeing"], dyeingStatus: ["processDates", "dyeing"], finishingMill: ["mills", "finishing"], finishingStatus: ["processDates", "finishing"],
  fds: ["sampleDates", "fds"], yds: ["sampleDates", "yds"], optionProgress: ["optionProgress"], review: ["review"], actualWidth: ["actual", "width"], actualWeight: ["actual", "weight"], actualBalance: ["actual", "balance"], shrinkageLength: ["actual", "shrinkageLength"], shrinkageWidth: ["actual", "shrinkageWidth"],
  knitInch: ["knitSpec", "inch"], knitGauge: ["knitSpec", "gauge"], knitNeedles: ["knitSpec", "needles"], loopF: ["knitSpec", "loopF"], loopT: ["knitSpec", "loopT"], loopB: ["knitSpec", "loopB"],
  greigeWidth: ["stageData", "greige", "width"], greigeWeight: ["stageData", "greige", "weight"],
  dryWidth: ["stageData", "dry", "width"], dryWeight: ["stageData", "dry", "weight"], dryShrinkageLength: ["stageData", "dry", "shrinkageLength"], dryShrinkageWidth: ["stageData", "dry", "shrinkageWidth"],
  tenterWidth: ["stageData", "tenter", "width"], tenterWeight: ["stageData", "tenter", "weight"], tenterTemp: ["stageData", "tenter", "temp"], tenterSpeed: ["stageData", "tenter", "speed"], tenterOverFeed: ["stageData", "tenter", "overFeed"],
  finishWidth: ["stageData", "finish", "width"], finishWeight: ["stageData", "finish", "weight"],
  passFail: ["passFail"], failReason: ["failReason"], styleHistory: ["styleHistory"],
}

function setNested(target: Record<string, unknown>, path: string[], value: unknown): void {
  let cursor = target
  path.slice(0, -1).forEach((key) => {
    const next = cursor[key]
    if (!next || typeof next !== "object") cursor[key] = {}
    cursor = cursor[key] as Record<string, unknown>
  })
  cursor[path.at(-1)!] = value
}

/** 한 열의 드롭다운에 실제로 채우는 목록. 표시와 검증이 반드시 같은 것을 봐야 한다(R280). */
const allowedFor = (column: MasterColumn, optionsById: Record<string, readonly string[]>): readonly string[] | undefined =>
  optionsById[column.id] ?? column.options

/** Color 칸에 넣으면 안 되는 자리표시자. 칸이 채워져 있으면 빈칸과 구분이 안 돼 지적을 못 한다(2026-10-06 박향근 확정). */
const COLOR_PLACEHOLDERS = new Set(["TBD", "TBA", "미정", "확인중", "N/A", "NA", "-", "?"])
/** 마침표와 공백을 걷고 대문자로 맞춰 본다. `T.B.D`, `tba`, `n/a` 가 모두 걸린다. */
const isColorPlaceholder = (raw: string): boolean => COLOR_PLACEHOLDERS.has(raw.replace(/[.\s]/g, "").toUpperCase())

/** 날짜 칸 타자 제한. 숫자와 구분자만 남긴다. "확인중", "미정" 같은 메모가 애초에 안 찍힌다. */
const sanitizeDateTyping = (raw: string): string => raw.replace(/[^0-9/-]/g, "")
/** FL# 칸 타자 제한. F, L, 숫자만 받고 10자에서 멈춘다. 소문자는 대문자로 바꾼다. */
const sanitizeFlTyping = (raw: string): string => raw.toUpperCase().replace(/[^FL0-9]/g, "").slice(0, 10)

const DATE_TYPING_HINT = "날짜만 받습니다. 2026-10-06, 10/06, 1006 형식으로 적어 주세요. 메모는 Remark 칸에 적습니다."
const FL_TYPING_HINT = "FL 과 숫자 8자리만 넣을 수 있습니다. 미등록 사유는 Style History 칸에 적어 주세요."
const COLOR_TYPING_HINT = "Color 는 비워 두세요. TBD, TBA, 미정 같은 자리표시자는 빈칸과 구분이 안 됩니다."

/**
 * 이 값을 이 열에 넣어도 되는가. 붙여넣기·아래로 채우기·Ctrl+Enter가 모두 거친다.
 * 거짓이면 그 칸은 건드리지 않는다. 지우지 않고 원래 값을 그대로 둔다.
 * 빈 값은 항상 허용한다. 지우기 동작이다.
 * `suggest` 열(담당·Buyer)은 목록이 제안일 뿐이라 자유 입력이다. 막지 않는다.
 * 목록은 `allowed`(드롭다운에 실제로 채운 값)가 우선이다. 없으면 열 상수를 쓴다.
 * `color` 는 자유 입력이지만 `TBD`·`TBA` 같은 자리표시자만 막는다. 빈칸으로 보여야 지적을 할 수 있다.
 */
function isAcceptableCellValue(column: MasterColumn, raw: string, allowed?: readonly string[]): boolean {
  const value = raw.trim()
  if (!value) return true
  if (column.id === "flNo") return isCompletedFlNo(value)
  if (column.id === "color") return !isColorPlaceholder(value)
  if (column.date) return isDateValue(value)
  if (column.number) return Number.isFinite(Number(value))
  // 드롭다운에 채운 목록을 그대로 받는다. 상수만 보면 데이터에만 있는 값(CSD 등)이 소리 없이 버려진다(R280).
  const list = allowed ?? column.options
  if (list && !column.suggest) return list.some((option) => option === value)
  return true
}

/**
 * 붙여넣기와 행 삽입처럼 **기계가 한 번에 여러 칸을 쓰는 길** 전용 검사.
 *
 * `suggest` 열(담당·Buyer)은 타자로는 목록 밖 값을 받는다. 병행 담당의 새 조합을
 * 만들 길이 그것뿐이라 의도한 것이다(R430). 그런데 담당이 목록 밖이면 그 행은
 * 담당 탭 어디에도 안 뜨고 전체 미리보기는 읽기 전용이라(R310) 손댈 길이 없어진다.
 * 2026-12-14 에 메일 본문 한 통이 그렇게 360행으로 들어가 조용히 쌓였다(R500·R501).
 *
 * 그래서 담당 열만, 사람이 한 칸씩 보면서 치지 않는 길에서 목록을 지킨다.
 * **빈 값도 받지 않는다**(R503). 메일의 빈 줄이 담당 칸을 비워 같은 행을 만들었다.
 * 담당을 비우려면 칸을 골라 Delete 를 쓴다. 사람이 보고 누르는 동작이다.
 * **다른 suggest 열로 넓히지 마라.** Buyer 는 새 이름이 수시로 들어온다.
 * **셀 편집(`isAcceptableCellValue` 의 `!column.suggest`)에 걸지도 마라.**
 * 새 병행 담당 조합을 만들 길이 막힌다.
 */
function isBulkAcceptableCellValue(column: MasterColumn, raw: string, allowed?: readonly string[]): boolean {
  if (!isAcceptableCellValue(column, raw, allowed)) return false
  if (column.id !== "owner") return true
  const value = raw.trim()
  if (!value) return false
  const list = allowed ?? column.options
  return !list || list.some((option) => option === value)
}

/** 이 값이 왜 거부되는가. 그리드 토스트와 모달·접수 그리드의 안내가 같은 문구를 쓴다. */
function cellRejectMessage(column: MasterColumn, raw: string): string {
  if (column.id === "flNo") return FL_TYPING_HINT
  if (column.id === "color") return COLOR_TYPING_HINT
  if (column.date) return `${column.label} 열은 ${DATE_TYPING_HINT}`
  return `${column.label} 열에 넣을 수 없는 값입니다: ${raw.trim()}`
}

function updateRecordCell(record: DevRecord, column: MasterColumn, raw: string, allowed?: readonly string[]): DevRecord {
  if (COMPUTED_COLUMN_IDS.has(column.id)) return record
  if (!isAcceptableCellValue(column, raw, allowed)) return record
  const input = column.date ? normalizeDateInput(raw) : raw
  const value: string | number | null = column.number ? (input.trim() === "" ? null : Number(input)) : input
  switch (column.id) {
    case "owner": return { ...record, owner: input }
    case "status": return { ...record, devStatus: input }
    case "styleNo": return { ...record, styleNo: input }
    case "season": return { ...record, season: input }
    case "buyer": return { ...record, buyer: input }
    case "category": return { ...record, category: input }
    case "planner": return { ...record, planner: input }
    case "requestDate": return { ...record, requestDate: input }
    case "dueDate": return { ...record, dueDate: input }
    // 접수 창 납기 칸 둘(R377). 적은 칸이 종류를 정한다.
    // `undefined`를 넣지 말고 키를 지운다. 값 없는 키는 Firestore가 거부한다(R340).
    case "intakeDueGiven": {
      const tech = { ...(record.tech ?? {}) }
      if (input.trim()) tech.dueDateFixed = "지정"
      else delete tech.dueDateFixed
      return { ...record, dueDate: input, tech }
    }
    case "intakeDueOwn": {
      const tech = { ...(record.tech ?? {}) }
      delete tech.dueDateFixed
      return { ...record, dueDate: input, tech }
    }
    case "construction": return { ...record, construction: input }
    case "targetWeight": return { ...record, weight: input === "" ? "" : Number(input) }
    case "color": return { ...record, color: input }
    case "dyeing": return { ...record, dyeing: input }
    case "remark": return { ...record, note: input }
    case "receivedDate": return { ...record, receivedDate: input }
    case "flNo": return { ...record, flNo: input }
    case "gdRemark": return { ...record, gdRemark: input }
  }
  const path = TECH_PATHS[column.id]
  if (!path) return record
  const tech = structuredClone(record.tech ?? {}) as DevTechnical
  const next = value === "" ? undefined : value
  setNested(tech as unknown as Record<string, unknown>, path, next)
  if (column.id === "co") {
    const devType = input === "GD" ? "GD" : input === "국내" ? "국내" : undefined
    return { ...record, tech, devType }
  }
  if (column.id === "developmentNo") {
    return { ...record, tech, gdNo: record.tech?.development?.co === "GD" ? input : record.gdNo, saNo: record.tech?.development?.co === "국내" ? input : record.saNo }
  }
  return { ...record, tech }
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"]

/** YYYY-MM-DD는 UTC 문자열로 다시 해석하지 않고, 로컬 달력 날짜로 유지한다. */
function localDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (match) {
    const [, year, month, day] = match
    const date = new Date(Number(year), Number(month) - 1, Number(day))
    return date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day) ? date : null
  }
  const parsed = toDate(value)
  return parsed ? new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()) : null
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

function monthStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

interface DatePickerPopoverProps {
  value: string
  disabled?: boolean
  invalid?: boolean
  onChange: (raw: string) => void
  onCancel?: () => void
  iconOnly?: boolean
  triggerClassName?: string
}

/** 포털로 렌더링하는 로컬 기준 월간 달력. 그리드 스크롤 컨테이너에 잘리지 않는다. */
function DatePickerPopover({ value, disabled = false, invalid = false, onChange, onCancel, iconOnly = false, triggerClassName = "" }: DatePickerPopoverProps) {
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(() => monthStart(localDate(value) ?? new Date()))
  const committedRef = useRef(false)
  const selected = localDate(value)
  const selectedKey = selected ? dateKey(selected) : ""
  const today = new Date()
  const todayKey = dateKey(today)
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1)
  const cells = Array.from({ length: Math.ceil((firstDay.getDay() + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7) * 7 }, (_, index) => {
    const day = index - firstDay.getDay() + 1
    return day > 0 && day <= new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
      ? new Date(month.getFullYear(), month.getMonth(), day)
      : null
  })

  useEffect(() => {
    if (open) setMonth(monthStart(localDate(value) ?? new Date()))
  }, [open, value])

  const changeOpen = (next: boolean) => {
    if (next) committedRef.current = false
    setOpen(next)
    if (!next && !committedRef.current) onCancel?.()
  }
  const commit = (next: string) => {
    committedRef.current = true
    onChange(next)
    setOpen(false)
  }
  const previousMonth = () => setMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))
  const nextMonth = () => setMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))

  return <Popover.Root open={open} onOpenChange={changeOpen}>
    <Popover.Trigger asChild>
      <button type="button" disabled={disabled} aria-invalid={invalid} aria-label={value ? `날짜 선택: ${value}` : "날짜 선택"} className={`flex min-w-0 items-center gap-1.5 text-left disabled:cursor-not-allowed disabled:opacity-40 ${triggerClassName}`}>
        {iconOnly ? null : <span className="min-w-0 flex-1 truncate">{value || "날짜 선택"}</span>}
        <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-[var(--muted-foreground)]" />
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content side="bottom" align="start" sideOffset={6} collisionPadding={8} className="z-[70] w-64 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-2 shadow-lg outline-none">
        <div className="mb-1 flex items-center justify-between gap-1">
          <button type="button" aria-label="이전 달" onClick={previousMonth} className="inline-flex size-7 items-center justify-center rounded text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)]"><ChevronLeft className="size-4" /></button>
          <p className="text-xs font-semibold tabular-nums text-[var(--foreground)]">{month.getFullYear()}.{String(month.getMonth() + 1).padStart(2, "0")}</p>
          <button type="button" aria-label="다음 달" onClick={nextMonth} className="inline-flex size-7 items-center justify-center rounded text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)]"><ChevronRight className="size-4" /></button>
        </div>
        <div className="grid grid-cols-7 gap-y-0.5 text-center text-xs">
          {WEEKDAYS.map((day, index) => <span key={day} className={`flex size-7 items-center justify-center ${index === 0 ? "text-rose-500 dark:text-rose-400" : index === 6 ? "text-sky-500 dark:text-sky-400" : "text-[var(--muted-foreground)]"}`}>{day}</span>)}
          {cells.map((date, index) => date
            ? <button key={dateKey(date)} type="button" title={holidayName(dateKey(date)) || undefined} aria-label={`${dateKey(date)}${holidayName(dateKey(date)) ? `, ${holidayName(dateKey(date))}` : ""}`} aria-pressed={dateKey(date) === selectedKey} onClick={() => commit(dateKey(date))} className={`inline-flex size-7 items-center justify-center rounded text-xs transition-colors hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${dateKey(date) === selectedKey ? "bg-[var(--primary)] font-semibold text-[var(--primary-foreground)]" : dateKey(date) === todayKey ? "font-semibold text-[var(--primary)]" : dayToneText(date)}`}>{date.getDate()}</button>
            : <span key={`blank-${index}`} aria-hidden="true" className="size-7" />)}
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-[var(--border)] pt-2">
          <button type="button" onClick={() => commit(todayKey)} className="rounded px-2 py-1 text-xs text-[var(--primary)] transition-colors hover:bg-[var(--muted)]">오늘</button>
          <button type="button" onClick={() => commit("")} className="rounded px-2 py-1 text-xs text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)]">지우기</button>
        </div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}

function DateValuePreview({ raw, className = "" }: { raw: string; className?: string }) {
  if (!raw.trim()) return null
  const normalized = normalizeDateInput(raw)
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(normalized) && localDate(normalized) !== null
  return <span className={`text-[10px] leading-tight ${valid ? "text-[var(--muted-foreground)]" : "text-[var(--destructive)]"} ${className}`}>{valid ? normalized : "형식 확인"}</span>
}

/** 모달 날짜 필드도 수기 입력, 포털 캘린더, 저장값 미리보기를 함께 제공한다. */
function DateInput({ value, disabled, invalid, onChange, compact = false }: { value: string; disabled?: boolean; invalid?: boolean; onChange: (raw: string) => void; compact?: boolean }) {
  // 저장된 YYYY-MM-DD를 그대로 초기화해야 과거 연도가 Enter만으로 올해로 바뀌지 않는다.
  const [raw, setRaw] = useState(value)
  const [blocked, setBlocked] = useState(false)
  /**
   * **치는 동안의 중간 입력을 되돌리지 말 것.** 예전에는 `value !== normalizeDateInput(raw)` 로
   * 매 렌더 되맞췄다. 부모가 미완성 값(`2026-1`)을 형식 검사로 거부하면 `value` 는 그대로이고
   * 이 effect 가 방금 친 글자를 즉시 지웠다. 그래서 수정 모달과 접수 그리드에서는 날짜를
   * 손으로 칠 수 없고 달력 아이콘으로만 넣을 수 있었다. 저장값이 실제로 바뀐 경우에만 다시 맞춘다.
   */
  const seen = useRef(value)
  useEffect(() => {
    if (value === seen.current) return
    seen.current = value
    setRaw(value)
  }, [value])
  const change = (next: string) => {
    const clean = sanitizeDateTyping(next)
    // 숫자와 구분자가 아닌 글자를 쳤다는 뜻이다. 안내를 띄우고 그 글자는 버린다.
    setBlocked(clean !== next)
    setRaw(clean)
    onChange(clean)
  }
  /** 미완성으로 두고 칸을 떠나면 저장값으로 되돌린다. 화면 글자와 저장값이 어긋나지 않게 한다. */
  const settle = () => {
    setBlocked(false)
    if (normalizeDateInput(raw) !== value) setRaw(value)
  }
  // 접수 옵션 그리드용 압축형. 행 높이 32px 안에 들어가야 해서 미리보기 줄을 뺀다.
  if (compact) return <div className="relative min-w-0">
    <div className={`flex h-7 min-w-0 items-stretch rounded border border-[var(--border)] bg-[var(--background)] focus-within:ring-2 focus-within:ring-[var(--ring)] ${invalid || blocked ? "ring-1 ring-[var(--destructive)]" : ""}`}>
      <input type="text" value={raw} disabled={disabled} onChange={(event) => change(event.target.value)} onBlur={settle} className="min-w-0 flex-1 bg-transparent px-1.5 text-xs text-[var(--foreground)] outline-none disabled:cursor-not-allowed disabled:opacity-40" />
      <DatePickerPopover value={raw} disabled={disabled} invalid={invalid} onChange={change} iconOnly triggerClassName="h-full w-6 shrink-0 justify-center border-l border-[var(--border)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]" />
    </div>
    {blocked ? <span className="absolute left-0 top-[calc(100%+2px)] z-[65] max-w-[280px] rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-[10px] leading-tight text-[var(--destructive)] shadow-sm">{DATE_TYPING_HINT}</span> : null}
  </div>
  return <div className="grid min-w-0 gap-1">
    <div className={`flex h-9 min-w-0 rounded-md border border-[var(--border)] bg-[var(--background)] transition-colors focus-within:ring-2 focus-within:ring-[var(--ring)] ${invalid || blocked ? "ring-1 ring-[var(--destructive)]" : ""}`}>
      <input type="text" value={raw} disabled={disabled} aria-invalid={invalid || blocked} onChange={(event) => change(event.target.value)} onBlur={settle} className="min-w-0 flex-1 bg-transparent px-3 text-sm text-[var(--foreground)] outline-none disabled:cursor-not-allowed disabled:opacity-40" />
      <DatePickerPopover value={raw} disabled={disabled} invalid={invalid} onChange={change} iconOnly triggerClassName="h-full w-9 shrink-0 justify-center border-l border-[var(--border)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]" />
    </div>
    {blocked ? <span className="text-[10px] leading-tight text-[var(--destructive)]">{DATE_TYPING_HINT}</span> : <DateValuePreview raw={raw} />}
  </div>
}

/**
 * 형식이 정해진 글자 칸(FL#·Color)의 입력기. 수정 모달과 접수 옵션 그리드가 함께 쓴다.
 * **치는 동안에는 부모에 쓰지 않는다.** 예전에는 글자마다 `updateRecordCell` 을 불러
 * 미완성 값이 형식 검사에 거부되면서 방금 친 글자가 그대로 사라졌다. 이유도 안 보였다.
 * 칸을 떠날 때 한 번 저장하고, 거부되면 저장값으로 되돌리고 안내를 띄운다.
 */
function GuardedTextInput({ column, value, disabled, className, floatingHint = false, onCommit }: { column: MasterColumn; value: string; disabled?: boolean; className?: string; floatingHint?: boolean; onCommit: (raw: string) => void }) {
  const [raw, setRaw] = useState(value)
  const [hint, setHint] = useState<string | null>(null)
  // 저장값이 외부에서 바뀐 경우에만 다시 맞춘다. DateInput 과 같은 규칙이다.
  const seen = useRef(value)
  useEffect(() => {
    if (value === seen.current) return
    seen.current = value
    setRaw(value)
    setHint(null)
  }, [value])
  const settle = () => {
    const next = raw.trim()
    if (next === value.trim()) { setHint(null); setRaw(value); return }
    if (!isAcceptableCellValue(column, next)) { setHint(cellRejectMessage(column, next)); setRaw(value); return }
    setHint(null)
    onCommit(next)
  }
  return <div className={`grid min-w-0 gap-1 ${floatingHint ? "relative" : ""}`}>
    <Input type="text" value={raw} disabled={disabled} aria-invalid={Boolean(hint)}
      onChange={(event) => { setHint(null); setRaw(column.id === "flNo" ? sanitizeFlTyping(event.target.value) : event.target.value) }}
      onBlur={settle}
      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); event.currentTarget.blur() } }}
      className={className} />
    {hint ? <span className={floatingHint
      ? "absolute left-0 top-[calc(100%+2px)] z-[65] max-w-[280px] rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-[10px] leading-tight text-[var(--destructive)] shadow-sm"
      : "text-[10px] leading-tight text-[var(--destructive)]"}>{hint}</span> : null}
  </div>
}

function EditorField({ column, draft, onChange, optionsById, requiredIds, readOnly = false }: { column: MasterColumn; draft: DevRecord; onChange: (next: DevRecord) => void; optionsById: Record<string, readonly string[]>; requiredIds?: ReadonlySet<string>; readOnly?: boolean }) {
  const canEditLocked = useAuthStore((state) => state.isOwner)
  const value = String(column.value(draft, null) ?? "")
  const computed = COMPUTED_COLUMN_IDS.has(column.id)
  const disabled = readOnly || computed || isLockedCell(draft, column, canEditLocked)
  const required = requiredIds?.has(column.id) ?? false
  const invalid = required && !value.trim()
  const set = (raw: string) => onChange(updateRecordCell(draft, column, raw, allowedFor(column, optionsById)))
  const baseOptions = optionsById[column.id] ?? column.options
  // 작지 자동 채움 값이 정규 목록에 없어도 드롭다운에 표시되도록 앞에 끼워 넣는다.
  const options = baseOptions && value && !baseOptions.includes(value) ? [value, ...baseOptions] : baseOptions
  const invalidClass = invalid ? "ring-1 ring-[var(--destructive)]" : ""
  const label = <Label className="truncate text-xs text-[var(--muted-foreground)]">{column.label}{required ? <span className="text-[var(--destructive)]"> *</span> : null}{computed ? " ·수식" : ""}</Label>
  if (column.date) return <div className="grid min-w-0 gap-1">{label}<DateInput value={value} disabled={disabled} invalid={invalid} onChange={set} /></div>
  if (options && options.length && !column.suggest) return <div className="grid min-w-0 gap-1">{label}<Select value={value || ALL} onValueChange={(next) => set(next === ALL ? "" : next)} disabled={disabled}><SelectTrigger aria-invalid={invalid} className={`text-sm ${invalidClass}`}><SelectValue placeholder="선택" /></SelectTrigger><SelectContent><SelectItem value={ALL}>미입력</SelectItem>{options.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent></Select></div>
  if (column.suggest) return <div className="grid min-w-0 gap-1">{label}<Input list={`dl-${column.id}`} value={value} disabled={disabled} aria-invalid={invalid} onChange={(event) => set(event.target.value)} className={`text-sm ${invalidClass}`} /><datalist id={`dl-${column.id}`}>{(options ?? []).map((option) => <option key={option} value={option} />)}</datalist></div>
  if (column.id === "flNo" || column.id === "color") return <div className="grid min-w-0 gap-1">{label}<GuardedTextInput column={column} value={value} disabled={disabled} onCommit={set} className={`text-sm ${disabled ? "bg-[var(--muted)]" : ""} ${column.mono ? "font-mono" : ""} ${invalidClass}`} /></div>
  if (isMultilineColumn(column)) return <div className="grid min-w-0 gap-1">{label}<AutoGrowTextarea value={value} disabled={disabled} onChange={set} className={`flex min-h-9 w-full rounded-[var(--radius)] border border-[var(--input)] bg-transparent px-3 py-1.5 text-sm leading-6 text-[var(--foreground)] shadow-sm outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none ${disabled ? "bg-[var(--muted)]" : ""} ${invalidClass}`} /></div>
  return <div className="grid min-w-0 gap-1">{label}<Input type={column.number ? "number" : "text"} value={value} disabled={disabled} aria-invalid={invalid} onChange={(event) => set(event.target.value)} className={`text-sm ${disabled ? "bg-[var(--muted)]" : ""} ${invalidClass}`} /></div>
}

/** 에디터 병합 단위 카드(공정·단계). 같은 sub 필드를 한 박스로 묶어 엑셀 병합셀처럼 보이게 한다. */
function SubCard({ label, color, columns, draft, onChange, optionsById, requiredIds, readOnly }: { label: string; color?: string; columns: MasterColumn[]; draft: DevRecord; onChange: (next: DevRecord) => void; optionsById: Record<string, readonly string[]>; requiredIds?: ReadonlySet<string>; readOnly?: boolean }) {
  return <div className="rounded-md border border-[var(--border)] p-2.5" style={color ? { background: `color-mix(in srgb, ${color} 6%, var(--card))`, borderColor: `color-mix(in srgb, ${color} 30%, var(--border))` } : undefined}><p className="mb-2 truncate text-[11px] font-semibold uppercase tracking-wide" style={color ? { color } : undefined}>{label}</p><div className="grid grid-cols-2 gap-2">{columns.map((column) => <EditorField key={column.id} column={column} draft={draft} onChange={onChange} optionsById={optionsById} requiredIds={requiredIds} readOnly={readOnly} />)}</div></div>
}

/** 그리드에서 Status 를 색 블럭 칩으로 바로 바꾼다(변경 즉시 저장). */
function StatusChip({ record, disabled }: { record: DevRecord; disabled?: boolean }) {
  const current = record.devStatus || record.stage || ""
  const style = ddStatusStyle(current)
  const known = DD_STATUS_OPTIONS.includes(current as (typeof DD_STATUS_OPTIONS)[number])
  // 정규 목록에 없는 옛 상태값도 칩에 그대로 보여 준다. 안 그러면 값이 있는데 빈칩으로 보인다(R280).
  const selected = current ? current : undefined
  const change = (next: string) => { if (!disabled) void saveDevelopmentRecord({ ...record, devStatus: next }, recordIdentity(record)) }
  return <Select value={selected} onValueChange={change} disabled={disabled}>
    <SelectTrigger className={`h-6 w-full gap-1 rounded-md border-0 px-2 text-[11px] font-normal shadow-none focus:ring-1 focus:ring-[var(--ring)] ${style.block}`}>
      <span className={`size-1.5 shrink-0 rounded-full ${style.dot}`} />
      <SelectValue placeholder={style.label} />
    </SelectTrigger>
    <SelectContent>{(known || !current ? DD_STATUS_OPTIONS : [current, ...DD_STATUS_OPTIONS]).map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent>
  </Select>
}

const LEDGER_COL_IDS = new Set(["ledgerStatus", "storageNo", "sourceSheet", "ledgerUpdated"])
/** 고정값(수식·샘플대장 연결)은 그리드에서 직접 수정하지 않는다. */
const isFixedColumn = (column: MasterColumn): boolean => COMPUTED_COLUMN_IDS.has(column.id) || LEDGER_COL_IDS.has(column.id)
/** GD 생산분에만 있는 열. 국내 건에서는 값도 편집도 막는다. */
const GD_ONLY_COLUMN_IDS = new Set(["fds", "yds"])
/**
 * 이 셀을 고칠 수 없는가. 열 자체가 수식·대장 연결이거나, GD 전용 열인데 국내 건인 경우다.
 * 붙여넣기·채우기·지우기까지 같은 판정을 쓴다. 한 곳만 막으면 다른 경로로 값이 들어간다.
 */
const isLockedCell = (record: DevRecord, column: MasterColumn, _canEditLocked = false): boolean =>
  isFixedColumn(column)
  || (GD_ONLY_COLUMN_IDS.has(column.id) && !isGdRecord(record))

/**
 * 이 열이 칸 안 줄바꿈(Alt+Enter)을 받는가. 엑셀은 모든 칸이 받지만 여기서는 자유 글자 열만 연다.
 * 날짜·숫자·선택형은 `isAcceptableCellValue` 가 줄바꿈 든 값을 거부해 값이 조용히 안 들어간다.
 * `suggest` 열(담당·Buyer)은 제안 목록이 `<input list>` 에만 붙어 textarea 로 못 바꾼다.
 * `styleNo` 와 `flNo` 는 REQUEST·샘플대장과 맞추는 키라 줄바꿈이 섞이면 매칭이 조용히 깨진다.
 */
const MULTILINE_BLOCKED_IDS = new Set(["flNo", "styleNo"])
/**
 * 줄바꿈이 들어 있어도 행을 벌리지 않는 열이다.
 * GD Remark 는 GD 에서 통째로 들어오는 값이라 8,446건 중 7,991건이 여러 줄이다.
 * 사람이 Alt+Enter 로 적는 메모와 달라서 벌리면 표의 거의 모든 행이 서너 줄이 된다.
 * 전문은 칸에 마우스를 올리면 title 로 뜨고 더블클릭하면 편집기에 그대로 보인다.
 * **이 목록에 사람이 적는 열을 넣지 말 것.** 그쪽은 R437 이 일부러 벌려 둔 것이다.
 */
const NO_WRAP_COLUMN_IDS = new Set(["gdRemark"])
function isMultilineColumn(column: MasterColumn): boolean {
  if (MULTILINE_BLOCKED_IDS.has(column.id)) return false
  if (column.date || column.number || column.suggest) return false
  if (column.options && column.options.length) return false
  if (COMPUTED_COLUMN_IDS.has(column.id)) return false
  return true
}

/**
 * 인라인 편집기 네 종류(날짜·수기·선택·제안)가 공유하는 키 처리.
 *
 * **전파를 멈추는 것이 핵심이다.** 표 단축키는 window 의 keydown 리스너(`onKey`)가 받고,
 * 그 리스너는 "포커스가 입력칸 안이면 무시"로 편집 중을 피해 간다. 그런데 Enter·Tab 을 받으면
 * 여기서 `onCommit` 이 편집기를 먼저 닫아 버린다. 이벤트가 window 에 닿을 때는 입력칸이 이미
 * 사라진 뒤라 그 방어가 통하지 않고, 편집기가 한 칸 표가 또 한 칸을 옮겨 **선택이 두 칸씩 건너뛴다**.
 * `preventDefault` 는 기본 동작만 막을 뿐 전파는 막지 않으므로 `stopPropagation` 이 따로 필요하다.
 * Escape 도 같다. 막지 않으면 편집만 취소되는 게 아니라 표의 선택 범위까지 풀린다.
 *
 * 네 곳에 같은 코드를 두면 한 곳만 고치고 지나가기 쉬워 함수로 묶는다.
 */
function editorKeyHandler<T extends HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
  onCommit: (raw: string, move?: CellMove, fillRange?: boolean) => void,
  onCancel: () => void,
  multiline = false,
) {
  return (event: ReactKeyboardEvent<T>) => {
    if (event.key === "Escape" || event.key === "Enter" || event.key === "Tab") event.stopPropagation()
    // Alt+Enter 는 칸 안 줄바꿈이다. 확정하지 않는다.
    // 브라우저 기본 동작에 맡기지 않고 직접 넣는다. 크롬은 textarea 에서 Alt+Enter 를
    // 수식키 조합으로 보고 아무 글자도 넣지 않는 경우가 있다.
    if (multiline && event.key === "Enter" && event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      const el = event.currentTarget as HTMLTextAreaElement
      const start = el.selectionStart ?? el.value.length
      const end = el.selectionEnd ?? start
      el.value = `${el.value.slice(0, start)}\n${el.value.slice(end)}`
      el.selectionStart = el.selectionEnd = start + 1
      // 높이 자동 조절(`onInput`)을 깨운다. defaultValue 로 도는 비제어 입력이라 안전하다.
      el.dispatchEvent(new Event("input", { bubbles: true }))
      return
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); onCommit(event.currentTarget.value, undefined, true) }
    else if (event.key === "Escape") { event.preventDefault(); onCancel() }
    else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault()
      onCommit(event.currentTarget.value, event.key === "Enter" ? event.shiftKey ? "up" : "down" : event.shiftKey ? "left" : "right")
    }
  }
}

function InlineDateEditor({ initialValue, onCommit, onCancel }: { initialValue: string; onCommit: (raw: string, move?: CellMove, fillRange?: boolean) => void; onCancel: () => void }) {
  // 저장된 전체 날짜를 초기값으로 보존하므로, 손대지 않고 Enter를 눌러도 연도가 바뀌지 않는다.
  const [raw, setRaw] = useState(initialValue)
  const [blocked, setBlocked] = useState(false)
  const editorRef = useRef<HTMLDivElement>(null)
  const chooseDate = (next: string) => {
    setRaw(next)
    onCommit(next)
  }
  return <div ref={editorRef} className="relative flex h-8 min-w-0 bg-[var(--card)] ring-2 ring-inset ring-[var(--ring)]">
    <input autoFocus type="text" value={raw} onChange={(event) => { const clean = sanitizeDateTyping(event.target.value); setBlocked(clean !== event.target.value); setRaw(clean) }} onBlur={(event) => {
      const next = event.relatedTarget
      if (next instanceof Node && editorRef.current?.contains(next)) return
      onCommit(event.currentTarget.value)
    }} className="h-8 min-w-0 flex-1 rounded-none border-0 bg-transparent px-1.5 text-xs text-[var(--foreground)] outline-none" onKeyDown={editorKeyHandler(onCommit, onCancel)} />
    <DatePickerPopover value={raw} onChange={chooseDate} onCancel={() => onCommit(raw)} iconOnly triggerClassName="h-8 w-8 shrink-0 justify-center border-l border-[var(--border)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]" />
    {blocked
      ? <span className="absolute left-1 top-[calc(100%+2px)] z-[65] max-w-[280px] rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-[10px] leading-tight text-[var(--destructive)] shadow-sm">{DATE_TYPING_HINT}</span>
      : <DateValuePreview raw={raw} className="absolute left-1 top-[calc(100%+2px)] z-[65] whitespace-nowrap rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 shadow-sm" />}
  </div>
}
/**
 * FL# 인라인 편집기. 타자는 F, L, 숫자만 받고 10자에서 멈춘다.
 * 치는 동안에는 지역 상태만 들고 있고, 저장은 `commitCell` 이 형식을 보고 결정한다.
 * 글자마다 부모에 쓰면 `FL2610` 같은 미완성 값이 거부돼 한 글자도 안 찍힌다.
 */
function InlineFlNoEditor({ initialValue, onCommit, onCancel }: { initialValue: string; onCommit: (raw: string, move?: CellMove, fillRange?: boolean) => void; onCancel: () => void }) {
  const [raw, setRaw] = useState(() => sanitizeFlTyping(initialValue))
  const incomplete = Boolean(raw.trim()) && !isCompletedFlNo(raw)
  return <div className="relative flex h-8 min-w-0 bg-[var(--card)] ring-2 ring-inset ring-[var(--ring)]">
    <input autoFocus type="text" value={raw} onChange={(event) => setRaw(sanitizeFlTyping(event.target.value))} onBlur={(event) => onCommit(event.currentTarget.value)} onKeyDown={editorKeyHandler(onCommit, onCancel)} className="h-8 min-w-0 flex-1 rounded-none border-0 bg-transparent px-1.5 font-mono text-xs text-[var(--foreground)] outline-none" />
    {incomplete ? <span className="absolute left-1 top-[calc(100%+2px)] z-[65] max-w-[280px] rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-[10px] leading-tight text-[var(--destructive)] shadow-sm">{FL_TYPING_HINT}</span> : null}
  </div>
}

/** 편집기가 아래로 자랄 수 있는 최대 높이(px). 넘으면 편집기 안에서 스크롤한다. */
const MULTILINE_EDITOR_MAX_H = 240

/**
 * 자유 글자 칸의 인라인 편집기. 엑셀처럼 Alt+Enter 로 줄을 늘린다.
 *
 * **편집기는 `absolute` 로 아래 행을 덮으며 자란다.** 표 행 높이는 편집하는 동안 바뀌지 않는다.
 * 행이 늘어나는 것은 확정한 뒤 셀이 여러 줄로 그려질 때다. 편집 중에 행을 늘리면 아래 행들이
 * 글자마다 밀려 내려가 커서가 따라다니는 것처럼 보인다.
 */
function InlineTextEditor({ initialValue, onCommit, onCancel }: { initialValue: string; onCommit: (raw: string, move?: CellMove, fillRange?: boolean) => void; onCancel: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const grow = (el: HTMLTextAreaElement | null) => {
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 32), MULTILINE_EDITOR_MAX_H)}px`
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.setSelectionRange(el.value.length, el.value.length)
    grow(el)
  }, [])
  return <textarea
    ref={ref}
    autoFocus
    rows={1}
    defaultValue={initialValue}
    onInput={(event) => grow(event.currentTarget)}
    onBlur={(event) => onCommit(event.target.value)}
    onKeyDown={editorKeyHandler(onCommit, onCancel, true)}
    className="absolute left-0 top-0 z-50 w-full resize-none overflow-y-auto rounded-none border-0 bg-[var(--card)] px-1.5 py-[7px] text-xs leading-snug text-[var(--foreground)] outline-none ring-2 ring-inset ring-[var(--ring)]"
  />
}

/** 그리드 셀 인라인 편집기. 선택형=드롭다운, 날짜=데이트피커, 그 외=수기(제안 목록 포함). */
function InlineEditor({ record, column, options, initial, onCommit, onCancel }: { record: DevRecord; column: MasterColumn; options?: readonly string[]; initial?: string; onCommit: (raw: string, move?: CellMove, fillRange?: boolean) => void; onCancel: () => void }) {
  const value = String(column.value(record, null) ?? "")
  const initialValue = initial ?? value
  const cls = "h-8 w-full rounded-none border-0 bg-[var(--card)] px-1.5 text-xs text-[var(--foreground)] outline-none ring-2 ring-inset ring-[var(--ring)]"
  const opts = options && options.length ? options : undefined
  if (column.date) return <InlineDateEditor initialValue={initialValue} onCommit={onCommit} onCancel={onCancel} />
  if (column.id === "flNo") return <InlineFlNoEditor initialValue={initialValue} onCommit={onCommit} onCancel={onCancel} />
  if (isMultilineColumn(column)) return <InlineTextEditor initialValue={initialValue} onCommit={onCommit} onCancel={onCancel} />
  if (initial !== undefined) {
    return <input autoFocus type={column.number ? "number" : "text"} defaultValue={initialValue} className={cls} onBlur={(event) => onCommit(event.target.value)} onKeyDown={editorKeyHandler(onCommit, onCancel)} />
  }
  if (opts && !column.suggest) {
    return <select autoFocus defaultValue={initialValue} className={cls} onChange={(event) => onCommit(event.target.value)} onBlur={onCancel} onKeyDown={editorKeyHandler(onCommit, onCancel)}>
      <option value="">—</option>
      {initialValue && !opts.includes(initialValue) ? <option value={initialValue}>{initialValue}</option> : null}
      {opts.map((option) => <option key={option} value={option}>{option}</option>)}
    </select>
  }
  const listId = `inline-${column.id}`
  return <><input autoFocus type={column.number ? "number" : "text"} defaultValue={initialValue} list={column.suggest ? listId : undefined} className={cls} onBlur={(event) => onCommit(event.target.value)} onKeyDown={editorKeyHandler(onCommit, onCancel)} />{column.suggest && opts ? <datalist id={listId}>{opts.map((option) => <option key={option} value={option} />)}</datalist> : null}</>
}

/** 데이터 셀. 더블클릭 시 인라인 편집(고정값은 음영·수정 불가). */
/**
 * 그리드 액션 묶음. 참조가 매 렌더 바뀌지 않아야 GridCell 의 memo 가 살아 있다.
 * 부모에서 ref 위임으로 한 번만 만들고 최신 상태는 ref 로 읽는다.
 */
interface GridActions {
  select: (rowId: string, colId: string) => void
  edit: (rowId: string, colId: string) => void
  commit: (record: DevRecord, column: MasterColumn, raw: string, move?: CellMove, fillRange?: boolean) => void
  cancel: () => void
  contextMenu: (event: ReactMouseEvent<HTMLTableCellElement>, rowId: string, colId: string) => void
  openCostSheet: (rowId: string) => void
  fillStart: (event: ReactMouseEvent<HTMLSpanElement>) => void
  fillDoubleClick: (event: ReactMouseEvent<HTMLSpanElement>) => void
}

interface GridCellProps {
  record: DevRecord
  column: MasterColumn
  rowId: string
  width: number
  ledger: FabricLedgerItem | null
  active: boolean
  selIn: boolean
  selActive: boolean
  selTop: boolean
  selBottom: boolean
  selLeft: boolean
  selRight: boolean
  selHandle: boolean
  selMoveEdge: boolean
  fillPreview: boolean
  dimmed: boolean
  frozenLeft?: number
  frozenTop?: number
  edgeStyle?: CSSProperties
  moveStyle?: CSSProperties
  options?: readonly string[]
  editSeed?: string
  editEnabled: boolean
  canEditLocked: boolean
  actions: GridActions
}

/**
 * 선택이 한 칸 움직일 때 표 전체가 다시 그려지지 않도록 memo 로 감싼다.
 * 그래서 props 는 전부 원시값이거나 참조가 고정된 값이어야 한다(CellSel 객체를 그대로 넘기면 memo 가 깨진다).
 */
const GridCell = memo(function GridCell({ record, column, rowId, width, ledger, active, selIn, selActive, selTop, selBottom, selLeft, selRight, selHandle, selMoveEdge, fillPreview, dimmed, frozenLeft, frozenTop, edgeStyle, moveStyle, options, editSeed, editEnabled, canEditLocked, actions }: GridCellProps) {
  const costClickTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (costClickTimer.current) clearTimeout(costClickTimer.current) }, [])
  const sel: CellSel = { inRange: selIn, isActive: selActive, top: selTop, bottom: selBottom, left: selLeft, right: selRight, handle: selHandle, moveEdge: selMoveEdge }
  const onSelect = () => actions.select(rowId, column.id)
  const onEdit = () => actions.edit(rowId, column.id)
  const onCommit = (raw: string, move?: CellMove, fillRange?: boolean) => actions.commit(record, column, raw, move, fillRange)
  const onCancel = () => actions.cancel()
  const onContextMenu = (event: ReactMouseEvent<HTMLTableCellElement>) => actions.contextMenu(event, rowId, column.id)
  const onFillStart = actions.fillStart
  const onFillDoubleClick = actions.fillDoubleClick
  const costClickable = column.id === "flNo" && isCompletedFlNo(record.flNo) && isDomesticCostRecord(record)
  const fixed = isLockedCell(record, column, canEditLocked)
  const align = `${alignOf(column) === "center" ? "text-center" : "text-left"} ${column.number ? "tabular-nums" : ""}`
  const highlight = sel.inRange && !sel.isActive ? "bg-[color-mix(in_srgb,var(--grid-selection)_8%,transparent)]" : ""
  const frozen = frozenLeft !== undefined || frozenTop !== undefined
  const zClass = frozenLeft !== undefined && frozenTop !== undefined ? "z-[22]" : frozenTop !== undefined ? "z-[21]" : frozenLeft !== undefined ? "z-20" : ""
  // 종료된 행의 회색은 클래스로는 다른 배경 클래스에 밀리므로 인라인으로 덮는다. 글자색은 건드리지 않는다.
  const dimStyle = dimmed && !sel.inRange ? { backgroundColor: DIMMED_ROW_BG } : null
  // 셀마다 도는 코드다. 대상 열일 때만 column.value 를 부른다(전체 셀이 5천 개 규모).
  const companyValue = COMPANY_COLOR_COLUMN_IDS.has(column.id) ? String(column.value(record, ledger) ?? "").trim() : ""
  const companyColorStyle = companyValue && !sel.inRange
    ? { backgroundColor: `color-mix(in srgb, ${/gd/i.test(companyValue) ? "#a78bfa" : "#6ee7b7"} 18%, var(--card))` }
    : null
  // 공정 완료일이 오늘보다 이전이면 지나간 공정이다. 남은 공정만 눈에 들어오게 회색으로 덮는다.
  // 순서를 어긴 칸은 회색을 건너뛰고 빨강으로 칠한다(R518). 지나간 공정이라도 고쳐야 할 값이다.
  const scheduleProcess = SCHEDULE_PROCESS_BY_COLUMN[column.id]
  const orderConflict = scheduleProcess ? processOrderConflicts(record).get(scheduleProcess) : undefined
  const scheduleDate = scheduleProcess && !orderConflict ? toDate(column.value(record, ledger)) : null
  const pastScheduleStyle = sel.inRange ? null
    : orderConflict ? { backgroundColor: ORDER_BREAK_BG }
    : scheduleDate && dayStamp(scheduleDate) < dayStamp(new Date()) ? { backgroundColor: PAST_SCHEDULE_BG }
    : null
  // GD 공정은 지나온 구간을 하나의 연속된 띠로 칠한다(R519, 2026-12-17 박향근 지시).
  const gdStage = GD_STAGE_BY_COLUMN[column.id]
  const gdSpan = gdStage === undefined || sel.inRange ? null : gdSpanOf(record)
  const gdSpanBg = gdSpan && gdStage !== undefined && gdStage >= gdSpan.first && gdStage <= gdSpan.last
    ? gdSpanStyle(gdStage, gdSpan)
    : null
  const selectionStyle = { width, minWidth: width, ...(frozenLeft !== undefined ? { left: frozenLeft } : null), ...(frozenTop !== undefined ? { top: frozenTop } : null), ...edgeStyle, boxShadow: selectionShadow(sel), cursor: sel.moveEdge ? "move" : undefined, ...moveStyle, ...companyColorStyle, ...pastScheduleStyle, ...gdSpanBg, ...dimStyle }
  if (editEnabled && active && !fixed) {
    return <td data-col-id={column.id} onClick={(event) => { if (!event.shiftKey) onSelect() }} className={`relative ${frozen ? `sticky ${zClass} bg-[var(--card)] group-hover:bg-[var(--accent)]` : ""} h-8 border-b border-r border-[var(--border)] p-0 ${align} ${highlight} ${fillPreview ? "outline outline-1 outline-dashed outline-[var(--grid-selection)]" : ""}`} style={selectionStyle}><InlineEditor record={record} column={column} options={options} initial={editSeed} onCommit={onCommit} onCancel={onCancel} /><FillHandle visible={editEnabled && sel.handle} onMouseDown={onFillStart} onDoubleClick={onFillDoubleClick} /></td>
  }
  const content = column.id === "storageNo" && ledger?.storageNo
    ? <div className="relative min-w-0 pr-4"><span className="block truncate">{ledger.storageNo}</span><Link to={`/fabric/${encodeURIComponent(ledger.key)}`} title="원단 상세 보기" aria-label={`${ledger.storageNo} 원단 상세 보기`} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()} className="pointer-events-none absolute right-0 top-1/2 z-10 -translate-y-1/2 rounded p-0.5 text-[var(--muted-foreground)] opacity-0 transition-opacity hover:bg-[var(--muted)] hover:text-[var(--foreground)] group-hover:pointer-events-auto group-hover:opacity-100"><ExternalLink className="size-3.5" /></Link></div>
    : column.render ? column.render(record, ledger) : column.date ? dateText(column.value(record, ledger)) : cellDisplayText(column, column.value(record, ledger))
  const displayedContent = costClickable ? <span title={record.tech?.costRef ? `원가계산서 열기 · v${record.tech.costRef.version}` : "원가계산서 열기"} className="cursor-pointer underline decoration-dashed underline-offset-2">{content}</span> : content
  const handleClick = (event: ReactMouseEvent<HTMLTableCellElement>) => {
    if (!event.shiftKey) onSelect()
    if (!costClickable || event.shiftKey) return
    if (costClickTimer.current) clearTimeout(costClickTimer.current)
    costClickTimer.current = setTimeout(() => { costClickTimer.current = null; actions.openCostSheet(rowId) }, 220)
  }
  const handleDoubleClick = () => {
    if (costClickTimer.current) { clearTimeout(costClickTimer.current); costClickTimer.current = null }
    // editEnabled 를 여기서 보지 않는다(R319). 보면 막힌 칸이 두 번 눌러도 조용해서
    // 왜 안 되는지 알 길이 없다. beginCellEdit 가 권한을 보고 안내를 띄운다.
    if (!fixed) onEdit()
  }
  // 줄바꿈이 든 칸만 줄 수만큼 세로로 벌린다. 표의 `h-8` 은 table-cell 에서 최소 높이라
  // 내용이 길면 행이 저절로 늘어난다. 한 줄짜리 칸은 지금처럼 잘라서 보여 준다(`truncate`).
  const wrapped = typeof content === "string" && content.includes("\n") && !NO_WRAP_COLUMN_IDS.has(column.id)
  return <td data-col-id={column.id} title={typeof displayedContent === "string" ? displayedContent : undefined} onClick={handleClick} onContextMenu={onContextMenu} onDoubleClick={handleDoubleClick} className={`relative ${frozen ? `sticky ${zClass} bg-[var(--card)] group-hover:bg-[var(--accent)]` : ""} h-8 max-w-0 ${wrapped ? "whitespace-pre-wrap break-words [overflow-wrap:anywhere] py-1 align-top leading-snug" : "truncate"} border-b border-r border-[var(--border)] px-2 text-xs font-normal ${column.mono ? "font-mono" : ""} ${align} ${highlight} ${fillPreview ? "outline outline-1 outline-dashed outline-[var(--grid-selection)]" : ""} ${fixed ? `${sel.inRange ? "" : "bg-[color-mix(in_srgb,var(--muted)_30%,transparent)]"} text-[var(--muted-foreground)]` : editEnabled ? "cursor-cell hover:bg-[color-mix(in_srgb,var(--primary)_7%,transparent)]" : ""}`} style={selectionStyle}>{displayedContent}<FillHandle visible={editEnabled && sel.handle} onMouseDown={onFillStart} onDoubleClick={onFillDoubleClick} /></td>
})

function EditorGroup({ label, color, columns, draft, onChange, optionsById, layout, requiredIds, readOnly }: { label: string; color?: string; columns: MasterColumn[]; draft: DevRecord; onChange: (next: DevRecord) => void; optionsById: Record<string, readonly string[]>; layout?: "schedule" | "data"; requiredIds?: ReadonlySet<string>; readOnly?: boolean }) {
  const accent = color ?? "var(--muted-foreground)"
  const blocks = groupSubBlocks(columns)
  const field = (column: MasterColumn) => <EditorField key={column.id} column={column} draft={draft} onChange={onChange} optionsById={optionsById} requiredIds={requiredIds} readOnly={readOnly} />

  let body: ReactNode
  if (layout === "schedule") {
    // 공정별: 소제목을 카드 밖 왼쪽에 두고, 업체·완료일만 담은 작은 박스.
    body = <div className="grid gap-x-4 gap-y-2.5 p-3 sm:grid-cols-2 xl:grid-cols-4">
      {blocks.map((block, index) => <div key={index} className="flex items-center gap-2">
        <span className="w-9 shrink-0 text-[13px] font-bold leading-tight" style={{ color: accent }}>{block.sub}</span>
        <div className="grid flex-1 grid-cols-2 gap-2 rounded-md border p-2" style={{ borderColor: `color-mix(in srgb, ${accent} 30%, var(--border))`, background: `color-mix(in srgb, ${accent} 5%, var(--card))` }}>{block.columns.map(field)}</div>
      </div>)}
    </div>
  } else if (layout === "data") {
    // DATA: 엑셀처럼 한 줄에 모두. 소제목은 카드 밖 상단(가독성 위해 진하게).
    const labelColor = `color-mix(in srgb, ${accent} 55%, var(--foreground))`
    body = <div className="flex items-start gap-3 overflow-x-auto p-3">
      {blocks.map((block, index) => <div key={index} className="shrink-0">
        <p className="mb-1.5 flex items-center gap-1 whitespace-nowrap text-[13px] font-bold" style={{ color: labelColor }}><span className="inline-block h-3.5 w-1 rounded-full" style={{ background: accent }} />{block.sub}</p>
        <div className="flex gap-1">{block.columns.map((column) => <div key={column.id} className="w-16 shrink-0">{field(column)}</div>)}</div>
      </div>)}
    </div>
  } else {
    body = <div className="gap-2 p-3 [column-fill:balance] sm:columns-2 lg:columns-3 xl:columns-4">
      {blocks.map((block, index) => block.sub
        ? <div key={`${block.sub}-${index}`} className="mb-2 break-inside-avoid"><SubCard label={block.sub} color={color} columns={block.columns} draft={draft} onChange={onChange} optionsById={optionsById} requiredIds={requiredIds} readOnly={readOnly} /></div>
        : block.columns.map((column) => <div key={column.id} className="mb-2 break-inside-avoid">{field(column)}</div>))}
    </div>
  }

  return <section className="overflow-hidden rounded-[var(--radius)] border" style={{ borderColor: `color-mix(in srgb, ${accent} 35%, var(--border))` }}>
    <h3 className="border-b px-3 py-2 text-sm font-semibold" style={{ color: accent, borderLeft: `4px solid ${accent}`, borderBottomColor: `color-mix(in srgb, ${accent} 25%, var(--border))`, background: `color-mix(in srgb, ${accent} 10%, var(--card))` }}>{label}</h3>
    {body}
  </section>
}

export function DevelopmentMasterSheet({ categoryScope = null }: { categoryScope?: string | null }) {
  const navigate = useNavigate()
  const records = useAppStore((state) => state.records)
  const requests = useAppStore((state) => state.requests)
  const requestIndex = useMemo(() => requestLinkIndex(requests), [requests])
  const canBackup = useAuthStore((state) => state.isOwner || state.screenPermissions.excelBackup)
  // 담당 탭 편집 권한 판정에 쓴다(R319). 관리자(앱 소유자)는 모든 담당 탭을 고친다.
  const isAdmin = useAuthStore((state) => state.isOwner)
  const myName = useAuthStore((state) => state.user?.displayName ?? "")
  const [fdsYdsOpen, setFdsYdsOpen] = useState(false)
  // 주간 보고 팝업. 전체와 담당별 탭을 두고, 탭마다 손질한 문장을 따로 들고 있는다.
  // 한 탭에서 고친 것이 다른 탭으로 넘어가면 안 되니 문장은 탭별로 보관한다.
  const [reportOpen, setReportOpen] = useState(false)
  const [reportTab, setReportTab] = useState(ALL)
  const [reportOwnerNames, setReportOwnerNames] = useState<string[]>([])
  const [reportLevel, setReportLevel] = useState<ReportDetailLevel>("summary")
  // 키는 `탭|수준` 이다. 요약과 상세를 따로 보관해야 수준을 바꿔도 손질한 문장이 안 날아간다.
  const [reportTexts, setReportTexts] = useState<Record<string, string>>({})
  const [reportNotice, setReportNotice] = useState<string | null>(null)
  const [fdsYdsNotice, setFdsYdsNotice] = useState<string | null>(null)
  const [fdsYdsExporting, setFdsYdsExporting] = useState(false)
  const fdsYdsRows = useMemo(() => fdsYdsOpen ? collectFdsYdsRows(records) : [], [fdsYdsOpen, records])
  // BODY 입력칸은 본인 담당 행(관리자는 전부)에만 띄운다. 나머지는 값만 보인다.
  const fdsYdsEditable = useMemo(() => new Set(records
    .filter((record) => isAdmin || matchesOwnerName(record.owner ?? "", myName))
    .map(recordIdentity)), [isAdmin, myName, records])
  const fdsYdsMissing = useMemo(() => fdsYdsRows.filter((row) => row.missing).length, [fdsYdsRows])
  const fdsYdsFlRegistered = useMemo(() => fdsYdsRows.filter((row) => row.flRegistered).length, [fdsYdsRows])
  useEffect(() => {
    if (!fdsYdsNotice) return
    const timer = window.setTimeout(() => setFdsYdsNotice(null), 3000)
    return () => window.clearTimeout(timer)
  }, [fdsYdsNotice])
  /** 행 단위 수정 권한(R319). 담당 본인과 관리자만. 탭이 아니라 그 행의 담당으로 본다. */
  const canEditRow = (record: DevRecord) => isAdmin || matchesOwnerName(record.owner ?? "", myName)
  const saveFdsYdsBody = (key: string, bodyNo: string) => {
    const record = useAppStore.getState().records.find((item) => recordIdentity(item) === key)
    if (!record) return
    // FDS/YDS 팝업은 어느 탭에서나 열리고 모든 담당 행이 나온다. BODY도 그 행 담당과 관리자만 고친다(2026-10-13).
    if (!canEditRow(record)) { setFdsYdsNotice(`${ownerDisplayName(record.owner ?? "")} 담당 행은 본인과 관리자만 수정할 수 있습니다.`); return }
    void saveDevelopmentRecord({ ...record, tech: { ...record.tech, bodyNo } }, key)
      .catch(() => setFdsYdsNotice("BODY 저장에 실패했습니다. 다시 시도해 주세요."))
  }
  /**
   * 보고용 숫자를 만들어 팝업을 띄운다.
   *
   * 진행은 HOME과 같은 기준(DD Status "진행중")이고, 완료만 화면과 다르다.
   * 화면의 완료는 FL#, 보고의 완료는 실물 도착일(Received date)이다.
   * FDS가 늦어 FL이 다음 주로 넘어가는 건이 흔해서 팀은 실물 기준으로 보고한다.
   * 자세한 이유는 `src/data/weekly-report.ts` 머리말에 적어 두었다.
   */
  const openWeeklyReport = () => {
    const total = buildWeeklyReport(records)
    const names = reportOwnersOf(total)
    const texts: Record<string, string> = {
      [`${ALL}|summary`]: weeklyReportText(total, "summary"),
      [`${ALL}|detail`]: weeklyReportText(total, "detail"),
    }
    names.forEach((name) => {
      const report = buildWeeklyReport(records, new Date(), 7, name)
      texts[`${name}|summary`] = weeklyReportText(report, "summary")
      texts[`${name}|detail`] = weeklyReportText(report, "detail")
    })
    setReportOwnerNames(names)
    setReportTexts(texts)
    setReportTab((current) => names.includes(current) ? current : ALL)
    setReportNotice(null)
    setReportOpen(true)
  }

  const reportKey = `${reportTab}|${reportLevel}`

  const copyWeeklyReport = () => {
    void navigator.clipboard.writeText(reportTexts[reportKey] ?? "")
      .then(() => setReportNotice(`${reportTab === ALL ? "전체" : reportTab} 문장을 복사했습니다.`))
      .catch(() => setReportNotice("복사에 실패했습니다. 브라우저의 클립보드 권한을 확인해 주세요."))
  }

  const copyFdsYds = () => {
    // 중간 await 없이 호출해 ClipboardItem을 클릭 흐름 안에서 생성한다.
    void copyFdsYdsTable(fdsYdsRows)
      .then((result) => setFdsYdsNotice(result === "html" ? "아웃룩에 붙여넣으세요" : "표 서식 없이 복사했습니다"))
      .catch(() => setFdsYdsNotice("복사에 실패했습니다. 브라우저의 클립보드 권한을 확인해 주세요."))
  }
  const exportFdsYds = async () => {
    setFdsYdsExporting(true)
    try {
      downloadBlob(await buildFdsYdsWorkbook(fdsYdsRows), fdsYdsFileName())
    } catch {
      setFdsYdsNotice("엑셀 내려받기에 실패했습니다. 다시 시도해 주세요.")
    } finally {
      setFdsYdsExporting(false)
    }
  }
  const saveState = useAppStore((state) => state.recordsSaveState)
  const samples = useAppStore((state) => state.completed)
  const overrides = useAppStore((state) => state.fabricOverrides)
  // 숨긴 항목까지 받는다. 빼면 창고에서 감춘 행이 DD 에서 '미연결'로 보여
  // 사람이 원인을 알 방법이 없다. '삭제됨'으로 보여야 창고에서 되살리면 된다는 것을 안다.
  const ledger = useMemo(() => buildFabricLedger(records, samples, overrides, [], { includeRemoved: true }), [overrides, records, samples])
  const ledgerByRecord = useMemo(() => new Map(ledger.flatMap((item) => item.record ? [[recordIdentity(item.record), item] as const] : [])), [ledger])
  // 펼침/접힘은 개인 브라우저에 남는다. 팀원 화면에는 영향을 주지 않는다.
  // 전체 미리보기 안내 말풍선. 담당 카드 아래에 떠올랐다가 1초 뒤 서서히 사라진다.
  // 전용 행을 두면 표가 그만큼 밀리므로 카드에 겹쳐 띄운다.
  const [openGroups, setOpenGroups] = useState(() => loadViewGroups(OPEN_GROUPS_STORAGE_KEY, DEFAULT_OPEN))
  const [hiddenColumns, setHiddenColumns] = useState(() => loadViewGroups(HIDDEN_COLUMNS_STORAGE_KEY, DEFAULT_HIDDEN))
  const [hiddenMenuOpen, setHiddenMenuOpen] = useState(false)
  const [freezeMenuOpen, setFreezeMenuOpen] = useState(false)
  const [finishingOpen, setFinishingOpen] = useState(() => loadViewFlag(FINISHING_OPEN_STORAGE_KEY, false))
  const [freeze, setFreeze] = useState<Freeze>(() => {
    const stored = loadViewNumbers(FREEZE_STORAGE_KEY, 0, 200)
    return {
      rows: Number.isInteger(stored.rows) ? stored.rows : 0,
      cols: Number.isInteger(stored.cols) ? Math.max(stored.cols, MIN_FREEZE_COLS) : MIN_FREEZE_COLS,
    }
  })
  const theadRef = useRef<HTMLTableSectionElement | null>(null)
  const [frozenRowTops, setFrozenRowTops] = useState<number[]>([])
  // 가상 스크롤(R476). 보이는 구간만 그린다.
  const [viewport, setViewport] = useState<{ top: number; height: number }>({ top: 0, height: 0 })
  const [rowHeights, setRowHeights] = useState<ReadonlyMap<string, number>>(() => new Map())
  const [headHeight, setHeadHeight] = useState(0)
  useEffect(() => { saveViewPref(OPEN_GROUPS_STORAGE_KEY, openGroups) }, [openGroups])
  useEffect(() => { saveViewPref(FINISHING_OPEN_STORAGE_KEY, finishingOpen) }, [finishingOpen])
  useEffect(() => { saveViewPref(FREEZE_STORAGE_KEY, freeze) }, [freeze])
  const [search, setSearch] = useState("")
  const [owner, setOwner] = useState(ALL)
  const [previewNotice, setPreviewNotice] = useState(false)
  // 전체 미리보기는 읽기 전용이다(R310). 모르고 칸을 두드리는 일이 잦아
  // 탭을 고를 때마다 화면 가운데에 3초 알린다(2026-11-23 박향근 지시).
  useEffect(() => {
    if (owner !== ALL) { setPreviewNotice(false); return }
    setPreviewNotice(true)
    const timer = window.setTimeout(() => setPreviewNotice(false), 3000)
    return () => window.clearTimeout(timer)
  }, [owner])
  const [status, setStatus] = useState(ALL)
  const [sortBy, setSortBy] = useState<{ col: string; dir: "asc" | "desc" } | null>(null)
  const [columnFilters, setColumnFilters] = useState<Record<string, string[]>>({})
  // 담당 탭도 기본이 완료 제외다(2026-11-23 박향근 지시). 끄는 것은 도구줄 토글이다.
  const [hideClosed, setHideClosed] = useState(true)
  const [replaceOpen, setReplaceOpen] = useState(false)
  const [findValue, setFindValue] = useState("")
  const [replaceValue, setReplaceValue] = useState("")
  const [replaceScope, setReplaceScope] = useState<"selection" | "all">("selection")
  const [replaceMatchCase, setReplaceMatchCase] = useState(false)
  const [editing, setEditing] = useState<DevRecord | null>(null)      // 수정(전체 64열) 모드
  const [intake, setIntake] = useState<DevRecord[] | null>(null)      // 신규 접수 모드(옵션별 레코드)
  const [intakeOpt, setIntakeOpt] = useState(0)
  const [intakeError, setIntakeError] = useState<string | null>(null)
  const [requestPickerOpen, setRequestPickerOpen] = useState(false)
  const [requestPickerInitialReqId, setRequestPickerInitialReqId] = useState<string | undefined>()
  const [costRows, setCostRows] = useState<DevRecord[]>([])
  const [intakeRequest, setIntakeRequest] = useState<{ reqId: string; chart: string; garmentNo: string } | null>(null)
  const [attached, setAttached] = useState<Zaji | null>(null)
  const [attachError, setAttachError] = useState<string | null>(null)
  const [attaching, setAttaching] = useState(false)
  const [savingIntake, setSavingIntake] = useState(false)
  const [intakeNotice, setIntakeNotice] = useState<string | null>(null)
  const [recentIntakeRows, setRecentIntakeRows] = useState<Set<string>>(() => new Set())
  const [editCell, setEditCell] = useState<{ row: string; col: string } | null>(null)
  const [editSeed, setEditSeed] = useState<string | undefined>(undefined)
  type SelectionRange = { anchor: CellRef; focus: CellRef }
  const [range, setRangeState] = useState<SelectionRange | null>(null)
  // Ctrl+클릭으로 더한 영역. 활성 영역(range)은 마지막에 잡은 것이다.
  const [extraRanges, setExtraRanges] = useState<SelectionRange[]>([])
  // Ctrl+mousedown 뒤 이어지는 셀 click이 선택을 새로 잡아 추가 영역을 지우지 않게 한 번 건너뛴다.
  const additiveClickRef = useRef(false)
  // 새 선택을 잡는 모든 경로는 추가 영역을 비운다. 넓히기(extendTo)와 Ctrl 추가만 setRangeState를 직접 쓴다.
  const setRange = (value: SelectionRange | null | ((current: SelectionRange | null) => SelectionRange | null)) => {
    setExtraRanges((current) => current.length ? [] : current)
    setRangeState(value)
  }
  const [menu, setMenu] = useState<{ x: number; y: number; kind: "cells" | "bottom"; cell?: CellRef } | null>(null)          // 우클릭 메뉴 위치
  const menuPos = useViewportAnchor(menu)
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([])
  const [redoStack, setRedoStack] = useState<UndoEntry[]>([])
  const [clipNotice, setClipNotice] = useState<string | null>(null)
  const [flashMessage, setFlashMessage] = useState<string | null>(null)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [bottomFocus, setBottomFocus] = useState(false)
  const clipRef = useRef<{ text: string; cut: boolean; inOs: boolean } | null>(null) // 브라우저 클립보드 차단 시 대체 버퍼
  const rowCopyRef = useRef<DevRecord[] | null>(null)
  const nativeClipPendingRef = useRef<"copy" | "cut" | "paste" | null>(null)
  const cutRangeRef = useRef<{ top: number; bottom: number; left: number; right: number } | null>(null)
  const [copyMark, setCopyMark] = useState<CellRect | null>(null)
  const clearCopyMark = () => { rowCopyRef.current = null; setCopyMark(null) }
  const selectingRef = useRef(false)
  const rowSelectingRef = useRef(false)
  const fillDragRef = useRef<{ source: CellRect } | null>(null)
  const fillPreviewRef = useRef<CellRect | null>(null)
  const [fillPreview, setFillPreview] = useState<CellRect | null>(null)
  const moveDragRef = useRef<MoveDrag | null>(null)
  const movePreviewRef = useRef<CellRect | null>(null)
  const [movePreview, setMovePreview] = useState<CellRect | null>(null)
  const [moveHover, setMoveHover] = useState<{ row: string; col: string | null } | null>(null)
  const lastDragPointerRef = useRef<{ x: number; y: number } | null>(null)
  const dragAutoScrollFrameRef = useRef<number | null>(null)
  const [colWidths, setColWidths] = useState<Record<string, number>>(loadColumnWidths)
  const [confirmDelete, setConfirmDelete] = useState<DevRecord[] | null>(null)  // 행 삭제 확인
  const zajiInputRef = useRef<HTMLInputElement>(null)
  const targetDatesMigrationRef = useRef(false)
  const gdProcessFilled = useRef(false)
  const resizeCleanupRef = useRef<(() => void) | null>(null)
  const gridScrollRef = useRef<HTMLDivElement>(null)
  /** Ctrl+F 가 여기로 포커스를 보낸다(R457). */
  const searchRef = useRef<HTMLInputElement>(null)
  const styleHoverRef = useRef<StyleHoverLayerHandle>(null)
  const hoverTimerRef = useRef<number | null>(null)

  /** 적용된 전후 한 쌍에서 내가 바꾼 행만 추려 쌓는다(R338). 차단된 저장은 쌓지 않는다. */
  const pushUndoEntry = (before: readonly DevRecord[], applied: readonly DevRecord[]) => {
    const rows = diffRows(before, applied)
    if (!rows.length) return
    setUndoStack((current) => [...current, { rows }].slice(-50))
    setRedoStack([])
  }

  useEffect(() => () => resizeCleanupRef.current?.(), [])
  // 화면을 떠날 때 지연 중인 저장을 반드시 내보낸다(편집 유실 방지).
  useEffect(() => () => { void flushDevelopmentRecords() }, [])

  /** R492. 목표일만 있던 공정은 일정으로 옮기고 폐기된 targetDates 키를 지운다. */
  useEffect(() => {
    if (targetDatesMigrationRef.current || !currentUserCanEditKey("records")) return
    const before = useAppStore.getState().records
    if (!before.length) return
    let changed = 0
    const next = before.map((record) => {
      const targetDates = record.tech?.targetDates
      if (!targetDates || !DD_PROCESSES.some((process) => String(targetDates[process] ?? "").trim())) return record
      const tech = structuredClone(record.tech ?? {}) as DevTechnical
      const processDates = { ...(tech.processDates ?? {}) }
      let moved = false
      DD_PROCESSES.forEach((process) => {
        const target = String(targetDates[process] ?? "").trim()
        if (!String(processDates[process] ?? "").trim() && target) {
          processDates[process] = target
          moved = true
        }
      })
      if (moved) tech.processDates = processDates
      delete tech.targetDates
      changed += 1
      return { ...record, tech }
    })
    targetDatesMigrationRef.current = true
    if (changed) void writeDevelopmentRecords(next, false, "edit")
  })

  /** GD MES 공정 카드를 한 번 읽어 GD 행의 기계 실적 사본을 갱신한다(R490). */
  useEffect(() => {
    if (gdProcessFilled.current) return
    if (!currentUserCanEditKey("records")) return
    // 레코드가 아직 안 들어왔으면 가드를 세우지 않고 물러난다. 세워 버리면 처음 여는
    // 브라우저에서 영영 안 돈다. 바로 위 R492 옮기기 효과와 같은 약속이다.
    if (!useAppStore.getState().records.length) return
    gdProcessFilled.current = true
    void (async () => {
      try {
        const arrangeNos = [...new Set(useAppStore.getState().records
          .filter(isGdRecord)
          .map((record) => String(record.tech?.arrangeNo ?? "").trim())
          .filter(Boolean))]
        if (!arrangeNos.length) return

        const cards = new Map<string, GdProcessValues>()
        for (let start = 0; start < arrangeNos.length; start += 30) {
          const chunk = arrangeNos.slice(start, start + 30)
          const snapshot = await getDocs(query(collection(db, "gdProcessCard"), where("arrangeNo", "in", chunk)))
          snapshot.docs.forEach((item) => {
            const data = item.data()
            const arrangeNo = String(data.arrangeNo ?? "").trim()
            if (!arrangeNo) return
            const gdProcess = Object.fromEntries(GD_PROCESS_FIELDS.map((field) => [field, typeof data[field] === "string" ? data[field] : ""])) as GdProcessValues
            cards.set(arrangeNo, gdProcess)
          })
        }
        if (!cards.size) return

        const before = useAppStore.getState().records
        let changed = false
        const next = before.map((record) => {
          if (!isGdRecord(record)) return record
          const gdProcess = cards.get(String(record.tech?.arrangeNo ?? "").trim())
          if (!gdProcess) return record
          if (GD_PROCESS_FIELDS.every((field) => String(record.tech?.gdProcess?.[field] ?? "") === gdProcess[field])) return record
          changed = true
          return { ...record, tech: { ...record.tech, gdProcess } }
        })
        if (changed) await writeDevelopmentRecords(next, false, "edit")
      } catch {
        console.warn("GD 공정 카드 자동 채우기에 실패했습니다.")
      }
    })()
    // 의존성 배열을 두지 않는다. 레코드가 들어올 때까지 렌더마다 다시 보고, 들어오면
    // ref 가드가 한 번만 돌게 막는다. records 를 배열에 넣으면 끝없이 돈다(R359).
  })

  useEffect(() => {
    const onDocumentMouseDown = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      // 스크롤바를 끄는 것은 "다른 곳을 눌렀다"가 아니다(R318). 스크롤바 누름은 요소의
      // 클라이언트 영역 밖 좌표로 들어온다. 이 판정이 없으면 표를 가로로 끌 때마다 선택이 풀려
      // 요청 화면에서 찾아 온 행을 눈으로 좇다가 놓친다.
      if (isScrollbarMouseDown(event, target)) return
      // 강조는 사람이 어디든 한 번 누르면 끝낸다. 표 안을 눌러도 끝낸다.
      setFocusedRowId(null)
      if (target.closest("table[data-dd-master-grid]")) return
      // 포털로 열린 메뉴·대화상자·달력·선택 목록을 누를 때는 작업 중인 선택을 보존한다.
      if (target.closest('[role="menu"], [role="dialog"], [role="listbox"], [data-radix-popper-content-wrapper], [data-slot="dialog-content"]')) return
      setRange(null)
      setMenu(null)
    }
    document.addEventListener("mousedown", onDocumentMouseDown)
    return () => document.removeEventListener("mousedown", onDocumentMouseDown)
  }, [])

  const scoped = useMemo(() => categoryScope ? records.filter((row) => row.category === categoryScope) : records, [categoryScope, records])
  // 담당 드롭다운은 사람 단위다(R430). "변재휘/김지현" 같은 묶음 값은 목록에 세우지 않고 토큰으로 풀어 넣는다.
  const ownerOptions = useMemo(() => [...new Set(scoped.flatMap((row) => ownerNames(row.owner)))].sort((a, b) => KO_COLLATOR.compare(a, b)), [scoped])
  // 메인 담당별 개발 건수(진행중·전체)와 팀 전체 합계. 네임카드에 표시하고, 클릭하면 담당 필터로 이어진다.
  const ownerStats = useMemo(() => {
    const byOwner = new Map<string, { total: number; active: number }>(MAIN_DEVELOPERS.map((name) => [name, { total: 0, active: 0 }]))
    const all = { total: 0, active: 0 }
    for (const row of scoped) {
      const active = (row.devStatus || row.stage) === "진행중"
      all.total += 1
      if (active) all.active += 1
      // 병행 건은 두 사람 각각 1건이다. 그래서 네임카드 합이 전체보다 클 수 있다.
      for (const name of ownerNames(row.owner)) {
        const stat = byOwner.get(name)
        if (!stat) continue
        stat.total += 1
        if (active) stat.active += 1
      }
    }
    return { byOwner, all }
  }, [scoped])
  const statusOptions = useMemo(() => [...new Set([...DD_STATUS_OPTIONS, ...scoped.map((row) => row.devStatus || row.stage).filter(Boolean)])], [scoped])
  const allColumns = useMemo(() => [...PINNED_COLUMNS, ...GROUPS.flatMap((group) => group.columns)], [])
  const optionsById = useMemo<Record<string, readonly string[]>>(() => {
    const memberNames = MEMBERS.map((member) => member.name)
    const distinct = (get: (record: DevRecord) => unknown) => [...new Set(records.map((record) => (get(record) == null ? "" : String(get(record))).trim()).filter(Boolean))]
    const union = (base: readonly string[], values: string[]) => [...new Set([...base, ...values])]
    const sortKo = (values: string[]) => [...values].sort((a, b) => KO_COLLATOR_NUMERIC.compare(a, b))
    return {
      season: union(DD_SEASON_OPTIONS, sortKo(distinct((record) => record.season))),
      category: union(DD_CATEGORY_OPTIONS, distinct((record) => record.category)),
      co: union(DD_COMPANY_OPTIONS, distinct((record) => record.tech?.development?.co || record.devType)),
      // Dyeing Side 는 CSD, PSD, DD, SOAP, YD, PFD, PRINT 일곱이 전부다(2026-12-03 박향근 추가, R460).
      // 데이터 값을 합치지 않는다. 합치면 폐기한 SD 와 기타가 목록에 되살아나 다시 선택된다.
      // 행이 이미 가진 값은 에디터가 목록 앞에 끼워 보여 주므로 화면에서 사라지지 않는다.
      dyeing: DD_DYEING_OPTIONS,
      passFail: union(DD_PASS_FAIL_OPTIONS, distinct((record) => record.tech?.passFail)),
      owner: union(memberNames, distinct((record) => record.owner)),
      developer: union(memberNames, distinct((record) => record.tech?.development?.developer || record.owner)),
      buyer: sortKo(distinct((record) => record.buyer)),
      planner: sortKo(distinct((record) => record.planner)),
      project: sortKo(distinct((record) => record.tech?.project)),
    }
  }, [records])
  const visibleGroups = useMemo(() => GROUPS
    .filter((group) => openGroups[group.key])
    .map((group) => group.key === "detail" && !finishingOpen
      ? { ...group, columns: group.columns.filter((column) => !FINISHING_COLUMN_IDS.has(column.id)) }
      : group)
    .map((group) => ({ ...group, columns: group.columns.filter((column) => !hiddenColumns[column.id]) }))
    .filter((group) => group.columns.length > 0), [openGroups, finishingOpen, hiddenColumns])
  const displayedColumns = useMemo(
    () => [...PINNED_COLUMNS, ...visibleGroups.flatMap((group) => group.columns)], [visibleGroups])
  const editingLedger = editing ? ledgerByRecord.get(recordIdentity(editing)) ?? null : null

  const compareColumnRows = (left: DevRecord, right: DevRecord, column: MasterColumn): number => {
    const leftValue = column.value(left, ledgerByRecord.get(recordIdentity(left)) ?? null)
    const rightValue = column.value(right, ledgerByRecord.get(recordIdentity(right)) ?? null)
    const blank = (value: CellValue) => value === null || value === undefined || String(value).trim() === ""
    if (blank(leftValue) || blank(rightValue)) return blank(leftValue) === blank(rightValue) ? 0 : blank(leftValue) ? 1 : -1
    if (column.number) {
      const a = Number(leftValue), b = Number(rightValue)
      if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.isFinite(a) === Number.isFinite(b) ? 0 : Number.isFinite(a) ? -1 : 1
      return a - b
    }
    if (column.date) {
      const a = toDate(String(leftValue))?.getTime(), b = toDate(String(rightValue))?.getTime()
      if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1
      return a - b
    }
    return KO_COLLATOR_NUMERIC.compare(String(leftValue), String(rightValue))
  }

  const passesBaseFilters = (record: DevRecord, exceptColumnId?: string): boolean => {
    if (owner !== ALL && !ownerIncludes(record.owner, owner)) return false
    // 완료 제외는 전체 미리보기와 담당 탭이 같다(R509). 토글 하나가 양쪽을 정한다.
    if (hideClosed && status === ALL && isClosedRecord(record)) return false
    if (status !== ALL && (record.devStatus || record.stage) !== status) return false
    const query = search.trim().toLowerCase()
    const linked = ledgerByRecord.get(recordIdentity(record)) ?? null
    if (query && !allColumns.some((column) => String(column.value(record, linked) ?? "").toLowerCase().includes(query))
      && !String(record.tech?.development?.developer ?? "").toLowerCase().includes(query)) return false
    return Object.entries(columnFilters).every(([columnId, selected]) => {
      if (columnId === exceptColumnId) return true
      const column = allColumns.find((candidate) => candidate.id === columnId)
      return !column || selected.includes(String(column.value(record, linked) ?? "").trim())
    })
  }

  const loadColumnOptions = (column: MasterColumn) => {
    const recordsByKey = new Map<string, DevRecord>()
    for (const record of scoped) {
      if (!passesBaseFilters(record, column.id)) continue
      const key = String(column.value(record, ledgerByRecord.get(recordIdentity(record)) ?? null) ?? "").trim()
      if (!recordsByKey.has(key)) recordsByKey.set(key, record)
    }
    return Array.from(recordsByKey, ([key, record]) => ({ key, record }))
      .sort((left, right) => compareColumnRows(left.record, right.record, column))
      .map(({ key }) => ({ key, label: key === "" ? "(빈 칸)" : column.date ? fmtDate(key) : key }))
  }

  // 기본 순서(수동 순서 → 접수일 오래된 순). 방금 접수한 행 강조는 여기에 반영하지 않는다.
  const ordered = useMemo(() => {
    const rows = scoped.filter((record) => passesBaseFilters(record)).map((record, index) => ({ record, index }))
    const sortColumn = sortBy ? allColumns.find((column) => column.id === sortBy.col) : undefined
    return rows
      .sort((a, b) => {
        if (sortBy && sortColumn) {
          const order = compareColumnRows(a.record, b.record, sortColumn)
          if (order) {
            const aValue = sortColumn.value(a.record, ledgerByRecord.get(recordIdentity(a.record)) ?? null)
            const bValue = sortColumn.value(b.record, ledgerByRecord.get(recordIdentity(b.record)) ?? null)
            const hasBlank = aValue === null || aValue === undefined || String(aValue).trim() === "" || bValue === null || bValue === undefined || String(bValue).trim() === ""
            return hasBlank ? order : sortBy.dir === "asc" ? order : -order
          }
        }
        return sortBy ? a.index - b.index : compareManualOrder(a.record, b.record) || a.index - b.index
      })
      .sort((a, b) => {
        // 완료 제외를 끄면 끝난 건을 위로 모은다. 전체 미리보기도 같다(R509).
        if (hideClosed) return 0
        return Number(isClosedRecord(b.record)) - Number(isClosedRecord(a.record))
      })
      .map(({ record }) => record)
  }, [allColumns, columnFilters, hideClosed, ledgerByRecord, owner, scoped, search, sortBy, status])

  // 필터를 걷어낸 전체 순서. 담당별 재배치를 저장할 때 다른 담당 행의 자리를 지키는 기준이 된다.
  const globalOrdered = useMemo(() => scoped
    .map((record, index) => ({ record, index }))
    .sort((a, b) => compareManualOrder(a.record, b.record) || a.index - b.index)
    .map(({ record }) => record), [scoped])

  /**
   * 전체 미리보기는 모두 보기 전용이고(R307에서 열었다가 R310에서 되돌렸다),
   * 담당 탭은 그 담당 본인과 관리자만 고친다(R319, 2026-10-07 박향근 확정).
   * 남의 탭에서 고치면 그 사람이 모르는 사이에 제 행이 바뀐다. 전체 탭은 담당 구분 없이
   * 모든 행이 한 번에 잡히는 자리라 더 위험하다. 다시 열지 말 것.
   */
  const editEnabled = owner !== ALL && (isAdmin || matchesOwnerName(owner, myName))
  const editDeniedMessage = owner === ALL
    ? EDIT_DISABLED_MESSAGE
    : `${ownerDisplayName(owner)} 담당 행은 본인과 관리자만 수정할 수 있습니다. 본인인데 막히면 계정 설정에서 이름이 담당 이름과 같은지 확인하십시오.`
  // 전체 보기에서는 행 이동을 막고, 담당 탭에서도 고칠 권한이 있을 때만 재배치한다(R319).
  // 수동 정렬(sortOrder)은 레코드에 저장돼 팀 전체가 보는 값이라 남의 탭에서 바꾸면 그 사람 순서가 섞인다.
  const dragEnabled = editEnabled && sortBy === null
  /**
   * 전체 보기에서 삭제를 열었다가 되돌렸다(2026-10-01).
   * 담당 칸이 명단 밖인 행도 담당 드롭다운(`ownerOptions`는 실데이터로 만든다)에서 그 값을 고르면 닿는다.
   * 길이 이미 있는데 전체 보기에서까지 삭제를 열면, 실물이 창고에 있는 행을 지워
   * 창고 장부에서 통째로 사라지게 만드는 길만 넓어진다.
   * 원장 항목은 records 와 samples 로만 만들어져서, DD 행을 지우면 오버라이드와 이력이 남아도
   * 창고 화면에 아무것도 안 뜬다(`resolveEntryKey` 가 짝 없는 기록을 버린다).
   */

  /**
   * 화면 표시 순서. 신규 접수 행은 기본 순서대로 맨 아래에 둔다(엑셀처럼 아래로 쌓인다).
   * 예전에는 방금 접수한 행을 새로고침 전까지 맨 위로 끌어올렸는데, 목록 순서가 흔들려 없앴다.
   * recentIntakeRows 는 "신규" 표시와 접수 직후 스크롤 위치에만 쓴다.
   */
  const filtered = ordered
  // 하한이 상한을 이긴다. 그룹을 전부 접으면 displayedColumns 가 세 열뿐이라
  // length - 1 이 2가 되는데, 그때도 세 열은 고정이고 흐를 것이 없는 것이 정상이다.
  const freezeCols = Math.min(
    Math.max(freeze.cols, MIN_FREEZE_COLS),
    Math.max(MIN_FREEZE_COLS, displayedColumns.length - 1),
  )
  const freezeRows = Math.max(0, Math.min(freeze.rows, Math.max(0, filtered.length - 1)))
  const pendingIntakeScrollRef = useRef<string | null>(null)
  useEffect(() => {
    const target = pendingIntakeScrollRef.current
    if (!target || !filtered.some((record) => recordIdentity(record) === target)) return
    pendingIntakeScrollRef.current = null
    const firstCol = displayedColumns[0]?.id
    if (firstCol) scrollCellIntoView({ row: target, col: firstCol })
  })

  /**
   * 가상 스크롤(R476 2단계). 계산은 전부 `src/data/row-offsets.ts` 에 있다. **그 모듈을 고치지 말 것.**
   * 저장소 밖 하네스 66건으로 검증한 순수 모듈이다.
   *
   * **좌표 함정.** `rowWindow` 의 `view.top` 은 tbody 기준(`scrollTop - headHeight`)이고
   * `scrollTopToReveal` 의 `view.top` 은 `scrollTop` 날것이다. 타입이 같아서 눈으로는 구분이 안 된다.
   */
  const rowKeys = useMemo(() => filtered.map((record) => recordIdentity(record)), [filtered])
  const rowOffsets = useMemo(() => buildRowOffsets(rowKeys, rowHeights), [rowKeys, rowHeights])

  /**
   * 스크롤 위치를 상태에 넣되 **`ROW_SCROLL_SLACK` 만큼 움직였을 때만** 넣는다.
   * 창은 아래에서 `useMemo` 로 뽑으므로 상태가 안 바뀌면 다시 그리지도 않는다.
   * 위아래 끝은 문턱을 무시한다. 마지막 행이 덜 그려진 채로 멈추면 안 된다.
   */
  useLayoutEffect(() => {
    const scroller = gridScrollRef.current
    if (!scroller) return
    let frame: number | null = null
    const read = () => {
      frame = null
      const top = scroller.scrollTop
      const height = scroller.clientHeight
      const atEdge = top <= 0 || top >= scroller.scrollHeight - height - 1
      setViewport((cur) => {
        const movedEnough = Math.abs(cur.top - top) >= ROW_SCROLL_SLACK
        const resized = Math.abs(cur.height - height) >= 0.5
        const settled = Math.abs(cur.top - top) < 0.5
        if (!movedEnough && !resized && !(atEdge && !settled)) return cur
        return { top, height }
      })
    }
    const schedule = () => { if (frame === null) frame = window.requestAnimationFrame(read) }
    read()
    scroller.addEventListener("scroll", schedule, { passive: true })
    const observer = new ResizeObserver(schedule)
    observer.observe(scroller)
    return () => {
      scroller.removeEventListener("scroll", schedule)
      observer.disconnect()
      if (frame !== null) window.cancelAnimationFrame(frame)
    }
  }, [])

  const rowWin = useMemo(
    () => rowWindow(rowOffsets, { top: viewport.top - headHeight, height: viewport.height }, ROW_OVERSCAN, freezeRows),
    [rowOffsets, viewport.top, viewport.height, headHeight, freezeRows],
  )

  /**
   * 그려진 행의 실제 높이를 캐시에 합친다.
   *
   * **의존성은 높이가 달라질 수 있는 계기만 담는다.** 창이 움직였을 때(새 행이 들어온다),
   * 열 너비가 바뀌었을 때(줄바꿈이 접히는 자리가 달라진다), 열 개수가 바뀌었을 때,
   * 목록이 바뀌었을 때다. 예전에는 배열을 아예 두지 않아 매 렌더마다 `getBoundingClientRect`
   * 를 전 행에 돌려 강제 레이아웃을 일으켰다.
   *
   * **비교를 ref 로 먼저 하고 바뀐 것이 있을 때만 `setRowHeights` 를 부른다.**
   * `setRowHeights((cur) => mergeRowHeights(cur, measured) ?? cur)` 로 쓰면 **DD MASTER 가
   * React error #185 로 통째로 죽는다.** 값이 같아도 호출 자체는 매 렌더 들어가는데, 그 렌더에
   * 다른 갱신이 걸려 있으면 React 가 같은 값 조기 종료를 못 해 렌더를 또 잡는다.
   *
   * 2026-12-04 배포본이 이것으로 깨졌고(R476 되돌림), 개발 서버에서 두 형태를 바꿔 가며
   * 재현했다. `?? cur` 형태는 흰 화면, ref 형태는 정상이다. **되돌리지 말 것.**
   * 작은 하네스(1,200행, 동시 갱신 없음)에서는 재현되지 않는다. 그것으로 안전하다고 판단하지 마라.
   */
  const rowHeightsRef = useRef(rowHeights)
  const columnResizingRef = useRef(false)
  const [measureTick, setMeasureTick] = useState(0)
  useLayoutEffect(() => {
    if (columnResizingRef.current) return
    const table = theadRef.current?.closest("table")
    if (!table) return
    const measured: [string, number][] = []
    table.querySelectorAll<HTMLElement>("tbody tr[data-row-id]").forEach((tr) => {
      const id = tr.dataset.rowId
      if (id) measured.push([id, tr.getBoundingClientRect().height])
    })
    if (!measured.length) return
    const next = mergeRowHeights(rowHeightsRef.current, measured)
    if (!next) return
    rowHeightsRef.current = next
    setRowHeights(next)
  }, [rowWin, colWidths, displayedColumns.length, rowKeys, measureTick])

  // 목록에서 빠진 행의 캐시를 버린다. 담당 탭과 필터로 행이 계속 들고 나는 화면이다.
  // 여기도 같은 이유로 바뀐 것이 있을 때만 상태를 건드린다.
  useEffect(() => {
    const next = pruneRowHeights(rowHeightsRef.current, rowKeys)
    if (!next) return
    rowHeightsRef.current = next
    setRowHeights(next)
  }, [rowKeys])

  /**
   * 같은 Style No. 가 이어지는 구간의 호버 띠 좌표. **DOM 을 훑지 않는다.**
   * 가상 스크롤에서는 창 밖 행이 DOM 에 없어 띠가 잘리고 한 덩어리가 두 곳으로 읽힌다(R476).
   * `top` 은 스크롤 컨테이너 기준이라 머리말 높이를 더한다.
   */
  const styleHoverBlocksOf = useCallback((key: string) => {
    const blocks: { top: number; height: number }[] = []
    let rowCount = 0
    let runStart = -1
    const close = (end: number) => {
      if (runStart < 0) return
      const top = headHeight + rowOffsets.offsetAt(runStart)
      blocks.push({ top, height: headHeight + rowOffsets.offsetAt(end) - top })
      runStart = -1
    }
    for (let index = 0; index < filtered.length; index += 1) {
      if (filtered[index].styleNo.trim() === key) {
        if (runStart < 0) runStart = index
        rowCount += 1
      } else {
        close(index)
      }
    }
    close(filtered.length)
    return { blocks, rowCount }
  }, [filtered, rowOffsets, headHeight])

  const styleToneByKey = useMemo(() => new Map(styleTimeline(records, new Date()).map((row) => [row.styleNo, row.state])), [records])
  const styleToneOf = useCallback((key: string) => styleToneByKey.get(key) ?? null, [styleToneByKey])

  useEffect(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
    styleHoverRef.current?.hide()
  }, [filtered])
  useEffect(() => () => {
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current)
  }, [])

  const widthOf = (column: MasterColumn) => colWidths[column.id] ?? column.width
  const hiddenColumnList = GROUP_COLUMNS.filter((column) => hiddenColumns[column.id])
  const setHidden = (next: Record<string, boolean>) => { setHiddenColumns(next); saveViewPref(HIDDEN_COLUMNS_STORAGE_KEY, next) }
  /** 열을 숨길 때 그 열에 걸린 값 필터도 같이 없앤다. 안 보이는 열이 행을 거르면 이유를 찾을 수 없다. */
  const hideColumn = (columnId: string) => {
    setHidden({ ...hiddenColumns, [columnId]: true })
    setColumnFilters((current) => { const copy = { ...current }; delete copy[columnId]; return copy })
  }
  const showColumn = (columnId: string) => setHidden({ ...hiddenColumns, [columnId]: false })
  // "모두 다시 보이기"는 글자 그대로 전부 편다.
  const showAllColumns = () => setHidden(Object.fromEntries(GROUP_COLUMNS.map((column) => [column.id, false])))
  const startColumnResize = (column: MasterColumn, event: ReactMouseEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    resizeCleanupRef.current?.()
    const startX = event.clientX
    const startWidth = widthOf(column)
    const previousUserSelect = document.body.style.userSelect
    let nextWidths = { ...colWidths }
    const onMouseMove = (moveEvent: MouseEvent) => {
      const width = Math.max(MIN_COLUMN_WIDTH, startWidth + moveEvent.clientX - startX)
      nextWidths = { ...nextWidths, [column.id]: width }
      setColWidths(nextWidths)
    }
    const cleanup = () => {
      window.removeEventListener("mousemove", onMouseMove)
      window.removeEventListener("mouseup", cleanup)
      document.body.style.userSelect = previousUserSelect
      saveColumnWidths(nextWidths)
      columnResizingRef.current = false
      setMeasureTick((current) => current + 1)
      if (resizeCleanupRef.current === cleanup) resizeCleanupRef.current = null
    }
    columnResizingRef.current = true
    document.body.style.userSelect = "none"
    window.addEventListener("mousemove", onMouseMove)
    window.addEventListener("mouseup", cleanup)
    resizeCleanupRef.current = cleanup
  }
  // 상단 대분류(고정 핵심·개발 REQUEST 등) 헤더 오른쪽 끝을 끌면 그룹 내 열 너비를 비율대로 함께 조절한다.
  const startGroupResize = (columns: MasterColumn[], event: ReactMouseEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    resizeCleanupRef.current?.()
    const startX = event.clientX
    const startWidths = columns.map((column) => widthOf(column))
    const startTotal = startWidths.reduce((sum, width) => sum + width, 0)
    const minTotal = columns.length * MIN_COLUMN_WIDTH
    const previousUserSelect = document.body.style.userSelect
    let nextWidths = { ...colWidths }
    const onMouseMove = (moveEvent: MouseEvent) => {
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
      columnResizingRef.current = false
      setMeasureTick((current) => current + 1)
      if (resizeCleanupRef.current === cleanup) resizeCleanupRef.current = null
    }
    columnResizingRef.current = true
    document.body.style.userSelect = "none"
    window.addEventListener("mousemove", onMouseMove)
    window.addEventListener("mouseup", cleanup)
    resizeCleanupRef.current = cleanup
  }
  const resetColumnWidths = () => {
    resizeCleanupRef.current?.()
    setColWidths({})
    try { window.localStorage.removeItem(COL_WIDTHS_STORAGE_KEY) } catch { /* 저장소를 사용할 수 없어도 기본 너비로 초기화한다. */ }
  }

  // 고정 열도 너비 조절 대상이므로 sticky left 오프셋을 현재 너비로 계산한다.
  // index 는 displayedColumns 안의 자리다. PINNED_COLUMNS 가 그 앞 세 자리를 차지한다.
  const frozenLeft = (index: number) => ROW_HEADER_WIDTH + displayedColumns.slice(0, index).reduce((sum, column) => sum + widthOf(column), 0)
  const frozenTotal = displayedColumns.slice(0, freezeCols).reduce((sum, column) => sum + widthOf(column), 0)
  const isFrozenCol = (index: number) => index < freezeCols
  const freezeColEdge = (index: number): CSSProperties | null => index === freezeCols - 1 ? { borderRight: `2px solid ${FREEZE_EDGE}` } : null
  const freezeRowEdge = (rowIdx: number): CSSProperties | null => rowIdx === freezeRows - 1 ? { borderBottom: `2px solid ${FREEZE_EDGE}` } : null

  useLayoutEffect(() => {
    const head = theadRef.current
    if (!head) { setFrozenRowTops((cur) => cur.length ? [] : cur); return }
    const measure = () => {
      const table = head.closest("table")
      const rows = table ? [...table.querySelectorAll<HTMLElement>("tbody tr[data-row-id]")].slice(0, freezeRows) : []
      const tops: number[] = []
      const headRect = head.getBoundingClientRect().height
      // 가상 스크롤이 창을 계산할 때 머리말 높이를 빼야 한다. 여기서 이미 재므로 같이 담는다(R476).
      setHeadHeight((cur) => Math.abs(cur - headRect) < 0.5 ? cur : headRect)
      let acc = headRect
      rows.forEach((tr) => { tops.push(acc); acc += tr.getBoundingClientRect().height })
      // ResizeObserver 안에서 같은 값을 다시 넣으면 무한 루프가 된다. 길이와 값이 같으면 건너뛴다.
      setFrozenRowTops((cur) => cur.length === tops.length && cur.every((v, i) => Math.abs(v - tops[i]) < 0.5) ? cur : tops)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(head)
    const table = head.closest("table")
    if (table) table.querySelectorAll<HTMLElement>("tbody tr[data-row-id]").forEach((tr, i) => { if (i < freezeRows) observer.observe(tr) })
    return () => observer.disconnect()
  }, [freezeRows, filtered.length, displayedColumns.length, colWidths])

  const groupStartIndex = new Map<string, number>()
  let nextGroupIndex = PINNED_COLUMNS.length
  visibleGroups.forEach((group) => {
    groupStartIndex.set(group.key, nextGroupIndex)
    nextGroupIndex += group.columns.length
  })

  const stopDragAutoScroll = () => {
    if (dragAutoScrollFrameRef.current !== null) window.cancelAnimationFrame(dragAutoScrollFrameRef.current)
    dragAutoScrollFrameRef.current = null
    lastDragPointerRef.current = null
  }
  const startDragAutoScroll = (clientX: number, clientY: number) => {
    lastDragPointerRef.current = { x: clientX, y: clientY }
    if (dragAutoScrollFrameRef.current !== null) return
    let lastAt = performance.now()
    const tick = (now: number) => {
      dragAutoScrollFrameRef.current = null
      const pointer = lastDragPointerRef.current
      const moveDrag = moveDragRef.current
      const dragActive = Boolean(moveDrag || fillDragRef.current || rowSelectingRef.current || selectingRef.current)
      if (!pointer || !dragActive) return
      // 프레임 간격을 직접 재서 px/초로 민다. 프레임이 늦어도 속도가 유지된다(R453).
      const step = dragScrollStep(now, lastAt)
      lastAt = now
      const scroller = gridScrollRef.current
      if (scroller) {
        const box = scroller.getBoundingClientRect()
        const up = dragScrollSpeed(pointer.y - box.top, 48)
        const down = dragScrollSpeed(box.bottom - pointer.y, 48)
        if (up > 0) scroller.scrollTop -= up * step
        else if (down > 0) scroller.scrollTop += down * step
        const wholeRowDrag = moveDrag?.wholeRows === true || rowSelectingRef.current
        if (!wholeRowDrag) {
          const left = dragScrollSpeed(pointer.x - box.left, 80)
          const right = dragScrollSpeed(box.right - pointer.x, 48)
          if (left > 0) scroller.scrollLeft -= left * step
          else if (right > 0) scroller.scrollLeft += right * step
        }
      }
      // 스크롤 뒤 포인터 아래 대상을 매 프레임 다시 찾아, 마우스가 멈춰도 선택·미리보기를 확장한다.
      gridMouseRef.current.moveAt(pointer.x, pointer.y)
      dragAutoScrollFrameRef.current = window.requestAnimationFrame(tick)
    }
    dragAutoScrollFrameRef.current = window.requestAnimationFrame(tick)
  }

  /**
   * 행 머리글(좌측 번호 칸)에서는 행 전체 선택을, 데이터 셀에서는 범위 선택을 한다.
   * 엑셀의 행 머리글/셀 구분과 같은 방식이다.
   */
  const onRowMouseDown = (rowId: string, event: ReactMouseEvent<HTMLTableRowElement>) => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest("button, input, select, textarea, a, [role=\"button\"]")) return
    if (startSelectionMove(event)) return
    if (target.closest("[data-row-header]")) {
      event.preventDefault()
      selectWholeRow(rowId, event.shiftKey)
      rowSelectingRef.current = true
      selectingRef.current = false
      startDragAutoScroll(event.clientX, event.clientY)
      setMenu(null)
      return
    }
    const cell = target.closest("td[data-col-id]")
    const colId = cell?.getAttribute("data-col-id") ?? null
    if (!colId) return
    if (event.shiftKey) extendTo(rowId, colId)
    else if (event.ctrlKey || event.metaKey) addCellAnchor(rowId, colId)
    else { additiveClickRef.current = false; setCellAnchor(rowId, colId) }
    selectingRef.current = true
    startDragAutoScroll(event.clientX, event.clientY)
    setMenu(null)
  }

  const updateDragAt = (clientX: number, clientY: number) => {
    const moveDrag = moveDragRef.current
    if (moveDrag) {
      const target = document.elementFromPoint(clientX, clientY) as HTMLElement | null
      const rowElement = target?.closest<HTMLElement>("tr[data-row-id]")
      const rowId = rowElement?.dataset.rowId
      const row = rowId ? rowIndexOf.get(rowId) : undefined
      const cell = target?.closest<HTMLTableCellElement>("td[data-col-id]")
      const colId = cell?.dataset.colId
      const col = colId ? colIndexOf.get(colId) : undefined
      if (row !== undefined && (moveDrag.wholeRows || col !== undefined)) {
        const height = moveDrag.source.bottom - moveDrag.source.top + 1
        const width = moveDrag.source.right - moveDrag.source.left + 1
        const top = Math.max(0, Math.min(filtered.length - height, row - moveDrag.grabRow))
        const left = moveDrag.wholeRows ? 0 : Math.max(0, Math.min(displayedColumns.length - width, (col as number) - moveDrag.grabCol))
        const next = { top, bottom: top + height - 1, left, right: left + width - 1 }
        const previous = movePreviewRef.current
        if (previous && previous.top === next.top && previous.bottom === next.bottom && previous.left === next.left && previous.right === next.right) return
        movePreviewRef.current = next
        setMovePreview(next)
      }
      return
    }
    const fillDrag = fillDragRef.current
    if (fillDrag) {
      const cell = (document.elementFromPoint(clientX, clientY) as HTMLElement | null)?.closest("td[data-col-id]")
      const colId = cell?.getAttribute("data-col-id")
      const rowId = cell?.closest("tr[data-row-id]")?.getAttribute("data-row-id")
      const row = rowId ? rowIndexOf.get(rowId) : undefined
      const col = colId ? colIndexOf.get(colId) : undefined
      if (row === undefined || col === undefined) return
      const source = fillDrag.source
      const down = Math.max(0, row - source.bottom)
      const right = Math.max(0, col - source.right)
      const next = !down && !right ? source : down >= right ? { ...source, bottom: row } : { ...source, right: col }
      const previous = fillPreviewRef.current
      if (previous && previous.top === next.top && previous.bottom === next.bottom && previous.left === next.left && previous.right === next.right) return
      fillPreviewRef.current = next
      setFillPreview(next)
      return
    }
    if (rowSelectingRef.current) {
      const row = (document.elementFromPoint(clientX, clientY) as HTMLElement | null)?.closest("tr[data-row-id]")
      const rowId = row?.getAttribute("data-row-id")
      if (rowId) selectWholeRow(rowId, true)
      return
    }
    if (selectingRef.current) {
      const cell = (document.elementFromPoint(clientX, clientY) as HTMLElement | null)?.closest("td[data-col-id]")
      const colId = cell?.getAttribute("data-col-id")
      const rowId = cell?.closest("tr[data-row-id]")?.getAttribute("data-row-id")
      if (colId && rowId) extendTo(rowId, colId)
      return
    }
  }
  const onMove = (event: MouseEvent) => {
    lastDragPointerRef.current = { x: event.clientX, y: event.clientY }
    updateDragAt(event.clientX, event.clientY)
  }
  const onUp = () => {
    // mouseup 에서 rAF를 먼저 취소해 포인터를 놓은 뒤 스크롤이 남지 않게 한다.
    stopDragAutoScroll()
    // Ctrl+클릭 뒤 click 이벤트가 지나간 다음에 건너뛰기 표시를 푼다(드래그로 click이 안 온 경우 포함).
    window.setTimeout(() => { additiveClickRef.current = false }, 0)
    const moveDrag = moveDragRef.current
    const moveTarget = movePreviewRef.current
    if (moveDrag) {
      moveDragRef.current = null
      movePreviewRef.current = null
      setMovePreview(null)
      document.body.style.cursor = ""
      if (moveTarget) void commitSelectionMove(moveDrag, moveTarget)
      return
    }
    const fillDrag = fillDragRef.current
    const preview = fillPreviewRef.current
    if (fillDrag) {
      fillDragRef.current = null
      fillPreviewRef.current = null
      setFillPreview(null)
      if (preview) void commitFill(fillDrag.source, preview)
      return
    }
    selectingRef.current = false
    rowSelectingRef.current = false
  }
  // 핸들러는 매 렌더 최신으로 바뀌지만, 리스너 등록·해제는 1회만 한다(매 렌더 재등록은 비용이 크다).
  const gridMouseRef = useRef({ move: onMove, moveAt: updateDragAt, up: onUp })
  gridMouseRef.current = { move: onMove, moveAt: updateDragAt, up: onUp }
  useEffect(() => {
    const move = (event: MouseEvent) => gridMouseRef.current.move(event)
    const up = () => gridMouseRef.current.up()
    window.addEventListener("mousemove", move)
    window.addEventListener("mouseup", up)
    return () => {
      window.removeEventListener("mousemove", move)
      window.removeEventListener("mouseup", up)
      // 언마운트에서도 예약 프레임을 취소해 화면을 떠난 뒤 루프가 남지 않게 한다.
      stopDragAutoScroll()
    }
  }, [])

  // ── 셀 범위 선택 · 엑셀식 복사/붙여넣기 ────────────────────────────────
  const rowIndexOf = useMemo(() => new Map(filtered.map((record, index) => [recordIdentity(record), index])), [filtered])
  const colIndexOf = useMemo(() => new Map(displayedColumns.map((column, index) => [column.id, index])), [displayedColumns])
  /**
   * `scrollCellIntoView` 는 rAF 안에서 돌고 `?focus=` 효과에서도 불린다. 그 효과의 의존성에
   * `filtered` 가 없어 클로저가 낡은 `rowIndexOf` 를 쥔다. 최신 기하를 ref 로 따로 둔다(R476).
   */
  const gridGeomRef = useRef({ offsets: rowOffsets, rowIndexOf, headHeight, freezeRows })
  useLayoutEffect(() => {
    gridGeomRef.current = { offsets: rowOffsets, rowIndexOf, headHeight, freezeRows }
  })
  const freezeActive = freeze.rows > 0 || freezeCols > MIN_FREEZE_COLS
  const freezeAt = (cell: CellRef | null) => {
    if (!cell) return
    const rowIdx = rowIndexOf.get(cell.row)
    const colIdx = colIndexOf.get(cell.col)
    if (rowIdx === undefined || colIdx === undefined) return
    // 고른 셀의 왼쪽 열과 위쪽 행이 언다. 고정 3열 안쪽을 골라도 세 열은 그대로다.
    setFreeze({ rows: rowIdx, cols: Math.max(colIdx, MIN_FREEZE_COLS) })
  }
  const freezeAtSelection = () => freezeAt(range?.focus ?? null)
  const clearFreeze = () => setFreeze({ rows: 0, cols: MIN_FREEZE_COLS })

  /** 앵커·포커스를 행·열 인덱스 사각형으로 바꾼다. 필터로 행이 사라졌으면 null. */
  const rangeToRect = (value: SelectionRange | null): CellRect | null => {
    if (!value) return null
    const r1 = rowIndexOf.get(value.anchor.row), r2 = rowIndexOf.get(value.focus.row)
    const c1 = colIndexOf.get(value.anchor.col), c2 = colIndexOf.get(value.focus.col)
    if (r1 === undefined || r2 === undefined || c1 === undefined || c2 === undefined) return null
    return { top: Math.min(r1, r2), bottom: Math.max(r1, r2), left: Math.min(c1, c2), right: Math.max(c1, c2) }
  }
  /** 선택 사각형(행·열 인덱스). 앵커와 포커스 사이를 모두 포함한다. */
  const rect = useMemo(() => rangeToRect(range), [colIndexOf, range, rowIndexOf])
  /** Ctrl+클릭으로 더한 영역들. 표시·지우기·채우기·일괄 입력은 rect와 함께 모두에 적용한다. */
  const extraRects = useMemo(() => extraRanges.map(rangeToRect).filter((item): item is CellRect => item !== null), [colIndexOf, extraRanges, rowIndexOf])
  const allRects = useMemo(() => rect ? [...extraRects, rect] : extraRects, [extraRects, rect])

  /** 엑셀 상태 표시줄처럼 선택 셀의 개수·합계·평균. 두 칸 이상일 때만 보인다. 겹친 칸은 한 번만 센다. */
  const selectionStats = useMemo(() => {
    const seen = new Set<string>()
    let cells = 0, count = 0, numeric = 0, sum = 0
    for (const area of allRects) {
      for (let r = area.top; r <= area.bottom; r += 1) {
        const record = filtered[r]
        if (!record) continue
        const linked = ledgerByRecord.get(recordIdentity(record)) ?? null
        for (let c = area.left; c <= area.right; c += 1) {
          const key = `${r}:${c}`
          if (seen.has(key)) continue
          seen.add(key)
          cells += 1
          const column = displayedColumns[c]
          const value = String((column ? column.value(record, linked) : "") ?? "").trim()
          if (!value) continue
          count += 1
          const number = Number(value.replace(/,/g, ""))
          if (Number.isFinite(number)) { numeric += 1; sum += number }
        }
      }
    }
    return cells > 1 ? { count, numeric, sum } : null
  }, [allRects, displayedColumns, filtered, ledgerByRecord])

  const wholeRowSelection = rect !== null && rect.left === 0 && rect.right === displayedColumns.length - 1

  /** 선택 외곽 4px 안쪽만 이동 손잡이로 인정해 셀 편집·범위 선택과 충돌하지 않게 한다. */
  const selectionEdgeAt = (target: HTMLElement, clientX: number, clientY: number): { row: string; col: string | null; rowIndex: number; colIndex: number } | null => {
    if (!editEnabled || !rect || target.closest("[data-fill-handle]")) return null
    const cell = target.closest<HTMLTableCellElement>("td[data-col-id], td[data-row-header]")
    const rowElement = cell?.closest<HTMLElement>("tr[data-row-id]")
    const rowId = rowElement?.dataset.rowId
    const rowIndex = rowId ? rowIndexOf.get(rowId) : undefined
    if (!cell || !rowId || rowIndex === undefined || rowIndex < rect.top || rowIndex > rect.bottom) return null

    const header = cell.hasAttribute("data-row-header")
    if (header && (!wholeRowSelection || !dragEnabled)) return null
    const colId = header ? null : cell.dataset.colId ?? null
    const colIndex = colId ? colIndexOf.get(colId) : -1
    if (!header && (colIndex === undefined || colIndex < rect.left || colIndex > rect.right)) return null
    if (!header && wholeRowSelection && !dragEnabled) return null

    const box = cell.getBoundingClientRect()
    const edge = 4
    const onTop = rowIndex === rect.top && clientY - box.top <= edge
    const onBottom = rowIndex === rect.bottom && box.bottom - clientY <= edge
    const onLeft = header
      ? wholeRowSelection && clientX - box.left <= edge
      : !wholeRowSelection && colIndex === rect.left && clientX - box.left <= edge
    const onRight = !header && colIndex === rect.right && box.right - clientX <= edge
    return onTop || onBottom || onLeft || onRight ? { row: rowId, col: colId, rowIndex, colIndex: header ? 0 : colIndex as number } : null
  }

  const startSelectionMove = (event: ReactMouseEvent<HTMLTableRowElement>): boolean => {
    const target = event.target as HTMLElement
    const edge = selectionEdgeAt(target, event.clientX, event.clientY)
    if (!edge || !rect) return false
    event.preventDefault()
    event.stopPropagation()
    selectingRef.current = false
    rowSelectingRef.current = false
    setMoveHover(null)
    const drag = { source: { ...rect }, wholeRows: wholeRowSelection, grabRow: edge.rowIndex - rect.top, grabCol: edge.colIndex - rect.left }
    moveDragRef.current = drag
    movePreviewRef.current = { ...rect }
    setMovePreview({ ...rect })
    document.body.style.cursor = "grabbing"
    startDragAutoScroll(event.clientX, event.clientY)
    return true
  }

  const movePreviewStyle = (rowIndex: number | undefined, colIndex: number, header = false): CSSProperties | undefined => {
    if (!movePreview || rowIndex === undefined || rowIndex < movePreview.top || rowIndex > movePreview.bottom) return undefined
    const wholeRows = moveDragRef.current?.wholeRows === true
    if (header && !wholeRows) return undefined
    if (!header && (colIndex < movePreview.left || colIndex > movePreview.right)) return undefined
    const style: CSSProperties = {}
    if (rowIndex === movePreview.top) style.borderTop = "1.5px dashed var(--grid-selection)"
    if (rowIndex === movePreview.bottom) style.borderBottom = "1.5px dashed var(--grid-selection)"
    if (header && wholeRows) style.borderLeft = "1.5px dashed var(--grid-selection)"
    if (!header && !wholeRows && colIndex === movePreview.left) style.borderLeft = "1.5px dashed var(--grid-selection)"
    if (!header && colIndex === movePreview.right) style.borderRight = "1.5px dashed var(--grid-selection)"
    return style
  }

  const onGridMouseMove = (event: ReactMouseEvent<HTMLTableElement>) => {
    if (moveDragRef.current) return
    const edge = selectionEdgeAt(event.target as HTMLElement, event.clientX, event.clientY)
    setMoveHover((current) => {
      const next = edge ? { row: edge.row, col: edge.col } : null
      return current?.row === next?.row && current?.col === next?.col ? current : next
    })
  }

  const startFill = (event: ReactMouseEvent<HTMLSpanElement>) => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    if (!rect) return
    event.preventDefault()
    event.stopPropagation()
    selectingRef.current = false
    fillDragRef.current = { source: { ...rect } }
    fillPreviewRef.current = { ...rect }
    setFillPreview({ ...rect })
    startDragAutoScroll(event.clientX, event.clientY)
  }

  /** Fills downward only while the adjacent anchor column remains non-empty. */
  const fillToBlockEnd = () => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    if (!rect) return
    const anchor = displayedColumns[rect.left > 0 ? rect.left - 1 : rect.right + 1]
    if (!anchor) { notify("기준으로 삼을 옆 열이 없습니다."); return }
    let bottom = rect.bottom
    while (bottom + 1 < filtered.length) {
      const record = filtered[bottom + 1]
      if (!record || !rawCellText(record, anchor).trim()) break
      bottom += 1
    }
    if (bottom <= rect.bottom) { notify("아래로 채울 행이 없습니다."); return }
    void commitFill(rect, { ...rect, bottom })
  }

  const inFillPreview = (row: number | undefined, colId: string): boolean => {
    if (row === undefined) return false
    const col = colIndexOf.get(colId)
    if (col === undefined) return false
    const inCopyMark = copyMark !== null && row >= copyMark.top && row <= copyMark.bottom && col >= copyMark.left && col <= copyMark.right
    const inActiveFill = fillPreview !== null && row >= fillPreview.top && row <= fillPreview.bottom && col >= fillPreview.left && col <= fillPreview.right
      && (!rect || row < rect.top || row > rect.bottom || col < rect.left || col > rect.right)
    return inCopyMark || inActiveFill
  }

  /** 헤더 강조용 — 선택 사각형의 열 범위에 드는지. */
  const colInRange = (colId: string): boolean => {
    const index = colIndexOf.get(colId)
    return index !== undefined && allRects.some((area) => index >= area.left && index <= area.right)
  }

  const toggleColumnSort = (col: string) => setSortBy((current) => {
    if (!current || current.col !== col) return { col, dir: "asc" }
    if (current.dir === "asc") return { col, dir: "desc" }
    return null
  })

  const sortIcon = (col: string) => sortBy?.col === col
    ? sortBy.dir === "asc" ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />
    : null

  /** 엑셀의 행 머리글 클릭처럼 그 행의 표시 중인 모든 열을 선택한다. */
  const selectWholeRow = (rowId: string, extend = false) => {
    const first = displayedColumns[0], last = displayedColumns[displayedColumns.length - 1]
    if (!first || !last) return
    setRange((current) => {
      const next = extend && current
        ? { anchor: { row: current.anchor.row, col: first.id }, focus: { row: rowId, col: last.id } }
        : { anchor: { row: rowId, col: first.id }, focus: { row: rowId, col: last.id } }
      if (current && current.anchor.row === next.anchor.row && current.anchor.col === next.anchor.col
        && current.focus.row === next.focus.row && current.focus.col === next.focus.col) return current
      return next
    })
  }

  /** Ctrl+Space. `selectWholeRow` 의 짝이고 보이는 행 전체를 잡는다(R457). */
  const selectWholeColumn = (colId: string, extend = false) => {
    const first = filtered[0], last = filtered[filtered.length - 1]
    if (!first || !last) return
    const top = recordIdentity(first), bottom = recordIdentity(last)
    setRange((current) => extend && current
      ? { anchor: { row: top, col: current.anchor.col }, focus: { row: bottom, col: colId } }
      : { anchor: { row: top, col: colId }, focus: { row: bottom, col: colId } })
  }

  const setCellAnchor = (row: string, col: string) => {
    // Ctrl+mousedown 직후 이어지는 셀 click은 선택을 새로 잡지 않는다(추가 영역을 지키기 위해).
    if (additiveClickRef.current) return
    // 다른 칸을 고를 때 남아 있는 편집기를 닫는다(R460). 단 **입력칸이 포커스를 쥐고 있으면
    // 손대지 않는다**(R462). 이 함수는 `onRowMouseDown` 에서 `mousedown` 에 불리는데
    // 포커스 이동과 `blur` 는 그 뒤에 온다. 여기서 먼저 닫으면 편집기 input 이 DOM 에서
    // 사라져 `blur` 가 아예 오지 않고, 타자로 친 값이 확정되지 않은 채 버려진다.
    // R460 직후 "엔터를 쳐야만 입력이 들어간다"던 증상이 그것이었다. **되돌리지 말 것.**
    // 포커스가 입력칸이 아닐 때만 닫는다. 날짜 칸에서 달력 아이콘을 누르면 포커스가
    // 트리거 `<button>` 으로 가는데, 그때는 입력칸 `blur` 가 다시 오지 않아 편집기가 남는다.
    if (editCell && (editCell.row !== row || editCell.col !== col)) {
      const focused = document.activeElement
      const editorFocused = focused instanceof HTMLElement
        && Boolean(focused.closest("input, textarea, select"))
        && Boolean(focused.closest("td[data-col-id]"))
      if (!editorFocused) cancelCellEdit()
    }
    setRange({ anchor: { row, col }, focus: { row, col } })
  }
  /** Ctrl+클릭: 지금 영역을 추가 영역으로 넘기고 새 영역을 시작한다. */
  const addCellAnchor = (row: string, col: string) => {
    additiveClickRef.current = true
    if (range) setExtraRanges((current) => [...current, range])
    setRangeState({ anchor: { row, col }, focus: { row, col } })
  }
  // 넓히기는 추가 영역을 유지한다(setRange가 아니라 setRangeState).
  const extendTo = (row: string, col: string) => setRangeState((current) => {
    if (current && current.focus.row === row && current.focus.col === col) return current
    return current ? { anchor: current.anchor, focus: { row, col } } : { anchor: { row, col }, focus: { row, col } }
  })

  const scrollCellIntoView = (cellRef: CellRef) => {
    /**
     * **창 밖 행은 DOM 에 없다**(R476 가상 스크롤). DOM 으로만 찾으면 화살표 이동·PageDown·
     * Ctrl+End·`?focus=` 진입이 조용히 아무것도 안 한다. 그래서 오프셋으로 먼저 옮기고,
     * 그 행이 그려진 뒤에 기존 보정을 돌린다.
     *
     * 여기 `view.top` 은 **`scrollTop` 날것**이다. `rowWindow` 와 달리 머리말을 빼지 않는다.
     */
    const geom = gridGeomRef.current
    const gridScroller = gridScrollRef.current
    const targetIndex = geom.rowIndexOf.get(cellRef.row)
    if (gridScroller && targetIndex !== undefined) {
      const nextTop = scrollTopToReveal(
        geom.offsets,
        targetIndex,
        { top: gridScroller.scrollTop, height: gridScroller.clientHeight },
        { head: geom.headHeight, frozen: geom.offsets.offsetAt(geom.freezeRows) },
        geom.freezeRows,
      )
      if (nextTop !== null) gridScroller.scrollTop = nextTop
    }
    // 옮긴 자리가 그려질 때까지 몇 프레임 기다린다. 끝내 없으면 그냥 멈춘다.
    let tries = 10
    const run = () => {
      const row = [...document.querySelectorAll<HTMLElement>("tr[data-row-id]")].find((item) => item.dataset.rowId === cellRef.row)
      if (!row) {
        if (tries > 0) { tries -= 1; window.requestAnimationFrame(run) }
        return
      }
      const cell = [...row.querySelectorAll<HTMLElement>("td[data-col-id]")].find((item) => item.dataset.colId === cellRef.col)
      if (!cell) return
      cell.scrollIntoView({ block: "nearest", inline: "nearest" })
      const cellScroller = cell.closest<HTMLElement>("[data-route-scroll-root]")
      const colIndex = colIndexOf.get(cellRef.col)
      if (!cellScroller || colIndex === undefined) return
      const cellBox = cell.getBoundingClientRect()
      const scrollBox = cellScroller.getBoundingClientRect()
      if (colIndex >= freezeCols) {
        const stickyEdge = scrollBox.left + ROW_HEADER_WIDTH + frozenTotal
        if (cellBox.left < stickyEdge) cellScroller.scrollLeft -= stickyEdge - cellBox.left
      }
      // 고정 행 안의 셀은 늘 보이므로 보정하지 않는다. 빼면 그 행으로 들어갈 때마다
      // 제 높이만큼 위로 튄다(가로의 colIndex >= freezeCols 가드와 같은 이유다).
      const rowIndex = rowIndexOf.get(cellRef.row)
      if (rowIndex !== undefined && rowIndex < frozenRowTops.length) return
      const headH = theadRef.current?.getBoundingClientRect().height ?? 0
      const frozenRows = theadRef.current?.closest("table")?.querySelectorAll<HTMLElement>("tbody tr[data-row-id]")
      const lastFrozenRow = frozenRowTops.length ? frozenRows?.[frozenRowTops.length - 1] : undefined
      const frozenBottom = scrollBox.top + (frozenRowTops.length ? frozenRowTops[frozenRowTops.length - 1] + (lastFrozenRow?.getBoundingClientRect().height ?? 0) : headH)
      if (cellBox.top < frozenBottom) cellScroller.scrollTop -= frozenBottom - cellBox.top
    }
    window.requestAnimationFrame(run)
  }

  // FABRIC REQUEST의 DD 상태 칩에서 넘어온 행(?focus=rowId)을 보이게 하고 선택한다.
  // 강조는 선택(range)과 따로 둔다(R318). 선택은 스크롤·편집·다른 조작으로 쉽게 풀리는데
  // 찾아온 행 표시는 사람이 다른 곳을 누를 때까지 남아야 한다.
  const [focusedRowId, setFocusedRowId] = useState<string | null>(null)
  const [focusParams, setFocusParams] = useSearchParams()
  const focusRowId = focusParams.get("focus")
  useEffect(() => {
    if (!focusRowId) return
    // 동기화로 행이 아직 안 들어왔으면 기다린다.
    if (!records.length) return
    const clearFocus = () => setFocusParams((current) => {
      const next = new URLSearchParams(current)
      next.delete("focus")
      return next
    }, { replace: true })
    const target = scoped.find((record) => recordIdentity(record) === focusRowId)
    if (!target) {
      notify("연결된 DD 행을 찾을 수 없습니다.")
      clearFocus()
      return
    }
    setSearch("")
    setStatus(ALL)
    setColumnFilters({})
    setHideClosed(false)
    // 전체 탭은 완료·DROP·REJECT를 감추므로, 닫힌 행이면 그 담당 탭으로 연다.
    setOwner(isClosedRecord(target) && target.owner ? target.owner : ALL)
    // 요청 옵션과 짝인 행이 한눈에 보이게 행 전체를 선택한다. 스크롤 기준은 Style No. 칸이다.
    additiveClickRef.current = false
    selectWholeRow(focusRowId)
    setFocusedRowId(focusRowId)
    // 탭과 필터를 방금 바꾼 참이라 행이 아직 DOM 에 없을 수 있다. 한 프레임만 기다리면
    // 조용히 지나가 버려서, 행을 잡아 놓고도 화면 밖에 둔 채로 끝난다(R318).
    // 나타날 때까지 몇 프레임 더 보고, 끝내 없으면 그냥 멈춘다.
    let tries = 60
    const scrollWhenReady = () => {
      // 가상 스크롤에서는 창 밖 행이 DOM 에 없다. DOM 이 아니라 목록에 들어왔는지로 판단한다(R476).
      if (gridGeomRef.current.rowIndexOf.has(focusRowId)) {
        scrollCellIntoView({ row: focusRowId, col: "styleNo" })
        return
      }
      if (tries > 0) { tries -= 1; window.requestAnimationFrame(scrollWhenReady) }
    }
    window.requestAnimationFrame(scrollWhenReady)
    clearFocus()
  }, [focusRowId, records.length, scoped])

  /**
   * PageUp·PageDown 한 번에 넘길 행 수. 보이는 행들의 **실제 높이 평균**으로 센다.
   *
   * **행 높이를 32 로 박지 말 것.** Alt+Enter 로 줄바꿈을 확정한 행은 그보다 높다(R437).
   * 창고가 쓰는 `ROW_HEIGHT = 32` 고정 방식은 그래서 이 표에 못 쓴다.
   * 머리말은 sticky 라 보이는 높이에서 빼고, 마지막 한 줄은 셀이 잘려 올라가는 걸 피하려고 뺀다.
   */
  const pageRows = (): number => {
    const scroller = gridScrollRef.current
    const rows = scroller?.querySelectorAll<HTMLElement>("tbody tr[data-row-id]")
    if (!scroller || !rows?.length) return 10
    let total = 0
    rows.forEach((row) => { total += row.getBoundingClientRect().height })
    const average = total / rows.length
    if (!(average > 0)) return 10
    const view = scroller.clientHeight - (theadRef.current?.getBoundingClientRect().height ?? 0)
    return Math.max(1, Math.floor(view / average) - 1)
  }

  /**
   * Ctrl+방향키가 갈 자리. **엑셀 규칙 그대로다.**
   *
   * 다음 칸이 비었으면 값이 있는 첫 칸까지 건너가고, 없으면 끝까지 간다.
   * 다음 칸에 값이 있으면 값이 이어지는 **블록의 마지막 칸**까지 간다.
   *
   * 단순히 행·열 끝으로 보내지 않는 이유는 그건 Ctrl+Home·Ctrl+End 가 이미 한다(R456).
   * DD 는 빈 칸이 많은 표라 값이 모인 덩어리 사이를 건너가는 엑셀 규칙이 실제로 의미가 있다.
   *
   * 값 판정은 `rawCellText` 로 완료일이 비고 목표일만 잡힌 칸은 화면의 기울임꼴로 보이는데
   * 그 함수가 목표일을 폴백으로 돌려주므로 **보이는 대로 값이 있는 칸으로 친다.**
   * `column.value` 를 직접 부르면 그 칸이 빈 칸으로 잡혀 화면 결과와 어긋난다.
   */
  const blockTarget = (rowIndex: number, colIndex: number, step: 1 | -1, vertical: boolean): number => {
    const limit = (vertical ? filtered.length : displayedColumns.length) - 1
    const from = vertical ? rowIndex : colIndex
    if (limit < 0) return from
    const filled = (at: number): boolean => {
      const record = vertical ? filtered[at] : filtered[rowIndex]
      const column = vertical ? displayedColumns[colIndex] : displayedColumns[at]
      return Boolean(record && column && rawCellText(record, column).trim())
    }
    const next = from + step
    if (next < 0 || next > limit) return from
    if (!filled(next)) {
      let cursor = next
      while (cursor >= 0 && cursor <= limit && !filled(cursor)) cursor += step
      return cursor < 0 || cursor > limit ? (step < 0 ? 0 : limit) : cursor
    }
    let cursor = next
    while (cursor + step >= 0 && cursor + step <= limit && filled(cursor + step)) cursor += step
    return cursor
  }

  /** 방향키는 가장자리에서 멈추고, Tab만 행 끝에서 다음/이전 행으로 순환한다. */
  const moveSelection = (direction: CellMove, extend = false, wrap = false, origin?: CellRef) => {
    const rowCount = filtered.length
    const colCount = displayedColumns.length
    if (!rowCount || !colCount) return
    const current = origin ?? range?.focus
    if (!current) {
      const first = { row: recordIdentity(filtered[0]), col: displayedColumns[0].id }
      setRange({ anchor: first, focus: first })
      scrollCellIntoView(first)
      return
    }
    let rowIndex = current ? rowIndexOf.get(current.row) ?? 0 : 0
    let colIndex = current ? colIndexOf.get(current.col) ?? 0 : 0

    if (direction === "up") rowIndex = Math.max(0, rowIndex - 1)
    else if (direction === "down") rowIndex = Math.min(rowCount - 1, rowIndex + 1)
    // Home·End 와 Ctrl 조합. 보이는 행과 열 기준이라 거른 행, 숨긴 열, 접은 그룹은 건너뛴다(R456).
    else if (direction === "rowStart") colIndex = 0
    else if (direction === "rowEnd") colIndex = colCount - 1
    else if (direction === "sheetStart") { rowIndex = 0; colIndex = 0 }
    else if (direction === "sheetEnd") { rowIndex = rowCount - 1; colIndex = colCount - 1 }
    // PageUp·PageDown. 한 화면 행 수는 실측이다(R457).
    else if (direction === "pageUp") rowIndex = Math.max(0, rowIndex - pageRows())
    else if (direction === "pageDown") rowIndex = Math.min(rowCount - 1, rowIndex + pageRows())
    // Ctrl+방향키. 엑셀과 같은 규칙이다(R457). 아래 blockTarget 주석 참고.
    else if (direction === "blockUp" || direction === "blockDown") rowIndex = blockTarget(rowIndex, colIndex, direction === "blockUp" ? -1 : 1, true)
    else if (direction === "blockLeft" || direction === "blockRight") colIndex = blockTarget(rowIndex, colIndex, direction === "blockLeft" ? -1 : 1, false)
    else if (direction === "right") {
      if (wrap && colIndex === colCount - 1 && rowIndex < rowCount - 1) { rowIndex += 1; colIndex = 0 }
      else colIndex = Math.min(colCount - 1, colIndex + 1)
    } else if (wrap && colIndex === 0 && rowIndex > 0) {
      rowIndex -= 1
      colIndex = colCount - 1
    } else colIndex = Math.max(0, colIndex - 1)

    const row = filtered[rowIndex]
    const column = displayedColumns[colIndex]
    if (!row || !column) return
    const next = { row: recordIdentity(row), col: column.id }
    setRange((currentRange) => extend && currentRange ? { anchor: currentRange.anchor, focus: next } : { anchor: next, focus: next })
    scrollCellIntoView(next)
  }

  const beginCellEdit = (cellRef: CellRef, initial?: string) => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    const rowIndex = rowIndexOf.get(cellRef.row)
    const colIndex = colIndexOf.get(cellRef.col)
    const column = colIndex === undefined ? undefined : displayedColumns[colIndex]
    if (rowIndex === undefined || !filtered[rowIndex] || !column || isLockedCell(filtered[rowIndex], column, isAdmin)) return
    clearCopyMark()
    setEditSeed(initial)
    setEditCell(cellRef)
  }

  const cancelCellEdit = () => { setEditCell(null); setEditSeed(undefined) }

  /** 복사·붙여넣기에 쓰는 원본 값(화면 표기 "—" 가 아닌 실제 값). */
  const rawCellText = (record: DevRecord, column: MasterColumn): string => {
    const linked = ledgerByRecord.get(recordIdentity(record)) ?? null
    const value = column.value(record, linked)
    return value === null || value === undefined ? "" : String(value)
  }

  const rangeToTsv = (box: NonNullable<typeof rect>): string => {
    const lines: string[] = []
    for (let r = box.top; r <= box.bottom; r += 1) {
      const record = filtered[r]
      if (!record) continue
      const cells: string[] = []
      for (let c = box.left; c <= box.right; c += 1) {
        const column = displayedColumns[c]
        cells.push(tsvCell(column ? rawCellText(record, column) : ""))
      }
      lines.push(cells.join("\t"))
    }
    return lines.join("\n")
  }

  const notify = (message: string) => { setClipNotice(message); window.setTimeout(() => setClipNotice(null), 2500) }
  const flashNotify = (message: string) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
    setFlashMessage(message)
    flashTimerRef.current = setTimeout(() => { setFlashMessage(null); flashTimerRef.current = null }, 1000)
  }
  useEffect(() => () => { if (flashTimerRef.current) clearTimeout(flashTimerRef.current) }, [])

  /** 현재 화면 순서를 인덱스로 굳힌다. 편집으로 접수일이 바뀌어도 행이 튀지 않게 한다. */
  const rankOf = (records: readonly DevRecord[]): Map<string, number> => {
    const rank = new Map<string, number>()
    records.map((record, index) => ({ record, index }))
      .sort((a, b) => compareManualOrder(a.record, b.record) || a.index - b.index)
      .forEach(({ record }, position) => rank.set(recordIdentity(record), position))
    return rank
  }

  /**
   * 변경 전 전체 레코드를 담아 두고 일괄 저장한다. 되돌리기는 이 스냅샷 한 단계만 지원한다.
   * 저장 직전에 편집 전 순서를 sortOrder 로 고정해, 엑셀처럼 행이 제자리에 머물게 한다.
   */
  const commitRecords = async (build: (records: DevRecord[]) => DevRecord[], freezeOrder = true, kind: AuditKind = "paste") => {
    const before = useAppStore.getState().records
    const edited = build(before)
    if (edited === before) return
    const rank = freezeOrder ? rankOf(before) : null
    const next = rank ? edited.map((record) => {
      const order = rank.get(recordIdentity(record))
      return order === undefined || record.sortOrder === order ? record : { ...record, sortOrder: order }
    }) : edited
    const applied = await writeDevelopmentRecords(next, true, kind)
    if (applied) pushUndoEntry(before, applied)
  }

  /** 선택 테두리 이동은 셀 값 이동과 행 블록 재배치를 한 경로에서 처리해 한 번에 되돌릴 수 있게 한다. */
  const commitSelectionMove = async (drag: MoveDrag, target: CellRect) => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    const source = drag.source
    if (source.top === target.top && source.left === target.left) return

    if (drag.wholeRows) {
      if (!dragEnabled) { notify("담당 필터를 선택한 상태에서만 행을 이동할 수 있습니다."); return }
      const selectedIds = filtered.slice(source.top, source.bottom + 1).map(recordIdentity)
      const selectedSet = new Set(selectedIds)
      const visible = ordered.map(recordIdentity)
      const moving = visible.filter((identity) => selectedSet.has(identity))
      if (!moving.length) return
      const remaining = visible.filter((identity) => !selectedSet.has(identity))
      const insertAt = Math.max(0, Math.min(target.top, remaining.length))
      const movedVisible = [...remaining.slice(0, insertAt), ...moving, ...remaining.slice(insertAt)]
      if (movedVisible.every((identity, index) => identity === visible[index])) return

      // 화면에 보이는 담당 행이 차지한 슬롯만 갈아끼워 다른 담당의 전역 위치를 보존한다.
      const visibleSet = new Set(visible)
      const globalIds = globalOrdered.map(recordIdentity)
      let cursor = 0
      const reorderedIds = globalIds.map((identity) => visibleSet.has(identity) ? movedVisible[cursor++] : identity)
      const order = new Map(reorderedIds.map((identity, index) => [identity, index]))
      clearCopyMark()
      await commitRecords((records) => records.map((record) => {
        const nextOrder = order.get(recordIdentity(record))
        return nextOrder === undefined || record.sortOrder === nextOrder ? record : { ...record, sortOrder: nextOrder }
      }), false)
      const first = displayedColumns[0], last = displayedColumns[displayedColumns.length - 1]
      if (first && last) setRange({ anchor: { row: moving[0], col: first.id }, focus: { row: moving[moving.length - 1], col: last.id } })
      notify(`${moving.length}개 행을 이동했습니다.`)
      return
    }

    const moves: { sourceRecord: DevRecord; sourceColumn: MasterColumn; targetRecord: DevRecord; targetColumn: MasterColumn; value: string }[] = []
    for (let row = source.top; row <= source.bottom; row += 1) {
      const sourceRecord = filtered[row]
      const targetRecord = filtered[target.top + row - source.top]
      if (!sourceRecord || !targetRecord) continue
      for (let col = source.left; col <= source.right; col += 1) {
        const sourceColumn = displayedColumns[col]
        const targetColumn = displayedColumns[target.left + col - source.left]
        if (!sourceColumn || !targetColumn || isFixedColumn(sourceColumn) || isLockedCell(targetRecord, targetColumn, isAdmin)) continue
        moves.push({ sourceRecord, sourceColumn, targetRecord, targetColumn, value: rawCellText(sourceRecord, sourceColumn) })
      }
    }
    if (!moves.length) { notify("이동할 수 있는 셀이 없습니다."); return }

    const edits = new Map<string, DevRecord>()
    const write = (record: DevRecord, column: MasterColumn, value: string) => {
      const identity = recordIdentity(record)
      const draft = edits.get(identity) ?? record
      const next = updateRecordCell(draft, column, value, allowedFor(column, optionsById))
      if (next !== draft) edits.set(identity, next)
    }
    // 겹치는 범위도 잘라내기처럼 동작하도록 원본을 모두 비운 뒤 스냅샷 값을 대상에 쓴다.
    moves.forEach(({ sourceRecord, sourceColumn }) => write(sourceRecord, sourceColumn, ""))
    moves.forEach(({ targetRecord, targetColumn, value }) => write(targetRecord, targetColumn, value))
    if (!edits.size) return
    await commitRecords((records) => records.map((record) => edits.get(recordIdentity(record)) ?? record))
    const firstRow = filtered[target.top], lastRow = filtered[target.bottom]
    const firstCol = displayedColumns[target.left], lastCol = displayedColumns[target.right]
    if (firstRow && lastRow && firstCol && lastCol) setRange({ anchor: { row: recordIdentity(firstRow), col: firstCol.id }, focus: { row: recordIdentity(lastRow), col: lastCol.id } })
    notify(`${moves.length}개 셀을 이동했습니다.`)
  }

  /** 채우기 핸들은 원본 사각형의 값을 행/열 패턴 그대로 반복한다. */
  const commitFill = async (source: CellRect, target: CellRect) => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    const edits = new Map<string, DevRecord>()
    let changed = 0
    const write = (rowIndex: number, colIndex: number, sourceRow: number, sourceCol: number) => {
      const record = filtered[rowIndex]
      const fromRecord = filtered[sourceRow]
      const column = displayedColumns[colIndex]
      const fromColumn = displayedColumns[sourceCol]
      if (!record || !fromRecord || !column || !fromColumn || isLockedCell(record, column, isAdmin)) return
      const identity = recordIdentity(record)
      const draft = edits.get(identity) ?? record
      const next = updateRecordCell(draft, column, rawCellText(fromRecord, fromColumn), allowedFor(column, optionsById))
      if (next !== draft) { edits.set(identity, next); changed += 1 }
    }

    const writeValue = (rowIndex: number, colIndex: number, value: string) => {
      const record = filtered[rowIndex]
      const column = displayedColumns[colIndex]
      if (!record || !column || isLockedCell(record, column, isAdmin)) return
      const identity = recordIdentity(record)
      const draft = edits.get(identity) ?? record
      const next = updateRecordCell(draft, column, value, allowedFor(column, optionsById))
      if (next !== draft) { edits.set(identity, next); changed += 1 }
    }

    const seriesFor = (colIndex: number, rowIndex: number, vertical: boolean, count: number): string[] | null => {
      const column = displayedColumns[colIndex]
      if (!column || !seriesAllowed(column)) return null
      const length = vertical ? source.bottom - source.top + 1 : source.right - source.left + 1
      const picked: string[] = []
      for (let index = 0; index < length; index += 1) {
        const record = vertical ? filtered[source.top + index] : filtered[rowIndex]
        const targetColumn = vertical ? column : displayedColumns[source.left + index]
        if (!record || !targetColumn) return null
        if (!vertical && !seriesAllowed(targetColumn)) return null
        picked.push(rawCellText(record, targetColumn))
      }
      return fillSeriesValues(picked, count)
    }

    if (target.bottom > source.bottom) {
      const height = source.bottom - source.top + 1
      const count = target.bottom - source.bottom
      for (let col = source.left; col <= source.right; col += 1) {
        const series = seriesFor(col, source.top, true, count)
        for (let row = source.bottom + 1; row <= target.bottom; row += 1) {
          if (series) writeValue(row, col, series[row - source.bottom - 1])
          else write(row, col, source.top + ((row - source.top) % height), col)
        }
      }
    } else if (target.right > source.right) {
      const width = source.right - source.left + 1
      const count = target.right - source.right
      for (let row = source.top; row <= source.bottom; row += 1) {
        const series = seriesFor(source.left, row, false, count)
        for (let col = source.right + 1; col <= target.right; col += 1) {
          if (series) writeValue(row, col, series[col - source.right - 1])
          else write(row, col, row, source.left + ((col - source.left) % width))
        }
      }
    }
    if (!edits.size) return
    await commitRecords((records) => records.map((record) => edits.get(recordIdentity(record)) ?? record))
    const firstRow = filtered[target.top], lastRow = filtered[target.bottom]
    const firstCol = displayedColumns[target.left], lastCol = displayedColumns[target.right]
    if (firstRow && lastRow && firstCol && lastCol) setRange({ anchor: { row: recordIdentity(firstRow), col: firstCol.id }, focus: { row: recordIdentity(lastRow), col: lastCol.id } })
    notify(`${changed}개 셀을 채웠습니다.`)
  }

  /** Ctrl+D: 첫 행을 아래로 복사하고, 단일 셀은 바로 위 값을 가져온다. */
  const fillDown = async () => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    if (!allRects.length) return
    const edits = new Map<string, DevRecord>()
    let changed = 0
    let hasSource = false
    // Ctrl+클릭으로 더한 영역도 영역마다 같은 규칙으로 채운다.
    for (const area of allRects) {
      const single = area.top === area.bottom && area.left === area.right
      const sourceRow = single ? area.top - 1 : area.top
      const startRow = single ? area.top : area.top + 1
      if (sourceRow < 0 || startRow > area.bottom) continue
      hasSource = true
      for (let row = startRow; row <= area.bottom; row += 1) {
        const record = filtered[row]
        const fromRecord = filtered[sourceRow]
        if (!record || !fromRecord) continue
        const identity = recordIdentity(record)
        const base = edits.get(identity) ?? record
        let draft = base
        for (let col = area.left; col <= area.right; col += 1) {
          const column = displayedColumns[col]
          if (!column || isLockedCell(record, column, isAdmin)) continue
          const source = edits.get(recordIdentity(fromRecord)) ?? fromRecord
          const next = updateRecordCell(draft, column, rawCellText(source, column), allowedFor(column, optionsById))
          if (next !== draft) { draft = next; changed += 1 }
        }
        if (draft !== base) edits.set(identity, draft)
      }
    }
    if (!hasSource) { notify("위에서 가져올 값이 없습니다."); return }
    if (!edits.size) return
    await commitRecords((records) => records.map((record) => edits.get(recordIdentity(record)) ?? record))
    notify(`${changed}개 셀을 아래로 채웠습니다.`)
  }

  const replaceAllMatches = async () => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    if (!findValue) { notify("찾을 내용을 입력하세요."); return }
    const edits = new Map<string, DevRecord>()
    let changed = 0
    const replaceCell = (record: DevRecord, column: MasterColumn) => {
      if (isLockedCell(record, column, isAdmin)) return
      const identity = recordIdentity(record)
      const draft = edits.get(identity) ?? record
      const linked = ledgerByRecord.get(identity) ?? null
      const raw = column.value(draft, linked)
      const before = raw === null || raw === undefined ? "" : String(raw)
      const after = replaceText(before, findValue, replaceValue, replaceMatchCase)
      if (after === before) return
      const next = updateRecordCell(draft, column, after, allowedFor(column, optionsById))
      if (next !== draft) { edits.set(identity, next); changed += 1 }
    }

    if (replaceScope === "selection") {
      if (!rect) { notify("먼저 바꿀 영역을 선택하세요."); return }
      for (let row = rect.top; row <= rect.bottom; row += 1) {
        const record = filtered[row]
        if (!record) continue
        for (let col = rect.left; col <= rect.right; col += 1) {
          const column = displayedColumns[col]
          if (column) replaceCell(record, column)
        }
      }
    } else {
      for (const record of scoped) for (const column of allColumns) replaceCell(record, column)
    }

    if (!edits.size) { notify("바꿀 셀이 없습니다."); return }
    await commitRecords((records) => records.map((record) => edits.get(recordIdentity(record)) ?? record))
    notify(`${changed}개 셀을 바꿨습니다.`)
  }

  const confirmCopiedRows = (count: number, grid: string[][], append: boolean): boolean => {
    const preview = grid.slice(0, 3).map((line) => {
      const value = line.join("\t").replace(/\s+/g, " ").trim()
      return value ? value.slice(0, 30) : "(빈 줄)"
    }).join("\n")
    const plainTextWarning = grid.every((line) => line.length === 1)
      ? "\n탭으로 나뉜 표가 아닙니다. 메일이나 메모를 복사한 것일 수 있습니다."
      : ""
    return window.confirm(`${count}개 행을 새로 만들어 아래에 ${append ? "추가합니다" : "끼워 넣습니다"}. 계속할까요?\n\n${preview}${plainTextWarning}\n\n${append ? "내용을 확인한 뒤 진행하십시오." : "값만 채우려면 취소하고 Ctrl+V 를 쓰십시오."}`)
  }

  /** 엑셀의 "복사한 셀 삽입" — 클립보드 내용을 선택 행 아래에 새 행으로 끼워 넣는다. */
  const insertCopiedRows = async () => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    if (!rect) return
    const text = await clipboardText()
    if (!text) { notify("삽입할 내용이 없습니다.") ; return }

    // 담당 열이 복사 범위에 없으면 담당이 빈 행이 생겨 담당 탭 어디에도 안 뜬다.
    const blankOwner = owner === ALL ? "" : owner
    const grid = parseTsvGrid(text)
    let skippedOwnerCells = 0
    const copiedRows = rowCopyRef.current && clipRef.current?.text === text ? rowCopyRef.current : null
    const created = copiedRows ? copiedRows.map(cloneRowForInsert) : grid.map((line) => {
      let draft = createBlankDevRecord(blankOwner)
      line.forEach((value, index) => {
        const column = displayedColumns[rect.left + index]
        if (!column || isFixedColumn(column)) return
        const allowed = allowedFor(column, optionsById)
        if (column.id === "owner" && !isBulkAcceptableCellValue(column, value, allowed)) { skippedOwnerCells += 1; return }
        draft = updateRecordCell(draft, column, value, allowed)
      })
      return draft
    })
    if (!created.length) return
    if (!confirmCopiedRows(created.length, grid, false)) return

    const before = useAppStore.getState().records
    const rank = rankOf(before)
    const sorted = [...before].sort((a, b) => (rank.get(recordIdentity(a)) ?? 0) - (rank.get(recordIdentity(b)) ?? 0))
    const anchor = filtered[rect.bottom]
    const at = anchor ? sorted.findIndex((record) => recordIdentity(record) === recordIdentity(anchor)) : -1
    const cut = at === -1 ? sorted.length : at + 1
    const merged = [...sorted.slice(0, cut), ...created, ...sorted.slice(cut)]

    clearCopyMark()
    const applied = await writeDevelopmentRecords(merged.map((record, index) => ({ ...record, sortOrder: index })))
    if (applied) pushUndoEntry(before, applied)
    setRange(null)
    notify(`${created.length}개 행을 아래에 삽입했습니다.${skippedOwnerCells ? ` 담당 ${skippedOwnerCells}칸은 받을 수 없는 값이라 현재 담당으로 두었습니다.` : ""}`)
  }

  const selectedRows = (): DevRecord[] => rect ? filtered.slice(rect.top, rect.bottom + 1) : []

  const linkTargetRows = (): DevRecord[] => {
    const rows = selectedRows()
    if (!rect || !range || rect.top !== rect.bottom || rect.left !== rect.right || range.focus.col !== "styleNo") return rows
    const styleNo = rows[0]?.styleNo.trim()
    return styleNo ? filtered.filter((record) => record.styleNo.trim() === styleNo) : rows
  }

  const costTargetRows = (): DevRecord[] => linkTargetRows().filter(isDomesticCostRecord)

  const openCostSheet = () => {
    const rows = costTargetRows()
    if (rows.length) setCostRows(rows)
  }

  const openCostSheetByRowId = (rowId: string) => {
    const row = useAppStore.getState().records.find((record) => recordIdentity(record) === rowId)
    if (row && isDomesticCostRecord(row) && isCompletedFlNo(row.flNo)) setCostRows([row])
  }

  const applyCostRef = async (rowKey: string, ref: NonNullable<DevTechnical["costRef"]>) => {
    const before = useAppStore.getState().records
    const next = before.map((record) => recordIdentity(record) === rowKey ? { ...record, tech: { ...record.tech, costRef: ref } } : record)
    const applied = await writeDevelopmentRecords(next, false, "edit")
    if (applied) pushUndoEntry(before, applied)
  }

  const unlinkSelectedRequests = async () => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    const rows = linkTargetRows().filter((row) => row.tech?.requestLink)
    if (!rows.length || !window.confirm(`선택한 ${rows.length}행의 DEVELOPMENT REQUEST 연결을 해제할까요? 입력한 값은 그대로 둡니다.`)) return
    const before = useAppStore.getState().records
    const { next, removed } = removeRequestLinks(before, new Set(rows.map(recordIdentity)))
    const applied = await writeDevelopmentRecords(next, false, "edit")
    if (applied) pushUndoEntry(before, applied)
    notify(`${removed}행 연결을 해제했습니다.`)
  }

  /** 가리키는 요청 옵션이 사라진 연결. 그대로 두면 그 행이 요청 쪽 후보에서 사라진다(R314). */
  const brokenLinkRows = useMemo(() => records.filter((record) => resolveRequestLink(requestIndex, record) === "missing"), [records, requestIndex])
  const clearBrokenRequestLinks = async () => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    if (!brokenLinkRows.length) return
    if (!window.confirm(`가리키는 요청 옵션이 사라진 연결 ${brokenLinkRows.length}건을 끊을까요?\n담당과 무관하게 전체에서 정리합니다. 행과 입력한 값은 그대로 둡니다.`)) return
    const before = useAppStore.getState().records
    const { next, removed } = removeRequestLinks(before, new Set(brokenLinkRows.map(recordIdentity)))
    const applied = await writeDevelopmentRecords(next, false, "edit")
    if (applied) pushUndoEntry(before, applied)
    notify(`끊어진 연결 ${removed}건을 정리했습니다.`)
  }

  /**
   * 선택 행을 복제해 아래에 세운다(R383, R384, 2026-11-04 박향근 확정). N차 재작업 자리다.
   *
   * 클립보드를 거치지 않으므로 TSV에 안 담기는 값(ORIGINAL 분석, 실측 물성)까지 따라온다.
   * 신규 작지를 복붙으로 넣는 길은 `복사한 행 삽입`이고 그쪽은 스케줄을 그대로 가져간다.
   * 업체와 스펙은 남기고 **날짜와 결과는 비운다.** 무엇을 만드는지만 가져오는 것이다.
   * - `flNo`: 번호는 원장에서 하나뿐이다. 복제하면 창고와 원장이 같은 번호를 두 행에서 본다.
   * - `receivedDate`, `sampleDates`: 새 행은 아직 받은 것이 없다.
   * - `requestLink`: 한 요청 옵션에는 DD 행 하나만 붙는다. 복제하면 요청 쪽 후보에서 사라진다.
   * - `costRef`: 원가계산서 포인터다. 계산하지 않은 행이 남의 계산서를 가리키면 안 된다.
   * - `optionProgress`: 옵션 완료 집계값이다.
   * `devStatus`는 `진행중`으로 되돌린다. 완료·DROP 행을 복제해 그 상태가 따라오면
   * HOME 카드와 주간 보고가 하지도 않은 건을 센다.
   */
  const duplicateSelectedRows = async () => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    const rows = selectedRows()
    if (!rows.length) { notify("복제할 행을 고르세요."); return }

    const created = rows.map((row) => {
      const blank = createBlankDevRecord(row.owner)
      const tech = structuredClone(row.tech ?? {}) as DevTechnical
      // 값 없는 키를 남기지 말고 지운다. Firestore 가 `undefined` 가 든 문서를 거부한다(R340).
      delete tech.requestLink
      delete tech.costRef
      delete tech.sampleDates
      delete tech.optionProgress
      // FDS/YDS 요청서의 BODY 값. 표에 없는 숨은 값이라 사람이 보고 고칠 수 없다.
      // 물려받으면 요청서에 같은 BODY 가 두 줄 나간다. 지우면 `bodyLabel` 이 `opt` 로 다시 만든다.
      delete tech.bodyNo
      delete tech.intakeSource
      // 공정 일정은 가져오지 않는다(R384). 아직 안 한 공정을 완료로 세면 안 된다.
      delete tech.processDates
      return {
        ...row,
        tech,
        flNo: "",
        receivedDate: "",
        devStatus: "진행중",
        // 납기와 접수일도 새로 받는다. 납기가 비면 원사 입고일 잠금(R376)에도 안 걸려
        // 복제 직후 바로 칠 수 있다.
        dueDate: "",
        requestDate: blank.requestDate,
        // 새 행의 고유 식별자. 원본과 같은 `_src` 를 쓰면 두 행이 한 행으로 취급된다.
        _src: blank._src,
      }
    })

    const before = useAppStore.getState().records
    const rank = rankOf(before)
    const sorted = [...before].sort((a, b) => (rank.get(recordIdentity(a)) ?? 0) - (rank.get(recordIdentity(b)) ?? 0))
    const anchor = rows[rows.length - 1]
    const anchorIndex = sorted.findIndex((record) => recordIdentity(record) === recordIdentity(anchor))
    const at = anchorIndex === -1 ? sorted.length : anchorIndex + 1
    const merged = [...sorted.slice(0, at), ...created, ...sorted.slice(at)]

    clearCopyMark()
    const applied = await writeDevelopmentRecords(merged.map((record, index) => ({ ...record, sortOrder: index })))
    if (applied) pushUndoEntry(before, applied)
    const first = displayedColumns[0], last = displayedColumns[displayedColumns.length - 1]
    if (first && last) {
      const firstCell = { row: recordIdentity(created[0]), col: first.id }
      setRange({ anchor: firstCell, focus: { row: recordIdentity(created[created.length - 1]), col: last.id } })
      scrollCellIntoView(firstCell)
    }
    notify(`${created.length}개 행을 복제했습니다. 날짜는 새로 적습니다.`)
  }

  const insertBlankRows = async (position: "above" | "below") => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    if (!rect) return
    const count = Math.max(1, rect.bottom - rect.top + 1)
    const blankOwner = owner === ALL ? "" : owner
    const created = Array.from({ length: count }, () => createEmptyGridRecord(blankOwner))
    const before = useAppStore.getState().records
    const rank = rankOf(before)
    const sorted = [...before].sort((a, b) => (rank.get(recordIdentity(a)) ?? 0) - (rank.get(recordIdentity(b)) ?? 0))
    const anchor = filtered[position === "above" ? rect.top : rect.bottom]
    const anchorIndex = anchor ? sorted.findIndex((record) => recordIdentity(record) === recordIdentity(anchor)) : -1
    const at = anchorIndex === -1 ? sorted.length : anchorIndex + (position === "below" ? 1 : 0)
    const merged = [...sorted.slice(0, at), ...created, ...sorted.slice(at)]
    clearCopyMark()
    const applied = await writeDevelopmentRecords(merged.map((record, index) => ({ ...record, sortOrder: index })))
    if (applied) pushUndoEntry(before, applied)
    const first = displayedColumns[0], last = displayedColumns[displayedColumns.length - 1]
    if (first && last) {
      const firstCell = { row: recordIdentity(created[0]), col: first.id }
      setRange({ anchor: firstCell, focus: { row: recordIdentity(created[created.length - 1]), col: last.id } })
      scrollCellIntoView(firstCell)
    }
    notify(`${created.length}개 빈 행을 ${position === "above" ? "위" : "아래"}에 삽입했습니다.`)
  }

  const appendBlankRows = async (count: number) => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    const blankOwner = owner === ALL ? "" : owner
    const created = Array.from({ length: count }, () => createEmptyGridRecord(blankOwner))
    clearCopyMark()
    await commitRecords((records) => {
      const rank = rankOf(records)
      const sorted = [...records].sort((a, b) => (rank.get(recordIdentity(a)) ?? 0) - (rank.get(recordIdentity(b)) ?? 0))
      return [...sorted, ...created].map((record, index) => ({ ...record, sortOrder: index }))
    })
    const first = displayedColumns[0], last = displayedColumns[displayedColumns.length - 1]
    if (first && last) {
      const lastCell = { row: recordIdentity(created[created.length - 1]), col: first.id }
      setRange({ anchor: { row: recordIdentity(created[0]), col: first.id }, focus: { row: lastCell.row, col: last.id } })
      scrollCellIntoView(lastCell)
    }
    notify(`${created.length}개 빈 행을 목록 아래에 추가했습니다.`)
  }

  const appendPastedRows = async (nativeText?: string) => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    const text = nativeText ?? await clipboardText()
    if (!text) { notify("삽입할 내용이 없습니다."); return }
    const copiedRows = rowCopyRef.current && clipRef.current?.text === text ? rowCopyRef.current : null
    const grid = copiedRows ? null : parseTsvGrid(text)
    const blankOwner = owner === ALL ? "" : owner
    let skippedOwnerCells = 0
    const created = copiedRows ? copiedRows.map(cloneRowForInsert) : (grid ?? []).map((line) => {
      let draft = createBlankDevRecord(blankOwner)
      line.forEach((value, index) => {
        const column = displayedColumns[index]
        if (!column || isFixedColumn(column)) return
        const allowed = allowedFor(column, optionsById)
        if (column.id === "owner" && !isBulkAcceptableCellValue(column, value, allowed)) { skippedOwnerCells += 1; return }
        draft = updateRecordCell(draft, column, value, allowed)
      })
      return draft
    })
    if (!created.length) return
    if (grid && !confirmCopiedRows(created.length, grid, true)) return
    // 복사를 살려 둔다. 지우면 두 번째 Ctrl+V 가 TSV 경로로 떨어져 날짜가 딸려 들어간다.
    await commitRecords((records) => {
      const rank = rankOf(records)
      const sorted = [...records].sort((a, b) => (rank.get(recordIdentity(a)) ?? 0) - (rank.get(recordIdentity(b)) ?? 0))
      return [...sorted, ...created].map((record, index) => ({ ...record, sortOrder: index }))
    })
    const first = displayedColumns[0], last = displayedColumns[displayedColumns.length - 1]
    if (first && last) {
      const lastCell = { row: recordIdentity(created[created.length - 1]), col: first.id }
      setRange({ anchor: { row: recordIdentity(created[0]), col: first.id }, focus: { row: lastCell.row, col: last.id } })
      scrollCellIntoView(lastCell)
    }
    setBottomFocus(false)
    const message = `${created.length}개 행을 아래에 추가했습니다`
    if (copiedRows) flashNotify(message)
    else notify(`${message}.${skippedOwnerCells ? ` 담당 ${skippedOwnerCells}칸은 받을 수 없는 값이라 현재 담당으로 두었습니다.` : ""}`)
  }

  const requestDeleteSelectedRows = () => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    const rows = selectedRows()
    if (rows.length) setConfirmDelete(rows)
  }

  const buildCopyText = (cut = false): string | null => {
    if (cut && !editEnabled) { notify(editDeniedMessage); return null }
    if (!rect) return null
    // Ctrl+클릭으로 더한 영역이 있으면 엑셀 규칙(같은 열은 위아래, 같은 행은 좌우)으로 합친다. 잘라내기는 한 영역만.
    if (extraRects.length && cut) { notify("여러 영역은 잘라낼 수 없습니다. 복사를 쓰세요."); return null }
    const text = extraRects.length ? combineRangeTsv(allRects, rangeToTsv) : rangeToTsv(rect)
    if (text === null) { notify(MULTI_RANGE_COPY_BLOCKED); return null }
    rowCopyRef.current = !extraRects.length && rect.left === 0 && rect.right === displayedColumns.length - 1
      ? filtered.slice(rect.top, rect.bottom + 1).map((row) => structuredClone(row))
      : null
    clipRef.current = { text, cut, inOs: false }
    cutRangeRef.current = cut ? { ...rect } : null
    setCopyMark({ ...rect })
    const count = allRects.reduce((sum, area) => sum + (area.bottom - area.top + 1) * (area.right - area.left + 1), 0)
    flashNotify(cut ? `${count}개 셀 잘라내기` : `${count}개 셀 복사`)
    return text
  }

  const copyRange = async (cut = false) => {
    const text = buildCopyText(cut)
    if (text === null) return
    try {
      await navigator.clipboard.writeText(text)
      if (clipRef.current?.text === text) clipRef.current.inOs = true
    } catch {
      notify("브라우저 클립보드에 넣지 못했습니다. 이 화면 안에서는 붙여넣을 수 있습니다.")
      if (clipRef.current?.text === text) clipRef.current.inOs = false
    }
  }

  /** 선택 영역의 편집 가능한 셀을 비운다(수식·대장연결 열은 건너뛴다). Ctrl+클릭으로 더한 영역도 함께 비운다. */
  const clearRange = async () => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    if (!allRects.length) return
    const edits = new Map<string, DevRecord>()
    for (const area of allRects) {
      for (let r = area.top; r <= area.bottom; r += 1) {
        const record = filtered[r]
        if (!record) continue
        const identity = recordIdentity(record)
        let draft = edits.get(identity) ?? record
        for (let c = area.left; c <= area.right; c += 1) {
          const column = displayedColumns[c]
          if (!column || isLockedCell(record, column, isAdmin)) continue
          draft = updateRecordCell(draft, column, "")
        }
        if (draft !== record) edits.set(identity, draft)
      }
    }
    if (!edits.size) return
    await commitRecords((records) => records.map((record) => edits.get(recordIdentity(record)) ?? record))
    notify("선택 영역을 비웠습니다.")
  }

  const clipboardText = async (): Promise<string> => {
    const mine = clipRef.current
    if (mine && !mine.inOs) return mine.text
    try { const os = await navigator.clipboard.readText(); if (os) return os } catch { /* 권한 없음 */ }
    return mine?.text ?? ""
  }

  const pasteRange = async (nativeText?: string) => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    if (!rect) return
    const text = nativeText ?? await clipboardText()
    if (!text) { notify("붙여넣을 내용이 없습니다.") ; return }

    const grid = parseTsvGrid(text)
    // 여러 영역에는 한 칸 값만 붙인다. 모든 선택 칸에 같은 값을 채운다(엑셀과 같다).
    if (extraRects.length) {
      if (grid.length !== 1 || grid[0].length !== 1) { notify("여러 영역에는 한 칸 값만 붙여넣을 수 있습니다."); return }
      const value = grid[0][0]
      let targets = 0
      for (const area of allRects) {
        for (let r = area.top; r <= area.bottom; r += 1) {
          const record = filtered[r]
          if (!record) continue
          for (let c = area.left; c <= area.right; c += 1) {
            const column = displayedColumns[c]
            if (!column || isLockedCell(record, column, isAdmin)) continue
            if (!isBulkAcceptableCellValue(column, value, allowedFor(column, optionsById))) continue
            targets += 1
          }
        }
      }
      if (!targets) { notify("붙여넣을 수 있는 셀이 없습니다."); return }
      const label = value.length > 20 ? `${value.slice(0, 20)}…` : value
      if (!window.confirm(`떨어진 영역 ${allRects.length}곳 ${targets}개 셀을 "${label}"로 채웁니다. 계속할까요?`)) return
      const multiEdits = new Map<string, DevRecord>()
      let filled = 0
      let invalid = 0
      for (const area of allRects) {
        for (let r = area.top; r <= area.bottom; r += 1) {
          const record = filtered[r]
          if (!record) continue
          const identity = recordIdentity(record)
          const base = multiEdits.get(identity) ?? record
          let draft = base
          for (let c = area.left; c <= area.right; c += 1) {
            const column = displayedColumns[c]
            if (!column || isLockedCell(record, column, isAdmin)) continue
            if (!isBulkAcceptableCellValue(column, value, allowedFor(column, optionsById))) { invalid += 1; continue }
            const next = updateRecordCell(draft, column, value, allowedFor(column, optionsById))
            if (next !== draft) { draft = next; filled += 1 }
          }
          if (draft !== base) multiEdits.set(identity, draft)
        }
      }
      if (!multiEdits.size) { notify("붙여넣을 수 있는 셀이 없습니다."); return }
      await commitRecords((records) => records.map((record) => multiEdits.get(recordIdentity(record)) ?? record))
      notify(invalid
        ? `${filled}개 셀에 붙여넣었습니다. 형식이 맞지 않는 ${invalid}칸은 건너뛰었습니다.`
        : `${filled}개 셀에 붙여넣었습니다.`)
      return
    }
    const cut = clipRef.current?.cut ? cutRangeRef.current : null
    const edits = new Map<string, DevRecord>()
    const put = (record: DevRecord, draft: DevRecord) => { if (draft !== record) edits.set(recordIdentity(record), draft) }

    // 잘라내기 원본을 먼저 비운다(원본과 대상이 겹쳐도 값이 남지 않게).
    if (cut) {
      for (let r = cut.top; r <= cut.bottom; r += 1) {
        const record = filtered[r]
        if (!record) continue
        let draft = edits.get(recordIdentity(record)) ?? record
        for (let c = cut.left; c <= cut.right; c += 1) {
          const column = displayedColumns[c]
          if (!column || isLockedCell(record, column, isAdmin)) continue
          draft = updateRecordCell(draft, column, "")
        }
        put(record, draft)
      }
    }

    const gridHeight = grid.length
    const gridWidth = Math.max(...grid.map((row) => row.length))
    const selectionHeight = rect.bottom - rect.top + 1
    const selectionWidth = rect.right - rect.left + 1
    const repeat = !cut && selectionHeight >= gridHeight && selectionWidth >= gridWidth
      && selectionHeight % gridHeight === 0 && selectionWidth % gridWidth === 0
    const targetHeight = repeat ? selectionHeight : gridHeight
    const targetWidth = repeat ? selectionWidth : gridWidth
    let skipped = 0
    let invalid = 0
    let filled = 0
    for (let r = 0; r < targetHeight; r += 1) {
      const record = filtered[rect.top + r]
      if (!record) break
      let draft = edits.get(recordIdentity(record)) ?? record
      for (let c = 0; c < targetWidth; c += 1) {
        const column = displayedColumns[rect.left + c]
        if (!column) break
        if (isLockedCell(record, column, isAdmin)) { skipped += 1; continue }
        const raw = grid[r % gridHeight][c % gridWidth] ?? ""
        if (!isBulkAcceptableCellValue(column, raw, allowedFor(column, optionsById))) { invalid += 1; continue }
        draft = updateRecordCell(draft, column, raw, allowedFor(column, optionsById))
        filled += 1
      }
      put(record, draft)
    }
    if (!edits.size) { notify("붙여넣을 수 있는 셀이 없습니다.") ; return }

    await commitRecords((records) => records.map((record) => edits.get(recordIdentity(record)) ?? record))
    clipRef.current = clipRef.current ? { ...clipRef.current, cut: false } : null
    cutRangeRef.current = null
    if (cut) clearCopyMark()
    const invalidMessage = invalid ? ` 형식이 맞지 않는 ${invalid}칸은 건너뛰었습니다.` : ""
    notify((repeat
      ? skipped ? `${filled}개 셀에 붙여넣었습니다. (수정 불가 ${skipped}개 제외)` : `${filled}개 셀에 붙여넣었습니다.`
      : skipped ? `붙여넣기 완료 · 수정 불가 ${skipped}칸 제외` : "붙여넣기 완료") + invalidMessage)
  }

  /** 우클릭: 선택 밖 셀이면 그 셀을 먼저 선택하고 메뉴를 연다(엑셀과 동일). */
  const openCellMenu = (event: ReactMouseEvent<HTMLTableCellElement>, rowId: string, colId: string) => {
    event.preventDefault()
    const rowIdx = rowIndexOf.get(rowId)
    const colIdx = colIndexOf.get(colId)
    const inside = rect !== null && rowIdx !== undefined && colIdx !== undefined
      && rowIdx >= rect.top && rowIdx <= rect.bottom && colIdx >= rect.left && colIdx <= rect.right
    if (!inside) setCellAnchor(rowId, colId)
    setMenu({ x: event.clientX, y: event.clientY, kind: "cells", cell: { row: rowId, col: colId } })
  }

  /**
   * 되돌리기와 다시실행의 공통 적용(R338).
   *
   * **전부 아니면 전부다.** 묶음 안에 한 행이라도 현재 값이 그 작업의 결과와 다르면
   * 그사이 다른 사람이 고친 것이라 아무것도 건드리지 않는다. 부분 적용을 허용하면
   * 잘라내기와 행 이동처럼 여러 행이 한 몸인 작업이 절반만 되돌아가 순서가 깨진다.
   *
   * 한계: 아직 스냅샷으로 받지 못한 팀원의 같은 행 수정은 이 검사로 못 잡는다.
   * 완전한 보장은 서버 트랜잭션에서 기대값을 확인해야 한다(별도 건).
   */
  const applyUndoEntry = async (entry: UndoEntry, direction: "undo" | "redo"): Promise<boolean> => {
    const current = useAppStore.getState().records
    const byKey = new Map(current.map((record) => [recordIdentity(record), record]))
    const expectOf = (row: UndoRow) => direction === "undo" ? row.after : row.before
    const targetOf = (row: UndoRow) => direction === "undo" ? row.before : row.after

    const conflicts = entry.rows.filter((row) => {
      const expect = expectOf(row)
      const now = byKey.get(row.key) ?? null
      if (expect === null) return now !== null
      if (now === null) return true
      return JSON.stringify(now) !== JSON.stringify(expect)
    })
    if (conflicts.length) {
      notify(`${conflicts.length}행을 그사이 다른 사람이 고쳐 되돌리지 않았습니다.`)
      return false
    }

    const removals = new Set(entry.rows.filter((row) => targetOf(row) === null).map((row) => row.key))
    const replacements = new Map(entry.rows
      .filter((row) => targetOf(row) !== null)
      .map((row) => [row.key, targetOf(row)!]))
    const kept = current
      .filter((record) => !removals.has(recordIdentity(record)))
      .map((record) => replacements.get(recordIdentity(record)) ?? record)
    // 되살린 행은 뒤에 붙인다. 화면 순서는 sortOrder가 정한다.
    const restored = [...replacements.entries()]
      .filter(([key]) => !byKey.has(key))
      .map(([, record]) => record)
    const applied = await writeDevelopmentRecords([...kept, ...restored], false, "revert")
    return applied !== null
  }

  const undoLast = async () => {
    const entry = undoStack[undoStack.length - 1]
    if (!entry) return
    // 실패하면 스택을 움직이지 않는다. 충돌을 정리한 뒤 다시 누를 수 있어야 한다.
    if (!await applyUndoEntry(entry, "undo")) return
    setUndoStack((stack) => stack.slice(0, -1))
    setRedoStack((stack) => [...stack, entry].slice(-50))
    notify(`${entry.rows.length}행을 되돌렸습니다.`)
  }

  const redoLast = async () => {
    const entry = redoStack[redoStack.length - 1]
    if (!entry) return
    if (!await applyUndoEntry(entry, "redo")) return
    setRedoStack((stack) => stack.slice(0, -1))
    setUndoStack((stack) => [...stack, entry].slice(-50))
    notify(`${entry.rows.length}행을 다시 실행했습니다.`)
  }

  const onKey = (event: KeyboardEvent) => {
    if (event.isComposing) return
    // 인라인 편집기·모달 입력 중에는 표 단축키를 가로채지 않는다.
    if (clipboardTargetBlocked()) return
    const mod = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()

    if (mod && key === "h") { event.preventDefault(); if (!editEnabled) { notify(editDeniedMessage); return }; setReplaceScope(rect ? "selection" : "all"); setReplaceOpen(true); return }
    if (mod && key === "c") { nativeClipPendingRef.current = "copy"; setTimeout(() => { if (nativeClipPendingRef.current === "copy") { nativeClipPendingRef.current = null; void copyRange() } }, 0); return }
    if (mod && key === "x") { nativeClipPendingRef.current = "cut"; setTimeout(() => { if (nativeClipPendingRef.current === "cut") { nativeClipPendingRef.current = null; void copyRange(true) } }, 0); return }
    if (mod && key === "v") { nativeClipPendingRef.current = "paste"; setTimeout(() => { if (nativeClipPendingRef.current === "paste") { nativeClipPendingRef.current = null; if (rect) void pasteRange(); else if (bottomFocus) void appendPastedRows() } }, 0); return }
    if (mod && key === "d") { event.preventDefault(); void fillDown(); return }
    if (mod && key === "z" && event.shiftKey) { event.preventDefault(); void redoLast(); return }
    if (mod && key === "z") { event.preventDefault(); void undoLast(); return }
    if (mod && key === "y") { event.preventDefault(); void redoLast(); return }
    if (mod && key === "f") { event.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); return }
    if (mod && key === "a") {
      event.preventDefault()
      const firstRow = filtered[0], lastRow = filtered[filtered.length - 1]
      const firstCol = displayedColumns[0], lastCol = displayedColumns[displayedColumns.length - 1]
      if (!firstRow || !lastRow || !firstCol || !lastCol) return
      setRange({ anchor: { row: recordIdentity(firstRow), col: firstCol.id }, focus: { row: recordIdentity(lastRow), col: lastCol.id } })
      return
    }
    if (mod && key === ";") {
      event.preventDefault()
      if (!editEnabled) { notify(editDeniedMessage); return }
      const focus = range?.focus
      const rowIndex = focus ? rowIndexOf.get(focus.row) : undefined
      const colIndex = focus ? colIndexOf.get(focus.col) : undefined
      const record = rowIndex === undefined ? undefined : filtered[rowIndex]
      const column = colIndex === undefined ? undefined : displayedColumns[colIndex]
      if (!record || !column) return
      if (!column.date) { notify("날짜 열에서만 오늘 날짜를 넣습니다."); return }
      if (isLockedCell(record, column, isAdmin)) { notify("고칠 수 없는 칸입니다."); return }
      const now = new Date()
      // 저장 형식은 `YYYY-MM-DD` 이고 **로컬 날짜**다. `toISOString()` 을 쓰지 말 것.
      // 그 값은 UTC 라 한국(UTC+9)에서는 오전 9시 전에 어제 날짜가 들어간다.
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
      void commitCell(record, column, today)
      return
    }
    if (event.key === "Escape") {
      // 편집기가 열려 있으면 그것부터 닫고 선택 범위는 지킨다. 엑셀과 같다.
      // 편집기 안에 포커스가 있으면 이 줄까지 오지 않는다. `onKey` 앞가리개가 막는다.
      // 날짜 셀에서 달력을 열면 포커스가 트리거 `<button>` 으로 가서 그 가리개에 안 걸린다.
      if (editCell) { clearCopyMark(); cancelCellEdit(); return }
      clearCopyMark(); setRange(null); setMenu(null); setFocusedRowId(null)
      return
    }
    if (event.key === "Delete" || event.key === "Backspace") { if (rect) { event.preventDefault(); void clearRange() }; return }
    if (mod && event.code === "Space") { if (range) { event.preventDefault(); selectWholeColumn(range.focus.col, event.shiftKey) }; return }
    if (event.shiftKey && event.code === "Space") { if (range) { event.preventDefault(); selectWholeRow(range.focus.row) }; return }
    if (event.key.startsWith("Arrow")) {
      event.preventDefault()
      const arrow = event.key.slice(5) as "Up" | "Down" | "Left" | "Right"
      // Ctrl+방향키는 데이터 블록 끝으로 간다(R457). 그냥 방향키는 한 칸이다.
      moveSelection(mod ? `block${arrow}` as CellMove : arrow.toLowerCase() as CellMove, event.shiftKey)
      return
    }
    // Home·End 는 그 행의 양 끝 칸, Ctrl 을 함께 누르면 표의 양 끝 칸이다. 엑셀과 같다(R456).
    // 방향키와 같이 Shift 를 누르면 선택이 거기까지 넓어진다.
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault()
      const home = event.key === "Home"
      moveSelection(mod ? (home ? "sheetStart" : "sheetEnd") : (home ? "rowStart" : "rowEnd"), event.shiftKey)
      return
    }
    if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault()
      moveSelection(event.key === "PageUp" ? "pageUp" : "pageDown", event.shiftKey)
      return
    }
    if (event.key === "Tab") { event.preventDefault(); moveSelection(event.shiftKey ? "left" : "right", false, true); return }
    if (event.key === "Enter") {
      if (copyMark && editEnabled && rect && !event.shiftKey) {
        event.preventDefault()
        void (async () => {
          try { await pasteRange() }
          finally {
            clearCopyMark()
            clipRef.current = null
            cutRangeRef.current = null
          }
        })()
        return
      }
      event.preventDefault()
      moveSelection(event.shiftKey ? "up" : "down")
      return
    }
    if (event.key === "F2") { if (range) { event.preventDefault(); beginCellEdit(range.focus) }; return }
    if (event.key.length === 1 && !mod && !event.altKey && range) {
      event.preventDefault()
      beginCellEdit(range.focus, event.key)
    }
  }
  // 핸들러는 매 렌더 최신으로 바뀌지만, 리스너 등록·해제는 1회만 한다(매 렌더 재등록은 비용이 크다).
  const keyHandlerRef = useRef(onKey)
  keyHandlerRef.current = onKey
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandlerRef.current(event)
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [])
  const clipboardHandlerRef = useRef({ buildCopyText, pasteRange, appendPastedRows, hasRect: Boolean(rect), bottomFocus })
  clipboardHandlerRef.current = { buildCopyText, pasteRange, appendPastedRows, hasRect: Boolean(rect), bottomFocus }
  useEffect(() => attachGridClipboard({
    onCopy: (cut) => {
      nativeClipPendingRef.current = null
      const text = clipboardHandlerRef.current.buildCopyText(cut)
      if (text !== null && clipRef.current) clipRef.current.inOs = true
      return text
    },
    onPaste: (text) => {
      nativeClipPendingRef.current = null
      if (clipboardHandlerRef.current.hasRect) void clipboardHandlerRef.current.pasteRange(text)
      else if (clipboardHandlerRef.current.bottomFocus) void clipboardHandlerRef.current.appendPastedRows(text)
      else return false
      return true
    },
  }), [])

  const showAllGroups = () => {
    setOpenGroups({ request: true, original: true, detail: true, schedule: true, gdProcess: true, result: true, data: true, history: true, ledger: true, cost: true })
  }

  const resetAttach = () => { setAttached(null); setAttachError(null); setAttaching(false) }
  const openEditor = (record: DevRecord) => { setEditing(structuredClone(record)); cancelCellEdit() }
  // 관리자가 아니면 담당 칸을 본인 이름으로 채워 연다(가안). 저장할 때 한 번 더 확인한다.
  const openNew = () => { setIntake([createBlankDevRecord(isAdmin ? "" : myName)]); setIntakeOpt(0); setIntakeError(null); setIntakeNotice(null); setIntakeRequest(null); resetAttach() }
  const closeEditor = () => { setEditing(null) }
  const closeIntake = () => { setIntake(null); setIntakeOpt(0); setIntakeError(null); setIntakeRequest(null); setRequestPickerOpen(false); resetAttach() }

  // 접수 모드: REQUEST·ORIGINAL·담당·Style 은 옵션 공통, DETAIL·SCHEDULE 은 옵션별.
  const sharedDraft = intake ? intake[0] : null
  const optionDraft = intake ? intake[Math.min(intakeOpt, intake.length - 1)] : null
  const requestSuggestion = useMemo(() => intakeRequest || !sharedDraft?.styleNo ? null
    : requestCandidates(requests, records, sharedDraft.styleNo, "", false).find((candidate) => candidate.exact && candidate.unlinked > 0) ?? null,
  [intakeRequest, records, requests, sharedDraft?.styleNo])
  const changeShared = (next: DevRecord) => setIntake((recs) => (recs ? recs.map((r) => applySharedFields(next, r)) : recs))
  const changeOptionAt = (index: number, next: DevRecord, column?: MasterColumn) => setIntake((recs) => {
    if (!recs) return recs
    const current = recs[index]
    // 맨 윗줄의 공정 완료일은 아래 줄로 함께 내려간다. 한 작지의 옵션은 대개 같은 날 끝난다.
    // 아래에서 따로 고친 줄은 건드리지 않는다. 윗줄의 예전 값을 그대로 들고 있던 줄만 따라간다.
    if (index === 0 && current && column && INTAKE_FILLDOWN_IDS.has(column.id)) {
      const before = String(column.value(current, null) ?? "")
      const after = String(column.value(next, null) ?? "")
      if (before !== after) return recs.map((record, i) => {
        if (i === 0) return next
        return String(column.value(record, null) ?? "") === before ? updateRecordCell(record, column, after, allowedFor(column, optionsById)) : record
      })
    }
    return recs.map((record, i) => (i === index ? next : record))
  })
  const addOption = () => setIntake((recs) => {
    if (!recs) return recs
    const next = [...recs, applySharedFields(recs[0], createBlankDevRecord())]
    setIntakeOpt(next.length - 1)
    return next
  })
  const removeOption = (index: number) => setIntake((recs) => {
    if (!recs || recs.length <= 1) return recs
    const next = recs.filter((_, i) => i !== index)
    setIntakeOpt((cur) => Math.max(0, Math.min(cur, next.length - 1)))
    return next
  })

  const onAttachFile = async (file: File | undefined) => {
    if (!file) return
    setAttaching(true); setAttachError(null)
    try {
      const z = await parseZaji(file)
      // 요청에서 먼저 가져온 접수면 작지는 옵션만 얹는다(R425, 2026-11-12 박향근 확정).
      // DD 는 대개 작지가 나온 뒤에 쓰므로 요청 불러오기와 작지 첨부가 거의 같은 시점이다.
      // 그때마다 연결이 끊기면 보드와 DD 가 갈라진다. 요청 없이 작지부터 넣는 길은 예전 그대로다.
      const base = intake
      if (intakeRequest && base && base.length > 0 && z.options.length > 0) {
        const paired = Math.min(base.length, z.options.length)
        const merged = base.map((record, index) => (index < paired ? applyZajiOption(fillZajiHeaderBlanks(record, z), z, index) : record))
        // 작지 옵션이 더 많으면 행으로 더한다. 그 행에는 짝이 될 의뢰 옵션이 없어 연결을 달지 않는다.
        const extra = z.options.slice(paired).map((_, offset) => {
          const seed = applySharedFields(merged[0], createBlankDevRecord(merged[0].owner))
          const { requestLink: _unlinked, ...techWithoutLink } = seed.tech ?? {}
          return applyZajiOption(fillZajiHeaderBlanks({ ...seed, tech: techWithoutLink }, z), z, paired + offset)
        })
        const leftover = base.length - paired
        setAttached(z); setIntake([...merged, ...extra]); setIntakeOpt(0)
        setIntakeNotice([
          `작업지시서 옵션 ${paired}건을 접수 옵션에 반영했습니다. DEVELOPMENT REQUEST 연결은 그대로 둡니다.`,
          extra.length ? `작지 옵션 ${extra.length}건은 짝이 없어 행으로 더했습니다. 그 행에는 요청 연결이 없습니다.` : "",
          leftover ? `접수 옵션 ${leftover}건은 작지에 짝이 없어 그대로 두었습니다.` : "",
        ].filter(Boolean).join(" "))
      } else {
        const recs = z.options.length ? z.options.map((_, index) => zajiToRecord(z, index)) : [applyZajiHeader(createBlankDevRecord(), z)]
        setAttached(z); setIntake(recs); setIntakeOpt(0); setIntakeRequest(null); setIntakeNotice(null)
        setIntakeError("작업지시서를 첨부해 DEVELOPMENT REQUEST 연결을 해제했습니다.")
      }
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : "작지 파싱에 실패했습니다.")
    } finally {
      setAttaching(false)
      if (zajiInputRef.current) zajiInputRef.current.value = ""
    }
  }
  const [legacyFieldCleanupOpen, setLegacyFieldCleanupOpen] = useState(false)
  const [gdFillOpen, setGdFillOpen] = useState(false)
  const [gdSyncStale, setGdSyncStale] = useState<number | null>(null)
  const [gdSyncAt, setGdSyncAt] = useState("")
  const [gdSyncWritten, setGdSyncWritten] = useState(0)
  const [gdSeenAt, setGdSeenAt] = useState(() => loadViewText(GD_FILL_SEEN_STORAGE_KEY, ""))
  useEffect(() => {
    if (!isAdmin) return
    let active = true
    void readGdSyncStatus().then((status) => {
      if (!active || !status) return
      setGdSyncStale(gdSyncStaleDays(status.collectionLatestInputDate, new Date()))
      setGdSyncAt(status.uploadedAt)
      setGdSyncWritten(status.writtenCount)
      // 이 브라우저에서 한 번도 창을 연 적이 없으면 조용히 기준만 세운다.
      // 그러지 않으면 처음 여는 사람에게 늘 "새 자료"가 떠서 표시가 뜻을 잃는다.
      if (status.uploadedAt) setGdSeenAt((current) => {
        if (current) return current
        saveViewPref(GD_FILL_SEEN_STORAGE_KEY, status.uploadedAt)
        return status.uploadedAt
      })
    }).catch(() => undefined)
    return () => { active = false }
  }, [isAdmin])
  /**
   * 마지막으로 창을 연 뒤 수집이 다시 돌았고 그때 적재된 문서가 있으면 새 자료다(R509).
   * **`writtenCount` 검사를 빼지 말 것.** 수집기는 받아올 것이 없어도 매일 돌면서
   * `uploadedAt` 을 갱신한다. 그것만 보면 날마다 "새 자료"가 떠서 아무도 안 본다.
   */
  const gdFresh = Boolean(gdSyncAt && gdSeenAt && gdSyncAt !== gdSeenAt && gdSyncWritten > 0)
  const openGdFill = () => {
    if (gdSyncAt) { setGdSeenAt(gdSyncAt); saveViewPref(GD_FILL_SEEN_STORAGE_KEY, gdSyncAt) }
    setGdFillOpen(true)
  }
  const legacyFieldCounts = useMemo(() => countLegacyFields(records), [records])
  const loadGdFillPlan = useCallback(() => buildGdFillPlan(
    records,
    GROUP_COLUMNS,
    recordIdentity,
    (record, column) => isLockedCell(record, column, isAdmin),
  ), [isAdmin, records])
  const loadGdSyncStatus = useCallback(() => readGdSyncStatus(), [])
  /**
   * 화면에서 뺀 폐기 열(Wash 폭·중량, 예전 Finish Brush·Chemical)의 저장값만 지운다.
   *
   * **실측→Finish 이관은 여기서 뺐다(2026-12-04). 다시 넣지 말 것.**
   * 그 이관은 실측 칸에 남아 있던 GD Finish Condition 값을 옮기는 일회성 작업이었고
   * 이미 끝났다. 지금 실측 폭·중량에 있는 값은 RDDA 원장에서 가져온 본사 실측값이라
   * 되살리면 **방금 채운 값을 Finish 로 퍼가고 실측을 비운다.** 되돌리는 도구가 된다.
   */
  const applyLegacyFieldCleanup = async () => {
    const counts = countLegacyFields(useAppStore.getState().records)
    await commitRecords((rows) => stripLegacyFields(rows), false, "clear")
    const cleared = counts.washWidth + counts.washWeight + counts.finishBrush + counts.finishChemical
    notify(cleared ? `폐기 열 ${cleared.toLocaleString("ko-KR")}칸을 지웠습니다.` : "지울 것이 없었습니다.")
  }
  /**
   * GD 자료로 DD 빈칸을 채운다(R466, R488).
   *
   * **관리자 전용이다. 담당자에게 열지 말 것**(2026-12-14 박향근 확정). 한 번 누르면
   * 여러 담당의 여러 행을 한꺼번에 덮는 일괄 쓰기라, 행 단위 담당 규칙(R319)으로는
   * 막을 수 없고 되돌리기도 작업 한 걸음에 묶인다. GD 값과 사람이 적은 값이 다를 때
   * 어느 쪽이 맞는지는 사람이 판단할 일이라(R490 공정 칸 사고가 그것이다) 그 판단을
   * 한 사람이 쥔다. 담당자는 「GD 공정」 열 묶음에서 MES 값을 보기만 한다.
   *
   * 게이트가 둘이다. 도구줄 버튼과 대화상자 마운트(`isAdmin`), 그리고 이 함수 앞머리다.
   * **셋 중 하나만 남기지 말 것.** 버튼만 숨기면 쓰기 경로가 그대로 열려 있다.
   */
  const applyGdFill = async (picks: readonly GdFillChange[]) => {
    if (!isAdmin) return
    if (!picks.length) return
    const byRow = new Map<string, GdFillChange[]>()
    for (const pick of picks) {
      const rowPicks = byRow.get(pick.rowId) ?? []
      rowPicks.push(pick)
      byRow.set(pick.rowId, rowPicks)
    }
    const columnById = new Map(GROUP_COLUMNS.map((column) => [column.id, column]))
    let changed = 0
    let skipped = 0
    let rejected = 0
    await commitRecords((rows) => {
      let anyChanged = false
      const next = rows.map((row) => {
        const rowPicks = byRow.get(recordIdentity(row))
        if (!rowPicks) return row
        let edited = row
        for (const pick of rowPicks) {
          const column = columnById.get(pick.columnId)
          if (!column) { rejected += 1; continue }
          const current = column.value(edited, null)
          if (!Object.is(current, pick.before)) { skipped += 1; continue }
          const updated = updateRecordCell(edited, column, String(pick.value))
          if (updated === edited) { rejected += 1; continue }
          edited = updated
          changed += 1
          anyChanged = true
        }
        return edited
      })
      return anyChanged ? next : rows
    }, false, "fill")
    notify(`GD 데이터로 ${changed.toLocaleString("ko-KR")}칸을 채웠습니다. 건너뛴 칸 ${skipped.toLocaleString("ko-KR")}개 · 거부된 칸 ${rejected.toLocaleString("ko-KR")}개`)
  }
  const importRequest = (style: RequestStyle, selectedOptions: RequestOption[]) => {
    const { next, changed } = ensureRequestLineIds(requests)
    if (changed) saveRequests(next)
    const nextStyle = next.find((item) => item.reqId === style.reqId)
    if (!nextStyle) return
    const selectedIds = new Set(selectedOptions.map((option) => option.optId))
    const options = nextStyle.options.filter((option) => selectedIds.has(option.optId))
    // 접수 행의 담당은 불러오는 사람 본인이다(R431). 의뢰의 개발 담당은 둘일 수 있지만
    // DD 행의 담당은 한 사람이다. 관리자는 남의 건도 접수하므로 의뢰 담당이 한 사람이면
    // 그 이름을 쓰고, 둘 이상이면 비워 직접 고르게 한다. 담당은 필수라 비면 저장이 막힌다.
    const developers = ownerNames(nextStyle.developer)
    const intakeOwner = isAdmin ? (developers.length === 1 ? developers[0] : "") : myName.trim()
    const recs = requestToIntakeRecords(nextStyle, options, intakeOwner)
    const hadZaji = Boolean(attached)
    setIntake(recs); setIntakeOpt(0); setIntakeError(null); resetAttach()
    const notices = [
      hadZaji ? "첨부해 둔 작업지시서를 해제했습니다. 작지 값을 쓰려면 요청을 불러온 뒤에 다시 첨부하십시오." : "",
      `옵션 ${recs.length}줄을 만들고 연결했습니다. 원사와 조직, 중량, 염색, FINISH는 작업지시서를 첨부해야 채워집니다.`,
      developers.length > 1
        ? intakeOwner
          ? `의뢰 개발 담당이 ${nextStyle.developer}라 이 행의 담당은 본인(${intakeOwner})으로 넣었습니다. 한 행의 담당은 한 사람입니다.`
          : `의뢰 개발 담당이 ${nextStyle.developer}입니다. 한 행의 담당은 한 사람이라 비워 두었으니 직접 고르십시오.`
        : "",
    ].filter(Boolean)
    setIntakeNotice(notices.length ? notices.join(" ") : null)
    setIntakeRequest({ reqId: nextStyle.reqId, chart: nextStyle.chart, garmentNo: nextStyle.garmentNo })
    setRequestPickerOpen(false)
  }
  const unlinkRequest = () => {
    setIntake((current) => current?.map((record) => {
      if (!record.tech) return record
      const { requestLink: _removed, ...tech } = record.tech
      return { ...record, tech }
    }) ?? current)
    setIntakeRequest(null)
  }
  const saveIntake = async () => {
    if (!intake || !sharedDraft || savingIntake) return
    const intakeColumns = [...INTAKE_CORE, ...INTAKE_REQUEST, ...INTAKE_ORIGINAL]
    const fieldValueOf = (record: DevRecord, id: string) => intakeColumns.find((column) => column.id === id)?.value(record, null)
    const missing = [...INTAKE_REQUIRED_IDS].filter((id) => !String(fieldValueOf(sharedDraft, id) ?? "").trim())
    if (missing.length > 0) {
      setIntakeError(`필수 항목을 입력하세요: ${missing.map((id) => intakeColumns.find((column) => column.id === id)?.label ?? id).join(" · ")}`)
      return
    }
    // 납기는 종류별 칸 둘 중 하나로 받는다(R377). 둘 다 비면 막는다.
    // Due Date가 비면 HOME 스케줄 임박과 지연에서 그 건이 통째로 빠진다.
    if (!String(sharedDraft.dueDate ?? "").trim()) {
      setIntakeError("납기를 입력하세요. 지정 납기나 일반 납기 중 한 칸에 적습니다.")
      return
    }
    // 신규 접수의 담당은 본인 이름만 넣는다. 관리자는 예외다(2026-10-13 박향근 확정, 가안).
    // 남의 이름으로 접수하면 그 사람이 모르는 행이 그 사람 탭에 생긴다(R319와 같은 이유).
    if (!isAdmin && intake.some((record) => !matchesOwnerName(record.owner ?? "", myName))) {
      setIntakeError(myName.trim()
        ? `담당은 본인 이름(${myName})만 넣을 수 있습니다. 다른 담당의 건은 그 담당이나 관리자가 접수합니다.`
        : "계정 이름이 비어 있어 담당을 확인할 수 없습니다. 계정 설정에서 이름을 담당 이름과 같게 맞추십시오.")
      return
    }
    setIntakeError(null)
    const registeredAt = new Date().toISOString()
    const recs = intake.map((record, index) => ({ ...record, opt: String(index + 1), devStatus: "진행중", registeredAt }))
    setSavingIntake(true)
    try {
      const result = await saveDevelopmentIntakeRecords(recs)
      if (!result.added) {
        setIntakeError(`이미 DD MASTER에 등록된 동일 작지·옵션입니다. 중복 ${result.skipped}건은 저장하지 않았습니다.`)
        return
      }
      // 신규 행은 목록 맨 아래에 붙는다. "신규" 표시를 달고 첫 행으로 스크롤해 확인하게 한다.
      setRecentIntakeRows((current) => new Set([...current, ...result.addedIdentities]))
      pendingIntakeScrollRef.current = result.addedIdentities[0] ?? null
      setIntakeNotice(result.skipped
        ? `${result.added}건 신규 · 기존 중복 ${result.skipped}건 제외`
        : `${result.added}건 등록 · 목록 맨 아래에 추가했습니다.`)
      closeIntake()
    } finally {
      setSavingIntake(false)
    }
  }
  const saveEditor = async () => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    if (!editing) return
    await saveDevelopmentRecord(editing, recordIdentity(editing))
    closeEditor()
  }
  const commitCell = async (record: DevRecord, column: MasterColumn, raw: string, move?: CellMove, fillRange = false) => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    const origin = { row: recordIdentity(record), col: column.id }
    cancelCellEdit()
    if (fillRange && allRects.length) {
      const edits = new Map<string, DevRecord>()
      let changed = 0
      // Ctrl+Enter는 Ctrl+클릭으로 더한 영역까지 모든 선택 칸에 같은 값을 넣는다.
      for (const area of allRects) {
        for (let row = area.top; row <= area.bottom; row += 1) {
          const target = filtered[row]
          if (!target) continue
          const identity = recordIdentity(target)
          const base = edits.get(identity) ?? target
          let draft = base
          for (let col = area.left; col <= area.right; col += 1) {
            const targetColumn = displayedColumns[col]
            if (!targetColumn || isLockedCell(target, targetColumn, isAdmin)) continue
            const next = updateRecordCell(draft, targetColumn, raw, allowedFor(targetColumn, optionsById))
            if (next !== draft) { draft = next; changed += 1 }
          }
          if (draft !== base) edits.set(identity, draft)
        }
      }
      if (edits.size) await commitRecords((records) => records.map((item) => edits.get(recordIdentity(item)) ?? item))
      notify(`${changed}개 셀에 같은 값을 입력했습니다.`)
      return
    }
    if (!isAcceptableCellValue(column, raw, allowedFor(column, optionsById))) {
      notify(cellRejectMessage(column, raw))
      if (move) moveSelection(move, false, move === "left" || move === "right", origin)
      return
    }
    const next = updateRecordCell(record, column, raw, allowedFor(column, optionsById))
    if (next !== record) {
      const identity = recordIdentity(record)
      await commitRecords((records) => records.map((item) => recordIdentity(item) === identity ? next : item))
    }
    if (move) moveSelection(move, false, move === "left" || move === "right", origin)
  }

  const [exporting, setExporting] = useState(false)
  const [backupExporting, setBackupExporting] = useState(false)
  const exportBackup = async () => {
    if (backupExporting) return
    setBackupExporting(true)
    try {
      downloadBlob(await buildExcelBackup(), backupFileName("xlsx"))
    } catch {
      notify("엑셀 백업에 실패했습니다.")
    } finally {
      setBackupExporting(false)
    }
  }
  /**
   * 화면에서 보고 있는 순서 그대로 DD 엑셀 양식으로 내보낸다.
   * 시트는 전체현황과 담당별로 나눈다. 접혀 있는 열도 포함해 64열 전부를 쓴다.
   */
  const exportExcel = async () => {
    if (exporting) return
    setExporting(true)
    try {
      // 담당 필터만 걷어내고 화면과 같은 정렬·검색 조건을 그대로 쓴다.
      // 전체현황 시트가 비어 보이지 않게 하되, 소팅한 순서는 화면 그대로 유지한다.
      const query = search.trim().toLowerCase()
      const sortColumn = sortBy ? allColumns.find((column) => column.id === sortBy.col) : undefined
      const base = scoped.filter((record) => {
        if (status !== ALL && (record.devStatus || record.stage) !== status) return false
        if (!query) return true
        const linked = ledgerByRecord.get(recordIdentity(record)) ?? null
        return allColumns.some((column) => String(column.value(record, linked) ?? "").toLowerCase().includes(query))
      }).map((record, index) => ({ record, index }))
        .sort((a, b) => {
          if (sortBy && sortColumn) {
            const left = String(sortColumn.value(a.record, null) ?? "").trim()
            const right = String(sortColumn.value(b.record, null) ?? "").trim()
            if (!left !== !right) return left ? -1 : 1
            const order = KO_COLLATOR_NUMERIC.compare(left, right)
            if (order) return sortBy.dir === "asc" ? order : -order
          }
          return compareManualOrder(a.record, b.record) || a.index - b.index
        })
        .map(({ record }) => record)
      const owners = [...new Set(base.flatMap((record) => ownerNames(record.owner)))]
        .sort((a, b) => KO_COLLATOR.compare(a, b))
      const stamp = new Date().toLocaleDateString("ko-KR")
      const sheets: DdExportSheet[] = [
        { name: "전체현황", title: `DEVELOPMENT DASHBOARD 전체현황 (${base.length}건, ${stamp} 내보냄)`, rows: base },
        ...owners.map((name) => {
          const rows = base.filter((record) => ownerIncludes(record.owner, name))
          return { name: ownerDisplayName(name), title: `DEVELOPMENT DASHBOARD ${ownerDisplayName(name)} (${rows.length}건, ${stamp} 내보냄)`, rows }
        }),
      ]
      const blob = await buildDdWorkbook(sheets)
      // 통합문서에는 담당 필터와 상관없이 전체현황과 담당별 시트가 모두 들어가므로 파일명도 하나로 둔다.
      downloadBlob(blob, ddExportFileName("전체현황"))
      notify(`엑셀 ${sheets.length}개 시트로 내보냈습니다.`)
    } catch {
      notify("엑셀 내보내기에 실패했습니다.")
    } finally {
      setExporting(false)
    }
  }

  // GridCell 은 memo 라 콜백 참조가 고정돼야 한다. 최신 상태는 ref 로 읽고 객체 자체는 한 번만 만든다.
  const gridActionsRef = useRef({ setCellAnchor, beginCellEdit, commitCell, cancelCellEdit, openCellMenu, openCostSheetByRowId, startFill, fillToBlockEnd })
  gridActionsRef.current = { setCellAnchor, beginCellEdit, commitCell, cancelCellEdit, openCellMenu, openCostSheetByRowId, startFill, fillToBlockEnd }
  const gridActions = useMemo<GridActions>(() => ({
    select: (rowId, colId) => gridActionsRef.current.setCellAnchor(rowId, colId),
    edit: (rowId, colId) => gridActionsRef.current.beginCellEdit({ row: rowId, col: colId }),
    commit: (record, column, raw, move, fillRange) => void gridActionsRef.current.commitCell(record, column, raw, move, fillRange),
    cancel: () => gridActionsRef.current.cancelCellEdit(),
    contextMenu: (event, rowId, colId) => gridActionsRef.current.openCellMenu(event, rowId, colId),
    openCostSheet: (rowId) => gridActionsRef.current.openCostSheetByRowId(rowId),
    fillStart: (event) => gridActionsRef.current.startFill(event),
    fillDoubleClick: (event) => {
      event.preventDefault()
      event.stopPropagation()
      gridActionsRef.current.fillToBlockEnd()
    },
  }), [])

  const confirmDeleteRecord = async () => {
    if (!editEnabled) { notify(editDeniedMessage); return }
    if (!confirmDelete?.length) return
    const identities = new Set(confirmDelete.map(recordIdentity))
    clearCopyMark()
    await commitRecords((records) => records.filter((record) => !identities.has(recordIdentity(record))))
    setConfirmDelete(null)
    setRange(null)
    notify(`${identities.size}개 행을 삭제했습니다.`)
  }

  /** 한 행을 그린다. 가상 스크롤이 고정 행과 창을 따로 그리므로 함수로 떼어 냈다(R476). 본문은 그대로다. */
  const renderRow = (record: DevRecord) => {
              const linked = ledgerByRecord.get(recordIdentity(record)) ?? null
              const warnings = ddWarnings(record)
              const rowStyle = ddStatusStyle(record.devStatus || record.stage)
              const rowId = recordIdentity(record)
              const isRecent = recentIntakeRows.has(rowId)
              const rowDimmed = isClosedRecord(record)
              const isActive = (colId: string) => editCell?.row === rowId && editCell?.col === colId
              const rowIdx = rowIndexOf.get(rowId)
              const rowFrozen = rowIdx !== undefined && rowIdx < frozenRowTops.length
              const rowTop = rowFrozen ? frozenRowTops[rowIdx] : undefined
              const rowEdge = rowFrozen ? freezeRowEdge(rowIdx) : null
              const rowSelected = rect !== null && rowIdx !== undefined && rowIdx >= rect.top && rowIdx <= rect.bottom
              const wholeRowSelected = rect !== null && rect.left === 0 && rect.right === displayedColumns.length - 1
              const cellSel = (colId: string): CellSel => {
                const empty = { inRange: false, isActive: false, top: false, bottom: false, left: false, right: false, handle: false, moveEdge: false }
                const colIdx = colIndexOf.get(colId)
                if (rowIdx === undefined || colIdx === undefined) return empty
                // 활성 영역을 먼저 보고, 없으면 Ctrl+클릭으로 더한 영역에서 이 칸이 든 영역을 찾는다.
                const containsCell = (area: CellRect) => rowIdx >= area.top && rowIdx <= area.bottom && colIdx >= area.left && colIdx <= area.right
                const hit = rect && containsCell(rect) ? rect : extraRects.find(containsCell)
                if (!hit) return empty
                const primary = hit === rect
                const hitWholeRow = hit.left === 0 && hit.right === displayedColumns.length - 1
                return {
                  inRange: true,
                  // 활성 칸 표시와 채우기 핸들은 활성 영역에만 둔다(핸들 드래그는 활성 영역 기준이다).
                  isActive: primary && range?.focus.row === rowId && range.focus.col === colId,
                  top: rowIdx === hit.top,
                  bottom: rowIdx === hit.bottom,
                  left: colIdx === hit.left && !(primary ? wholeRowSelected : hitWholeRow),
                  right: colIdx === hit.right,
                  handle: primary && rowIdx === hit.bottom && colIdx === hit.right,
                  moveEdge: moveHover?.row === rowId && moveHover.col === colId,
                }
              }
              const selectCell = (colId: string) => setCellAnchor(rowId, colId)
              const rowHeaderSel: CellSel = {
                inRange: rowSelected && wholeRowSelected,
                isActive: false,
                top: rowIdx === rect?.top,
                bottom: rowIdx === rect?.bottom,
                left: true,
                right: false,
                handle: false,
                moveEdge: moveHover?.row === rowId && moveHover.col === null,
              }
              return <tr key={rowId}
                data-row-id={rowId}
                data-dd-focus={rowId === focusedRowId ? "on" : undefined}
                data-style-key={record.styleNo.trim() || undefined}
                onMouseDown={(event) => {
                  if (hoverTimerRef.current !== null) {
                    window.clearTimeout(hoverTimerRef.current)
                    hoverTimerRef.current = null
                  }
                  styleHoverRef.current?.hide()
                  onRowMouseDown(rowId, event)
                }}
                className="group bg-[var(--card)] transition-colors hover:bg-[var(--accent)]">
                <td data-row-header onContextMenu={(event) => { event.preventDefault(); if (!rowSelected) selectWholeRow(rowId); setMenu({ x: event.clientX, y: event.clientY, kind: "cells" }) }} title="클릭: 행 전체 선택 · 끌기: 여러 행 선택" className={`sticky left-0 ${rowFrozen ? "z-[23]" : "z-20"} h-8 cursor-pointer select-none border-b border-r border-[var(--border)] text-center text-[10px] tabular-nums ${rowHeaderSel.inRange ? "bg-[color-mix(in_srgb,var(--grid-selection)_8%,transparent)] text-[var(--foreground)]" : "bg-[var(--muted)] text-[var(--muted-foreground)] group-hover:bg-[var(--accent)]"}`} style={{ width: ROW_HEADER_WIDTH, minWidth: ROW_HEADER_WIDTH, ...(rowFrozen ? { top: rowTop } : null), ...(rowEdge ?? {}), boxShadow: selectionShadow(rowHeaderSel), cursor: rowHeaderSel.moveEdge ? "move" : undefined, ...movePreviewStyle(rowIdx, -1, true), ...(rowDimmed && !rowHeaderSel.inRange ? { backgroundColor: DIMMED_ROW_BG } : null) }}>{(rowIdx ?? 0) + 1}</td>
                {PINNED_COLUMNS.map((column, index) => {
                  const width = widthOf(column)
                  const sel = cellSel(column.id)
                  const preview = inFillPreview(rowIdx, column.id)
                  const colFrozen = isFrozenCol(index)
                  const z = rowFrozen && colFrozen ? "z-[22]" : rowFrozen ? "z-[21]" : colFrozen ? "z-20" : "z-0"
                  const stickyBase = `relative ${rowFrozen || colFrozen ? "sticky" : ""} ${z} h-8 border-b border-r border-[var(--border)] ${sel.inRange && !sel.isActive ? "bg-[color-mix(in_srgb,var(--grid-selection)_8%,transparent)]" : "bg-[var(--card)] group-hover:bg-[var(--accent)]"} ${preview ? "outline outline-1 outline-dashed outline-[var(--grid-selection)]" : ""} ${index === 0 ? `border-l-4 ${rowStyle.row}` : ""}`
                  const cellStyle = { width, minWidth: width, ...(colFrozen ? { left: frozenLeft(index) } : null), ...(rowFrozen ? { top: rowTop } : null), ...(freezeColEdge(index) ?? {}), ...(rowEdge ?? {}), boxShadow: selectionShadow(sel), cursor: sel.moveEdge ? "move" : undefined, ...movePreviewStyle(rowIdx, colIndexOf.get(column.id) ?? -1), ...(rowDimmed && !sel.inRange ? { backgroundColor: DIMMED_ROW_BG } : null) }
                  const active = isActive(column.id)
                  if (editEnabled && active) return <td key={column.id} data-col-id={column.id} onClick={(event) => { if (!event.shiftKey) selectCell(column.id) }} className={`${stickyBase} p-0`} style={cellStyle}><InlineEditor record={record} column={column} options={optionsById[column.id] ?? column.options} initial={editSeed} onCommit={(raw, move, fillRange) => void commitCell(record, column, raw, move, fillRange)} onCancel={cancelCellEdit} /><FillHandle visible={editEnabled && sel.handle} onMouseDown={startFill} onDoubleClick={gridActions.fillDoubleClick} /></td>
                  if (column.id === "status") return <td key={column.id} data-col-id={column.id} onContextMenu={(event) => openCellMenu(event, rowId, column.id)} onClick={(event) => { if (!event.shiftKey) selectCell(column.id) }} onDoubleClick={editEnabled ? () => beginCellEdit({ row: rowId, col: column.id }) : undefined} className={`${stickyBase} px-1.5`} style={cellStyle}><StatusChip record={record} disabled={!editEnabled} /><FillHandle visible={editEnabled && sel.handle} onMouseDown={startFill} onDoubleClick={gridActions.fillDoubleClick} /></td>
                  return <td key={column.id} data-col-id={column.id} onContextMenu={(event) => openCellMenu(event, rowId, column.id)} onDoubleClick={editEnabled ? () => beginCellEdit({ row: rowId, col: column.id }) : undefined}
                     onMouseEnter={column.id === "styleNo" ? (event) => {
                       if (event.buttons !== 0 || moveDragRef.current || editCell) return
                       const key = record.styleNo.trim()
                       if (!key) return
                       if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current)
                       hoverTimerRef.current = window.setTimeout(() => {
                         hoverTimerRef.current = null
                         const band = styleHoverBlocksOf(key)
                         styleHoverRef.current?.show(key, band.blocks, band.rowCount)
                       }, 120)
                     } : undefined}
                     onMouseLeave={column.id === "styleNo" ? () => {
                       if (hoverTimerRef.current !== null) {
                         window.clearTimeout(hoverTimerRef.current)
                         hoverTimerRef.current = null
                       }
                       styleHoverRef.current?.hide()
                     } : undefined}
                     className={`${stickyBase} max-w-0 px-2 text-xs font-normal ${editEnabled ? "cursor-cell" : ""} ${column.mono ? "font-mono" : ""}`} style={cellStyle}>
                    {column.id === "owner"
                      ? <>
                          <span className="block w-full truncate text-center">{text(ownerDisplayName(record.owner))}</span>
                          <div className="pointer-events-none absolute right-1 top-1/2 z-10 flex -translate-y-1/2 items-center gap-0.5 group-hover:pointer-events-auto">
                          <button type="button" title={editEnabled ? "전체 항목 수정" : "전체 항목 보기"} onClick={(event) => { event.stopPropagation(); openEditor(record) }} onDoubleClick={(event) => event.stopPropagation()} className="shrink-0 rounded p-0.5 text-[var(--muted-foreground)] opacity-0 transition-opacity hover:bg-[var(--muted)] hover:text-[var(--foreground)] group-hover:opacity-100"><Maximize2 className="size-3.5" /></button>
                          <button type="button" title={editEnabled ? "이 옵션 삭제" : editDeniedMessage} aria-label="이 옵션 삭제" disabled={!editEnabled} onClick={(event) => { event.stopPropagation(); setConfirmDelete([record]) }} onDoubleClick={(event) => event.stopPropagation()} className="shrink-0 rounded p-0.5 text-[var(--muted-foreground)] opacity-0 transition-opacity hover:bg-[var(--destructive)] hover:text-white group-hover:opacity-100 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-[var(--muted-foreground)]"><Trash2 className="size-3.5" /></button>
                          </div>
                        </>
                      : column.id === "styleNo"
                        ? (() => { const target = resolveRequestLink(requestIndex, record); return <span className="flex items-center gap-1 truncate" title={warnings.map((warning) => warning.label).join(" · ") || undefined}>{isRecent ? <span className="shrink-0 rounded-full bg-[linear-gradient(110deg,#06b6d4,#2563eb_55%,#7c3aed)] px-1.5 py-0.5 text-[8px] font-bold tracking-[0.04em] text-white">신규</span> : null}<span className="truncate">{text(record.styleNo)}</span>{target === "missing" ? <span title="연결된 요청 스타일 또는 옵션을 찾을 수 없습니다. 우클릭 > 요청 연결 해제로 정리하세요." className="shrink-0 rounded px-1 py-0.5 text-[8px] font-bold tracking-wide text-[var(--destructive)] bg-[color-mix(in_srgb,var(--destructive)_12%,transparent)]">REQ?</span> : target ? <button type="button" title={`DEVELOPMENT REQUEST · ${target.style.chart} · #${target.style.seq} · Opt ${target.option.no} · 클릭해서 열기`} onMouseDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); navigate(`/request?focus=${target.style.reqId}`) }} className="shrink-0 rounded px-1 py-0.5 text-[8px] font-bold tracking-wide text-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] hover:bg-[color-mix(in_srgb,var(--primary)_22%,transparent)]">REQ</button> : null}{warnings.length ? <TriangleAlert className="size-3.5 shrink-0 text-[var(--destructive)]" /> : null}</span> })()
                        : <span className="truncate">{text(column.value(record, linked))}</span>}
                    <FillHandle visible={editEnabled && sel.handle} onMouseDown={startFill} onDoubleClick={gridActions.fillDoubleClick} />
                  </td>
                })}
                {visibleGroups.flatMap((group) => group.columns.map((column) => {
                  const cs = cellSel(column.id)
                  const idx = colIndexOf.get(column.id) ?? -1
                  const colEdge = freezeColEdge(idx)
                  const edgeStyle = colEdge || rowEdge ? { ...(colEdge ?? {}), ...(rowEdge ?? {}) } : undefined
                  return <GridCell key={`${group.key}-${column.id}`} record={record} column={column} rowId={rowId} width={widthOf(column)} ledger={linked} active={isActive(column.id)}
                    selIn={cs.inRange} selActive={cs.isActive} selTop={cs.top} selBottom={cs.bottom} selLeft={cs.left} selRight={cs.right} selHandle={cs.handle} selMoveEdge={cs.moveEdge}
                    fillPreview={inFillPreview(rowIdx, column.id)} dimmed={rowDimmed} frozenLeft={idx >= 0 && isFrozenCol(idx) ? frozenLeft(idx) : undefined} frozenTop={rowTop} edgeStyle={edgeStyle} moveStyle={movePreviewStyle(rowIdx, idx)}
                    options={optionsById[column.id] ?? column.options} editSeed={editSeed} editEnabled={editEnabled} canEditLocked={isAdmin} actions={gridActions} />
                }))}
              </tr>
  }

  return <div className="flex min-h-0 flex-1 flex-col gap-2 -mx-4 sm:-mx-6 lg:-mx-8" style={{ "--grid-selection": "#217346" } as CSSProperties}>
    {previewNotice ? (
      <div className="pointer-events-none fixed inset-0 z-[95] flex items-center justify-center">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-6 py-4 text-center shadow-lg">
          <p className="text-base font-semibold">미리보기 전용</p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">담당을 선택하면 수정할 수 있습니다.</p>
        </div>
      </div>
    ) : null}
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
      <div className="relative flex flex-wrap items-center gap-1.5" aria-label="주요 개발 담당">
        {[{ key: ALL, label: "전체", initial: "전", stat: ownerStats.all }, ...MAIN_DEVELOPERS.map((name) => ({ key: name, label: name, initial: name.charAt(0), stat: ownerStats.byOwner.get(name) ?? { total: 0, active: 0 } }))].map((card) => {
          const on = owner === card.key
          const isAll = card.key === ALL
          const color = isAll ? "var(--muted-foreground)" : ownerColor(card.key)
          return <button
            type="button"
            key={card.key}
            aria-pressed={on}
            title={isAll ? "전체 미리보기 (수정 불가)" : `${card.label} 개발건만 보기`}
            onClick={() => setOwner(on && !isAll ? ALL : card.key)}
            className="flex h-9 shrink-0 items-center gap-2 overflow-hidden rounded-[calc(var(--radius)-2px)] border-l-4 pl-2 pr-2.5 transition-[background-color,box-shadow] hover:shadow-sm"
            style={{
              borderLeftColor: color,
              borderTop: `1px solid ${on ? color : "var(--border)"}`,
              borderRight: `1px solid ${on ? color : "var(--border)"}`,
              borderBottom: `1px solid ${on ? color : "var(--border)"}`,
              background: on ? `color-mix(in srgb, ${color} 12%, var(--card))` : "var(--card)",
            }}
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold" style={{ background: on ? color : `color-mix(in srgb, ${color} 14%, var(--card))`, color: on ? "#fff" : color }}>{card.initial}</span>
            <span className="flex min-w-0 flex-col items-start leading-tight">
              <span className="truncate text-xs font-semibold" style={{ color: on ? color : "var(--foreground)" }}>{isAll ? "전체 미리보기" : card.label}</span>
              {/* 명찰에는 진행 건수만 둔다. 전체 건수는 좁은 칸에서 읽히지 않아 툴팁으로 옮겼다. */}
              <span className="text-[10px] tabular-nums text-[var(--muted-foreground)]" title={`진행중 ${card.stat.active} / 전체 ${card.stat.total}`}>진행 {card.stat.active}</span>
            </span>
          </button>
        })}
        {owner !== ALL && !MAIN_DEVELOPERS.includes(owner) ? <span className="flex h-8 shrink-0 items-center gap-1 rounded-[calc(var(--radius)-2px)] border border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,var(--card))] px-2 text-xs text-[var(--foreground)]">{ownerDisplayName(owner)}<button type="button" title="담당 필터 해제" onClick={() => setOwner(ALL)} className="rounded p-0.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)]"><X className="size-3" /></button></span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {/* 접수는 이 화면에서 유일하게 데이터를 새로 만드는 동작이라 혼자 채운 버튼으로 둔다. */}
        <ShinyActionButton tone="indigo" size="sm" icon={<Plus />} onClick={openNew}>신규 작지 접수</ShinyActionButton>
        <Button type="button" size="sm" variant="outline" title="접은 열 묶음을 모두 펴서 전체 열을 보입니다" onClick={showAllGroups}><Columns3 className="size-4" />전체 열 보기</Button>
        <span className="relative shrink-0">
          <Button type="button" size="sm" variant="outline" aria-expanded={freezeMenuOpen} onClick={() => setFreezeMenuOpen((current) => !current)}>틀 고정<ChevronDown className="size-4" /></Button>
          {freezeMenuOpen ? <>
            <span className="fixed inset-0 z-[80]" onMouseDown={() => setFreezeMenuOpen(false)} />
            <span className="absolute left-0 top-full z-[81] mt-1 block w-36 rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-1 shadow-lg">
              <button type="button" disabled={!range?.focus} title={!range?.focus ? "고정할 셀을 먼저 고르십시오" : undefined} onClick={() => { freezeAtSelection(); setFreezeMenuOpen(false) }} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-[var(--muted)] disabled:cursor-not-allowed disabled:opacity-50">틀 고정</button>
              <button type="button" disabled={!freezeActive} title={!freezeActive ? "추가로 고정된 행과 열이 없습니다" : undefined} onClick={() => { clearFreeze(); setFreezeMenuOpen(false) }} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-[var(--muted)] disabled:cursor-not-allowed disabled:opacity-50">틀 고정 취소</button>
            </span>
          </> : null}
        </span>
        {/* 저장 표시는 늘 자리를 지킨다(R525). idle 에서 null 을 돌려주면 그 폭만큼 뒤가 당겨지고,
            이 줄이 flex-wrap 이라 접히는 자리까지 바뀌어 도구줄 전체가 흔들린다. 셀을 고칠 때마다
            idle→pending→saving→saved→idle 을 돌므로 붙여넣기 한 번에 두 번 흔들렸다. R511 이
            「읽기 전용」 칩과 행 수 글자에서 잡은 것과 같은 함정이다. 글자 셋의 길이가 서로 달라
            폭도 w-20 으로 못박는다. 가장 긴 「저장 실패」가 80px 안에 든다. 폭을 떼지 말 것. */}
        <span role="status" className={`mr-0.5 inline-flex w-20 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-medium ${saveState === "idle" ? "invisible" : saveState === "error" ? "bg-[var(--destructive)] text-white" : "bg-[var(--muted)] text-[var(--muted-foreground)]"}`}>{saveState === "error" ? "저장 실패" : saveState === "saved" ? "저장됨" : "저장 중"}</span>
        <label className="relative block w-[33rem] shrink-0"><span className="sr-only">DD 전체 열 검색</span><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]" /><Input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="전체 열 검색" className="h-8 pl-8 text-[11px]" /></label>
        {sortBy ? <Button type="button" size="sm" variant="ghost" className="text-[var(--muted-foreground)]" onClick={() => setSortBy(null)}><X className="size-4" />정렬 해제</Button> : null}
        {Object.keys(columnFilters).length ? <Button type="button" size="sm" variant="ghost" className="text-[var(--muted-foreground)]" onClick={() => setColumnFilters({})}><FilterX className="size-4" />필터 해제 ({Object.keys(columnFilters).length})</Button> : null}
        {/* 밖으로 내보내는 동작 둘. */}
        <Button type="button" size="sm" variant="outline" title="주간 업무 보고에 붙일 현황 문장을 만듭니다. 진행은 HOME과 같고 완료는 Received date 기준입니다" onClick={openWeeklyReport}><ClipboardList className="size-4" />주간 보고</Button>
        {/* GD 데이터 채우기는 관리자 전용이다. 이 `isAdmin` 을 풀지 말 것. 이유는 `applyGdFill` 주석에 있다. */}
        {isAdmin ? <Button type="button" size="sm" variant="outline"
          className={`relative ${gdFresh ? "border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-400/60 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-100 dark:hover:bg-amber-500/25" : ""}`}
          title={gdFresh
            ? `GD 수집이 다시 돌았습니다. 새로 적재된 ${gdSyncWritten.toLocaleString("ko-KR")}건이 있습니다. 눌러서 채울 것을 보십시오.`
            : gdSyncStale !== null && gdSyncStale >= GD_SYNC_WARN_DAYS
              ? `GD 수집이 ${gdSyncStale}일 밀려 있습니다. 눌러서 확인하십시오.`
              : "Arrange#로 GD Hanger Tag와 대조해 DD의 빈칸만 채웁니다"}
          onClick={openGdFill}><Database className="size-4" />{gdSyncStale !== null && gdSyncStale >= GD_SYNC_WARN_DAYS ? <span className={`absolute right-1 top-1 size-1.5 rounded-full ${gdSyncStale >= GD_SYNC_ALERT_DAYS ? "bg-[var(--destructive)]" : "bg-amber-500"}`} /> : null}GD 데이터 채우기{gdFresh ? <span className="ml-1 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">새 자료</span> : null}</Button> : null}
        {isAdmin && legacyFieldCounts.rows > 0 ? <Button type="button" size="sm" variant="outline" title="화면에서 뺀 폐기 열(Wash 폭·중량, 예전 Finish Brush·Chemical)의 저장값을 지웁니다" onClick={() => setLegacyFieldCleanupOpen(true)}><Eraser className="size-4" />DATA 열 정리</Button> : null}
        <Button type="button" size="sm" variant="outline" onClick={() => { setFdsYdsNotice(null); setFdsYdsOpen(true) }}><Mail className="size-4" />FDS/YDS 요청</Button>
        <Button type="button" size="sm" variant="outline" disabled={exporting} title="화면에 보이는 순서 그대로 DD 엑셀 양식으로 내보냅니다" onClick={() => void exportExcel()}>{exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}엑셀 내보내기</Button>
        {canBackup ? <Button type="button" size="sm" variant="outline" disabled={backupExporting} title="DD 전체와 창고 상태·이력, 샘플대장을 필드 그대로 엑셀로 내려받습니다" onClick={() => void exportBackup()}>{backupExporting ? <Loader2 className="size-4 animate-spin" /> : <DatabaseBackup className="size-4" />}엑셀 백업</Button> : null}
        <Button type="button" size="sm" variant="ghost" className="text-[var(--muted-foreground)]" onClick={resetColumnWidths}><RotateCcw className="size-4" />열 너비 초기화</Button>
      </div>
    </div>

    <div className="flex min-h-0 flex-1 flex-col border-y border-[var(--border)] bg-[var(--card)]">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] p-2">
        <Select value={owner} onValueChange={setOwner}><SelectTrigger className="h-7 w-28 shrink-0 text-[11px]"><SelectValue placeholder="담당" /></SelectTrigger><SelectContent><SelectItem value={ALL}>전체 담당</SelectItem>{ownerOptions.map((item) => <SelectItem key={item} value={item}>{ownerDisplayName(item)}</SelectItem>)}</SelectContent></Select>
        <Select value={status} onValueChange={setStatus}><SelectTrigger className="h-7 w-28 shrink-0 text-[11px]"><SelectValue placeholder="Status" /></SelectTrigger><SelectContent><SelectItem value={ALL}>전체 Status</SelectItem>{statusOptions.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select>
        <Button type="button" size="sm" variant="outline" className="h-7 shrink-0 px-2 text-[11px]" onClick={() => { setSearch(""); setOwner(ALL); setStatus(ALL); setColumnFilters({}) }}><RotateCcw className="size-3.5" />초기화</Button>
        <Button type="button" size="sm" variant={hideClosed ? "default" : "outline"} className="h-7 shrink-0 px-2 text-[11px]" aria-pressed={hideClosed} title="완료, DROP, REJECT 건을 감춥니다" onClick={() => setHideClosed((current) => !current)}>{hideClosed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}완료 제외</Button>
        {hiddenColumnList.length ? <span className="relative shrink-0">
          <button type="button" aria-expanded={hiddenMenuOpen} onClick={() => setHiddenMenuOpen((current) => !current)} className="flex items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--muted-foreground)] hover:text-[var(--foreground)]">숨긴 열 <span className="tabular-nums">{hiddenColumnList.length}</span></button>
          {hiddenMenuOpen ? <>
            <span className="fixed inset-0 z-[80]" onMouseDown={() => setHiddenMenuOpen(false)} />
            <span className="absolute left-0 top-full z-[81] mt-1 block max-h-64 w-56 overflow-y-auto rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-1 shadow-lg">
              <button type="button" onClick={() => { showAllColumns(); setHiddenMenuOpen(false) }} className="mb-1 block w-full rounded px-2 py-1 text-left text-[11px] font-medium hover:bg-[var(--muted)]">모두 다시 보이기</button>
              {hiddenColumnList.map((column) => <button key={column.id} type="button" onClick={() => showColumn(column.id)} className="block w-full truncate rounded px-2 py-1 text-left text-[11px] hover:bg-[var(--muted)]">{column.label}</button>)}
            </span>
          </> : null}
        </span> : null}
        {brokenLinkRows.length ? <button type="button" onClick={() => void clearBrokenRequestLinks()} title="가리키는 요청 옵션이 사라진 연결입니다. 눌러서 정리하면 그 행이 요청 쪽 후보에 다시 보입니다." className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--destructive)] bg-[color-mix(in_srgb,var(--destructive)_10%,var(--background))] px-1.5 py-0.5 text-[11px] font-normal text-[var(--destructive)] hover:bg-[color-mix(in_srgb,var(--destructive)_18%,var(--background))]">끊어진 연결 <span className="tabular-nums">{brokenLinkRows.length}</span></button> : null}
        {intakeNotice ? <span role="status" className="shrink-0 whitespace-nowrap rounded-full bg-[var(--muted)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)]">{intakeNotice}</span> : null}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2 text-xs text-[var(--muted-foreground)]">
          <div className="flex flex-wrap items-center justify-end gap-1" aria-label="DD 열 그룹 표시">
            {GROUPS.map((group) => <button type="button" key={group.key} aria-pressed={openGroups[group.key]} onClick={() => setOpenGroups((current) => ({ ...current, [group.key]: !current[group.key] }))} className={`flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[11px] font-normal transition-colors ${openGroups[group.key] ? "border-transparent text-white" : "border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)]"}`} style={openGroups[group.key] ? { backgroundColor: group.color } : undefined}>{openGroups[group.key] ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}{group.label}<span className="opacity-75">{group.columns.length}</span></button>)}
          </div>
          <p className="w-28 shrink-0 whitespace-nowrap text-right tabular-nums">{filtered.length.toLocaleString("ko-KR")} / {scoped.length.toLocaleString("ko-KR")}행</p>
        </div>
      </div>

      

      {editEnabled ? null : <ReadOnlyBanner reason="전체 미리보기 · 보기 전용" hint="고치려면 위에서 담당을 고르십시오. 담당 칸이 비었거나 명단 밖인 행은 담당 드롭다운에서 그 값을 고르면 됩니다." />}
      <div ref={gridScrollRef} data-route-scroll-root onContextMenu={(event) => {
        const target = event.target as HTMLElement
        if (target.closest("table[data-dd-master-grid], [role=\"menu\"]")) return
        event.preventDefault()
        setRange(null)
        setMenu({ x: event.clientX, y: event.clientY, kind: "bottom" })
      }} className={`relative min-h-0 flex-1 overflow-auto ${editEnabled ? "" : "bg-[color-mix(in_srgb,var(--muted)_35%,transparent)]"}`}>
        <table data-dd-master-grid onMouseDown={() => setBottomFocus(false)} onMouseMove={onGridMouseMove} onMouseLeave={() => { if (!moveDragRef.current) setMoveHover(null) }} className="select-none border-separate border-spacing-0 text-left [&_input]:select-text [&_textarea]:select-text">
          <thead ref={theadRef} className="sticky top-0 z-30 bg-[var(--card)] shadow-sm">
            <tr className="h-6">
              <th rowSpan={3} className="sticky left-0 z-40 border-b border-r border-[var(--border)] bg-[var(--muted)] text-center text-[10px] font-normal text-[var(--muted-foreground)]" style={{ width: ROW_HEADER_WIDTH, minWidth: ROW_HEADER_WIDTH }} />
              {PINNED_COLUMNS.map((column, index) => {
                const width = widthOf(column), active = Boolean(columnFilters[column.id]), colFrozen = isFrozenCol(index)
                return <th key={column.id} rowSpan={3} onClick={() => toggleColumnSort(column.id)} className={`relative ${colFrozen ? "sticky z-40" : ""} cursor-pointer border-b border-r border-[var(--border)] px-2 text-xs font-normal ${active ? "text-[var(--primary)]" : "text-[var(--muted-foreground)]"} ${colInRange(column.id) ? "bg-[color-mix(in_srgb,var(--primary)_6%,var(--muted))]" : "bg-[var(--muted)]"} text-center`} style={{ width, minWidth: width, ...(colFrozen ? { left: frozenLeft(index), ...(freezeColEdge(index) ?? {}) } : {}) }}><span className="flex items-center justify-center gap-1 px-3"><span className="min-w-0 truncate">{column.label}</span>{sortIcon(column.id)}<ColumnFilterMenu label={column.label} active={active} sortDir={sortBy?.col === column.id ? sortBy.dir : null} loadOptions={() => loadColumnOptions(column)} selected={columnFilters[column.id] ?? null} onSort={(dir) => setSortBy({ col: column.id, dir })} onApply={(next) => setColumnFilters((current) => { const copy = { ...current }; if (next) copy[column.id] = next; else delete copy[column.id]; return copy })} /></span><span aria-hidden="true" onMouseDown={(event) => startColumnResize(column, event)} onClick={(event) => event.stopPropagation()} className="absolute right-0 top-0 h-full w-1 cursor-col-resize select-none transition-colors hover:bg-[var(--primary)]" /></th>
              })}
              {visibleGroups.flatMap((group) => {
                const g0 = groupStartIndex.get(group.key) ?? PINNED_COLUMNS.length
                const frozenInGroup = Math.max(0, Math.min(group.columns.length, freezeCols - g0))
                const rowSpan = group.columns.some((column) => column.sub) ? 1 : 2
                const className = "relative border-b border-r border-[var(--border)] px-2 text-center text-[11px] font-semibold"
                const style = { color: group.color, background: `color-mix(in srgb, ${group.color} 12%, var(--card))` }
                const controls = <>{group.key === "detail" ? <button type="button" aria-label={finishingOpen ? "Finishing 열 접기" : "Finishing 열 펼치기"} aria-pressed={finishingOpen} title={finishingOpen ? "Finishing 열 접기" : "Finishing 열 펼치기"} onClick={(event) => { event.stopPropagation(); setFinishingOpen((current) => !current) }} className="absolute right-3 top-1/2 inline-flex size-4 -translate-y-1/2 items-center justify-center rounded border border-current bg-[var(--card)] text-[10px] leading-none hover:bg-[var(--muted)]">{finishingOpen ? "-" : "+"}</button> : null}<span aria-hidden="true" title={`${group.label} 너비 조절`} onMouseDown={(event) => startGroupResize(group.columns, event)} className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize select-none transition-colors hover:bg-[var(--primary)]" /></>
                if (frozenInGroup === 0) return <th key={group.key} colSpan={group.columns.length} rowSpan={rowSpan} className={className} style={style}><span>{group.label}</span>{controls}</th>
                if (frozenInGroup === group.columns.length) return <th key={group.key} colSpan={group.columns.length} rowSpan={rowSpan} className={`${className} sticky z-40`} style={{ ...style, left: frozenLeft(g0), ...(freezeColEdge(g0 + group.columns.length - 1) ?? {}) }}><span>{group.label}</span>{controls}</th>
                return [
                  <th key={`${group.key}-head-left`} colSpan={frozenInGroup} rowSpan={rowSpan} className={`${className} sticky z-40`} style={{ ...style, left: frozenLeft(g0), ...(freezeColEdge(g0 + frozenInGroup - 1) ?? {}) }}><span>{group.label}</span></th>,
                  <th key={`${group.key}-head-right`} colSpan={group.columns.length - frozenInGroup} rowSpan={rowSpan} className={className} style={style}><span>{group.label}</span>{controls}</th>,
                ]
              })}
            </tr>
            <tr className="h-6">
              {visibleGroups.filter((group) => group.columns.some((column) => column.sub)).flatMap((group) => {
                const g0 = groupStartIndex.get(group.key) ?? PINNED_COLUMNS.length
                let runOffset = 0
                return subRuns(group.columns).flatMap((run, index) => {
                  const runStart = g0 + runOffset
                  runOffset += run.span
                  const frozenInRun = Math.max(0, Math.min(run.span, freezeCols - runStart))
                  const className = "border-b border-r border-[var(--border)] px-2 text-center text-[10px] font-semibold"
                  const style = { color: run.label ? group.color : "transparent", background: `color-mix(in srgb, ${group.color} ${run.label ? 18 : 12}%, var(--card))` }
                  if (frozenInRun === 0) return <th key={`${group.key}-sub-${index}`} colSpan={run.span} className={className} style={style}>{run.label || "·"}</th>
                  if (frozenInRun === run.span) return <th key={`${group.key}-sub-${index}`} colSpan={run.span} className={`${className} sticky z-40`} style={{ ...style, left: frozenLeft(runStart), ...(freezeColEdge(runStart + run.span - 1) ?? {}) }}>{run.label || "·"}</th>
                  return [
                    <th key={`${group.key}-sub-${index}-left`} colSpan={frozenInRun} className={`${className} sticky z-40`} style={{ ...style, left: frozenLeft(runStart), ...(freezeColEdge(runStart + frozenInRun - 1) ?? {}) }}>{run.label || "·"}</th>,
                    <th key={`${group.key}-sub-${index}-right`} colSpan={run.span - frozenInRun} className={className} style={style}>{run.label || "·"}</th>,
                  ]
                })
              })}
            </tr>
            <tr className="h-8">
              {visibleGroups.flatMap((group) => group.columns.map((column) => {
                const width = widthOf(column), active = Boolean(columnFilters[column.id]), idx = colIndexOf.get(column.id)
                const colFrozen = idx !== undefined && isFrozenCol(idx)
                return <th key={`${group.key}-${column.id}`} onClick={() => toggleColumnSort(column.id)} className={`group/col relative ${colFrozen ? "sticky z-40" : ""} cursor-pointer border-b border-r border-[var(--border)] px-2 text-xs font-normal ${active ? "text-[var(--primary)]" : "text-[var(--muted-foreground)]"} ${colInRange(column.id) ? "bg-[color-mix(in_srgb,var(--primary)_6%,var(--muted))]" : "bg-[var(--muted)]"} text-center`} style={{ width, minWidth: width, ...(colFrozen && idx !== undefined ? { left: frozenLeft(idx), ...(freezeColEdge(idx) ?? {}) } : {}) }}><span className="flex items-center justify-center gap-1 px-3"><span className="min-w-0 truncate">{column.label}</span>{sortIcon(column.id)}<ColumnFilterMenu label={column.label} active={active} sortDir={sortBy?.col === column.id ? sortBy.dir : null} loadOptions={() => loadColumnOptions(column)} selected={columnFilters[column.id] ?? null} onSort={(dir) => setSortBy({ col: column.id, dir })} onApply={(next) => setColumnFilters((current) => { const copy = { ...current }; if (next) copy[column.id] = next; else delete copy[column.id]; return copy })} /></span><button type="button" aria-label={`${column.label} 열 숨기기`} title={`${column.label} 열 숨기기`} onClick={(event) => { event.stopPropagation(); hideColumn(column.id) }} className="absolute left-0.5 top-1/2 inline-flex size-4 -translate-y-1/2 items-center justify-center rounded border border-current bg-[var(--card)] text-[10px] leading-none opacity-0 transition-opacity hover:bg-[var(--muted)] group-hover/col:opacity-100">−</button><span aria-hidden="true" onMouseDown={(event) => startColumnResize(column, event)} onClick={(event) => event.stopPropagation()} className="absolute right-0 top-0 h-full w-1 cursor-col-resize select-none transition-colors hover:bg-[var(--primary)]" /></th>
              }))}
            </tr>
          </thead>
          <tbody>
            {/* 가상 스크롤(R476). 고정 행은 창과 따로 늘 그린다. sticky 로 떠 있어야 하는데 창 밖으로 밀리면
                사라지기 때문이다. rowWindow 가 창을 freezeRows 부터 시작시키고 topPad 에서도 고정 행 높이를
                빼 주므로 중복해서 그려지지 않는다. 빈 tr 에 data-row-id 를 달지 말 것. 고정 행과 행 높이를
                재는 곳들이 빈 칸을 행으로 센다. 표가 border-separate 라 높이는 tr 이 아니라 td 에 줘야 먹는다. */}
            {filtered.slice(0, freezeRows).map(renderRow)}
            {rowWin.topPad > 0
              ? <tr key="dd-pad-top" aria-hidden="true"><td colSpan={1 + displayedColumns.length} style={{ height: rowWin.topPad, padding: 0, border: 0 }} /></tr>
              : null}
            {filtered.slice(rowWin.start, rowWin.end).map(renderRow)}
            {rowWin.bottomPad > 0
              ? <tr key="dd-pad-bottom" aria-hidden="true"><td colSpan={1 + displayedColumns.length} style={{ height: rowWin.bottomPad, padding: 0, border: 0 }} /></tr>
              : null}
          </tbody>
        </table>
        <StyleHoverLayer ref={styleHoverRef} containerRef={gridScrollRef} toneOf={styleToneOf} />
        {!filtered.length ? <div className="p-12 text-center text-sm text-[var(--muted-foreground)]">{scoped.length ? "조건에 맞는 DD 행이 없습니다." : "DD를 업로드하거나 신규 작지를 접수해 현황판을 시작하세요."}</div> : null}
        <div data-grid-bottom-area tabIndex={0} aria-label="맨 아래에 새 행 붙여넣기" onMouseDown={(event) => { if (event.button !== 0) return; event.currentTarget.focus(); setRange(null); setBottomFocus(true) }} className="h-32 min-w-full cursor-cell p-3 text-xs text-[var(--muted-foreground)]">{bottomFocus ? "여기에 붙여넣으면 맨 아래에 행이 생깁니다" : null}</div>
      </div>

      {selectionStats ? <div role="status" aria-label="선택 셀 요약" className="pointer-events-none fixed bottom-20 right-6 z-[75] flex items-center gap-3 rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs text-[var(--muted-foreground)] shadow-md">
        <span>개수 <strong className="tabular-nums text-[var(--foreground)]">{selectionStats.count.toLocaleString("ko-KR")}</strong></span>
        {selectionStats.numeric ? <>
          <span>합계 <strong className="tabular-nums text-[var(--foreground)]">{formatStatNumber(selectionStats.sum)}</strong></span>
          <span>평균 <strong className="tabular-nums text-[var(--foreground)]">{formatStatNumber(selectionStats.sum / selectionStats.numeric)}</strong></span>
        </> : null}
      </div> : null}
      {clipNotice ? <div role="status" className="pointer-events-none fixed bottom-6 left-1/2 z-[80] -translate-x-1/2 rounded-full bg-[var(--foreground)] px-4 py-2 text-xs font-medium text-[var(--background)] shadow-lg">{clipNotice}</div> : null}
      <CenterFlash message={flashMessage} />

      {menu ? <>
        <div className="fixed inset-0 z-[90]" onMouseDown={() => setMenu(null)} onContextMenu={(event) => { event.preventDefault(); setMenu(null) }} />
        <div role="menu" ref={menuPos.ref} className="fixed z-[91] min-w-44 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] py-1 text-sm shadow-lg" style={{ left: menuPos.pos?.left ?? menu.x, top: menuPos.pos?.top ?? menu.y, visibility: menuPos.pos ? "visible" : "hidden" }}>
          {(menu.kind === "bottom" ? [
            { key: "append-one", label: "행 1개 추가", hint: "목록 맨 아래", icon: <Plus className="size-3.5" />, run: () => void appendBlankRows(1), disabled: !editEnabled },
            { key: "append-five", label: "행 5개 추가", hint: "목록 맨 아래", icon: <Rows3 className="size-3.5" />, run: () => void appendBlankRows(5), disabled: !editEnabled },
          ] : [
            { key: "copy", label: "복사", hint: "Ctrl+C", icon: <Copy className="size-3.5" />, run: () => void copyRange(), disabled: false },
            { key: "cut", label: "잘라내기", hint: "Ctrl+X", icon: <Scissors className="size-3.5" />, run: () => void copyRange(true), disabled: !editEnabled },
            { key: "paste", label: "붙여넣기", hint: "Ctrl+V", icon: <ClipboardPaste className="size-3.5" />, run: () => void pasteRange(), disabled: !editEnabled },
            { key: "duplicate", label: "선택 행 복제", hint: "날짜 빼고", icon: <Rows3 className="size-3.5" />, run: () => void duplicateSelectedRows(), disabled: !editEnabled },
            { key: "insert", label: "복사한 행 삽입", hint: "복사한 값 그대로", icon: <Rows3 className="size-3.5" />, run: () => void insertCopiedRows(), disabled: !editEnabled },
            { key: "insert-above", label: "위에 행 삽입", hint: "선택 행 수만큼", icon: <Rows3 className="size-3.5" />, run: () => void insertBlankRows("above"), disabled: !editEnabled },
            { key: "insert-below", label: "아래에 행 삽입", hint: "선택 행 수만큼", icon: <Rows3 className="size-3.5" />, run: () => void insertBlankRows("below"), disabled: !editEnabled },
            { key: "delete-row", label: "행 삭제", hint: "선택 행 전체", icon: <Trash2 className="size-3.5" />, run: requestDeleteSelectedRows, disabled: !editEnabled },
            { key: "clear", label: "내용 지우기", hint: "Delete", icon: <Eraser className="size-3.5" />, run: () => void clearRange(), disabled: !editEnabled },
            { key: "row", label: "행 전체 선택", hint: "Shift+Space", icon: <Rows3 className="size-3.5" />, run: () => { if (range) selectWholeRow(range.focus.row) }, disabled: false },
          ]).map((item) => <button key={item.key} type="button" role="menuitem" disabled={item.disabled} title={item.disabled ? editDeniedMessage : undefined} onClick={() => { setMenu(null); item.run() }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent">
            <span className="text-[var(--muted-foreground)]">{item.icon}</span>
            <span className="flex-1">{item.label}</span>
            <span className="text-[11px] text-[var(--muted-foreground)]">{item.hint}</span>
          </button>)}
          {menu.kind === "cells" ? <><div className="my-1 h-px bg-[var(--border)]" />
          <button type="button" role="menuitem" onClick={() => { setMenu(null); freezeAt(menu.cell ?? range?.focus ?? null) }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--accent)]"><span className="text-[var(--muted-foreground)]"><Columns3 className="size-3.5" /></span><span className="flex-1">틀 고정</span></button>
          <button type="button" role="menuitem" disabled={!freezeActive} onClick={() => { setMenu(null); clearFreeze() }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"><span className="text-[var(--muted-foreground)]"><Columns3 className="size-3.5" /></span><span className="flex-1">틀 고정 취소</span></button>
          <button type="button" role="menuitem" disabled={!editEnabled || !linkTargetRows().some((row) => row.tech?.requestLink)} title={!editEnabled ? editDeniedMessage : undefined} onClick={() => { setMenu(null); void unlinkSelectedRequests() }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"><span className="text-[var(--muted-foreground)]"><Unlink className="size-3.5" /></span><span className="flex-1">요청 연결 해제</span><span className="text-[11px] text-[var(--muted-foreground)]">선택 행</span></button>
          <div className="my-1 h-px bg-[var(--border)]" />
          <button type="button" role="menuitem" disabled={!costTargetRows().length} title={!costTargetRows().length ? "국내 또는 생산 건을 선택하십시오" : undefined} onClick={() => { setMenu(null); openCostSheet() }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"><span className="text-[var(--muted-foreground)]"><Calculator className="size-3.5" /></span><span className="flex-1">사전 원가계산…</span><span className="text-[11px] text-[var(--muted-foreground)]">국내 건</span></button>
          <div className="my-1 h-px bg-[var(--border)]" />
          <button type="button" role="menuitem" disabled={!undoStack.length} onClick={() => { setMenu(null); void undoLast() }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40">
            <span className="text-[var(--muted-foreground)]"><Undo2 className="size-3.5" /></span>
            <span className="flex-1">되돌리기</span>
            <span className="text-[11px] text-[var(--muted-foreground)]">Ctrl+Z</span>
          </button>
          <button type="button" role="menuitem" disabled={!redoStack.length} onClick={() => { setMenu(null); void redoLast() }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40">
            <span className="text-[var(--muted-foreground)]"><Redo2 className="size-3.5" /></span>
            <span className="flex-1">다시 실행</span>
            <span className="text-[11px] text-[var(--muted-foreground)]">Ctrl+Y</span>
          </button></> : null}
        </div>
      </> : null}
    </div>

    <Dialog open={reportOpen} onOpenChange={setReportOpen}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>주간 보고 문장</DialogTitle>
          <DialogDescription>완료와 신규는 최근 7일 기준입니다. 탭을 골라 고친 뒤 복사하세요.</DialogDescription>
          <p className="text-[11px] leading-relaxed text-[var(--muted-foreground)]">
            <strong className="font-semibold text-[var(--foreground)]">진행은 HOME과 같은 기준입니다.</strong> DD Status가 진행중인 행을 셉니다.
            <strong className="font-semibold text-[var(--foreground)]"> 완료는 Received date 기준입니다.</strong> FL# 기준이 아닙니다.
            FDS가 늦어 FL 등록이 다음 주로 넘어가는 건도 원단을 받았으면 완료로 셉니다.
            DROP·HOLD·REJECT는 양쪽 모두에서 뺍니다. 실물을 받았는데 Status가 진행중인 행은 진행과 완료 양쪽에 듭니다.
            담당 탭의 카테고리 항목은 DD에 적힌 공정일로 만든 뼈대입니다. 협의 내용과 판단은 직접 채우세요.
            요약은 개발 건 이름으로 묶고, 상세는 FL#과 조직까지 한 줄씩 적습니다.
          </p>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="보고 대상">
            {[ALL, ...reportOwnerNames].map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={reportTab === name}
                onClick={() => { setReportTab(name); setReportNotice(null) }}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${reportTab === name
                  ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                  : "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]"}`}
              >
                {name === ALL ? "전체" : name}
              </button>
            ))}
            {/* 요약은 개발 건 이름으로 묶고, 상세는 FL#과 조직까지 적는다. 담당 탭에서만 차이가 난다. */}
            <div className="ml-auto inline-flex overflow-hidden rounded-full border border-[var(--border)]" role="group" aria-label="상세 수준">
              {([["summary", "요약"], ["detail", "상세"]] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={reportLevel === value}
                  onClick={() => { setReportLevel(value); setReportNotice(null) }}
                  className={`px-3 py-1 text-xs font-medium transition-colors ${reportLevel === value
                    ? "bg-[var(--muted)] text-[var(--foreground)]"
                    : "bg-[var(--card)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="sr-only" htmlFor="weekly-report-text">주간 보고 문장</label>
          <textarea
            id="weekly-report-text"
            value={reportTexts[reportKey] ?? ""}
            onChange={(event) => setReportTexts((current) => ({ ...current, [reportKey]: event.target.value }))}
            spellCheck={false}
            rows={16}
            className="w-full resize-y rounded-[calc(var(--radius)-2px)] border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-[13px] font-normal leading-[1.75] tracking-[-0.005em] text-[var(--card-foreground)] tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]"
            style={{ fontFamily: "var(--font-sans)" }}
          />
        </DialogBody>
        <DialogFooter>
          {reportNotice && <span role="status" className="mr-auto text-sm">{reportNotice}</span>}
          <Button type="button" size="sm" variant="outline" onClick={openWeeklyReport}><RotateCcw className="size-4" />다시 계산</Button>
          <Button type="button" size="sm" onClick={copyWeeklyReport}><Copy className="size-4" />복사</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setReportOpen(false)}>닫기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={fdsYdsOpen} onOpenChange={setFdsYdsOpen}>
      <DialogContent className="w-[97vw] max-w-none xl:w-[1490px]">
        <DialogHeader>
          <DialogTitle>FDS/YDS 요청</DialogTitle>
          <DialogDescription>
            진행중인 GD 원단 중 Received date가 있고 FDS 또는 YDS 미수취 {fdsYdsRows.length - fdsYdsFlRegistered}건
            {fdsYdsMissing ? ` · 번호 미기재 ${fdsYdsMissing}건` : ""}
            {fdsYdsFlRegistered ? ` · FL 등록·FDS 미수취 ${fdsYdsFlRegistered}건` : ""}
          </DialogDescription>
          <p className="text-[11px] leading-relaxed text-[var(--destructive)]">
            STYLE#이나 ARRANGE#가 비어도 목록에는 올립니다. 요청이 조용히 누락되지 않게 하려는 것입니다.
            다만 <strong className="font-semibold">비어 있는 건은 그대로 보내면 GD가 작지를 찾지 못해 접수가 안 됩니다.</strong>
            붉은 미기재 표시가 붙은 행은 맨 위에 모아 두었습니다. 보내기 전에 DD MASTER에서 채우세요.
            FL#이 등록된 건은 FDS를 이미 받은 것으로 보고 제외합니다. 다만 이번 달과 지난달에 FL을 등록했는데 FDS가 빈 건은 표 아래에 따로 모으고 REMARK에 FL#을 적어 보냅니다.
            REQUEST 날짜는 비워 두었습니다. 메일 보내는 날에 맞춰 직접 입력하세요.
          </p>
        </DialogHeader>
        <DialogBody className="overflow-auto">
          {fdsYdsRows.length ? <table className="w-full table-fixed border-collapse text-xs" style={{ minWidth: 1200 }}>
            <colgroup>{FDS_YDS_COLUMNS.map((column) => <col key={column.key} style={{ width: `${column.width}ch` }} />)}</colgroup>
            <thead><tr>{FDS_YDS_COLUMNS.map((column) => <th key={column.key} className="border border-[#bfbfbf] bg-[#d6e4f0] px-2 py-2 text-center font-bold text-black">{column.head}</th>)}</tr></thead>
            <tbody>{fdsYdsRows.map((row, index) => <Fragment key={row.key}>
              {row.flRegistered && !fdsYdsRows[index - 1]?.flRegistered ? <tr className="bg-amber-500/10">
                <td colSpan={FDS_YDS_COLUMNS.length} className="border border-[#bfbfbf] px-2 py-2 font-bold">FL 등록 · FDS 미수취 {fdsYdsFlRegistered}건</td>
              </tr> : null}
              <tr className={row.missing ? "bg-[color-mix(in_srgb,var(--destructive)_7%,transparent)]" : row.flRegistered ? "bg-amber-500/10" : ""}>
              {FDS_YDS_COLUMNS.map((column) => <td key={column.key} className="whitespace-pre-wrap break-words border border-[#bfbfbf] px-2 py-1 align-top">
                {column.key === "body" && fdsYdsEditable.has(row.key) ? <input
                  aria-label={`${row.hmp} BODY`}
                  defaultValue={row.body}
                  className="w-full rounded border border-[var(--border)] bg-[var(--card)] px-1 py-0.5 text-[var(--card-foreground)]"
                  onChange={(event) => saveFdsYdsBody(row.key, event.target.value)}
                  onBlur={(event) => {
                    const record = useAppStore.getState().records.find((item) => recordIdentity(item) === row.key)
                    if (record) event.target.value = bodyLabel(record)
                  }}
                /> : (column.key === "style" || column.key === "arrange") && !row[column.key]
                  ? <span className="font-semibold text-[var(--destructive)]">미기재</span>
                  : row[column.key]}
              </td>)}
              </tr>
            </Fragment>)}</tbody>
          </table> : <p className="py-8 text-center text-sm">요청할 건이 없습니다.</p>}
        </DialogBody>
        <DialogFooter>
          {fdsYdsNotice && <span role="status" className="mr-auto text-sm">{fdsYdsNotice}</span>}
          <Button type="button" size="sm" variant="outline" disabled={!fdsYdsRows.length} onClick={copyFdsYds}><Copy className="size-4" />표 복사</Button>
          <Button type="button" size="sm" variant="outline" disabled={!fdsYdsRows.length || fdsYdsExporting} onClick={() => void exportFdsYds()}><Download className="size-4" />엑셀 내려받기</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setFdsYdsOpen(false)}>닫기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={replaceOpen} onOpenChange={setReplaceOpen}>
      <DialogContent className="w-[92vw] max-w-lg">
        <DialogHeader className="py-2.5">
          <DialogTitle>찾기 · 바꾸기</DialogTitle>
          <DialogDescription>부분 문자열을 찾아 한 번에 바꿉니다. 수식과 샘플대장 연결 열은 제외됩니다.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="dd-find">찾을 내용</Label><Input id="dd-find" autoFocus value={findValue} onChange={(event) => setFindValue(event.target.value)} /></div>
          <div className="grid gap-1.5"><Label htmlFor="dd-replace">바꿀 내용</Label><Input id="dd-replace" value={replaceValue} onChange={(event) => setReplaceValue(event.target.value)} /></div>
          <div className="grid gap-1.5"><Label>대상</Label><Select value={replaceScope} onValueChange={(value) => setReplaceScope(value as "selection" | "all")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="selection" disabled={!rect}>선택 영역</SelectItem><SelectItem value="all">전체</SelectItem></SelectContent></Select></div>
          <label className="flex items-center gap-2 text-sm text-[var(--foreground)]"><input type="checkbox" checked={replaceMatchCase} onChange={(event) => setReplaceMatchCase(event.target.checked)} className="size-4 accent-[var(--primary)]" />대소문자 구분</label>
        </DialogBody>
        <DialogFooter className="gap-1.5 py-2.5">
          <Button type="button" size="sm" variant="outline" onClick={() => setReplaceOpen(false)}>닫기</Button>
          <Button type="button" size="sm" disabled={!editEnabled} title={!editEnabled ? editDeniedMessage : undefined} onClick={() => void replaceAllMatches()}>모두 바꾸기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* 신규 작지 접수 — 결과/DATA/REVIEW 없음. REQUEST·ORIGINAL 공통, DETAIL·SCHEDULE 옵션별. */}
    <Dialog open={Boolean(intake)} onOpenChange={(open) => { if (!open) closeIntake() }}>
      <DialogContent className="w-[97vw] max-w-none xl:w-[1490px]">
        {intake && sharedDraft && optionDraft ? <>
          <DialogHeader className="py-2.5">
            <div className="flex flex-wrap items-center gap-2 pr-8">
              <DialogTitle>신규 작지 접수</DialogTitle>
              <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] ${ddStatusStyle("진행중").block}`}><span className="size-1.5 rounded-full bg-sky-500" />진행중</span>
              <Badge variant="outline" className="font-normal">옵션 {intake.length}건</Badge>
              {intakeRequest ? <><Badge variant="outline" className="font-normal">REQUEST · {intakeRequest.chart} · {intakeRequest.garmentNo}</Badge><Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={unlinkRequest}>연결 해제</Button></> : null}
            </div>
            <DialogDescription>REQUEST·ORIGINAL 분석은 옵션 공통, 개발 DETAIL·공정 SCHEDULE은 옵션(색상)별로 입력합니다. 작업지시서를 첨부하면 자동으로 채워집니다.</DialogDescription>
            <div className="mt-1.5 flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <input ref={zajiInputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(event) => void onAttachFile(event.target.files?.[0])} />
                <Button type="button" size="sm" variant="outline" onClick={() => zajiInputRef.current?.click()} disabled={attaching}>{attaching ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" />}작업지시서 첨부</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => { setRequestPickerInitialReqId(undefined); setRequestPickerOpen(true) }}><ClipboardList className="size-4" />DEVELOPMENT REQUEST에서 불러오기</Button>
                {attached ? <span className="font-mono text-xs text-[var(--muted-foreground)]">{attached.subFmt} · {attached.number} · 옵션 {attached.options.length}건{attached.dupRemoved ? ` · 중복 ${attached.dupRemoved} 제거` : ""}</span> : <span className="text-xs text-[var(--muted-foreground)]">GD 작지와 국내 결재 작지(.xlsx)를 지원합니다.</span>}
              </div>
              {attachError ? <p className="text-xs text-[var(--destructive)]">{attachError}</p> : null}
              {requestSuggestion ? <div className="flex items-center gap-2 rounded-md bg-[color-mix(in_srgb,var(--primary)_8%,transparent)] px-2 py-1 text-xs"><span className="min-w-0 flex-1 truncate">DEVELOPMENT REQUEST에 같은 Garment No.가 있습니다 · {requestSuggestion.style.chart} · {requestSuggestion.style.garmentNo} · 미연결 옵션 {requestSuggestion.unlinked}건</span><Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={() => { setRequestPickerInitialReqId(requestSuggestion.style.reqId); setRequestPickerOpen(true) }}>불러오기</Button></div> : null}
            </div>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-2.5">
              <EditorGroup label="담당 · Style (옵션 공통)" color="var(--chart-1)" columns={INTAKE_CORE} draft={sharedDraft} onChange={changeShared} optionsById={optionsById} requiredIds={INTAKE_REQUIRED_IDS} />
              <EditorGroup label="개발 REQUEST (옵션 공통)" color={groupByKey("request").color} columns={INTAKE_REQUEST} draft={sharedDraft} onChange={changeShared} optionsById={optionsById} requiredIds={INTAKE_REQUIRED_IDS} />
              <EditorGroup label="ORIGINAL 분석 (옵션 공통)" color={groupByKey("original").color} columns={INTAKE_ORIGINAL} draft={sharedDraft} onChange={changeShared} optionsById={optionsById} requiredIds={INTAKE_REQUIRED_IDS} />
            </div>
            <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-2.5">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--muted-foreground)]">옵션(색상)별 개발 · 공정</span>
                <Badge variant="outline" className="font-normal">{intake.length}건</Badge>
                <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={addOption}><Plus className="size-3.5" />옵션 추가</Button>
                <span className="text-[11px] text-[var(--muted-foreground)]">칸을 눌러 바로 고칩니다. 맨 윗줄 공정 완료일은 아래 옵션에도 같이 채워집니다. {INTAKE_GRID_ROWS}줄까지 보이고 그 아래는 표 안에서 스크롤합니다. 열 머리 오른쪽 끝을 끌면 너비가 바뀌고 더블클릭하면 기본값으로 돌아갑니다.</span>
              </div>
              <IntakeOptionGrid records={intake} optionsById={optionsById} onChangeRow={changeOptionAt} onRemoveRow={removeOption} />
            </div>
          </DialogBody>
          <DialogFooter className="gap-1.5 py-2.5">
            {intakeError ? <span role="alert" className="mr-auto text-xs text-[var(--destructive)]">{intakeError}</span> : <span className="mr-auto text-xs text-[var(--muted-foreground)]">저장 시 옵션 {intake.length}건이 각각 현황판 행으로 등록됩니다.</span>}
            <Button type="button" size="sm" variant="outline" onClick={closeIntake}>취소</Button>
            <Button type="button" size="sm" disabled={savingIntake} onClick={() => void saveIntake()}>{savingIntake ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}{savingIntake ? "중복 확인·등록 중" : `작지 접수 등록 (${intake.length}건)`}</Button>
          </DialogFooter>
        </> : null}
      </DialogContent>
    </Dialog>

    <RequestPickerDialog open={requestPickerOpen} onOpenChange={setRequestPickerOpen} requests={requests} records={records} styleNo={sharedDraft?.styleNo ?? ""} initialReqId={requestPickerInitialReqId} onConfirm={importRequest} />
    <LegacyFieldCleanupDialog open={legacyFieldCleanupOpen} onOpenChange={setLegacyFieldCleanupOpen} counts={legacyFieldCounts} onApply={applyLegacyFieldCleanup} />
    {isAdmin ? <GdFillDialog open={gdFillOpen} onOpenChange={setGdFillOpen} loadPlan={loadGdFillPlan} loadStatus={loadGdSyncStatus} onApply={applyGdFill} /> : null}
    <CostSheetDialog open={costRows.length > 0} onOpenChange={(open) => { if (!open) setCostRows([]) }} rows={costRows} canEdit={editEnabled} onSaved={(rowKey, ref) => void applyCostRef(rowKey, ref)} storageNoFor={(target) => { const item = ledgerByRecord.get(recordIdentity(target)); return item?.storageNo ? storageNoLabel(item) : "" }} />

    {/* 전체 항목 수정(64열) — 담당 칸의 확대 아이콘으로 진입. 데이터 입력 화면. */}
    <Dialog open={Boolean(editing)} onOpenChange={(open) => { if (!open) closeEditor() }}>
      <DialogContent className="w-[97vw] max-w-none xl:w-[1490px]">
        {editing ? <>
          <DialogHeader className="py-2.5">
            <div className="flex flex-wrap items-center gap-2 pr-8">
              <DialogTitle className="font-mono">{editing.styleNo || "작지 수정"}</DialogTitle>
              {(() => { const style = ddStatusStyle(editing.devStatus || editing.stage); return <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] ${style.block}`}><span className={`size-1.5 rounded-full ${style.dot}`} />{style.label}</span> })()}
              {ledgerStatus(editingLedger)}
            </div>
            <DialogDescription>{editEnabled ? `DD 원본 행 ${editing._src.sheet === "웹 접수" ? "· 웹 접수" : editing._src.row} · 수식 열은 자동 계산되며 나머지는 직접 수정합니다.` : "읽기 전용 · 담당을 선택하면 수정할 수 있습니다."}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2.5">
            <EditorGroup label="고정 핵심" color="var(--chart-1)" columns={PINNED_COLUMNS} draft={editing} onChange={setEditing} optionsById={optionsById} readOnly={!editEnabled} />
            {GROUPS.filter((group) => group.key !== "ledger").map((group) => <EditorGroup key={group.key} label={group.label} color={group.color} columns={group.columns} draft={editing} onChange={setEditing} optionsById={optionsById} layout={group.editorLayout} readOnly={!editEnabled} />)}
          </DialogBody>
          <DialogFooter className="gap-1.5 py-2.5">
            <Button type="button" size="sm" variant="outline" onClick={closeEditor}>취소</Button>
            <Button type="button" size="sm" disabled={!editEnabled} title={!editEnabled ? editDeniedMessage : undefined} onClick={() => void saveEditor()}><Save className="size-4" />변경 저장</Button>
          </DialogFooter>
        </> : null}
      </DialogContent>
    </Dialog>

    {/* 행(샘플 옵션) 삭제 확인 */}
    <Dialog open={Boolean(confirmDelete)} onOpenChange={(open) => { if (!open) setConfirmDelete(null) }}>
      <DialogContent className="w-[92vw] max-w-md">
        {confirmDelete?.length ? <>
          <DialogHeader className="py-2.5">
            <DialogTitle>{confirmDelete.length > 1 ? `${confirmDelete.length}개 행 삭제` : "샘플 옵션 삭제"}</DialogTitle>
            <DialogDescription>
              {confirmDelete.length === 1 ? <><span className="font-mono text-[var(--foreground)]">{confirmDelete[0].styleNo || "무제"}</span>{confirmDelete[0].color ? ` · ${confirmDelete[0].color}` : ""}{confirmDelete[0].opt ? ` · 옵션 ${confirmDelete[0].opt}` : ""} 행을 현황판에서 삭제합니다.</> : `선택한 ${confirmDelete.length}개 행을 현황판에서 삭제합니다.`} 삭제 후 되돌리기를 사용할 수 있습니다.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-1.5 py-2.5">
            <Button type="button" size="sm" variant="outline" onClick={() => setConfirmDelete(null)}>취소</Button>
            <Button type="button" size="sm" variant="destructive" disabled={!editEnabled} title={!editEnabled ? editDeniedMessage : undefined} onClick={() => void confirmDeleteRecord()}><Trash2 className="size-4" />삭제</Button>
          </DialogFooter>
        </> : null}
      </DialogContent>
    </Dialog>
  </div>
}
