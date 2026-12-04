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

/**
 * **실측→Finish 이관(R469)은 2026-12-04 에 지웠다. 되살리지 말 것.**
 *
 * 실측 칸에 남아 있던 GD Finish Condition 값을 Finish 칸으로 옮기는 일회성 작업이었고
 * 박향근이 실행해서 끝났다. 그 뒤 R470 이 RDDA 원장의 전폭·중량을 실측 칸에 채웠다.
 * 지금 실측 폭·중량에 있는 값은 본사가 확인한 값이라 옮길 대상이 아니다.
 *
 * 되살리면 판정(`실측에 값이 있고 Finish 가 비었으면 옮긴다`)이 그대로 걸려서
 * 방금 채운 RDDA 값을 Finish 로 퍼가고 실측을 비운다. 되돌리는 도구가 된다.
 * 2026-12-04 실데이터로 16행이 그 조건에 걸려 있었다.
 */
