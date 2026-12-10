/* derive.ts — 파생 집계
   화면에서 숫자를 다시 계산하지 않도록, 집계는 전부 여기서 한 번만 한다. */

import { daysLeft, normalizeSeason, toDate, tsRequester } from "./format"
import { processDateOf } from "./dd-workflow"
import {
  CATEGORIES,
  FABRIC1_INTAKE_SHEET,
  httpsMaterialLink,
  MEMBERS,
  ownerDisplayName,
  ownerIncludes,
  ownerNames,
  SAMPLE_OWNERS,
  type DevRecord,
  type CompletedSample,
  type DevRecordFieldKey,
  type FabricAnalysisRow,
  type MaterialItem,
  type MaterialKind,
  type StudyRecord,
  type StatusKey,
} from "./schema"
import type { TsRecord } from "./sample"

export interface KpiSummary {
  total: number
  progress: number
  done: number
  late: number
  dueSoon: number
}

export interface SubpageCardStats {
  total: number
  progress: number
  due: number
  late: number
  categoryMix: Array<{ label: string; count: number; pct: number }>
  processMix: Array<{ key: string; label: string; count: number; pct: number }>
  dueBuckets: Array<{ label: string; count: number }>
  lateBuckets: Array<{ label: string; count: number }>
}

export interface LeadTimelineRow {
  record: DevRecord
  start: string
  end: string
  offsetPct: number
  widthPct: number
  progressPct: number
  state: "progress" | "due" | "late" | "done"
}

export const BOARD_STAGES = [
  { key: "intake", label: "접수" },
  { key: "yarn", label: "원사" },
  { key: "knit", label: "편직" },
  { key: "dye", label: "염색" },
  { key: "finish", label: "가공" },
] as const

export type LaneUrgency = "normal" | "soon" | "danger"

export interface LaneUrgencyCounts {
  normal: number
  soon: number
  danger: number
}

/** 레인 셀 하나 = 같은 담당자·같은 공정에 있는 스타일 1개(OPT 묶음). */
export interface LaneStyleGroup {
  styleNo: string
  opts: string[]
  records: DevRecord[]
  urgency: LaneUrgency
  dayOffset: number | null
}

export interface LaneCell {
  stageKey: string
  groups: LaneStyleGroup[]
  count: number
  urgency: LaneUrgency
  urgencyCounts: LaneUrgencyCounts
}

export interface LaneRow {
  owner: string
  cells: LaneCell[]
  total: number
}

export interface OwnerLaneBoard {
  rows: LaneRow[]
  stageTotals: number[]
  total: number
  /** 히트맵 농도 산출용 — 셀 count 최댓값 */
  maxCell: number
}

export interface CompletedLibraryItem {
  key: string
  styleNo: string
  flNo: string
  season: string
  category: string
  buyer: string
  owner: string
  construction: string
  completedAt: string
  source: "DD" | "샘플대장"
  record: DevRecord | null
  sample: CompletedSample | null
}

export interface CountDatum {
  label: string | number
  count: number
}

export interface DerivedTask extends DevRecord {
  _status: StatusKey
  _days: number | null
}

export interface DataAnomaly {
  type: string
  tone: "warn" | "crit"
  count: number
  samples: Array<Record<string, string>>
}

export interface WeeklyTsRow {
  state: string
}

export type DevType = "GD" | "국내"

export interface DevTypeSummary {
  total: number
  gd: number
  dom: number
  gdPct: number
  domPct: number
}

export interface ReceiptSummary {
  total: number
  received: number
  missing: number
  receivedPct: number
}

export type ProcessFunnelKey = "yarn" | "knitting" | "dyeing" | "finishing"

export interface ProcessFunnelDatum {
  key: ProcessFunnelKey
  label: string
  done: number
  total: number
  pct: number
}

export type OwnerProcessKey = "unreceived" | "knitting" | "dyeing" | "registration"

export interface OwnerProcessDatum {
  key: OwnerProcessKey
  label: string
  count: number
  pct: number
}

export interface OwnerDetailedDatum extends DevTypeSummary {
  id: string
  /** 실데이터 매칭용 이름(레코드 owner와 대조). 화면 표시는 displayName을 쓴다. */
  name: string
  /** 화면 표시용 이름(퇴사자는 이니셜로 익명 표기). */
  displayName: string
  role: string
  process: OwnerProcessDatum[]
}

export interface CategoryStyleRow {
  styleNo: string
  owners: string[]
  buyer: string
  season: string
  options: number
}

export interface CategoryOverviewDatum {
  key: (typeof CATEGORIES)[number]
  label: string
  count: number
  options: number
  pct: number
}

export interface HomeKpiDetails {
  process: Array<{ label: string; count: number }>
  weeklyDone: number[]
  weeklyTarget: number
  dueBuckets: Array<{ label: string; count: number }>
  lateBuckets: Array<{ label: string; count: number }>
}

export interface MonthlyDevelopmentDatum {
  month: string
  total: number
  gd: number
  domestic: number
  production: number
  purchase: number
  other: number
  source: "DD" | "샘플대장" | "혼합"
  latest: boolean
}

export interface HomeWorkSummary {
  ts: { received: number; processing: number; done: number }
  study: { missing: number; completionRate: number }
  fabric: { request: number; complete: number; connected: boolean }
  calendar: { today: number; week: number }
}

export interface ProgressCard {
  total: number
  process: ProcessFunnelDatum[]
}

export interface HomeSectionCards {
  progress: ProgressCard
  lastWeekDone: number
  thisWeekNew: number
  scheduleDueSoon: number
  scheduleLate: number
}

export interface HomeDateRange {
  from: string
  to: string
}

export interface HomeKpiRanges {
  completed: HomeDateRange
  new: HomeDateRange
}

export type HomeKpiDetailKind = "completed" | "new" | "schedule"

export interface HomeKpiDetailRow {
  record: DevRecord
  date: string
  dayOffset: number | null
  scheduleState?: "due" | "late"
}

export interface HomeKpiDetailGroups {
  completed: HomeKpiDetailRow[]
  new: HomeKpiDetailRow[]
  due: HomeKpiDetailRow[]
  late: HomeKpiDetailRow[]
}

export interface TrendCard {
  title: string
  tag: string
  date: string
  image: string
  source: string
  href: string
}

const pct = (value: number, total: number): number =>
  total ? Math.round((value / total) * 1000) / 10 : 0

const devTypeOf = (record: DevRecord): DevType => {
  const explicit = (record as DevRecord & { devType?: DevType }).devType
  if (explicit === "GD" || explicit === "국내") return explicit
  return record.gdNo ? "GD" : "국내"
}

/** GD/국내 개발 비중. 기존 TDS 레코드는 GD# 유무를 폴백으로 사용한다. */
export function devTypeSplit(records: readonly DevRecord[]): DevTypeSummary {
  let gd = 0
  let dom = 0
  for (const record of records) {
    if (devTypeOf(record) === "GD") gd++
    else dom++
  }
  return { total: records.length, gd, dom, gdPct: pct(gd, records.length), domPct: pct(dom, records.length) }
}

/** 진행중 개발 중 GD#/SA#가 legacy 개발번호 형식으로 기재된 접수 현황. */
/**
 * 옵션 순번을 "2/4" 분수로 보여준다. 전체 개수는 수식 열 optionProgress("완료 / 전체")의 분모를 쓴다.
 * 분모를 모르면 순번만 준다. 값이 없으면 빈 문자열이라 호출부에서 그대로 숨기면 된다.
 *
 * DD MASTER의 `# of Opt` 열과 HOME 스케줄 상세가 같은 표기를 쓰도록 여기 둔다.
 * 같은 Style No.가 옵션 수만큼 반복되므로, 순번 없이는 상세 목록에서 같은 줄로 보인다.
 */
export function optionSequenceText(row: DevRecord): string {
  const sequence = String(row.opt ?? "").trim()
  if (!sequence) return ""
  const total = String(row.tech?.optionProgress ?? "").split("/")[1]?.trim()
  return total ? `${sequence}/${total}` : sequence
}

/** DD Status 컬럼(devStatus)="진행중"인 건. DD 주간요약의 "진행중(전체)" 정의와 동일(완료·HOLD·DROP·REJECT 제외).
 *  Status 값이 없는 레코드(데모 등)는 stage/flNo 기반 statusOf 로 폴백한다. */
export const isInProgress = (record: DevRecord): boolean => {
  const status = String(record.devStatus ?? "").replace(/\s+/g, "")
  if (status) return status === "진행중"
  return statusOf(record) !== "done"
}

/**
 * 납기 임박·지연 계산에 남길 건인가.
 *
 * 여기서만 완료 기준이 다르다. **Hanger 수취일(receivedDate)이 있으면 끝난 것으로 본다.**
 * `isInProgress`는 Status(=FL# 기반 완료 판정)를 따르는데, FL#은 등록 번호일 뿐이라
 * 실물 행거가 아직 안 온 건이 임박·지연 목록에서 빠져 버린다. 일정 관리는 실물 도착이 기준이다.
 *
 * HOLD·DROP·REJECT는 사람이 멈춘 건이라 일정에서 뺀다.
 */
const isScheduleOpen = (record: DevRecord): boolean => {
  if (String(record.receivedDate ?? "").trim()) return false
  const status = String(record.devStatus ?? "").trim().toLowerCase().replace(/\s+/g, "")
  return !/^(hold|보류|drop|reject)$/.test(status)
}

/** 접수 현황은 GD 개발 건에 한정한다(국내개발 제외). GD#가 legacy 개발번호 형식으로 기재되면 접수된 것으로 본다. */
export function receiptStatus(records: readonly DevRecord[]): ReceiptSummary {
  const active = records.filter((record) => isInProgress(record) && devTypeOf(record) === "GD")
  const received = active.filter((record) => /^#?\d{5}(-\d+)?/.test(record.gdNo)).length
  return {
    total: active.length,
    received,
    missing: active.length - received,
    receivedPct: pct(received, active.length),
  }
}

/** 공정 도달률. 현재 단계 이후의 공정은 아직 도달하지 않은 것으로 본다. */
export function processFunnel(records: readonly DevRecord[]): ProcessFunnelDatum[] {
  const stageOrder = ["원사", "편직", "염색", "가공", "시험", "완료"]
  const definitions: Array<{ key: ProcessFunnelKey; label: string; minimum: number }> = [
    { key: "yarn", label: "원사", minimum: 0 },
    { key: "knitting", label: "편직", minimum: 1 },
    { key: "dyeing", label: "염색", minimum: 2 },
    { key: "finishing", label: "가공", minimum: 3 },
  ]
  return definitions.map((definition) => {
    const done = records.filter((record) => {
      // 실데이터(processReached)는 공정별 완료일 기준 독립 판정. 없으면(데모 등) 누적 stage 폴백.
      if (record.processReached) return record.processReached[definition.key]
      const index = stageOrder.indexOf(record.stage)
      return index >= definition.minimum
    }).length
    return {
      key: definition.key,
      label: definition.label,
      done,
      total: records.length,
      pct: pct(done, records.length),
    }
  })
}

/** 담당자별 개발 유형과 현재 공정 분포. 네 공정 그룹의 합은 담당자 총 건수와 같다. */
/** processReached 가 없는 레코드(데모 등)는 stage 문자열에서 공정 도달 여부를 유도한다. */
function reachedFromStage(stage: string): NonNullable<DevRecord["processReached"]> {
  const index = ["원사", "편직", "염색", "가공", "시험", "완료"].indexOf(stage)
  return { yarn: index >= 1, knitting: index >= 2, dyeing: index >= 3, finishing: index >= 3 }
}

export function byOwnerDetailed(records: readonly DevRecord[]): OwnerDetailedDatum[] {
  const processDefinitions: Array<{
    key: OwnerProcessKey
    label: string
    matches: (reached: NonNullable<DevRecord["processReached"]>) => boolean
  }> = [
    { key: "unreceived", label: "미접수", matches: ({ yarn }) => !yarn },
    { key: "knitting", label: "편직대기", matches: ({ yarn, knitting }) => yarn && !knitting },
    { key: "dyeing", label: "염색중", matches: ({ knitting, dyeing }) => knitting && !dyeing },
    { key: "registration", label: "등록대기", matches: ({ dyeing, finishing }) => dyeing || finishing },
  ]

  return SAMPLE_OWNERS.map((member) => {
    const owned = records.filter((record) => ownerIncludes(record.owner, member.name))
    const split = devTypeSplit(owned)
    return {
      id: member.id,
      name: member.name,
      displayName: member.label,
      role: member.role,
      ...split,
      process: processDefinitions.map((definition) => {
        const count = owned.filter((record) => definition.matches(record.processReached ?? reachedFromStage(record.stage))).length
        return { key: definition.key, label: definition.label, count, pct: pct(count, owned.length) }
      }),
    }
  })
}

/** 카테고리 카드용 건수·OPT 수·전체 비중. */
export function categoryOverview(records: readonly DevRecord[]): CategoryOverviewDatum[] {
  return CATEGORIES.map((category) => {
    const rows = records.filter((record) => record.category === category)
    const options = new Set(rows.map((record) => `${record.styleNo}::${record.opt}`)).size
    return {
      key: category,
      label: category === "EU MARKET" ? "EU" : category,
      count: rows.length,
      options,
      pct: pct(rows.length, records.length),
    }
  })
}

/** 카테고리 카드 클릭 시 보여줄 대표 스타일 목록. 동일 Style No.는 OPT 수를 합쳐 1행으로 묶는다. */
export function categoryStyleList(
  records: readonly DevRecord[],
  category: string,
): CategoryStyleRow[] {
  const grouped = new Map<string, CategoryStyleRow>()
  for (const record of records) {
    if (record.category !== category) continue
    const key = record.styleNo || "(Style No. 미기재)"
    const current = grouped.get(key)
    if (current) {
      current.options += 1
      for (const name of ownerNames(record.owner)) if (!current.owners.includes(name)) current.owners.push(name)
      if (record.buyer && !current.buyer) current.buyer = record.buyer
      if (record.season && !current.season) current.season = record.season
    } else {
      grouped.set(key, {
        styleNo: key,
        owners: ownerNames(record.owner),
        buyer: record.buyer,
        season: record.season,
        options: 1,
      })
    }
  }
  return [...grouped.values()].sort((a, b) =>
    b.options - a.options || a.styleNo.localeCompare(b.styleNo, "ko-KR", { numeric: true }),
  )
}

/** 레코드 1건의 상태를 판정한다. STATUS 키를 돌려준다. */
export function statusOf(rec: DevRecord, today = new Date()): StatusKey {
  const explicit = String(rec.devStatus ?? "").trim().toLowerCase().replace(/\s+/g, "")
  if (/^(완료|done|complete|completed)$/.test(explicit)) return "done"
  if (/^(hold|보류|drop|reject)$/.test(explicit)) return "hold"
  if (rec.stage === "완료" || rec.flNo) return "done"
  const d = daysLeft(rec.dueDate, today)
  if (d === null) return "progress"
  if (d < 0) return "late"
  if (d <= 3) return "due"
  return "progress"
}

export type ScheduleState = "closed" | "late" | "due" | "open"

/**
 * 일정 상태. HOME 임박·지연과 같은 기준 하나다(R337).
 * 완료 판정(`statusOf`)과 독립이다. FL#이 찍혔어도 실물이 안 왔으면 일정은 열려 있다.
 * 임박 창은 D-0에서 D-7이다. HOME(`homeKpiRecordDetails`)과 같은 창을 쓴다.
 */
export function scheduleStateOf(record: DevRecord, today = new Date()): ScheduleState {
  if (!isScheduleOpen(record)) return "closed"
  const remaining = daysLeft(record.dueDate, today)
  if (remaining === null) return "open"
  if (remaining < 0) return "late"
  if (remaining <= 7) return "due"
  return "open"
}

/**
 * 화면 뱃지와 상태 필터가 함께 쓰는 한 단어 판정(R337).
 * 우선순위는 멈춤, 지연, 임박, 완료, 진행이다.
 * **지연이 완료보다 앞선다.** FL#이 찍혔다고 완료로 보이면 실물이 안 온 지연 건을 놓친다.
 * 그 행의 FL#은 FL# 열에 그대로 보인다.
 */
export function displayStatusOf(record: DevRecord, today = new Date()): StatusKey {
  const base = statusOf(record, today)
  if (base === "hold") return "hold"
  const schedule = scheduleStateOf(record, today)
  if (schedule === "late") return "late"
  if (schedule === "due") return "due"
  return base === "done" ? "done" : "progress"
}

/**
 * 완료 건이 끝난 해.
 *
 * 실물 도착일(Received date)이 기준이다. 비어 있으면 FL 번호의 등록월에서 읽는다.
 * FL#은 `FL + YY + MM + 4자리`라 연·월까지는 믿을 수 있다. 둘 다 없으면 어느 해에
 * 끝난 건지 알 수 없어 `null`이다. 그런 건은 연도 집계에서 빠진다.
 */
export function completedYearOf(record: DevRecord): number | null {
  const received = toDate(record.receivedDate)
  if (received) return received.getFullYear()
  const month = record.flNo ? rddaMonthFromFlNo(record.flNo) : null
  return month ? Number(month.slice(0, 4)) : null
}

/** 당해년도 완료 건인가. DD MASTER 하위 폴더 상단 완료 카드가 이 판정을 쓴다. */
export function isDoneThisYear(record: DevRecord, today = new Date()): boolean {
  if (statusOf(record, today) !== "done") return false
  return completedYearOf(record) === today.getFullYear()
}

/** 진행 중 레코드의 현재 위치를 접수→원사→편직→염색→가공 5단계로 환산한다. */
export function boardStagePosition(row: DevRecord): number {
  if (row.processReached) {
    if (row.processReached.finishing) return 4
    if (row.processReached.dyeing) return 3
    if (row.processReached.knitting) return 2
    if (row.processReached.yarn) return 1
    return 0
  }
  const index = BOARD_STAGES.findIndex((item) => item.label === row.stage)
  return Math.max(0, index)
}

const LANE_URGENCY_RANK: Record<LaneUrgency, number> = {
  normal: 1,
  soon: 2,
  danger: 3,
}

function laneUrgency(record: DevRecord, today: Date): LaneUrgency {
  // 일정 판정 하나만 본다(R337). 예전에는 statusOf의 late와 D-0을 danger로 묶었다.
  const schedule = scheduleStateOf(record, today)
  if (schedule === "late") return "danger"
  if (schedule === "due") return "soon"
  return "normal"
}

function urgentRecordOrder(left: DevRecord, right: DevRecord, today: Date): number {
  const leftUrgency = laneUrgency(left, today)
  const rightUrgency = laneUrgency(right, today)
  const urgencyDiff = LANE_URGENCY_RANK[rightUrgency] - LANE_URGENCY_RANK[leftUrgency]
  if (urgencyDiff) return urgencyDiff
  const leftDays = daysLeft(left.dueDate, today)
  const rightDays = daysLeft(right.dueDate, today)
  if (leftDays !== null && rightDays !== null && leftDays !== rightDays) return leftDays - rightDays
  if (leftDays !== null) return -1
  if (rightDays !== null) return 1
  return String(left.opt).localeCompare(String(right.opt), "ko-KR", { numeric: true })
}

/** 담당자별 5공정 레인과 병목 히트맵에 쓰는 단일 집계. */
export function ownerLaneBoard(rows: readonly DevRecord[], today = new Date()): OwnerLaneBoard {
  const activeRows = rows.filter(isInProgress)
  // 홈 담당자 레인도 개발 실적 보드와 같은 기준: 박근후(개발 미수행) 대신 진영은을 기본 레인으로 둔다.
  const knownOwners: string[] = SAMPLE_OWNERS.map((member) => member.name)
  const ownerOrder = [...knownOwners]
  const ownerSet = new Set(ownerOrder)
  // 병행 건은 두 레인에 모두 선다(R430). 담당이 비면 "미지정" 레인 하나다.
  const ownerNamesOf = (record: DevRecord): string[] => {
    const names = ownerNames(record.owner)
    return names.length ? names : ["미지정"]
  }

  for (const record of activeRows) {
    for (const owner of ownerNamesOf(record)) {
      if (!ownerSet.has(owner)) {
        ownerSet.add(owner)
        ownerOrder.push(owner)
      }
    }
  }

  const stageTotals = BOARD_STAGES.map(() => 0)
  const grouped = new Map<string, Array<Map<string, DevRecord[]>>>()
  for (const owner of ownerOrder) {
    grouped.set(owner, BOARD_STAGES.map(() => new Map<string, DevRecord[]>()))
  }

  for (const record of activeRows) {
    const stageIndex = boardStagePosition(record)
    const styleNo = record.styleNo.trim() || "Style 미기재"
    for (const owner of ownerNamesOf(record)) {
      const stageGroups = grouped.get(owner)![stageIndex]
      const styleRecords = stageGroups.get(styleNo)
      if (styleRecords) styleRecords.push(record)
      else stageGroups.set(styleNo, [record])
    }
    // 단계 합계는 행 수다. 레인 루프 밖에서 한 번만 올린다(R430).
    stageTotals[stageIndex] += 1
  }

  let maxCell = 0
  const laneRows = ownerOrder.map<LaneRow>((owner) => {
    const ownerStages = grouped.get(owner)!
    const cells = ownerStages.map<LaneCell>((styleGroups, stageIndex) => {
      const groups = [...styleGroups.entries()].map<LaneStyleGroup>(([styleNo, records]) => {
        const sortedRecords = [...records].sort((left, right) => urgentRecordOrder(left, right, today))
        const urgency = sortedRecords.reduce<LaneUrgency>((highest, record) => {
          const current = laneUrgency(record, today)
          return LANE_URGENCY_RANK[current] > LANE_URGENCY_RANK[highest] ? current : highest
        }, "normal")
        const activeDays = sortedRecords
          .map((record) => daysLeft(record.dueDate, today))
          .filter((value): value is number => value !== null)
        return {
          styleNo,
          opts: sortedRecords
            .map((record) => record.opt.trim())
            .filter(Boolean)
            .sort((left, right) => left.localeCompare(right, "ko-KR", { numeric: true })),
          records: sortedRecords,
          urgency,
          dayOffset: activeDays.length ? Math.min(...activeDays) : null,
        }
      }).sort((left, right) =>
        LANE_URGENCY_RANK[right.urgency] - LANE_URGENCY_RANK[left.urgency]
        || (left.dayOffset ?? Number.POSITIVE_INFINITY) - (right.dayOffset ?? Number.POSITIVE_INFINITY)
        || left.styleNo.localeCompare(right.styleNo, "ko-KR", { numeric: true }),
      )
      const count = groups.reduce((sum, group) => sum + group.records.length, 0)
      const urgency = groups.length
        ? groups.reduce<LaneUrgency>((highest, group) =>
            LANE_URGENCY_RANK[group.urgency] > LANE_URGENCY_RANK[highest] ? group.urgency : highest,
          groups[0].urgency)
        : "normal"
      const urgencyCounts = groups.reduce<LaneUrgencyCounts>((counts, group) => {
        for (const record of group.records) counts[laneUrgency(record, today)] += 1
        return counts
      }, { normal: 0, soon: 0, danger: 0 })
      maxCell = Math.max(maxCell, count)
      return { stageKey: BOARD_STAGES[stageIndex].key, groups, count, urgency, urgencyCounts }
    })
    return { owner, cells, total: cells.reduce((sum, cell) => sum + cell.count, 0) }
  })

  return { rows: laneRows, stageTotals, total: activeRows.length, maxCell }
}

export function kpis(records: readonly DevRecord[], today = new Date()): KpiSummary {
  let progress = 0
  let done = 0
  let late = 0
  let dueSoon = 0
  for (const record of records) {
    // 업무 상태와 일정 상태를 따로 센다(R337). 한 행이 완료이면서 지연일 수 있다.
    if (statusOf(record, today) === "done") done++
    else progress++
    const schedule = scheduleStateOf(record, today)
    if (schedule === "late") late++
    else if (schedule === "due") dueSoon++
  }
  return { total: records.length, progress, done, late, dueSoon }
}

const FIVE_STAGE_DEFINITIONS = [
  { key: "yarn", label: "원사" },
  { key: "knitting", label: "편직" },
  { key: "dyeing", label: "염색" },
  { key: "finishing", label: "가공" },
  { key: "done", label: "완료" },
] as const

/** 서브페이지의 보드·간트에서 공통으로 쓰는 5단계 진행 위치. 시험은 가공 완료 구간으로 본다. */
function fiveStageIndex(record: DevRecord, today = new Date()): number {
  if (statusOf(record, today) === "done") return 4
  const direct = ["원사", "편직", "염색", "가공", "완료"].indexOf(record.stage)
  if (direct >= 0) return direct
  if (record.stage === "시험") return 3
  const reached = record.processReached
  if (!reached) return 0
  if (reached.finishing) return 3
  if (reached.dyeing) return 3
  if (reached.knitting) return 2
  if (reached.yarn) return 1
  return 0
}

export function subpageCardStats(
  rows: readonly DevRecord[],
  today = new Date(),
): SubpageCardStats {
  const summary = kpis(rows, today)
  const categoryCounts = new Map<string, number>()
  for (const row of rows) {
    const label = row.category || "미지정"
    categoryCounts.set(label, (categoryCounts.get(label) ?? 0) + 1)
  }
  const categoryMix = [...categoryCounts.entries()]
    .map(([label, count]) => ({ label, count, pct: pct(count, rows.length) }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, "ko-KR"))
  const processMix = FIVE_STAGE_DEFINITIONS.map((definition, index) => {
    const count = rows.filter((row) => fiveStageIndex(row, today) === index).length
    return { ...definition, count, pct: pct(count, rows.length) }
  })
  const activeDays = rows
    .filter((row) => statusOf(row, today) !== "done")
    .map((row) => daysLeft(row.dueDate, today))
    .filter((value): value is number => value !== null)

  return {
    total: summary.total,
    progress: summary.progress,
    due: summary.dueSoon,
    late: summary.late,
    categoryMix,
    processMix,
    dueBuckets: [
      { label: "D-7~-4", count: activeDays.filter((value) => value >= 4 && value <= 7).length },
      { label: "D-3~-1", count: activeDays.filter((value) => value >= 1 && value <= 3).length },
      { label: "오늘", count: activeDays.filter((value) => value === 0).length },
    ],
    lateBuckets: [
      { label: "1~3일", count: activeDays.filter((value) => value <= -1 && value >= -3).length },
      { label: "4~7일", count: activeDays.filter((value) => value <= -4 && value >= -7).length },
      { label: "7일+", count: activeDays.filter((value) => value < -7).length },
    ],
  }
}

const localDay = (value: Date): string =>
  `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`

const startOfLocalDay = (value: Date): Date =>
  new Date(value.getFullYear(), value.getMonth(), value.getDate())

const addLocalDays = (value: Date, days: number): Date =>
  new Date(value.getFullYear(), value.getMonth(), value.getDate() + days)

/** 샘플별 접수~완료/납기 리드타임을 동일 날짜 축의 백분율 좌표로 변환한다. */
export function sampleLeadTimeline(
  rows: readonly DevRecord[],
  today = new Date(),
): { rows: LeadTimelineRow[]; minDate: string; maxDate: string; todayPct: number } {
  const normalized = rows.flatMap((record) => {
    const due = toDate(record.dueDate)
    const received = toDate(record.receivedDate)
    const requested = toDate(record.requestDate)
    const fallbackStart = due ? addLocalDays(due, -14) : startOfLocalDay(today)
    const start = startOfLocalDay(requested ?? received ?? fallbackStart)
    const stateKey = statusOf(record, today)
    const state: LeadTimelineRow["state"] = stateKey === "done"
      ? "done"
      : stateKey === "due" || stateKey === "late"
        ? stateKey
        : "progress"
    const preferredEnd = state === "done" ? (received ?? due) : due
    const endCandidate = startOfLocalDay(preferredEnd ?? received ?? addLocalDays(start, 14))
    const end = endCandidate.getTime() < start.getTime() ? start : endCandidate
    return [{ record, start, end, state }]
  })

  if (!normalized.length) return { rows: [], minDate: "", maxDate: "", todayPct: 0 }

  const minTime = Math.min(...normalized.map((item) => item.start.getTime()))
  const rawMaxTime = Math.max(...normalized.map((item) => item.end.getTime()))
  const maxTime = rawMaxTime === minTime ? addLocalDays(new Date(rawMaxTime), 1).getTime() : rawMaxTime
  const span = maxTime - minTime
  const timelineRows = normalized
    .map<LeadTimelineRow>((item) => ({
      record: item.record,
      start: localDay(item.start),
      end: localDay(item.end),
      offsetPct: ((item.start.getTime() - minTime) / span) * 100,
      widthPct: Math.max(0.8, ((item.end.getTime() - item.start.getTime()) / span) * 100),
      progressPct: (fiveStageIndex(item.record, today) + 1) * 20,
      state: item.state,
    }))
    .sort((left, right) => left.start.localeCompare(right.start) || left.end.localeCompare(right.end))

  return {
    rows: timelineRows,
    minDate: localDay(new Date(minTime)),
    maxDate: localDay(new Date(maxTime)),
    todayPct: ((startOfLocalDay(today).getTime() - minTime) / span) * 100,
  }
}

export interface StyleTimelineOption {
  record: DevRecord
  start: string
  end: string
  state: "progress" | "due" | "late" | "done"
  progressPct: number
}

export interface StyleTimelineRow {
  styleNo: string
  owner: string
  category: string
  buyer: string
  start: string
  end: string
  state: StyleTimelineOption["state"]
  options: StyleTimelineOption[]
  doneCount: number
  progressPct: number
}

/** DD 옵션을 Style No.로 묶어 팀 단위 개발 타임라인을 만든다. */
export function styleTimeline(records: readonly DevRecord[], today = new Date()): StyleTimelineRow[] {
  const groups = new Map<string, DevRecord[]>()

  records.forEach((record) => {
    const styleNo = record.styleNo.trim()
    const status = String(record.devStatus ?? "").trim().toLowerCase().replace(/\s+/g, "")
    if (!styleNo || /^(hold|보류|drop|reject)$/.test(status)) return
    const group = groups.get(styleNo)
    if (group) group.push(record)
    else groups.set(styleNo, [record])
  })

  const mostFrequent = (rows: readonly DevRecord[], field: "owner" | "category" | "buyer"): string => {
    const counts = new Map<string, { count: number; first: number }>()
    rows.forEach((row, index) => {
      const value = row[field].trim()
      if (!value) return
      const current = counts.get(value)
      if (current) current.count += 1
      else counts.set(value, { count: 1, first: index })
    })
    return [...counts.entries()]
      .sort((left, right) => right[1].count - left[1].count || left[1].first - right[1].first)[0]?.[0] ?? ""
  }

  const stateRank: Record<StyleTimelineOption["state"], number> = { done: 0, progress: 1, due: 2, late: 3 }

  return [...groups.entries()]
    .map<StyleTimelineRow>(([styleNo, group]) => {
      const options = group.map<StyleTimelineOption>((record) => {
        const due = toDate(record.dueDate)
        const received = toDate(record.receivedDate)
        const requested = toDate(record.requestDate)
        const fallbackStart = due ? addLocalDays(due, -14) : startOfLocalDay(today)
        const start = startOfLocalDay(requested ?? received ?? fallbackStart)
        const remaining = daysLeft(record.dueDate, today)
        const state: StyleTimelineOption["state"] = String(record.receivedDate ?? "").trim()
          ? "done"
          : remaining === null
            ? "progress"
            : remaining < 0
              ? "late"
              : remaining <= 3
                ? "due"
                : "progress"
        const preferredEnd = state === "done" ? (received ?? due) : due
        const endCandidate = startOfLocalDay(preferredEnd ?? received ?? addLocalDays(start, 14))
        const end = endCandidate.getTime() < start.getTime() ? start : endCandidate
        const progressPct = state === "done" ? 100 : (fiveStageIndex(record, today) + 1) * 20
        return { record, start: localDay(start), end: localDay(end), state, progressPct }
      }).sort((left, right) => left.start.localeCompare(right.start) || left.record.opt.localeCompare(right.record.opt, "ko-KR", { numeric: true }))

      const state = options.reduce<StyleTimelineOption["state"]>(
        (worst, option) => stateRank[option.state] > stateRank[worst] ? option.state : worst,
        "done",
      )
      return {
        styleNo,
        owner: mostFrequent(group, "owner"),
        category: mostFrequent(group, "category"),
        buyer: mostFrequent(group, "buyer"),
        start: options[0].start,
        end: options.reduce((latest, option) => option.end > latest ? option.end : latest, options[0].end),
        state,
        options,
        doneCount: options.filter((option) => option.state === "done").length,
        progressPct: Math.round(options.reduce((sum, option) => sum + option.progressPct, 0) / options.length),
      }
    })
    .sort((left, right) =>
      ownerDisplayName(left.owner).localeCompare(ownerDisplayName(right.owner), "ko-KR")
      || left.start.localeCompare(right.start)
      || left.styleNo.localeCompare(right.styleNo, "ko-KR", { numeric: true }),
    )
}

/** DD 완료건의 delivery date. */
export function completionDate(record: DevRecord): string {
  return record.receivedDate || record.dueDate
}

const normalizedLibraryKey = (value: string): string =>
  value.replace(/\s+/g, "").toUpperCase()

const completedTimestamp = (value: string): number =>
  toDate(value)?.getTime() ?? Number.NEGATIVE_INFINITY

/** DD 완료건과 샘플관리대장 아카이브를 병합한다. 동일 건은 DD를 정본으로 유지한다. */
export function completedLibrary(
  records: readonly DevRecord[],
  samples: readonly CompletedSample[],
  today = new Date(),
): CompletedLibraryItem[] {
  const items: CompletedLibraryItem[] = []
  const ddByPrimary = new Map<string, CompletedLibraryItem>()
  const ddByFl = new Map<string, CompletedLibraryItem>()
  const ddByStyle = new Map<string, CompletedLibraryItem>()
  const archiveByPrimary = new Map<string, CompletedLibraryItem>()

  for (const record of records) {
    if (statusOf(record, today) !== "done") continue
    const flKey = normalizedLibraryKey(record.flNo)
    const styleKey = normalizedLibraryKey(record.styleNo)
    const primary = flKey ? `fl:${flKey}` : styleKey ? `style:${styleKey}` : `dd:${record._src.sheet}:${record._src.row}`
    if (ddByPrimary.has(primary)) continue
    const item: CompletedLibraryItem = {
      key: primary,
      styleNo: record.styleNo,
      flNo: record.flNo,
      season: record.season,
      category: record.category,
      buyer: record.buyer,
      owner: record.owner,
      construction: record.construction,
      completedAt: completionDate(record),
      source: "DD",
      record,
      sample: null,
    }
    ddByPrimary.set(primary, item)
    if (flKey) ddByFl.set(flKey, item)
    if (styleKey && !ddByStyle.has(styleKey)) ddByStyle.set(styleKey, item)
    items.push(item)
  }

  samples.forEach((sample, index) => {
    const flKey = normalizedLibraryKey(sample.flNo)
    const styleKey = normalizedLibraryKey(sample.styleNo)
    const ddMatch = (flKey ? ddByFl.get(flKey) : undefined) ?? (styleKey ? ddByStyle.get(styleKey) : undefined)
    if (ddMatch) {
      ddMatch.sample ??= sample
      ddMatch.styleNo ||= sample.styleNo
      ddMatch.flNo ||= sample.flNo
      ddMatch.season ||= sample.season
      ddMatch.category ||= sample.category
      ddMatch.buyer ||= sample.buyer
      ddMatch.owner ||= sample.owner
      ddMatch.construction ||= sample.construction
      ddMatch.completedAt ||= sample.completedAt
      return
    }

    const primary = flKey ? `fl:${flKey}` : styleKey ? `style:${styleKey}` : `archive:${index}`
    const existing = archiveByPrimary.get(primary)
    if (existing) return
    const item: CompletedLibraryItem = {
      key: primary,
      styleNo: sample.styleNo,
      flNo: sample.flNo,
      season: sample.season,
      category: sample.category,
      buyer: sample.buyer,
      owner: sample.owner,
      construction: sample.construction,
      completedAt: sample.completedAt,
      source: "샘플대장",
      record: null,
      sample,
    }
    archiveByPrimary.set(primary, item)
    items.push(item)
  })

  return items.sort((left, right) =>
    completedTimestamp(right.completedAt) - completedTimestamp(left.completedAt)
      || left.styleNo.localeCompare(right.styleNo, "ko-KR", { numeric: true }),
  )
}

const weekStart = (today: Date, offset = 0): Date => {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const mondayOffset = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - mondayOffset + offset * 7)
  return date
}

export function recentWindow(today = new Date(), days = 7): { start: Date; end: Date } {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - days)
  return { start, end }
}

/**
 * HOME 신규 접수·완료 카드의 기본 구간. 전주 월요일부터 오늘까지다.
 * 주간 보고가 월요일 기준이라 화면도 같은 창을 본다. 화면을 열 때마다 이 값으로 시작한다.
 */
export function defaultHomeDateRanges(today = new Date()): HomeKpiRanges {
  const daysSinceMonday = (today.getDay() + 6) % 7
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysSinceMonday - 7)
  const range = { from: localDay(from), to: localDay(today) }
  return { completed: { ...range }, new: { ...range } }
}

const inDateRange = (value: string | undefined, range: HomeDateRange): boolean => {
  const parsed = toDate(value)
  if (!parsed || !range.from || !range.to) return false
  const key = localDay(parsed)
  return key >= range.from && key <= range.to
}

const inWindow = (value: string | undefined, window: { start: Date; end: Date }): boolean => {
  if (!value) return false
  const timestamp = new Date(value).getTime()
  return Number.isFinite(timestamp) && timestamp >= window.start.getTime() && timestamp < window.end.getTime()
}

/** HOME 완료·신규·지연 카드의 상세 목록. 카드 건수도 이 목록 길이를 사용해 항상 일치시킨다. */
export function homeKpiRecordDetails(
  records: readonly DevRecord[],
  today = new Date(),
  ranges = defaultHomeDateRanges(today),
): HomeKpiDetailGroups {
  const completed = records
    .filter((record) => inDateRange(record.receivedDate, ranges.completed))
    .map((record) => ({ record, date: record.receivedDate ?? "", dayOffset: null }))
    .sort((a, b) => b.date.localeCompare(a.date))
  const newlyRegistered = records
    .filter((record) => inDateRange(record.requestDate, ranges.new))
    .map((record) => ({ record, date: record.requestDate ?? "", dayOffset: null }))
    .sort((a, b) => b.date.localeCompare(a.date))
  // 임박·지연은 Due Date로 재고, 완료 여부는 Hanger 수취일로 가른다.
  const schedule = records
    .filter(isScheduleOpen)
    .map((record) => ({ record, remaining: daysLeft(record.dueDate, today) }))
    .filter((item): item is { record: DevRecord; remaining: number } => item.remaining !== null)
  const due = schedule
    .filter((item) => item.remaining >= 0 && item.remaining <= 7)
    .map(({ record, remaining }) => ({ record, date: record.dueDate, dayOffset: remaining, scheduleState: "due" as const }))
    .sort((a, b) => (a.dayOffset ?? 0) - (b.dayOffset ?? 0))
  const late = schedule
    .filter((item) => item.remaining < 0)
    .map(({ record, remaining }) => ({ record, date: record.dueDate, dayOffset: remaining, scheduleState: "late" as const }))
    .sort((a, b) => (a.dayOffset ?? 0) - (b.dayOffset ?? 0))

  return { completed, new: newlyRegistered, due, late }
}

/**
 * DEVELOPMENT 스케줄 알람.
 * HOME 스케줄 카드와 동일한 기준(진행 중 · 납기임박 D-7 이내 · 납기지연 D+)을 사용해
 * 두 화면의 건수가 항상 일치하도록 homeKpiRecordDetails 결과를 그대로 재사용한다.
 */
export function scheduleAlerts(
  records: readonly DevRecord[],
  today = new Date(),
): { due: HomeKpiDetailRow[]; late: HomeKpiDetailRow[]; all: HomeKpiDetailRow[] } {
  const { due, late } = homeKpiRecordDetails(records, today)
  return { due, late, all: [...late, ...due] }
}

export interface ProcessFlowDatum {
  key: ProcessFunnelKey
  label: string
  /** 이번 주(월~일)에 이 공정을 새로 통과한 건수 */
  thisWeek: number
  /** 지난주 같은 기간에 통과한 건수 */
  lastWeek: number
}

const FLOW_DEFINITIONS: Array<{ key: ProcessFunnelKey; label: string }> = [
  { key: "yarn", label: "원사" },
  { key: "knitting", label: "편직" },
  { key: "dyeing", label: "염색" },
  { key: "finishing", label: "가공" },
]

/**
 * 공정별 주간 통과 건수.
 *
 * **분모를 두지 않는다.** 도달률(도달 ÷ 진행 중)은 신규 접수가 들어오거나 완료 건이 진행 중에서
 * 빠질 때마다 내려간다. 완료 건은 네 공정 모두 도달로 세어졌으므로 분자와 분모가 같이 1씩 줄고,
 * 비율이 100%가 아닌 이상 `(a-1)/(b-1)`은 늘 `a/b`보다 작다. 그래서 접수도 완료도 활발한 주에
 * 지표가 나빠 보였다. 신호가 반대였다. 여기서는 "그 주에 몇 건이 이 공정을 지나갔나"만 센다.
 *
 * 기준은 `tech.processDates`의 공정별 완료일이다. 이미 완료된 건도 그 주에 지나간 것은 그대로 센다.
 * 주는 월요일에 시작한다(`weekStart`).
 */
export function processWeeklyFlow(records: readonly DevRecord[], today = new Date()): ProcessFlowDatum[] {
  const thisFrom = localDay(weekStart(today))
  const nextFrom = localDay(addLocalDays(weekStart(today), 7))
  const lastFrom = localDay(weekStart(today, -1))
  return FLOW_DEFINITIONS.map((definition) => {
    let thisWeek = 0
    let lastWeek = 0
    for (const record of records) {
      const date = toDate(processDateOf(record, definition.key))
      if (!date) continue
      const day = localDay(date)
      if (day >= thisFrom && day < nextFrom) thisWeek += 1
      else if (day >= lastFrom && day < thisFrom) lastWeek += 1
    }
    return { key: definition.key, label: definition.label, thisWeek, lastWeek }
  })
}

export interface WeeklyBalance {
  /** 최근 7일 접수(Request Date) */
  intake: number
  /** 최근 7일 완료(Received date) */
  completed: number
  /** 접수 - 완료. 플러스면 재공이 쌓인 구간이다. */
  net: number
}

/**
 * 최근 7일 유입과 완료의 균형.
 *
 * 공정 비율이 흔들리던 원인을 정면으로 보여주는 숫자다. 접수는 Request Date,
 * 완료는 Received date 기준이다. 데이터 소스 규칙의 HOME 완료·접수 카드와 같은 기준이다.
 *
 * 구간은 **오늘에서 7일 전부터 오늘까지**다(`recentWindow`). 월요일 기준 주가 아니다.
 * 달력 주로 끊으면 월요일 아침에는 집계가 거의 비어 보인다. 언제 봐도 같은 길이의
 * 창을 보는 것이 유입과 완료를 비교하는 데 맞다.
 */
export function weeklyIntakeBalance(records: readonly DevRecord[], today = new Date()): WeeklyBalance {
  const window = recentWindow(today, 7)
  const from = localDay(window.start)
  const to = localDay(window.end)
  const inWeek = (value: string | undefined): boolean => {
    const date = toDate(value)
    if (!date) return false
    const day = localDay(date)
    return day >= from && day < to
  }
  let intake = 0
  let completed = 0
  for (const record of records) {
    if (inWeek(record.requestDate)) intake += 1
    if (inWeek(record.receivedDate)) completed += 1
  }
  return { intake, completed, net: intake - completed }
}

export function homeSectionCards(
  records: readonly DevRecord[],
  today = new Date(),
  ranges = defaultHomeDateRanges(today),
): HomeSectionCards {
  const active = records.filter(isInProgress)
  const details = homeKpiRecordDetails(records, today, ranges)
  return {
    // 전체 개발 진행: DEVELOPMENT OVERVIEW 와 동일한 공정 누적 도달률(processFunnel).
    progress: {
      total: active.length,
      process: processFunnel(active),
    },
    lastWeekDone: details.completed.length,
    thisWeekNew: details.new.length,
    scheduleDueSoon: details.due.length,
    scheduleLate: details.late.length,
  }
}

/** HOME KPI 카드용 분포. 현재 수치는 DD records만 사용한다. */
export function homeKpiDetails(records: readonly DevRecord[], today = new Date()): HomeKpiDetails {
  const active = records.filter((record) => statusOf(record, today) !== "done")
  const funnel = processFunnel(active)
  const attention = attentionItems(records, today)
  const weeklyDone = [-3, -2, -1, 0].map((offset) => {
    const start = weekStart(today, offset).getTime()
    const end = start + 7 * 86400000
    return records.filter((record) => {
      if (statusOf(record, today) !== "done" || !record.requestDate) return false
      const timestamp = new Date(record.requestDate).getTime()
      return timestamp >= start && timestamp < end
    }).length
  })
  return {
    process: funnel.map((item, index) => ({
      label: item.label,
      count: index === funnel.length - 1 ? item.done : Math.max(0, item.done - funnel[index + 1].done),
    })),
    weeklyDone,
    weeklyTarget: Math.max(8, Math.round(records.length * 0.2)),
    dueBuckets: [0, 1, 2, 3].map((days) => ({ label: days === 0 ? "오늘" : `D-${days}`, count: attention.filter((item) => item._days === days).length })),
    lateBuckets: [
      { label: "1–3일", count: attention.filter((item) => item._days !== null && item._days <= -1 && item._days >= -3).length },
      { label: "4–7일", count: attention.filter((item) => item._days !== null && item._days <= -4 && item._days >= -7).length },
      { label: "7일+", count: attention.filter((item) => item._days !== null && item._days < -7).length },
    ],
  }
}

export type RddaProductionType = "gd" | "domestic" | "production" | "purchase" | "other"

/** FL 번호의 마지막 네 자리 첫 숫자로 생산처를 구분한다. */
export function rddaProductionType(flNo: string): RddaProductionType {
  const digits = flNo.replace(/\D/g, "")
  const serial = digits.slice(-4)
  if (serial.startsWith("9")) return "gd"
  if (serial.startsWith("5")) return "domestic"
  if (serial.startsWith("0")) return "production"
  if (serial.startsWith("2")) return "purchase"
  return "other"
}

/** FL 번호 형식 FL + YY + MM + 4자리 일련번호에서 등록월을 읽는다. */
export function rddaMonthFromFlNo(flNo: string): string | null {
  const digits = flNo.replace(/\D/g, "")
  if (digits.length < 8) return null
  const encoded = digits.slice(-8)
  const year = Number(encoded.slice(0, 2))
  const month = Number(encoded.slice(2, 4))
  if (!Number.isInteger(year) || month < 1 || month > 12) return null
  return `20${String(year).padStart(2, "0")}-${String(month).padStart(2, "0")}`
}

/**
 * FL 등록 현황 추이.
 * 샘플관리대장 전체와 DD의 고유 FL을 합치며, 같은 FL No.는 대장을 우선해 1건만 집계한다.
 */
export function monthlyDevelopmentTrend(
  records: readonly DevRecord[],
  samples: readonly CompletedSample[],
  today = new Date(),
  monthCount = 12,
): MonthlyDevelopmentDatum[] {
  const span = Math.max(1, Math.round(monthCount))
  const months = Array.from({ length: span }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth() - (span - 1) + index, 1)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
  })
  const byMonth = new Map<string, Record<RddaProductionType, number>>()
  const sourcesByMonth = new Map<string, Set<FlRegistration["source"]>>()
  for (const reg of mergedFlRegistrations(records, samples)) {
    const current = byMonth.get(reg.month) ?? { gd: 0, domestic: 0, production: 0, purchase: 0, other: 0 }
    current[reg.type] += 1
    byMonth.set(reg.month, current)
    const sources = sourcesByMonth.get(reg.month) ?? new Set<FlRegistration["source"]>()
    sources.add(reg.source)
    sourcesByMonth.set(reg.month, sources)
  }
  const latestPopulated = [...months].reverse().find((month) => {
    const values = byMonth.get(month)
    return values ? Object.values(values).some((value) => value > 0) : false
  })
  return months.map((month) => {
    const values = byMonth.get(month) ?? { gd: 0, domestic: 0, production: 0, purchase: 0, other: 0 }
    const sources = sourcesByMonth.get(month)
    const source = sources?.size === 2 ? "혼합" as const : sources?.has("ledger") ? "샘플대장" as const : "DD" as const
    return {
      month,
      total: Object.values(values).reduce((sum, value) => sum + value, 0),
      ...values,
      source,
      latest: month === latestPopulated,
    }
  })
}

export interface MonthlyTsDatum {
  month: string
  total: number
  registered: number
  processing: number
  done: number
  latest: boolean
}

/** 월별 TS 접수(receivedAt) 건수를 상태(등록/처리중/완료)별로 집계한다. 홈 RDDA 추이와 동일한 월 스팬 규칙. */
export function monthlyTsTrend(
  ts: readonly TsRecord[],
  today = new Date(),
  monthCount = 12,
): MonthlyTsDatum[] {
  const span = Math.max(1, Math.round(monthCount))
  const months = Array.from({ length: span }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth() - (span - 1) + index, 1)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
  })
  const buckets = new Map<string, { registered: number; processing: number; done: number }>()
  ts.forEach((record) => {
    const month = (record.receivedAt || "").slice(0, 7)
    if (!month) return
    const bucket = buckets.get(month) ?? { registered: 0, processing: 0, done: 0 }
    if (record.state === "완료") bucket.done += 1
    else if (record.state === "처리중") bucket.processing += 1
    else bucket.registered += 1
    buckets.set(month, bucket)
  })
  const latestPopulated = [...months].reverse().find((month) => {
    const value = buckets.get(month)
    return value ? value.registered + value.processing + value.done > 0 : false
  })
  return months.map((month) => {
    const value = buckets.get(month) ?? { registered: 0, processing: 0, done: 0 }
    return { month, ...value, total: value.registered + value.processing + value.done, latest: month === latestPopulated }
  })
}

export interface FlRegistration {
  flKey: string
  month: string
  owner: string
  type: RddaProductionType
  source: "ledger" | "dd"
}

const normalizeFlKey = (flNo: string): string => flNo.replace(/\s+/g, "").toUpperCase()

/**
 * DD 현황과 샘플관리대장을 하나의 FL 등록 원장으로 합친다(중복 FL은 1건).
 * - 샘플관리대장은 모든 FL을 넣고 FL.#에 인코딩된 YYMM을 쓴다.
 * - DD는 대장에 없는 FL만 넣고 Received Date의 월을 쓴다.
 * - 같은 FL이 대장·DD 양쪽에 있으면 대장을 우선해 하나로 합친다.
 * FL# 없는 행은 등록으로 세지 않는다(작지등록만 되고 FL 미부여 상태).
 */
export function mergedFlRegistrations(
  records: readonly DevRecord[],
  samples: readonly CompletedSample[],
): FlRegistration[] {
  const byFl = new Map<string, FlRegistration>()
  for (const sample of samples) {
    // 1팀 입고 행은 FL 대 R&D No.가 1:N 이라 단일 원장 계약을 깬다. 집계에서 뺀다.
    if (sample.sourceSheet === FABRIC1_INTAKE_SHEET) continue
    if (!sample.flNo) continue
    const month = rddaMonthFromFlNo(sample.flNo)
    if (!month) continue
    const key = normalizeFlKey(sample.flNo)
    if (!byFl.has(key)) byFl.set(key, { flKey: key, month, owner: sample.owner, type: rddaProductionType(sample.flNo), source: "ledger" })
  }
  for (const record of records) {
    if (!record.flNo) continue
    const key = normalizeFlKey(record.flNo)
    if (byFl.has(key)) continue // 중복 FL → 대장 우선(합침)
    const month = record.receivedDate?.slice(0, 7)
    if (!month) continue
    byFl.set(key, { flKey: key, month, owner: record.owner, type: rddaProductionType(record.flNo), source: "dd" })
  }
  return [...byFl.values()]
}

/** 담당자별 월별 FL 등록 추이. DD·대장을 합친 원장(mergedFlRegistrations)에서 담당자별로 분해한다. */
export function ownerMonthlyFlTrend(
  records: readonly DevRecord[],
  samples: readonly CompletedSample[],
  today = new Date(),
  monthCount = 12,
  ownerList: readonly string[] = SAMPLE_OWNERS.map((member) => member.name),
): Record<string, { month: string; count: number }[]> {
  const span = Math.max(1, Math.round(monthCount))
  const months = Array.from({ length: span }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth() - (span - 1) + index, 1)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
  })
  const monthSet = new Set(months)
  const owners = [...ownerList]
  const counts = new Map<string, Map<string, number>>(owners.map((owner) => [owner, new Map()]))
  for (const reg of mergedFlRegistrations(records, samples)) {
    if (!monthSet.has(reg.month)) continue
    for (const name of ownerNames(reg.owner)) {
      const bucket = counts.get(name)
      if (!bucket) continue
      bucket.set(reg.month, (bucket.get(reg.month) ?? 0) + 1)
    }
  }
  return Object.fromEntries(owners.map((owner) => [
    owner,
    months.map((month) => ({ month, count: counts.get(owner)?.get(month) ?? 0 })),
  ]))
}

export interface OwnerFlSourceDatum {
  total: number
  gd: number
  domestic: number
  production: number
  purchase: number
  etc: number
  gdPct: number
  domesticPct: number
  productionPct: number
  purchasePct: number
  etcPct: number
}

/** 샘플관리대장(완료 샘플)에 developer로 등록된 담당자 중 이름이 한글 3글자인 사람 목록. */
export function ledgerDevelopers(samples: readonly CompletedSample[]): string[] {
  const set = new Set<string>()
  for (const sample of samples) {
    const name = (sample.owner ?? "").trim()
    if (/^[가-힣]{3}$/.test(name)) set.add(name)
  }
  return [...set].sort((a, b) => a.localeCompare(b, "ko-KR"))
}

/**
 * 담당자별 기간 FL 등록 건수를 개발처(FL 끝 4자리)로 분해한다.
 * ownerMonthlyFlTrend와 동일한 FL 집합·기간 창을 쓰되, 월 대신 개발처로 집계한다.
 * gd=9천번대(GD개발), domestic=5천번대(자체개발·국내), production=0천번대(생산팀·국내),
 * purchase=2천번대(완사입), etc=그 외.
 */
export function ownerFlSourceBreakdown(
  records: readonly DevRecord[],
  samples: readonly CompletedSample[],
  today = new Date(),
  monthCount = 12,
  owners: readonly string[] = SAMPLE_OWNERS.map((member) => member.name),
): Record<string, OwnerFlSourceDatum> {
  const span = Math.max(1, Math.round(monthCount))
  const months = new Set(Array.from({ length: span }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth() - (span - 1) + index, 1)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
  }))
  const acc = new Map<string, { gd: number; domestic: number; production: number; purchase: number; etc: number }>(
    owners.map((owner) => [owner, { gd: 0, domestic: 0, production: 0, purchase: 0, etc: 0 }]),
  )
  for (const reg of mergedFlRegistrations(records, samples)) {
    if (!months.has(reg.month)) continue
    for (const name of ownerNames(reg.owner)) {
      const bucket = acc.get(name)
      if (!bucket) continue
      if (reg.type === "gd") bucket.gd += 1
      else if (reg.type === "domestic") bucket.domestic += 1
      else if (reg.type === "production") bucket.production += 1
      else if (reg.type === "purchase") bucket.purchase += 1
      else bucket.etc += 1
    }
  }

  return Object.fromEntries(owners.map((owner) => {
    const bucket = acc.get(owner)!
    const total = bucket.gd + bucket.domestic + bucket.production + bucket.purchase + bucket.etc
    const share = (value: number) => (total > 0 ? Math.round((value / total) * 100) : 0)
    return [owner, {
      total,
      gd: bucket.gd,
      domestic: bucket.domestic,
      production: bucket.production,
      purchase: bucket.purchase,
      etc: bucket.etc,
      gdPct: share(bucket.gd),
      domesticPct: share(bucket.domestic),
      productionPct: share(bucket.production),
      purchasePct: share(bucket.purchase),
      etcPct: share(bucket.etc),
    }]
  }))
}

export function homeWorkSummary(
  records: readonly DevRecord[],
  ts: ReadonlyArray<{ state: string; receivedAt: string }>,
  study: ReadonlyArray<{ state: string; dueDate: string }>,
  fabricAnalysis: readonly FabricAnalysisRow[],
  events: ReadonlyArray<{ date: string }>,
  today = new Date(),
): HomeWorkSummary {
  const todayKey = localDay(today)
  const window = recentWindow(today)
  const weekEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7).getTime()
  const studyDue = study.filter((item) => {
    const timestamp = new Date(item.dueDate).getTime()
    return timestamp >= today.getTime() - 86400000 && timestamp < weekEnd
  })
  const doneStudy = studyDue.filter((item) => item.state === "완료").length
  const dueDates = records.filter((record) => record.dueDate).map((record) => ({ date: record.dueDate }))
  const calendarRows = [...events, ...dueDates]
  return {
    ts: {
      received: ts.filter((item) => item.state === "등록").length,
      processing: ts.filter((item) => item.state === "처리중").length,
      done: ts.filter((item) => item.state === "완료").length,
    },
    study: { missing: studyDue.length - doneStudy, completionRate: studyDue.length ? Math.round((doneStudy / studyDue.length) * 100) : 0 },
    fabric: {
      request: fabricAnalysis.filter((item) => inWindow(item.requestDate, window)).length,
      complete: fabricAnalysis.filter((item) => inWindow(item.completeDate, window)).length,
      connected: fabricAnalysis.length > 0,
    },
    calendar: {
      today: calendarRows.filter((item) => item.date.slice(0, 10) === todayKey).length,
      week: calendarRows.filter((item) => {
        const timestamp = new Date(item.date).getTime()
        return timestamp >= today.getTime() - 86400000 && timestamp < weekEnd
      }).length,
    },
  }
}

export function homeTrendCards(
  ts: ReadonlyArray<{ state: string; receivedAt: string; subject: string }>,
  studyFiles: readonly string[],
  trends: ReadonlyArray<{ title: string; date: string; image: string; source: string }>,
): TrendCard[] {
  const recentTs = [...ts]
    .filter((item) => item.state === "완료")
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))[0]
  const studyFile = [...studyFiles].reverse().find((file) => /\.(pptx?|pdf|docx?)$/i.test(file))
  const extension = studyFile?.match(/\.([^.]+)$/)?.[1].toUpperCase() ?? "STUDY"
  const studyTitle = studyFile?.replace(/\.[^.]+$/, "") ?? "최근 업로드 자료 없음"
  const fallback = { title: "새로운 트렌드 자료를 준비 중입니다", date: "", image: "", source: "R&D" }
  const macro = trends[0] ?? fallback
  const fabric = trends[1] ?? trends[0] ?? fallback
  return [
    recentTs
      ? { title: recentTs.subject, tag: "TS", date: recentTs.receivedAt, image: "", source: "기술지원", href: "#/ts" }
      : { title: "최근 완료 TS 없음", tag: "TS", date: "", image: "", source: "기술지원", href: "#/ts" },
    { title: studyTitle, tag: extension, date: "", image: "", source: "STUDY", href: "#/study" },
    { ...macro, tag: "MACRO", href: "#/trend/macro" },
    { ...fabric, tag: "FABRIC", href: "#/trend/fabric" },
  ]
}

/** 날짜 표기가 달라도 실제 날짜를 기준으로 최신 자료가 먼저 오게 정렬한다. 날짜가 없으면 뒤로 보낸다. */
export function sortMaterialsNewest(items: readonly MaterialItem[]): MaterialItem[] {
  return [...items].sort((a, b) => {
    const aTime = toDate(a.date)?.getTime() ?? Number.NEGATIVE_INFINITY
    const bTime = toDate(b.date)?.getTime() ?? Number.NEGATIVE_INFINITY
    return bTime - aTime
      || a.title.localeCompare(b.title, "ko-KR", { numeric: true })
      || a.id.localeCompare(b.id, "ko-KR", { numeric: true })
  })
}

/** 엑셀 자료를 우선해 수동 등록 자료와 합치고 최신순·제목순으로 정렬한다. */
export function materialsOf(
  kind: MaterialKind,
  excelItems: readonly MaterialItem[],
  manualItems: readonly MaterialItem[],
): MaterialItem[] {
  const merged = new Map<string, MaterialItem>()
  manualItems.forEach((item) => merged.set(item.id, item))
  excelItems.forEach((item) => merged.set(item.id, item))
  return sortMaterialsNewest([...merged.values()].filter((item) => item.kind === kind))
}

type TsMaterialSource = {
  id: string
  receivedAt: string
  subject: string
  from?: string
  fromDept?: string
  advisor?: string
  inquiry?: string
  causes?: string
  analysis?: string
  action?: string
  result?: string
  productionSite?: string
  orderVolume?: string
  attachment?: string
  relatedDepartment?: string
  attn?: string
}

const cleanMaterialText = (value: string | undefined): string => value?.trim() ?? ""

const materialSummary = (value: string | undefined): string | undefined => {
  const normalized = cleanMaterialText(value).replace(/\s+/g, " ")
  if (!normalized) return undefined
  return normalized.length > 120 ? `${normalized.slice(0, 120).trimEnd()}…` : normalized
}

const materialDetails = (
  rows: ReadonlyArray<readonly [label: string, value: string | undefined]>,
): NonNullable<MaterialItem["detail"]> | undefined => {
  const detail = rows
    .map(([label, value]) => ({ label, value: cleanMaterialText(value) }))
    .filter((row) => Boolean(row.value))
  return detail.length ? detail : undefined
}

/** 기존 TS 사고사례 레코드를 읽기 전용 자료 카드로 변환한다. */
export function tsMaterials(ts: readonly TsMaterialSource[]): MaterialItem[] {
  return ts.map<MaterialItem>((record) => {
    const productionSite = cleanMaterialText(record.productionSite)
    const relatedDepartments = cleanMaterialText(record.relatedDepartment)
      .split("/")
      .map((value) => value.trim())
      .filter(Boolean)
    const tags = [...new Set([productionSite, ...relatedDepartments].filter(Boolean))]
    const requester = tsRequester(record)

    return {
      id: `ts-${record.id}`,
      kind: "TS",
      title: record.subject,
      summary: materialSummary(record.inquiry || record.analysis || record.causes),
      date: record.receivedAt,
      tags,
      link: httpsMaterialLink(record.attachment),
      owner: ownerDisplayName(cleanMaterialText(record.advisor)) || undefined,
      department: requester.dept || undefined,
      source: "ts",
      detail: materialDetails([
        ["의뢰 부서", requester.dept],
        ["요청자", requester.name],
        ["유관부서", record.relatedDepartment],
        ["수신자", record.attn],
        ["담당", ownerDisplayName(record.advisor ?? "")],
        ["의뢰 내용", record.inquiry],
        ["현황 분석", record.analysis],
        ["원인", record.causes],
        ["해결 방안", record.action],
        ["결과", record.result],
        ["생산처", record.productionSite],
        ["발주량", record.orderVolume],
      ]),
      readOnly: true,
    }
  })
}

const studyMaterialKey = (record: StudyRecord): string =>
  [record.owner, record.week, record.topic]
    .map((value) => String(value).normalize("NFKC").trim().toLocaleLowerCase("ko-KR").replace(/\s+/g, "-"))
    .filter(Boolean)
    .join("-")

/** 기존 STUDY 과제를 읽기 전용 자료 카드로 변환한다. */
export function studyMaterials(study: readonly StudyRecord[]): MaterialItem[] {
  return study.map<MaterialItem>((record) => {
    const category = cleanMaterialText(record.category)
    return {
      id: `study-${studyMaterialKey(record)}`,
      kind: "STUDY",
      title: record.topic,
      summary: materialSummary(record.selectionReason || record.category),
      date: record.completedDate || record.confirmedDate || record.dueDate,
      tags: category ? [category] : [],
      link: httpsMaterialLink(record.materialFile),
      owner: cleanMaterialText(record.owner) || undefined,
      source: "study",
      detail: materialDetails([
        ["주차", record.weekLabel || (record.week ? `${record.week}주차` : "")],
        ["카테고리", record.category],
        ["상태", record.state],
        ["선정 사유", record.selectionReason],
        ["비고", record.reason],
      ]),
      readOnly: true,
    }
  })
}

export function countBy(
  records: readonly DevRecord[],
  key: DevRecordFieldKey,
): CountDatum[] {
  const counts = new Map<string | number, number>()
  for (const record of records) {
    const value = record[key] ?? "(미지정)"
    counts.set(value, (counts.get(value) || 0) + 1)
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
}

export const byCategory = (records: readonly DevRecord[]): CountDatum[] =>
  CATEGORIES.map((category) => ({
    label: category,
    count: records.filter((record) => record.category === category).length,
  }))

export const byOwner = (records: readonly DevRecord[]): CountDatum[] =>
  MEMBERS.map((member) => ({
    label: member.name,
    count: records.filter((record) => ownerIncludes(record.owner, member.name)).length,
  }))

/** 담당자 기준 내 업무 — 마감 급한 순 */
export function myTasks(
  records: readonly DevRecord[],
  owner: string,
  limit = 5,
  today = new Date(),
): DerivedTask[] {
  return records
    .filter((record) => ownerIncludes(record.owner, owner) && statusOf(record, today) !== "done")
    .map((record) => ({
      ...record,
      _status: statusOf(record, today),
      _days: daysLeft(record.dueDate, today),
    }))
    .sort((a, b) => (a._days ?? 9999) - (b._days ?? 9999))
    .slice(0, limit)
}

/** 납기 임박·지연 전체 (HOME 알림·DEVELOPMENT 배지용) */
export const attentionItems = (
  records: readonly DevRecord[],
  today = new Date(),
): DerivedTask[] =>
  records
    .map((record) => ({
      ...record,
      _status: statusOf(record, today),
      _days: daysLeft(record.dueDate, today),
    }))
    .filter((record) => record._status === "late" || record._status === "due")
    .sort((a, b) => (a._days ?? 9999) - (b._days ?? 9999))

/** 데이터 이상 항목 — 원본은 고치지 않고 목록만 만든다 */
export function anomalies(records: readonly DevRecord[]): DataAnomaly[] {
  const seasonOdd: Array<Record<string, string>> = []
  const dueBlank: Array<Record<string, string>> = []
  const ownerBlank: Array<Record<string, string>> = []
  for (const record of records) {
    const season = normalizeSeason(record.season)
    if (season.normalized) {
      seasonOdd.push({
        styleNo: record.styleNo,
        raw: season.raw,
        suggested: season.value,
      })
    }
    if (!record.dueDate && record.stage !== "완료") {
      dueBlank.push({ styleNo: record.styleNo, category: record.category })
    }
    if (!record.owner) {
      ownerBlank.push({ styleNo: record.styleNo, category: record.category })
    }
  }
  return [
    {
      type: "시즌 표기 불일치",
      tone: "warn",
      count: seasonOdd.length,
      samples: seasonOdd.slice(0, 5),
    },
    {
      type: "납기 공란",
      tone: "crit",
      count: dueBlank.length,
      samples: dueBlank.slice(0, 5),
    },
    {
      type: "담당 미지정",
      tone: "warn",
      count: ownerBlank.length,
      samples: ownerBlank.slice(0, 5),
    },
  ].filter((anomaly) => anomaly.count > 0) as DataAnomaly[]
}

/** 주간보고 2줄 — HOME에서 복사 버튼으로 내보낸다 */
export function weeklyLines(
  records: readonly DevRecord[],
  tsRows: readonly WeeklyTsRow[],
  today = new Date(),
): [string, string] {
  const summary = kpis(records, today)
  const tsNew = tsRows.filter((row) => row.state === "등록").length
  const tsProcessing = tsRows.filter((row) => row.state === "처리중").length
  const tsDone = tsRows.filter((row) => row.state === "완료").length
  return [
    `· 개발: 진행 ${summary.progress}건 / 완료 ${summary.done}건 / 지연 ${summary.late}건 (납기 임박 ${summary.dueSoon}건)`,
    `· 기술지원: 접수 ${tsNew}건 / 처리중 ${tsProcessing}건 / 완료 ${tsDone}건`,
  ]
}
