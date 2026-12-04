import { isCompletedFlNo } from "./dd-workflow"
import { normalizeFlKey } from "./fabric-performance"
import type { DevRecord, DevTechnical } from "./schema"

export interface RddaWidthWeight {
  /** 전폭. RDDA 목록의 `사용폭 / 전폭` 중 큰 값이다. */
  width: number
  weight: number
}

export type RddaWidthWeightMap = Map<string, RddaWidthWeight>

export interface RddaActualFillCounts {
  width: number
  weight: number
  rows: number
  /** 유효한 FL# 이 없어 대상이 아닌 행. 채우지 않는다. */
  noFl: number
  /** FL# 은 있는데 파일에서 못 찾은 행. 채우지 않는다. */
  noSource: number
  /** 파일에 폭이 하나라도 들어 있는지. 거짓이면 중량만 채운다. */
  hasWidthSource: boolean
}

const headKey = (value: string) => value.replace(/\s+/g, " ").trim().toUpperCase()

/**
 * `RDDA_수집_폭중량.js` 가 내려받는 CSV 를 읽는다. 열 셋뿐이다(FL NO, Width, Weight).
 *
 * 값에 쉼표가 없는 단순한 파일이라 따옴표 처리를 하지 않는다. 사람이 엑셀에서 손본
 * 파일을 받을 일이 생기면 그때 `range-tsv.ts` 쪽 파서를 쓸 것.
 *
 * **유효한 FL# 이 아닌 줄은 조용히 버린다.** RDDA 쪽에 메모가 섞여 들어오면
 * 뜻 없는 글자가 키가 되어 엉뚱한 행에 값이 붙는다.
 */
export function parseRddaWidthWeightCsv(text: string): { byFl: RddaWidthWeightMap; fileRows: number } {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "")
  const headIndex = lines.findIndex((line) => {
    const heads = line.split(",").map(headKey)
    return heads.includes("FL NO") && heads.includes("WIDTH") && heads.includes("WEIGHT")
  })
  if (headIndex < 0) throw new Error("RDDA 폭·중량 파일이 아닙니다. FL NO, Width, Weight 열이 필요합니다.")

  const heads = lines[headIndex].split(",").map(headKey)
  const flIndex = heads.indexOf("FL NO")
  const widthIndex = heads.indexOf("WIDTH")
  const weightIndex = heads.indexOf("WEIGHT")

  const byFl: RddaWidthWeightMap = new Map()
  for (const line of lines.slice(headIndex + 1)) {
    const cells = line.split(",")
    const flNo = normalizeFlKey(cells[flIndex])
    if (!isCompletedFlNo(flNo)) continue
    byFl.set(flNo, { width: Number(cells[widthIndex]) || 0, weight: Number(cells[weightIndex]) || 0 })
  }

  return { byFl, fileRows: Math.max(0, lines.length - headIndex - 1) }
}

const isEmptyValue = (value: unknown): boolean => value === null || value === undefined || value === ""

type FillPlan = { width: boolean; weight: boolean } | "noFl" | "noSource"

/**
 * **유효한 FL# 이 있는 행만 본다.** 판정은 `isCompletedFlNo`(`FL` + 숫자 8자리) 하나다.
 * FL# 칸에는 `미등록`, `DROP` 같은 메모가 든 행이 많아서 그 글자로 찾으면
 * 뜻 없는 글자에 엉뚱한 값이 붙는다.
 *
 * **빈 칸만 채운다.** 사람이 적어 둔 값은 어떤 경우에도 덮지 않는다.
 * **RDDA 값이 0 이하면 채우지 않는다.** RDDA 는 미등록을 0으로 주는데, 그걸 넣으면
 * 실측한 적도 없는 행에 0이 박히고 중량 0은 `actual.balance` 계산까지 망친다.
 */
function planFill(record: DevRecord, byFl: RddaWidthWeightMap): FillPlan {
  if (!isCompletedFlNo(record.flNo)) return "noFl"
  const source = byFl.get(normalizeFlKey(record.flNo))
  if (!source) return "noSource"
  const actual = record.tech?.actual
  return {
    width: source.width > 0 && isEmptyValue(actual?.width),
    weight: source.weight > 0 && isEmptyValue(actual?.weight),
  }
}

export function countRddaActualFill(records: DevRecord[], byFl: RddaWidthWeightMap): RddaActualFillCounts {
  let hasWidthSource = false
  for (const value of byFl.values()) if (value.width > 0) { hasWidthSource = true; break }
  const counts: RddaActualFillCounts = { width: 0, weight: 0, rows: 0, noFl: 0, noSource: 0, hasWidthSource }

  for (const record of records) {
    const plan = planFill(record, byFl)
    if (plan === "noFl") { counts.noFl += 1; continue }
    if (plan === "noSource") { counts.noSource += 1; continue }
    if (plan.width) counts.width += 1
    if (plan.weight) counts.weight += 1
    if (plan.width || plan.weight) counts.rows += 1
  }

  return counts
}

/**
 * **`actual.balance` 를 손대지 않는다.** `commitRecords` 가 `recalculate = true` 로
 * 저장해서 `recalculateDevelopmentRecords` 가 새 중량으로 다시 계산한다.
 *
 * **안 걸린 행은 같은 객체를, 한 행도 안 바뀌면 받은 배열을 그대로 돌려준다.**
 * 새로 만들면 작업 이력에 손대지도 않은 행이 변경점으로 올라가고,
 * `commitRecords` 의 `edited === before` 빠져나가기가 안 먹어 수천 행을 통째로 다시 쓴다.
 */
export function fillActualFromRdda(records: DevRecord[], byFl: RddaWidthWeightMap): DevRecord[] {
  let changed = false

  const next = records.map((record) => {
    const plan = planFill(record, byFl)
    if (plan === "noFl" || plan === "noSource") return record
    if (!plan.width && !plan.weight) return record
    const source = byFl.get(normalizeFlKey(record.flNo))
    if (!source) return record

    changed = true
    const tech: DevTechnical = { ...record.tech }
    const actual: NonNullable<DevTechnical["actual"]> = { ...tech.actual }
    if (plan.width) actual.width = source.width
    if (plan.weight) actual.weight = source.weight
    tech.actual = actual
    return { ...record, tech }
  })

  return changed ? next : records
}
