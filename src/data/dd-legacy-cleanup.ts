import type { DevRecord } from "./schema"

export interface LegacyFieldCounts {
  washWidth: number
  washWeight: number
  finishBrush: number
  finishChemical: number
  rows: number
}

const hasOwn = (value: Record<string, unknown>, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key)

export function countLegacyFields(records: DevRecord[]): LegacyFieldCounts {
  const counts: LegacyFieldCounts = { washWidth: 0, washWeight: 0, finishBrush: 0, finishChemical: 0, rows: 0 }

  for (const record of records) {
    const tech = record.tech as Record<string, unknown> | undefined
    if (!tech) continue
    const stageData = tech.stageData as Record<string, unknown> | undefined
    const wash = stageData?.wash as Record<string, unknown> | undefined
    const finish = tech.finish as Record<string, unknown> | undefined
    const hasWash = Boolean(stageData && hasOwn(stageData, "wash"))
    const hasFinish = hasOwn(tech, "finish")

    if (wash && hasOwn(wash, "width")) counts.washWidth += 1
    if (wash && hasOwn(wash, "weight")) counts.washWeight += 1
    if (finish && hasOwn(finish, "brush")) counts.finishBrush += 1
    if (finish && hasOwn(finish, "chemical")) counts.finishChemical += 1
    if (hasWash || hasFinish) counts.rows += 1
  }

  return counts
}

export function stripLegacyFields(records: DevRecord[]): DevRecord[] {
  let changed = false
  const next = records.map((record) => {
    const currentTech = record.tech as Record<string, unknown> | undefined
    if (!currentTech) return record
    const currentStageData = currentTech.stageData as Record<string, unknown> | undefined
    const hasWash = Boolean(currentStageData && hasOwn(currentStageData, "wash"))
    const hasFinish = hasOwn(currentTech, "finish")
    if (!hasWash && !hasFinish) return record

    changed = true
    const tech = { ...currentTech }
    if (hasFinish) delete tech.finish
    if (hasWash && currentStageData) {
      const stageData = { ...currentStageData }
      delete stageData.wash
      if (Object.keys(stageData).length) tech.stageData = stageData
      else delete tech.stageData
    }
    return { ...record, tech: tech as DevRecord["tech"] }
  })

  return changed ? next : records
}

export interface ActualMoveCounts {
  width: number
  weight: number
  rows: number
  conflicts: number
}

/**
 * 실측 폭/중량에 남아 있는 값은 원래 GD 의 Finish Condition 에서 온 것이다.
 * R468 이 실측 칸을 본사 실측 전용으로 바꿨으므로 그 값을 Finish 칸으로 옮긴다.
 *
 * **Finish 쪽에 이미 값이 있으면 옮기지 않는다.** 두 값이 다를 수 있고
 * 덮으면 어느 쪽이 맞는지 알 길이 사라진다. 그런 행은 `conflicts` 로 세어
 * 사람이 보고 정하게 둔다(원데이터 불변).
 *
 * `actual.balance` 는 손대지 않는다. `commitRecords` 가 `recalculate = true` 로
 * 저장해서 `recalculateDevelopmentRecords` 가 빈 중량을 보고 null 로 다시 쓴다.
 */
const isEmptyValue = (value: unknown): boolean => value === null || value === undefined || value === ""

function planMove(tech: Record<string, unknown> | undefined) {
  const actual = tech?.actual as Record<string, unknown> | undefined
  const finish = (tech?.stageData as Record<string, unknown> | undefined)?.finish as Record<string, unknown> | undefined
  const result = { width: false, weight: false, conflicts: 0 }
  for (const key of ["width", "weight"] as const) {
    if (isEmptyValue(actual?.[key])) continue
    if (isEmptyValue(finish?.[key])) result[key] = true
    else result.conflicts += 1
  }
  return result
}

export function countActualMoves(records: DevRecord[]): ActualMoveCounts {
  const counts: ActualMoveCounts = { width: 0, weight: 0, rows: 0, conflicts: 0 }
  for (const record of records) {
    const plan = planMove(record.tech as Record<string, unknown> | undefined)
    if (plan.width) counts.width += 1
    if (plan.weight) counts.weight += 1
    counts.conflicts += plan.conflicts
    if (plan.width || plan.weight) counts.rows += 1
  }
  return counts
}

export function moveActualToFinish(records: DevRecord[]): DevRecord[] {
  let changed = false
  const next = records.map((record) => {
    const currentTech = record.tech as Record<string, unknown> | undefined
    const plan = planMove(currentTech)
    if (!plan.width && !plan.weight) return record

    changed = true
    const actual = { ...(currentTech!.actual as Record<string, unknown>) }
    const stageData = { ...(currentTech!.stageData as Record<string, unknown> | undefined) }
    const finish = { ...(stageData.finish as Record<string, unknown> | undefined) }
    for (const key of ["width", "weight"] as const) {
      if (!plan[key]) continue
      finish[key] = actual[key]
      delete actual[key]
    }
    stageData.finish = finish
    return { ...record, tech: { ...currentTech, actual, stageData } as DevRecord["tech"] }
  })
  return changed ? next : records
}
