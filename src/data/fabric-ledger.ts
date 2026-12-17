import type {
  CompletedSample,
  DevRecord,
  FabricLedgerEvent,
  FabricLedgerOverride,
  FabricLedgerStatus,
} from "./schema"
import { isCompletedFlNo, isGdRecord } from "./dd-workflow"
import { isDateValue } from "./format"
import { FABRIC1_INTAKE_SHEET, WEB_INTAKE_SHEET } from "./schema"

export interface FabricLedgerOutbound {
  to: string
  division?: string
  qty: number
  date: string
}

/** 취소 이벤트가 무효로 만든 출고 이벤트 id를 모은다. */
export function canceledOutboundIds(events: readonly FabricLedgerEvent[]): Set<string> {
  return new Set(events
    .filter((event) => event.action === "UNOUTBOUND" && Boolean(event.targetEventId))
    .map((event) => event.targetEventId!))
}

/** 원단의 아직 취소되지 않은 가장 최근 출고 한 건을 찾는다. */
export function latestActiveOutbound(
  events: readonly FabricLedgerEvent[],
  fabricKey: string,
  recordId?: string,
): FabricLedgerEvent | null {
  const canceled = canceledOutboundIds(events)
  const matches = (event: FabricLedgerEvent): boolean =>
    recordId && event.recordId ? event.recordId === recordId : event.fabricKey === fabricKey
  return events.reduce<FabricLedgerEvent | null>((latest, event) => {
    if (event.action !== "OUTBOUND" || canceled.has(event.id) || !matches(event)) return latest
    if (!latest) return event
    const time = event.recordedAt || event.occurredAt
    const latestTime = latest.recordedAt || latest.occurredAt
    return time > latestTime ? event : latest
  }, null)
}

export interface FabricLedgerItem {
  key: string
  styleNo: string
  flNo: string
  season: string
  category: string
  buyer: string
  owner: string
  planner: string
  construction: string
  weight: number | ""
  color: string
  dyeing: string
  requestDate: string
  dueDate: string
  completedAt: string
  status: FabricLedgerStatus
  storageNo: string
  sourceSheet: string
  updatedAt: string
  updatedBy: string
  note: string
  yds: number | null
  outbound: FabricLedgerOutbound[]
  outboundTotal: number
  balance: number | null
  intakeAt: string
  intakeByEmail: string
  /** 창고팀이 실물을 확인한 시각. 대장에서 셀을 회색으로 칠하던 표시를 기록으로 남긴 것이다. */
  confirmedAt: string
  /** 창고 rack 칸 번호(K-1-1 형식). 원단별 상태(override)에만 저장한다. */
  rackNo?: string
  locks: { rackNo?: string; yds?: string }
  /** 롤 원단 표시. 원단별 상태(override)에만 저장한다. */
  roll?: boolean
  lastMovedAt: string
  lastOutbound: FabricLedgerOutbound | null
  sourceOrder: number | null
  record: DevRecord | null
  sample: CompletedSample | null
  /**
   * 원단 상세가 쓰는 실무 값 묶음. DD tech와 대장 원문에서 끌어오고,
   * 대장 전용 행은 override.fields로 덮어쓴다. 키 목록은 FABRIC_FIELD_IDS다.
   */
  fields: Record<string, string>
}

export const STORAGE_NO_MAX = 7999

/** 3팀 되감기 시작 번호. 7999 다음은 1000이다(2026-09-22). */
export const STORAGE_NO_WRAP = 1000

/** 1팀 대역. 8000~9999를 돌고 9999 다음은 8000이다(2026-09-22). */
export const FABRIC1_STORAGE_NO_MIN = 8000
export const FABRIC1_STORAGE_NO_MAX = 9999

export function isFabric1Item(item: FabricLedgerItem): boolean {
  return item.sourceSheet === FABRIC1_INTAKE_SHEET
}

export function storageNumberOf(item: FabricLedgerItem): number | null {
  const matched = item.storageNo.trim().match(/^\d{1,5}(?!\d)/)?.[0]
  return matched ? Number(matched) : null
}

/**
 * 화면과 창고팀 자료에 찍는 R&D No. 표기. 롤 원단은 뒤에 R을 붙인다.
 * 저장 값(storageNo)은 숫자 문자열 그대로 둔다. 채번·정렬·중복 검사에 이 함수를 쓰지 마라.
 */
export function storageNoLabel(item: Pick<FabricLedgerItem, "storageNo" | "roll">): string {
  const value = (item.storageNo ?? "").trim()
  if (!value || !item.roll) return value
  return /r$/i.test(value) ? value : `${value}R`
}

/** R&D No. 순환 대역에서 가장 큰 공백 다음 번호를 찾아 시간순 시작점으로 쓴다. */
export function warehouseSequenceStart(
  numbers: readonly number[],
  range: { min: number; max: number } = { min: 1, max: STORAGE_NO_MAX },
): number {
  const sorted = [...new Set(numbers)].sort((left, right) => left - right)
  if (sorted.length < 2) return sorted[0] ?? range.min
  let start = sorted[0]
  const cycleLength = range.max - range.min + 1
  let widest = sorted[0] + cycleLength - sorted[sorted.length - 1]
  for (let index = 1; index < sorted.length; index += 1) {
    const gap = sorted[index] - sorted[index - 1]
    if (gap > widest) {
      widest = gap
      start = sorted[index]
    }
  }
  return start
}

/** 순환 대역의 시작점을 기준으로 펼친 정렬 키. */
export function warehouseOrderKey(
  item: FabricLedgerItem,
  start: number,
  range: { min: number; max: number } = { min: 1, max: STORAGE_NO_MAX },
): number {
  const number = storageNumberOf(item)
  if (number === null) return Number.MAX_SAFE_INTEGER
  const cycleLength = range.max - range.min + 1
  return number >= start ? number - start : number - start + cycleLength
}

/** 원단 상세에서 보고 고치는 값. 앞 15개는 원장 본문 필드, 뒤는 DD tech·대장 원문에서 온 실무 값이다. */
export const FABRIC_FIELD_IDS = [
  "styleNo", "flNo", "season", "category", "buyer", "owner", "planner",
  "construction", "weight", "color", "dyeing", "requestDate", "dueDate", "completedAt", "note",
  "yarnDetail", "millYarn", "millKnitting", "millDyeing", "millFinishing",
  "fds", "yds", "review", "passFail", "actualWidth", "actualWeight", "shrinkageLength", "shrinkageWidth",
  "content", "priceYd", "priceLb", "supplier",
  "millRef",
] as const
export type FabricFieldId = (typeof FABRIC_FIELD_IDS)[number]

/** 원장 본문에 그대로 얹히는 필드. 나머지는 fields 안에만 산다. */
const CORE_FIELD_IDS = new Set<string>([
  "styleNo", "flNo", "season", "category", "buyer", "owner", "planner",
  "construction", "weight", "color", "dyeing", "requestDate", "dueDate", "completedAt", "note",
])

const numberText = (value: number | null | undefined): string =>
  typeof value === "number" && Number.isFinite(value) ? String(value) : ""

const EMPTY_FIELDS: Record<string, string> = Object.freeze({})

/** DD tech와 대장 원문에서 실무 값을 모은다. DD가 있으면 DD가 먼저다. */
function deriveFields(item: FabricLedgerItem): Record<string, string> {
  const tech = item.record?.tech
  const sample = item.sample
  const shrinkage = sample?.inhouse?.shrinkagePct
  const shrinkagePair = shrinkage && typeof shrinkage === "object" ? shrinkage : null
  const shrinkageFlat = typeof shrinkage === "number" ? shrinkage : null
  const mills = tech?.mills
  const ledgerMills = sample?.ledger?.mills
  return {
    yarnDetail: tech?.yarnDetail || sample?.ledger?.yarnDetail || "",
    // 대장의 sample.process는 공정 Status(완료일)다. 업체명이 아니므로 여기에 쓰지 않는다.
    // 대장 업체명은 ledger.mills에 들어 있다.
    millYarn: mills?.yarn || ledgerMills?.yarn || "",
    millKnitting: mills?.knitting || ledgerMills?.knitting || "",
    millDyeing: mills?.dyeing || ledgerMills?.dyeing || "",
    millFinishing: mills?.finishing || ledgerMills?.finishing || "",
    fds: tech?.sampleDates?.fds || "",
    yds: tech?.sampleDates?.yds || "",
    review: tech?.review || "",
    passFail: tech?.passFail || "",
    actualWidth: numberText(tech?.actual?.width ?? sample?.inhouse?.widthCm),
    actualWeight: numberText(tech?.actual?.weight ?? sample?.inhouse?.weightGsm),
    shrinkageLength: numberText(tech?.actual?.shrinkageLength ?? shrinkagePair?.length ?? shrinkageFlat),
    shrinkageWidth: numberText(tech?.actual?.shrinkageWidth ?? shrinkagePair?.width),
    content: "",
    priceYd: "",
    priceLb: "",
    supplier: "",
  }
}

/** override.fields의 원장 본문 필드를 항목에 얹는다. 대장 전용 행의 수정본이 목록에도 보이게 한다. */
function applyCoreFieldOverrides(item: FabricLedgerItem, patch: Record<string, string>): FabricLedgerItem {
  const next: Record<string, unknown> = { ...item }
  Object.entries(patch).forEach(([id, value]) => {
    if (!CORE_FIELD_IDS.has(id)) return
    if (id === "weight") {
      const parsed = Number(value)
      next.weight = value.trim() && Number.isFinite(parsed) ? parsed : ""
      return
    }
    next[id] = value
  })
  return next as unknown as FabricLedgerItem
}

export const FABRIC_STATUS_META: Record<FabricLedgerStatus, { label: string; description: string; tone: string }> = {
  DEVELOPING: { label: "개발 진행", description: "DD에서 개발이 진행 중인 원단", tone: "bg-sky-500" },
  READY: { label: "입고 대기", description: "개발 완료 후 창고 입고를 기다리는 원단", tone: "bg-amber-500" },
  WAREHOUSE: { label: "창고 보관", description: "넘버링 후 창고에 보관 중인 원단", tone: "bg-emerald-500" },
  EXHAUSTED: { label: "소진 완료", description: "사용이 완료되어 재고가 없는 원단", tone: "bg-slate-500" },
  DISPOSED: { label: "폐기", description: "관리자 판단으로 폐기된 원단", tone: "bg-rose-500" },
  REMOVED: { label: "삭제됨", description: "창고 목록에서 숨긴 원단", tone: "bg-slate-400" },
}

const normalized = (value: string | null | undefined): string =>
  (value ?? "").normalize("NFKC").replace(/\s+/g, "").toUpperCase()

const validYds = (value: number | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null

/** 보유 재고가 입력된 항목만 잔량 0 이하를 자동 소진으로 판정한다. */
export function isFabricBalanceExhausted(yds: number | null | undefined, outboundTotal: number): boolean {
  return yds !== null && yds !== undefined && Number.isFinite(yds) && yds - outboundTotal <= 0
}

export function fabricLedgerKey(flNo: string, styleNo: string, fallback = "", storageNo = ""): string {
  const storage = normalized(storageNo)
  if (storage) return `rnd:${storage}`
  const fl = normalized(flNo)
  if (fl) return `fl:${fl}`
  const style = normalized(styleNo)
  if (style) return `style:${style}`
  return `source:${fallback}`
}

function fabricIdentities(storageNo: string, flNo: string, styleNo: string): string[] {
  const identities: string[] = []
  const storage = normalized(storageNo)
  const fl = normalized(flNo)
  const style = normalized(styleNo)
  if (storage) identities.push(`rnd:${storage}`)
  if (fl) identities.push(`fl:${fl}`)
  if (style) identities.push(`style:${style}`)
  return identities
}

function isClosedHistorySample(sample: CompletedSample): boolean {
  const sheet = normalized(sample.sourceSheet ?? "")
  return sheet.includes("소진완료") || sheet.includes("폐기")
}

function closedHistoryBaseKey(sample: CompletedSample): string {
  const values = [
    sample.sourceSheet ?? "",
    sample.storageNo ?? "",
    sample.flNo,
    sample.styleNo,
    sample.season,
    sample.buyer,
  ].map(normalized)
  return `history:${values.map((value) => `${value.length}:${value}`).join("|")}`
}

/**
 * FL이 없는 DD 행의 원장 key.
 * Style No.로 묶으면 옵션이 다른 별개 원단이 한 항목에 뭉쳐 뒤 행이 통째로 사라진다.
 * 행 번호를 쓰지 않아 DD를 다시 올려 행이 밀려도 같은 항목을 가리킨다.
 */
function ddRowBaseKey(record: DevRecord): string {
  const values = [
    record.owner,
    record.styleNo,
    record.season,
    record.color,
    record.construction,
    String(record.weight ?? ""),
    record.dyeing,
    record.opt,
  ].map(normalized)
  return `dd:${values.map((value) => `${value.length}:${value}`).join("|")}`
}

function recordIdentity(record: DevRecord): string {
  return `${record._src.sheet}::${record._src.row}`
}

export function fabricRecordIdentity(record: DevRecord | null): string | undefined {
  return record ? recordIdentity(record) : undefined
}

export function fabricRecordIdOf(item: FabricLedgerItem): string | undefined {
  return item.record ? recordIdentity(item.record) : undefined
}

/** 현재 원장의 key와 호환 색인에서 DD 행 고유번호를 찾는다. */
export function fabricRecordIdIndex(items: readonly FabricLedgerItem[]): Map<string, string> {
  const claimed = new Map<string, string | undefined>()
  items.forEach((item) => claimed.set(item.key, fabricRecordIdOf(item)))
  items.forEach((item) => {
    const recordId = fabricRecordIdOf(item)
    const aliases = [
      ...(item.sample ? fabricIdentities(item.sample.storageNo ?? "", item.sample.flNo, item.sample.styleNo) : []),
      ...(item.record ? [...fabricIdentities("", item.record.flNo, item.record.styleNo), ddRowBaseKey(item.record)] : []),
      ...(item.sample && item.sourceOrder !== null ? [`source:${item.sample.sourceSheet ?? "sample"}::${item.sourceOrder}`] : []),
    ]
    aliases.forEach((key) => {
      if (!claimed.has(key)) claimed.set(key, recordId)
    })
  })
  return new Map([...claimed].filter((entry): entry is [string, string] => entry[1] !== undefined))
}

/**
 * 입고 대기 판정. 개발처에 따라 보는 칸이 다르다.
 *
 * - GD 건: YDS 수취일. 원단 yds가 따로 들어오는 공정이 있다.
 * - 국내 건: Received date. YDS 공정 자체가 없어서 그 칸이 비활성이다.
 *   실물이 들어와도 YDS만 보면 영영 입고 대기로 안 올라간다.
 */
function statusFromRecord(record: DevRecord): FabricLedgerStatus {
  const arrived = isGdRecord(record)
    ? record.tech?.sampleDates?.yds
    : record.receivedDate
  // 비어 있지 않은지가 아니라 날짜인지로 본다. 붙여넣기 사고로 들어간 글자가
  // 수취일로 읽혀 입고 대기까지 올라오는 일이 있다(2026-10-01).
  return isDateValue(arrived) ? "READY" : "DEVELOPING"
}

export function statusFromSample(sample: CompletedSample): FabricLedgerStatus {
  const sheet = normalized(sample.sourceSheet ?? "")
  // 1팀은 실물이 온 뒤에 등록한다. 등록이 곧 창고 보관이다(입고 대기 단계가 없다).
  if (sample.sourceSheet === FABRIC1_INTAKE_SHEET) return "WAREHOUSE"
  if (sheet.includes("폐기")) return "DISPOSED"
  if (sheet.includes("소진완료") || sheet.includes("소진")) return "EXHAUSTED"
  if (sheet.includes("창고보관") || sheet.includes("창고")) return "WAREHOUSE"
  // 입고 대기는 DD MASTER가 만든다(statusFromRecord). GD는 YDS, 국내는 Received date다.
  // 대장 '현황' 시트 행은 여기로 올리지 않는다. 창고에서 직접 추가한 행만 예외다.
  if (sample.sourceSheet === WEB_INTAKE_SHEET) return "READY"
  return "DEVELOPING"
}

const statusRank: Record<FabricLedgerStatus, number> = {
  DEVELOPING: 0,
  READY: 1,
  WAREHOUSE: 2,
  EXHAUSTED: 3,
  DISPOSED: 4,
  REMOVED: 5,
}

/** 직접 등록 행은 배열 위치가 아니라 자기 id로 식별한다. 대장을 다시 올려 행 인덱스가 바뀌어도 기존 기록을 찾는다. */
function sampleFallback(sample: CompletedSample, index: number): string {
  return (sample.sourceSheet === WEB_INTAKE_SHEET || sample.sourceSheet === FABRIC1_INTAKE_SHEET) && sample.id ? sample.id : `${sample.sourceSheet ?? "sample"}::${index}`
}

function emptyFromRecord(record: DevRecord, key: string): FabricLedgerItem {
  return {
    key,
    styleNo: record.styleNo,
    flNo: record.flNo,
    season: record.season,
    category: record.category,
    buyer: record.buyer,
    owner: record.owner,
    planner: record.planner,
    construction: record.construction,
    weight: record.weight,
    color: record.color,
    dyeing: record.dyeing,
    requestDate: record.requestDate ?? "",
    dueDate: record.dueDate,
    completedAt: record.receivedDate ?? "",
    status: statusFromRecord(record),
    storageNo: "",
    sourceSheet: record._src.sheet,
    updatedAt: "",
    updatedBy: "",
    note: record.note,
    yds: null,
    outbound: [],
    outboundTotal: 0,
    balance: null,
    intakeAt: "",
    intakeByEmail: "",
    confirmedAt: "",
    locks: {},
    lastMovedAt: "",
    lastOutbound: null,
    sourceOrder: null,
    record,
    sample: null,
    fields: {},
  }
}

function emptyFromSample(sample: CompletedSample, index: number): FabricLedgerItem {
  return {
    key: fabricLedgerKey(sample.flNo, sample.styleNo, sampleFallback(sample, index), sample.storageNo ?? ""),
    styleNo: sample.styleNo,
    flNo: sample.flNo,
    season: sample.season,
    category: sample.category,
    buyer: sample.buyer,
    owner: sample.owner,
    planner: sample.ledger?.planner ?? "",
    construction: sample.construction,
    weight: sample.inhouse.weightGsm ?? "",
    color: sample.ledger?.color ?? "",
    dyeing: sample.ledger?.dyeingSide ?? "",
    requestDate: sample.requestDate ?? "",
    dueDate: sample.ledger?.dueDate ?? "",
    completedAt: sample.completedAt,
    status: statusFromSample(sample),
    storageNo: sample.storageNo ?? "",
    sourceSheet: sample.sourceSheet ?? "샘플 관리 대장",
    updatedAt: "",
    updatedBy: "",
    note: sample.process.remark,
    yds: null,
    outbound: [],
    outboundTotal: 0,
    balance: null,
    intakeAt: "",
    intakeByEmail: "",
    confirmedAt: "",
    locks: {},
    lastMovedAt: "",
    lastOutbound: null,
    sourceOrder: index,
    record: null,
    sample,
    fields: {},
  }
}

function mergeSample(target: FabricLedgerItem, sample: CompletedSample, index: number): FabricLedgerItem {
  const sampleStatus = statusFromSample(sample)
  const statusUpgrades = statusRank[sampleStatus] > statusRank[target.status]
  return {
    ...target,
    styleNo: target.styleNo || sample.styleNo,
    flNo: target.flNo || sample.flNo,
    season: target.season || sample.season,
    category: target.category || sample.category,
    buyer: target.buyer || sample.buyer,
    owner: target.owner || sample.owner,
    construction: target.construction || sample.construction,
    weight: target.weight || sample.inhouse.weightGsm || "",
    requestDate: target.requestDate || sample.requestDate || "",
    completedAt: target.completedAt || sample.completedAt,
    storageNo: target.storageNo || sample.storageNo || "",
    status: statusUpgrades ? sampleStatus : target.status,
    sourceSheet: sample.sourceSheet || target.sourceSheet,
    note: target.note || sample.process.remark,
    // 항목은 자기가 표시되는 시트의 자리에 앉아야 한다. 상태가 올라가면 그 행의 순서를 따라간다.
    // 그러지 않으면 현황과 창고보관에 같은 R&D No.로 걸친 건이 창고보관 맨 앞으로 튀어 오른다.
    sourceOrder: statusUpgrades ? index : target.sourceOrder ?? index,
    sample: target.sample ?? sample,
  }
}

/**
 * 창고는 샘플관리대장 미러다. 대장 값이 기준이고 DD는 대장 칸이 비었을 때만 채운다.
 * buildFabricLedger가 target에 record가 없을 때만 이 함수를 부른다. 즉 target은 항상 대장에 먼저 존재한 행이다.
 * Style/#은 DD의 'Style No.'(record.styleNo)가 아니다. 그 칸에는 원본 FL이 들어 있어
 * 그대로 쓰면 Style 자리에 FL 번호가 보인다. 대장 Style/#에 대응하는 DD 값은 'GD#/SA#'(gdNo, saNo)다.
 */
function mergeRecord(target: FabricLedgerItem, record: DevRecord): FabricLedgerItem {
  const recordStatus = statusFromRecord(record)
  return {
    ...target,
    styleNo: target.styleNo || record.gdNo || record.saNo,
    flNo: target.flNo || record.flNo,
    season: target.season || record.season,
    category: target.category || record.category,
    buyer: target.buyer || record.buyer,
    owner: target.owner || record.owner,
    planner: target.planner || record.planner,
    construction: target.construction || record.construction,
    weight: target.weight || record.weight,
    color: target.color || record.color,
    dyeing: target.dyeing || record.dyeing,
    requestDate: target.requestDate || record.requestDate || "",
    dueDate: target.dueDate || record.dueDate,
    completedAt: target.completedAt || record.receivedDate || "",
    status: statusRank[recordStatus] > statusRank[target.status] ? recordStatus : target.status,
    note: target.note || record.note,
    record: target.record ?? record,
  }
}

/** R&D No.를 실물 식별자로 우선해 DD와 샘플관리대장을 병합하고 웹 변경 상태를 마지막에 적용한다. */
export function buildFabricLedger(
  records: readonly DevRecord[],
  samples: readonly CompletedSample[],
  overrides: readonly FabricLedgerOverride[],
  fabricEvents: readonly FabricLedgerEvent[] = [],
  /** 목록에서 숨긴(REMOVED) 항목까지 돌려준다. 숨김 기록을 정리하거나 되살릴 때만 쓴다. */
  options: { includeRemoved?: boolean; omitPresentation?: boolean } = {},
): FabricLedgerItem[] {
  const items = new Map<string, FabricLedgerItem>()
  const identityIndex = new Map<string, string>()
  const recordKeyIndex = new Map<string, string>()
  const closedHistoryKeyCounts = new Map<string, number>()
  const ddRowKeyCounts = new Map<string, number>()
  // A single FL can have multiple warehouse rows. Keep every eligible sample candidate.
  const samplePoolByFl = new Map<string, string[]>()

  const registerIdentities = (item: FabricLedgerItem, rowIdentities: readonly string[]) => {
    fabricIdentities(item.storageNo, item.flNo, item.styleNo).concat(rowIdentities).forEach((identity) => {
      if (!identityIndex.has(identity)) identityIndex.set(identity, item.key)
    })
  }

  const resolveKey = (storageNo: string, flNo: string, styleNo: string, fallback: string): string => {
    const directKey = fabricLedgerKey(flNo, styleNo, fallback, storageNo)
    const directMatch = identityIndex.get(directKey)
    if (directMatch) return directMatch

    // R&D No.가 있는 행은 같은 FL이나 Style의 다른 실물에 흡수하지 않는다.
    if (normalized(storageNo)) return directKey

    const fl = normalized(flNo)
    const style = normalized(styleNo)
    return (fl ? identityIndex.get(`fl:${fl}`) : undefined)
      ?? (style ? identityIndex.get(`style:${style}`) : undefined)
      ?? directKey
  }

  samples.forEach((sample, index) => {
    if (isClosedHistorySample(sample)) {
      const baseKey = closedHistoryBaseKey(sample)
      const occurrence = (closedHistoryKeyCounts.get(baseKey) ?? 0) + 1
      closedHistoryKeyCounts.set(baseKey, occurrence)
      // 같은 값 조합이 겹칠 때만 #2부터 순번을 붙여, 행 이동에는 안정적이면서 모든 행을 보존한다.
      const historyKey = occurrence === 1 ? baseKey : `${baseKey}#${occurrence}`
      const item = { ...emptyFromSample(sample, index), key: historyKey, sourceOrder: index }
      items.set(historyKey, item)
      // 종료 이력은 다른 항목과 병합되지 않도록 완성된 자기 key만 등록하고 FL/Style은 색인하지 않는다.
      identityIndex.set(historyKey, historyKey)
      return
    }

    const fallback = sampleFallback(sample, index)
    const storageNo = sample.storageNo ?? ""
    const fabric1 = sample.sourceSheet === FABRIC1_INTAKE_SHEET
    const matchedKey = fabric1
      ? fabricLedgerKey(sample.flNo, sample.styleNo, fallback, storageNo)
      : resolveKey(storageNo, sample.flNo, sample.styleNo, fallback)
    const existing = items.get(matchedKey)
    const item = existing ? mergeSample(existing, sample, index) : emptyFromSample(sample, index)
    items.set(matchedKey, item)
    if (fabric1) {
      // 1팀은 같은 FL에 컬러별로 R&D No.를 따로 매긴다. FL·Style 색인을 올리면
      // 같은 FL 의 3팀 DD 레코드가 1팀 입고 행에 병합된다. 자기 key 만 등록한다.
      identityIndex.set(matchedKey, matchedKey)
      return
    }
    // R&D No.가 key여도 FL을 함께 등록해야 뒤의 DD 레코드가 같은 항목을 찾는다.
    registerIdentities(item, [
      ...fabricIdentities(storageNo, sample.flNo, sample.styleNo),
      `source:${sample.sourceSheet ?? "sample"}::${index}`,
    ])
    const flKey = normalized(sample.flNo)
    if (flKey) {
      const pool = samplePoolByFl.get(flKey) ?? []
      if (!pool.includes(matchedKey)) pool.push(matchedKey)
      samplePoolByFl.set(flKey, pool)
    }
  })

  // Use the DD count only for the conservative one-to-one fallback below.
  const ddCountByFl = new Map<string, number>()
  records.forEach((record) => {
    const fl = isCompletedFlNo(record.flNo) ? normalized(record.flNo) : ""
    if (fl) ddCountByFl.set(fl, (ddCountByFl.get(fl) ?? 0) + 1)
  })
  // 목록에서 숨긴 행이다. 여기에 DD 행을 붙이면 그 DD 행까지 화면에서 사라진다.
  const removedKeys = new Set(overrides.filter((override) => override.status === "REMOVED").map((override) => override.key))
  // Preserve an explicit warehouse link before considering field-based matches.
  const linkedStorageByRecordId = new Map<string, string>()
  overrides.forEach((override) => {
    const storage = normalized(override.storageNo ?? "")
    if (override.recordId && storage) linkedStorageByRecordId.set(override.recordId, `rnd:${storage}`)
  })
  const claimedSampleKeys = new Set<string>()
  const flOccurrence = new Map<string, number>()

  const takeSampleMatch = (record: DevRecord, fl: string): string | undefined => {
    const pool = (samplePoolByFl.get(fl) ?? []).filter((key) =>
      !claimedSampleKeys.has(key) && !items.get(key)?.record && !removedKeys.has(key))
    if (!pool.length) return undefined
    const claim = (key: string): string => {
      claimedSampleKeys.add(key)
      return key
    }

    const linked = linkedStorageByRecordId.get(recordIdentity(record))
    if (linked && pool.includes(linked)) return claim(linked)

    const yarn = normalized(record.tech?.yarnDetail ?? "")
    if (yarn) {
      const matched = pool.find((key) => normalized(items.get(key)?.sample?.ledger?.yarnDetail ?? "") === yarn)
      if (matched) return claim(matched)
    }

    if (pool.length === 1 && (ddCountByFl.get(fl) ?? 0) === 1) return claim(pool[0])
    return undefined
  }

  const ownKeyFor = (_record: DevRecord, fl: string, ddBaseKey: string): string => {
    let base: string
    if (fl) {
      const occurrence = (flOccurrence.get(fl) ?? 0) + 1
      flOccurrence.set(fl, occurrence)
      base = occurrence === 1 ? `fl:${fl}` : `fl:${fl}#${occurrence}`
    } else {
      const occurrence = (ddRowKeyCounts.get(ddBaseKey) ?? 0) + 1
      ddRowKeyCounts.set(ddBaseKey, occurrence)
      base = occurrence === 1 ? ddBaseKey : `${ddBaseKey}#${occurrence}`
    }
    let key = base
    let suffix = 2
    while (items.has(key)) {
      key = `${base}@${suffix}`
      suffix += 1
    }
    return key
  }

  records.forEach((record) => {
    const ddBaseKey = ddRowBaseKey(record)
    // FL# 칸에는 번호 대신 메모가 들어 있는 행이 많다(미등록, DROP, 컬러 잘못염색됨 …).
    // 그런 글자를 원단 식별자로 쓰면 뜻이 없는 글자로 행이 묶이거나 갈라진다.
    // 형식이 맞는 번호일 때만 FL 로 보고, 글자만 있는 행은 FL 이 빈 행과 똑같이 자기 key 를 갖는다.
    // R287: 예전에는 글자로 색인을 찾아 합쳤다. 'DROP'으로 바꾼 DD 행 4개가 FL 'Drop'인 옛 대장 샘플에
    // 통째로 흡수되어 창고보관 3건이 사라지고 1건이 다른 원단으로 보였다. 글자로 합치지 말 것.
    const fl = isCompletedFlNo(record.flNo) ? normalized(record.flNo) : ""
    // Allocate every DD row's own key first so match success cannot shift later keys.
    const ownKey = ownKeyFor(record, fl, ddBaseKey)
    const matchedKey = (fl ? takeSampleMatch(record, fl) : undefined) ?? ownKey

    const existing = items.get(matchedKey)
    // Candidate matching excludes items that already own a DD record, so no DD row is swallowed here.
    const item = existing ? (existing.record ? existing : mergeRecord(existing, record)) : emptyFromRecord(record, matchedKey)
    items.set(matchedKey, item)
    recordKeyIndex.set(recordIdentity(record), matchedKey)
    // 색인은 살아 있는 항목 key 보다 뒤에 본다(resolveStoredKey). 그래서 dd: key 를 남겨도
    // 실제로 그 key 를 쓰는 다른 행이 있으면 그쪽이 이긴다.
    registerIdentities(item, [...fabricIdentities("", record.flNo, record.styleNo), ddBaseKey])
  })

  // 현재 key가 아니면 예전 fl:/style: key를 색인으로 해석해 기존 웹 기록을 이어 붙인다.
  const resolveStoredKey = (key: string): string | undefined => items.has(key) ? key : identityIndex.get(key)
  const resolveEntryKey = (key: string, recordId?: string): string | undefined =>
    (recordId ? recordKeyIndex.get(recordId) : undefined) ?? resolveStoredKey(key)
  const overrideMap = new Map<string, FabricLedgerOverride>()
  overrides.forEach((override) => {
    const itemKey = resolveEntryKey(override.key, override.recordId)
    if (!itemKey) return
    // 한 항목에 여러 key 의 기록이 붙을 수 있다. FL 을 나중에 적어 key 가 바뀐 뒤 손으로 다시 입고하면
    // 예전 dd: 기록과 새 fl: 기록이 둘 다 살아 있다. 배열 순서는 팀 공유 병합에 따라 흔들리므로
    // 저장 시각이 늦은 것을 쓴다. 마지막에 사람이 한 처리가 이긴다.
    const current = overrideMap.get(itemKey)
    if (current && (current.updatedAt || "") > (override.updatedAt || "")) return
    overrideMap.set(itemKey, override)
  })
  const outboundMap = new Map<string, FabricLedgerOutbound[]>()
  const intakeMap = new Map<string, string>()
  const intakeByMap = new Map<string, string>()
  const confirmMap = new Map<string, string>()
  // 재고는 시간 순으로 쌓아야 하므로 오래된 기록부터 훑는다.
  // 배열 순서를 쓰면 안 된다. 팀 공유 병합이 새 기록을 배열 끝으로 보내 최신 기록이 가장 오래된 것으로 뒤집힌다.
  // 출고 날짜는 사용자가 과거로 고를 수 있으므로 표시용 occurredAt이 아니라 기록 시각을 기준으로 한다.
  const eventOrder = (event: FabricLedgerEvent): string => event.recordedAt || event.occurredAt
  const canceledOutbounds = canceledOutboundIds(fabricEvents)
  ;[...fabricEvents].sort((left, right) => eventOrder(left).localeCompare(eventOrder(right))).forEach((event) => {
    const itemKey = resolveEntryKey(event.fabricKey, event.recordId)
    if (!itemKey) return
    // 입고 대기로 내려가면 그 원단의 재고 기간이 끝난다. 다음 입고부터 다시 센다.
    // 되돌리기든 이력에서의 복구든 도착 상태가 기준이다.
    // 기록 자체는 지우지 않으므로 원단 상세의 이력에는 그대로 남는다.
    if (event.toStatus === "READY") {
      outboundMap.delete(itemKey)
      intakeMap.delete(itemKey)
      intakeByMap.delete(itemKey)
    }
    // 소진에서 창고 보관으로 되돌리는 것은 나갔던 원단이 돌아왔다는 뜻이다(R381, 2026-11-02
    // 박향근 확정). 재가공 때문에 전량 반출했다가 같은 번호로 다시 들어오는 경우가 그것이다.
    // 출고 기간을 거기서 끝내고 0부터 다시 센다. 그러지 않으면 복구 직후 잔량이 0이라
    // 보유 재고를 고치는 순간 자동 소진이 다시 걸려 그 행이 이력으로 넘어간다.
    // 입고 시각과 등록자는 지우지 않는다. 번호와 입고 기록이 그대로 살아 있기 때문이다.
    // **폐기(DISPOSED)에서의 복구는 여기 들지 않는다.** 폐기는 출고와 무관하다.
    if (event.action === "RESTORE" && event.fromStatus === "EXHAUSTED" && event.toStatus === "WAREHOUSE") {
      outboundMap.delete(itemKey)
    }
    if (event.action === "RECEIVE") {
      const previous = intakeMap.get(itemKey) ?? ""
      if (event.occurredAt > previous) {
        intakeMap.set(itemKey, event.occurredAt)
        intakeByMap.set(itemKey, event.actorEmail ?? "")
      }
    }
    if (event.action === "CONFIRM") {
      const previous = confirmMap.get(itemKey) ?? ""
      if (event.occurredAt > previous) confirmMap.set(itemKey, event.occurredAt)
    }
    // 창고를 떠나거나 되돌아오면 실물 확인은 무효가 된다. 다시 확인받아야 한다.
    // UNCONFIRM은 잘못 누른 확인만 되돌린다. 상태·채번·재고는 그대로 두고 확인 표시만 지운다.
    if (event.action === "RESTORE" || event.action === "DISPOSE" || event.action === "EXHAUST" || event.action === "UNRECEIVE" || event.action === "UNCONFIRM" || event.action === "UNOUTBOUND") confirmMap.delete(itemKey)
    if (event.action !== "OUTBOUND" || canceledOutbounds.has(event.id) || typeof event.qty !== "number" || !Number.isFinite(event.qty) || event.qty <= 0) return
    const current = outboundMap.get(itemKey) ?? []
    current.push({ to: event.to?.trim() || "미입력", division: event.division?.trim() || undefined, qty: event.qty, date: event.occurredAt })
    outboundMap.set(itemKey, current)
  })

  const visibleItems = [...items.values()].map((item) => {
    const override = overrideMap.get(item.key)
    const yds = validYds(override?.yds)
    const outbound = (outboundMap.get(item.key) ?? []).sort((left, right) => right.date.localeCompare(left.date))
    const outboundTotal = outbound.reduce((sum, event) => sum + event.qty, 0)
    const balance = yds === null ? null : yds - outboundTotal
    const intakeAt = intakeMap.get(item.key) ?? ""
    const confirmedAt = confirmMap.get(item.key) ?? ""
    const lastOutbound = outbound[0] ?? null
    // 반출이 없으면 입고일로, 입고 이력도 없으면 빈 문자열로 유지한다.
    const lastMovedAt = lastOutbound?.date ?? intakeAt
    const merged = override ? {
      ...item,
      status: override.status,
      storageNo: override.storageNo ?? item.storageNo,
      rackNo: override.rackNo,
      locks: override.locks ?? {},
      roll: override.roll,
      note: override.note ?? item.note,
      updatedAt: override.updatedAt,
      updatedBy: override.updatedBy,
    } : item
    // 대장 전용 행은 상세에서 고친 값이 override.fields에 쌓인다. 본문 필드에 얹고 실무 값도 덮어쓴다.
    const patched = override?.fields ? applyCoreFieldOverrides(merged, override.fields) : merged
    // 소진 완료는 정의상 잔량이 없다(R382, 2026-11-02 박향근 확정). 수동 소진(EXHAUST)과
    // 대장 이관분은 출고 기록 없이 상태만 바뀌어서 `yds - 0` 이 그대로 남아 이력 탭 Stock 칸에
    // `1/1` 로 떴다. 다 써서 나간 원단이 재고를 들고 있는 것처럼 보인다.
    // **폐기(DISPOSED)에는 걸지 말 것.** 폐기는 잔량이 곧 버린 수량이고
    // `warehouse-export.ts` 의 창고팀 보고서 「폐기 yds」가 그 값을 더한다. 0으로 만들면 집계가 0이 된다.
    // 저장값은 건드리지 않는다. 원장이 내는 값만 0이다. 복구하면 상태가 바뀌므로 잔량이 저절로 돌아온다.
    const shownBalance = patched.status === "EXHAUSTED" && balance !== null ? 0 : balance
    const stocked = { ...patched, yds, outbound, outboundTotal, balance: shownBalance, intakeAt, intakeByEmail: intakeByMap.get(item.key) ?? "", confirmedAt, lastMovedAt, lastOutbound }
    if (options.omitPresentation) return { ...stocked, fields: EMPTY_FIELDS }
    return { ...stocked, fields: { ...deriveFields(stocked), ...(override?.fields ?? {}) } }
  }).filter((item) => options.includeRemoved || item.status !== "REMOVED")
  if (options.omitPresentation) return visibleItems
  return visibleItems.sort((left, right) => {
    const statusComparison = statusRank[left.status] - statusRank[right.status]
    if (statusComparison) return statusComparison

    if (left.sourceOrder !== null || right.sourceOrder !== null) {
      if (left.sourceOrder === null) return 1
      if (right.sourceOrder === null) return -1
      const sourceOrderComparison = left.sourceOrder - right.sourceOrder
      if (sourceOrderComparison) return sourceOrderComparison
    } else {
      // 세 날짜가 모두 비어 있을 수 있다. 빈 문자열로 떨어뜨리지 않으면 정렬이 죽는다(R517).
      const leftDate = left.updatedAt || left.completedAt || left.requestDate || ""
      const rightDate = right.updatedAt || right.completedAt || right.requestDate || ""
      const dateComparison = leftDate.localeCompare(rightDate)
      if (dateComparison) return dateComparison
    }

    return (left.styleNo ?? "").localeCompare(right.styleNo ?? "", "ko-KR", { numeric: true })
  })
}

/**
 * 창고보관 장부 지문(R289). R&D No.마다 [보유 재고, 잔량, Rack No., 실물 확인 여부, 롤]을 모은다.
 * DD MASTER, 원단 상세, 직접 추가 원단 편집으로는 이 값이 바뀌면 안 된다.
 * 같은 번호가 둘이면 둘 다 담는다. 개수가 바뀌어도 변화로 잡힌다.
 */
export function warehouseFingerprint(items: readonly FabricLedgerItem[]): Map<string, string> {
  const faces = new Map<string, string[]>()
  items.forEach((item) => {
    if (item.status !== "WAREHOUSE") return
    const no = item.storageNo.trim() || "(번호 없음)"
    const list = faces.get(no) ?? []
    list.push(JSON.stringify([item.yds, item.balance, item.rackNo ?? "", Boolean(item.confirmedAt), Boolean(item.roll)]))
    faces.set(no, list)
  })
  return new Map([...faces].map(([no, list]) => [no, list.sort().join("|")]))
}

export interface WarehouseDrift {
  removed: string[]
  added: string[]
  changed: string[]
}

/** 두 지문을 비교한다. allowed 에 든 번호의 변화는 세지 않는다(그 처리가 바꾸기로 한 원단). */
export function warehouseDrift(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  allowed: ReadonlySet<string> = new Set(),
): WarehouseDrift {
  const removed: string[] = []
  const added: string[] = []
  const changed: string[] = []
  before.forEach((face, no) => {
    if (allowed.has(no)) return
    const next = after.get(no)
    if (next === undefined) removed.push(no)
    else if (next !== face) changed.push(no)
  })
  after.forEach((_face, no) => {
    if (!allowed.has(no) && !before.has(no)) added.push(no)
  })
  const order = (left: string, right: string) => left.localeCompare(right, undefined, { numeric: true })
  return { removed: removed.sort(order), added: added.sort(order), changed: changed.sort(order) }
}

export const hasWarehouseDrift = (drift: WarehouseDrift): boolean =>
  drift.removed.length + drift.added.length + drift.changed.length > 0
