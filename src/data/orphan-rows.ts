import { MEMBERS, RETIRED_MEMBERS, ownerNames, type DevRecord } from "./schema"

export interface OrphanRow {
  /** `recordIdentity` 와 같은 값이어야 한다. `sheet::row` */
  key: string
  /** 담당 칸에 든 글 원문 */
  owner: string
  requestDate: string
}

const memberNames = new Set<string>([...MEMBERS.map((member) => member.name), ...RETIRED_MEMBERS])
const ignoredFields = new Set(["opt", "stage", "devStatus", "requestDate", "registeredAt", "sortOrder", "processReached", "_src", "owner", "devType"])

function isDeepEmpty(value: unknown): boolean {
  if (value == null) return true
  if (typeof value === "string") return value.trim() === ""
  if (typeof value === "boolean") return !value
  if (typeof value === "number") return false
  if (Array.isArray(value)) return value.every(isDeepEmpty)
  if (typeof value === "object") return Object.values(value).every(isDeepEmpty)
  return false
}

export function isOrphanOwnerRow(record: DevRecord): boolean {
  if (!Object.entries(record).every(([key, value]) => ignoredFields.has(key) || isDeepEmpty(value))) return false
  const names = ownerNames(record.owner)
  return names.length === 0 || names.every((name) => !memberNames.has(name))
}

export function orphanOwnerRows(records: readonly DevRecord[]): OrphanRow[] {
  return records.filter(isOrphanOwnerRow).map((record) => ({
    key: `${record._src.sheet}::${record._src.row}`,
    owner: record.owner,
    requestDate: record.requestDate ?? "",
  }))
}

export function removeOrphanRows(records: readonly DevRecord[], plan: Map<string, string>): { next: DevRecord[]; removed: number; skipped: number } {
  if (!plan.size) return { next: records as DevRecord[], removed: 0, skipped: 0 }
  const seen = new Set<string>()
  let removed = 0
  let skipped = 0
  const next = records.filter((record) => {
    const key = `${record._src.sheet}::${record._src.row}`
    if (!plan.has(key)) return true
    seen.add(key)
    if (record.owner !== plan.get(key) || !isOrphanOwnerRow(record)) {
      skipped += 1
      return true
    }
    removed += 1
    return false
  })
  skipped += plan.size - seen.size
  return { next: removed ? next : records as DevRecord[], removed, skipped }
}
