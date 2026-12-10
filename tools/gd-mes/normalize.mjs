import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url))
const INPUT_DIR = path.join(TOOL_DIR, "out", "hangertag")
const OUTPUT_PATH = path.join(TOOL_DIR, "out", "normalized", "hangertag.json")
const META_PATH = path.join(path.dirname(OUTPUT_PATH), "meta.json")

// 원장에 올리는 범위는 최근 2년이다(2026-12-08 박향근 확정, 갈림길 7).
// 하한이 없으면 수집해 둔 9년 전량 88,502건이 올라간다. 59MB 에 쓰기 5일치이고
// 구독자 한 명이 하루 읽기 한도를 넘긴다.
//
// 하한은 파일명이 아니라 arrange# 안의 발행일로 건다. 파일 하나는 그달 발행분만 담지 않는다.
// 2019-08 발행 작지 97건이 201909.csv 에 실려 있었다. 파일명으로 자르면 경계 달이 통째로 어긋난다.
// 그래서 CSV 는 전부 읽고 행 단위로 거른다. 파일을 덜 읽어 아끼는 시간은 몇 초뿐이다.
const MONTHS_BACK = 24
// 고정 하한이 필요하면 GD_NORMALIZE_FROM=YYYY-MM 으로 준다. 없으면 오늘 기준 최근 24개월이다.
const FLOOR_MONTH = resolveFloorMonth()
const ARRANGE_NO_PATTERN = /^GD(\d{2})(\d{2})\d{2}\d{3}-\d{2}$/

function resolveFloorMonth() {
  const override = (process.env.GD_NORMALIZE_FROM ?? "").trim()
  if (override) {
    if (!/^\d{4}-\d{2}$/.test(override)) {
      throw new Error(`GD_NORMALIZE_FROM 은 YYYY-MM 형식이어야 합니다: ${override}`)
    }
    return override
  }
  const now = new Date()
  const floor = new Date(now.getFullYear(), now.getMonth() - (MONTHS_BACK - 1), 1)
  return `${floor.getFullYear()}-${String(floor.getMonth() + 1).padStart(2, "0")}`
}

// arrange# 는 GD + YYMMDD + 일련번호 3자리 + "-" + 꼬리 2자리다. 발행일이 번호 안에 들어 있다.
function issueMonthOf(arrangeNo) {
  const match = ARRANGE_NO_PATTERN.exec(arrangeNo)
  if (!match) return null
  return `20${match[1]}-${match[2]}`
}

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

function inputDateOf(value) {
  const match = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(value)
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null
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
  let beforeFloorRows = 0
  let unparsedArrangeNo = 0
  let latestInputDate = ""

  for (const fileName of fileNames) {
    const rows = parseCsv(await readFile(path.join(INPUT_DIR, fileName), "utf8"))
    if (rows.length < 2) throw new Error(`${fileName}: CSV 머리글 두 줄이 없습니다.`)
    const indexes = requireColumns(combinedHeaders(rows[0], rows[1]), fileName)

    for (const row of rows.slice(2)) {
      if (row.every((value) => value === "")) continue
      totalRows += 1

      const inputDate = inputDateOf(cell(row, indexes, IDENTIFIER_COLUMNS.inputDate))
      if (inputDate !== null && inputDate > latestInputDate) latestInputDate = inputDate

      // 하한 밖 행은 파싱하기 전에 버린다.
      const arrangeNo = cell(row, indexes, IDENTIFIER_COLUMNS.arrangeNo)
      const issueMonth = issueMonthOf(arrangeNo)
      if (issueMonth === null) {
        // 형식이 아닌 번호는 시점을 알 수 없어 범위를 판단할 수 없다. 버리고 건수를 알린다.
        // 2026-12-08 실측 91,660행에서 0건이었다. 0 이 아니면 번호 체계가 바뀐 것이다.
        unparsedArrangeNo += 1
        continue
      }
      if (issueMonth < FLOOR_MONTH) {
        beforeFloorRows += 1
        continue
      }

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
  await writeFile(META_PATH, `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    floorMonth: FLOOR_MONTH,
    documentCount: documents.size,
    latestInputDate,
    sourceFileCount: fileNames.length,
  }, null, 2)}\n`, "utf8")

  console.log(`적재 범위: ${FLOOR_MONTH} 이후 발행분 (arrange# 기준, 최근 ${MONTHS_BACK}개월)`)
  console.log(`읽은 파일 수: ${fileNames.length}`)
  console.log(`전체 행: ${totalRows}`)
  console.log(`범위 밖이라 버린 행: ${beforeFloorRows}`)
  if (unparsedArrangeNo > 0) {
    console.log(`[확인 필요] arrange# 형식이 아니라 버린 행: ${unparsedArrangeNo}`)
  }
  console.log(`고유 키: ${documents.size}`)
  console.log(`다른 행과 합친 행: ${mergedRows}`)
  console.log(`값이 하나도 없어 건너뛴 행: ${emptyValueRows}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
