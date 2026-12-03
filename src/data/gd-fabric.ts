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
}

/** DD 열과 GD Hanger Tag actual 필드의 단일 매핑 계약(R466). */
export const GD_FILL_FIELDS: readonly GdFillField[] = [
  { columnId: "actualWidth", actualField: "width", label: "실측 폭", kind: "number" },
  { columnId: "actualWeight", actualField: "weight", label: "실측 중량", kind: "number" },
  { columnId: "shrinkageLength", actualField: "shrinkageLength", label: "축률 L%", kind: "number" },
  { columnId: "shrinkageWidth", actualField: "shrinkageWidth", label: "축률 W%", kind: "number" },
  { columnId: "knitInch", actualField: "knitInch", label: "편직 Inch", kind: "text" },
  { columnId: "knitGauge", actualField: "knitGauge", label: "편직 Gauge", kind: "text" },
  { columnId: "knitNeedles", actualField: "knitNeedles", label: "편직 Needles", kind: "text" },
  { columnId: "loopF", actualField: "loopF", label: "Loop F", kind: "text" },
  { columnId: "loopT", actualField: "loopT", label: "Loop T", kind: "text" },
  { columnId: "loopB", actualField: "loopB", label: "Loop B", kind: "text" },
  { columnId: "greigeWidth", actualField: "greigeWidth", label: "Greige 폭", kind: "number" },
  { columnId: "greigeWeight", actualField: "greigeWeight", label: "Greige 중량", kind: "number" },
  { columnId: "tenterWidth", actualField: "tenterWidth", label: "Tenter 폭", kind: "number" },
  { columnId: "tenterWeight", actualField: "tenterWeight", label: "Tenter 중량", kind: "number" },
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
}

const isDdBlank = (value: CellValue): boolean => value === undefined || value === null || value === ""

function actualValueOf(actual: unknown, key: string): string | number | undefined {
  if (actual === null || typeof actual !== "object") return undefined
  if (!Object.prototype.hasOwnProperty.call(actual, key)) return undefined
  const value = Reflect.get(actual, key)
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
      documents.push(data.actual)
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
      rows.push({ ...base, status: "missing", changes: [], differences: [] })
      continue
    }
    if (actualDocuments.length > 1) {
      duplicateRows += 1
      rows.push({ ...base, status: "duplicate", changes: [], differences: [] })
      continue
    }

    matchedRows += 1
    const actual = actualDocuments[0]
    const changes: GdFillChange[] = []
    const differences: GdFillDifference[] = []
    for (const field of GD_FILL_FIELDS) {
      const column = columnsById.get(field.columnId)
      if (!column) throw new Error(`GD 채우기 열을 찾을 수 없습니다: ${field.columnId}`)
      const value = actualValueOf(actual, field.actualField)
      if (value === undefined) continue
      const before = column.value(record, null)
      if (isDdBlank(before)) {
        if (!isLocked(record, column)) changes.push({ rowId, columnId: field.columnId, before, value })
      } else if ((typeof before === "string" || typeof before === "number") && !sameValue(before, value, field.kind)) {
        differences.push({ columnId: field.columnId, label: field.label, before, value })
      }
    }
    fillCells += changes.length
    differenceCells += differences.length
    rows.push({ ...base, status: "matched", changes, differences })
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
  }
}
