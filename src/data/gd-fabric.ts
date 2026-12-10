import { collection, getDocs, query, where } from "firebase/firestore"

import { arrangeNoOf } from "./dd-workflow"
import type { FabricLedgerItem } from "./fabric-ledger"
import { db } from "./firebase"
import type { DevRecord } from "./schema"

type CellValue = string | number | null | undefined

export interface GdFillField {
  columnId: string
  actualField: string
  label: string
  kind: "number" | "text"
  source: "actual" | "root"
}

/** DD 열과 GD Hanger Tag actual 필드의 단일 매핑 계약(R466). */
export const GD_FILL_FIELDS: readonly GdFillField[] = [
  { columnId: "shrinkageLength", actualField: "shrinkageLength", label: "Finish 축률 L%", kind: "number", source: "actual" },
  { columnId: "shrinkageWidth", actualField: "shrinkageWidth", label: "Finish 축률 W%", kind: "number", source: "actual" },
  { columnId: "knitInch", actualField: "knitInch", label: "편직 Inch", kind: "text", source: "actual" },
  { columnId: "knitGauge", actualField: "knitGauge", label: "편직 Gauge", kind: "text", source: "actual" },
  { columnId: "knitNeedles", actualField: "knitNeedles", label: "편직 Needles", kind: "text", source: "actual" },
  { columnId: "loopF", actualField: "loopF", label: "Loop F", kind: "text", source: "actual" },
  { columnId: "loopT", actualField: "loopT", label: "Loop T", kind: "text", source: "actual" },
  { columnId: "loopB", actualField: "loopB", label: "Loop B", kind: "text", source: "actual" },
  { columnId: "greigeWidth", actualField: "greigeWidth", label: "Greige 폭", kind: "number", source: "actual" },
  { columnId: "greigeWeight", actualField: "greigeWeight", label: "Greige 중량", kind: "number", source: "actual" },
  { columnId: "dryWidth", actualField: "dryWidth", label: "Dry 폭", kind: "number", source: "actual" },
  { columnId: "dryWeight", actualField: "dryWeight", label: "Dry 중량", kind: "number", source: "actual" },
  { columnId: "dryShrinkageLength", actualField: "dryShrinkageLength", label: "Dry 축률 L%", kind: "number", source: "actual" },
  { columnId: "dryShrinkageWidth", actualField: "dryShrinkageWidth", label: "Dry 축률 W%", kind: "number", source: "actual" },
  { columnId: "tenterWidth", actualField: "tenterWidth", label: "Tenter 폭", kind: "number", source: "actual" },
  { columnId: "tenterWeight", actualField: "tenterWeight", label: "Tenter 중량", kind: "number", source: "actual" },
  { columnId: "tenterTemp", actualField: "tenterTemp", label: "Tenter Temp", kind: "number", source: "actual" },
  { columnId: "tenterSpeed", actualField: "tenterSpeed", label: "Tenter Speed", kind: "number", source: "actual" },
  { columnId: "tenterOverFeed", actualField: "tenterOverFeed", label: "Tenter Over Feed", kind: "number", source: "actual" },
  { columnId: "finishWidth", actualField: "finishWidth", label: "Finish 폭", kind: "number", source: "actual" },
  { columnId: "finishWeight", actualField: "finishWeight", label: "Finish 중량", kind: "number", source: "actual" },
  { columnId: "gdRemark", actualField: "gdRemark", label: "GD Remark", kind: "text", source: "root" },
]

export interface GdFillColumn {
  id: string
  value: (record: DevRecord, ledger: FabricLedgerItem | null) => CellValue
}

export interface GdFillChange {
  rowId: string
  columnId: string
  before: CellValue
  value: string | number
}

export interface GdFillDifference {
  columnId: string
  label: string
  before: string | number
  value: string | number
}

export interface GdFillRow {
  key: string
  rowId: string
  owner: string
  styleNo: string
  arrangeNo: string
  status: "matched" | "missing" | "duplicate"
  changes: GdFillChange[]
  differences: GdFillDifference[]
  /** 22개 채우기 열 중 DD가 비어 있는 칸 수. */
  blankCells: number
  /** 그중 GD에도 값이 없어 영영 못 채우는 칸 수. */
  noSourceCells: number
  /** 그중 GD에 값이 있는데 잠겨서 못 채우는 칸 수. */
  lockedCells: number
}

export interface GdFillPlan {
  rows: GdFillRow[]
  comparedRows: number
  matchedRows: number
  missingRows: number
  duplicateRows: number
  blankArrangeRows: number
  fillCells: number
  differenceCells: number
  noSourceCells: number
  lockedCells: number
}

const isDdBlank = (value: CellValue): boolean => value === undefined || value === null || value === ""

function sourceValueOf(document: unknown, source: GdFillField["source"], key: string): string | number | undefined {
  if (document === null || typeof document !== "object") return undefined
  const container = source === "actual" ? Reflect.get(document, "actual") : document
  if (container === null || typeof container !== "object") return undefined
  if (!Object.prototype.hasOwnProperty.call(container, key)) return undefined
  const value = Reflect.get(container, key)
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value !== "") return value
  return undefined
}

function sameValue(before: string | number, value: string | number, kind: GdFillField["kind"]): boolean {
  if (kind === "number") {
    const left = Number(before)
    const right = Number(value)
    return Number.isFinite(left) && Number.isFinite(right) && left === right
  }
  return String(before).trim() === String(value).trim()
}

async function gdDocumentsByArrange(arrangeNos: readonly string[]): Promise<Map<string, unknown[]>> {
  const grouped = new Map<string, unknown[]>()
  for (let start = 0; start < arrangeNos.length; start += 30) {
    const chunk = arrangeNos.slice(start, start + 30)
    const snapshot = await getDocs(query(collection(db, "gdFabricData"), where("arrangeNo", "in", chunk)))
    for (const item of snapshot.docs) {
      const data = item.data()
      const arrangeNo = String(data.arrangeNo ?? "").trim()
      if (!arrangeNo) continue
      const documents = grouped.get(arrangeNo) ?? []
      documents.push(data)
      grouped.set(arrangeNo, documents)
    }
  }
  return grouped
}

export async function buildGdFillPlan<C extends GdFillColumn>(
  records: readonly DevRecord[],
  columns: readonly C[],
  rowIdOf: (record: DevRecord) => string,
  isLocked: (record: DevRecord, column: C) => boolean,
): Promise<GdFillPlan> {
  const targets = records.flatMap((record) => {
    const arrangeNo = arrangeNoOf(record).trim()
    return arrangeNo ? [{ record, arrangeNo }] : []
  })
  const arrangeNos = [...new Set(targets.map((target) => target.arrangeNo))]
  const documents = await gdDocumentsByArrange(arrangeNos)
  const columnsById = new Map(columns.map((column) => [column.id, column]))
  const rows: GdFillRow[] = []
  let matchedRows = 0
  let missingRows = 0
  let duplicateRows = 0
  let fillCells = 0
  let differenceCells = 0
  let totalNoSourceCells = 0
  let totalLockedCells = 0

  for (const { record, arrangeNo } of targets) {
    const actualDocuments = documents.get(arrangeNo) ?? []
    const rowId = rowIdOf(record)
    const base = {
      key: rowId,
      rowId,
      owner: String(record.owner ?? ""),
      styleNo: String(record.styleNo ?? ""),
      arrangeNo,
    }
    if (!actualDocuments.length) {
      missingRows += 1
      rows.push({ ...base, status: "missing", changes: [], differences: [], blankCells: 0, noSourceCells: 0, lockedCells: 0 })
      continue
    }
    if (actualDocuments.length > 1) {
      duplicateRows += 1
      rows.push({ ...base, status: "duplicate", changes: [], differences: [], blankCells: 0, noSourceCells: 0, lockedCells: 0 })
      continue
    }

    matchedRows += 1
    const document = actualDocuments[0]
    const changes: GdFillChange[] = []
    const differences: GdFillDifference[] = []
    let blankCells = 0
    let noSourceCells = 0
    let lockedCells = 0
    for (const field of GD_FILL_FIELDS) {
      const column = columnsById.get(field.columnId)
      if (!column) throw new Error(`GD 채우기 열을 찾을 수 없습니다: ${field.columnId}`)
      const value = sourceValueOf(document, field.source, field.actualField)
      const before = column.value(record, null)
      if (isDdBlank(before)) {
        blankCells += 1
        if (value === undefined) { noSourceCells += 1; continue }
        if (isLocked(record, column)) { lockedCells += 1; continue }
        changes.push({ rowId, columnId: field.columnId, before, value })
        continue
      }
      if (value === undefined) continue
      if ((typeof before === "string" || typeof before === "number") && !sameValue(before, value, field.kind)) {
        differences.push({ columnId: field.columnId, label: field.label, before, value })
      }
    }
    fillCells += changes.length
    differenceCells += differences.length
    totalNoSourceCells += noSourceCells
    totalLockedCells += lockedCells
    rows.push({ ...base, status: "matched", changes, differences, blankCells, noSourceCells, lockedCells })
  }

  return {
    rows,
    comparedRows: targets.length,
    matchedRows,
    missingRows,
    duplicateRows,
    blankArrangeRows: records.length - targets.length,
    fillCells,
    differenceCells,
    noSourceCells: totalNoSourceCells,
    lockedCells: totalLockedCells,
  }
}
