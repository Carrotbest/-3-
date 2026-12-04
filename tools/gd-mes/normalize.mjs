import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url))
const INPUT_DIR = path.join(TOOL_DIR, "out", "hangertag")
const OUTPUT_PATH = path.join(TOOL_DIR, "out", "normalized", "hangertag.json")

const IDENTIFIER_COLUMNS = {
  arrangeNo: "Arrange No",
  parts: "Parts",
  inputDate: "Input Date",
  buyer: "Buyer",
  styleNo: "Style",
  color: "Color",
  fabric: "Fabric",
  labResult: "Inhouse Lab/Result",
}

const VALUE_COLUMNS = {
  shrinkageLength: "Finish Condition/S.L",
  shrinkageWidth: "Finish Condition/S.W",
  knitInch: "Knitting M/C/Width",
  knitGauge: "Knitting M/C/Gauge",
  knitNeedles: "Knitting M/C/Needles",
  loopF: "Loop Length/F",
  loopT: "Loop Length/T",
  loopB: "Loop Length/B",
  greigeWidth: "Fabric/Width",
  greigeWeight: "Fabric/g/㎡",
  dryWidth: "Dry Condition/Width",
  dryWeight: "Dry Condition/g/㎡",
  dryShrinkageLength: "Dry Condition/S.L",
  dryShrinkageWidth: "Dry Condition/S.W",
  tenterWidth: "Tenter Condition/Width",
  tenterWeight: "Tenter Condition/g/㎡",
  tenterTemp: "Tenter Condition/Temp",
  tenterSpeed: "Tenter Condition/Speed",
  tenterOverFeed: "Tenter Condition/Over Feed",
  finishWidth: "Finish Condition/Width",
  finishWeight: "Finish Condition/g/㎡",
}
const GD_REMARK_COLUMN = "Remark(Keeping)"

function parseCsv(source) {
  const text = source.replace(/^\uFEFF/, "")
  const rows = []
  let row = []
  let field = ""
  let quoted = false

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        field += character
      }
      continue
    }

    if (character === '"' && field.length === 0) {
      quoted = true
    } else if (character === ",") {
      row.push(field)
      field = ""
    } else if (character === "\r" || character === "\n") {
      if (character === "\r" && text[index + 1] === "\n") index += 1
      row.push(field)
      rows.push(row)
      row = []
      field = ""
    } else {
      field += character
    }
  }

  if (quoted) throw new Error("닫히지 않은 CSV 따옴표가 있습니다.")
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function combinedHeaders(groupRow, detailRow) {
  const length = Math.max(groupRow.length, detailRow.length)
  return Array.from({ length }, (_, index) => {
    const group = (groupRow[index] ?? "").trim()
    const detail = (detailRow[index] ?? "").trim()
    if (!group || group === detail) return detail || group
    if (!detail) return group
    return `${group}/${detail}`
  })
}

function requireColumns(headers, fileName) {
  const indexes = new Map(headers.map((header, index) => [header, index]))
  const required = [...Object.values(IDENTIFIER_COLUMNS), ...Object.values(VALUE_COLUMNS), GD_REMARK_COLUMN]
  const missing = required.filter((header) => !indexes.has(header))
  if (missing.length > 0) {
    throw new Error(`${fileName}: 필요한 CSV 머리글이 없습니다: ${missing.join(", ")}`)
  }
  return indexes
}

function cell(row, indexes, header) {
  return (row[indexes.get(header)] ?? "").trim()
}

function htmlTextCell(row, indexes, header) {
  const value = row[indexes.get(header)] ?? ""
  if (!value.trim()) return ""
  const entities = { "&quot;": '"', "&amp;": "&", "&lt;": "<", "&gt;": ">", "&#39;": "'" }
  return value.replace(/&quot;|&amp;|&lt;|&gt;|&#39;/g, (entity) => entities[entity])
}

function numericValue(raw) {
  if (!raw) return null
  const value = Number(raw.replaceAll(",", ""))
  if (!Number.isFinite(value) || value === 0) return null
  return value
}

function dateRank(value) {
  if (!value) return null
  const digits = value.replaceAll(/\D/g, "")
  if (digits.length >= 8) return Number(digits.slice(0, 8))
  const timestamp = Date.parse(value)
  return Number.isNaN(timestamp) ? null : timestamp
}

function shouldReplace(previous, next) {
  const previousRank = dateRank(previous.inputDate)
  const nextRank = dateRank(next.inputDate)
  if (previousRank !== null && nextRank !== null && previousRank !== nextRank) {
    return nextRank > previousRank
  }
  return true
}

function normalizeRow(row, indexes) {
  const document = {}
  for (const [field, header] of Object.entries(IDENTIFIER_COLUMNS)) {
    document[field] = cell(row, indexes, header)
  }

  if (!document.arrangeNo) throw new Error("Arrange No가 비어 있는 데이터 행이 있습니다.")
  const actual = {}
  for (const [field, header] of Object.entries(VALUE_COLUMNS)) {
    const value = numericValue(cell(row, indexes, header))
    if (value !== null) actual[field] = value
  }
  if (Object.keys(actual).length === 0) return null

  document.actual = actual
  const gdRemark = htmlTextCell(row, indexes, GD_REMARK_COLUMN)
  if (gdRemark) document.gdRemark = gdRemark
  return document
}

async function main() {
  const fileNames = (await readdir(INPUT_DIR))
    .filter((fileName) => fileName.toLowerCase().endsWith(".csv"))
    .sort()
  if (fileNames.length === 0) throw new Error("Hanger Tag CSV가 없습니다.")

  const documents = new Map()
  let totalRows = 0
  let mergedRows = 0
  let emptyValueRows = 0

  for (const fileName of fileNames) {
    const rows = parseCsv(await readFile(path.join(INPUT_DIR, fileName), "utf8"))
    if (rows.length < 2) throw new Error(`${fileName}: CSV 머리글 두 줄이 없습니다.`)
    const indexes = requireColumns(combinedHeaders(rows[0], rows[1]), fileName)

    for (const row of rows.slice(2)) {
      if (row.every((value) => value === "")) continue
      totalRows += 1
      const document = normalizeRow(row, indexes)
      if (document === null) {
        emptyValueRows += 1
        continue
      }

      const documentId = `${document.arrangeNo}__${document.parts}`
      if (documentId.includes("/")) throw new Error("문서 ID에 사용할 수 없는 '/'가 있습니다.")
      const previous = documents.get(documentId)
      if (previous) {
        mergedRows += 1
        for (const [field, value] of Object.entries(document.actual)) {
          const winningDate = previous.valueDates.get(field)
          if (winningDate === undefined || shouldReplace({ inputDate: winningDate }, document)) {
            previous.document.actual[field] = value
            previous.valueDates.set(field, document.inputDate)
          }
        }
        if (document.gdRemark && (
          previous.gdRemarkDate === undefined
          || shouldReplace({ inputDate: previous.gdRemarkDate }, document)
        )) {
          previous.document.gdRemark = document.gdRemark
          previous.gdRemarkDate = document.inputDate
        }
        if (shouldReplace(previous.document, document)) {
          for (const field of Object.keys(IDENTIFIER_COLUMNS)) {
            previous.document[field] = document[field]
          }
        }
      } else {
        documents.set(documentId, {
          document,
          valueDates: new Map(Object.keys(document.actual).map((field) => [field, document.inputDate])),
          gdRemarkDate: document.gdRemark ? document.inputDate : undefined,
        })
      }
    }
  }

  const output = Object.fromEntries(
    [...documents].map(([documentId, { document }]) => [documentId, document]),
  )
  await mkdir(path.dirname(OUTPUT_PATH), { recursive: true })
  await writeFile(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, "utf8")

  console.log(`읽은 파일 수: ${fileNames.length}`)
  console.log(`전체 행: ${totalRows}`)
  console.log(`고유 키: ${documents.size}`)
  console.log(`다른 행과 합친 행: ${mergedRows}`)
  console.log(`값이 하나도 없어 건너뛴 행: ${emptyValueRows}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
