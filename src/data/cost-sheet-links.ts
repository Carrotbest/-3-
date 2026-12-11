import type { CostSheetDoc } from "./cost-sheets"
import { isCompletedFlNo } from "./dd-workflow"
import type { DevRecord } from "./schema"

const rowKeyOf = (record: DevRecord): string => `${record._src.sheet}::${record._src.row}`

function indexRecord(index: Map<string, DevRecord | null>, key: string, record: DevRecord): void {
  if (key) index.set(key, index.has(key) ? null : record)
}

export function linkCostSheetDocs(docs: readonly CostSheetDoc[], records: readonly DevRecord[]): CostSheetDoc[] {
  const byGroup = new Map<string, DevRecord | null>()
  const byRowKey = new Map<string, DevRecord | null>()
  for (const record of records) {
    indexRecord(byGroup, record.tech?.costRef?.groupId ?? "", record)
    indexRecord(byRowKey, rowKeyOf(record), record)
  }

  return docs.map((doc) => {
    let record = byGroup.get(doc.groupId)
    if (record === undefined) {
      record = byRowKey.get(doc.rowKey)
      const savedStyle = doc.styleNo?.trim().toUpperCase()
      const currentStyle = record?.styleNo?.trim().toUpperCase()
      if (savedStyle && currentStyle && savedStyle !== currentStyle) return doc
    }
    if (!record) return doc

    const flNo = isCompletedFlNo(record.flNo) ? record.flNo : doc.flNo
    const rowKey = rowKeyOf(record)
    return flNo === doc.flNo && rowKey === doc.rowKey ? doc : { ...doc, flNo, rowKey }
  })
}
