import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
  aliasByKey,
  constructions,
  fiberNames,
  levenshtein,
  matchConstruction,
  normalizeText,
  parseBlend,
  splitBlend,
} from "./vocab-mirror.mjs"

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const inputDir = path.join(scriptDir, "out", "hangertag")
const sampleStatusDir = path.join(scriptDir, "out", "samplestatus")
const outputFile = path.resolve(scriptDir, "..", "..", "public", "data", "gd-agg", "vocab.json")
const filePattern = /^\d{6}\.csv$/

// R479에서 재생 또는 지속가능 성격으로 확정한 8종이다.
const sustainableFibers = new Set([
  "RECYCLED POLYESTER", "RECYCLED COTTON", "REGENERATIVE COTTON", "BCI COTTON",
  "ORGANIC", "ORGANIC COTTON", "SUPIMA", "LENZING MODAL", "PINEAPPLE",
])

function parseCsv(text) {
  const rows = []
  let row = []
  let field = ""
  let quoted = false

  for (let index = text.charCodeAt(0) === 0xfeff ? 1 : 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        field += char
      }
      continue
    }

    if (char === '"') {
      quoted = true
    } else if (char === ",") {
      row.push(field)
      field = ""
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1
      row.push(field)
      rows.push(row)
      row = []
      field = ""
    } else {
      field += char
    }
  }

  if (quoted) throw new Error("닫히지 않은 CSV 따옴표가 있습니다.")
  if (row.length || field.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function parseYarnCount(raw) {
  const match = /(\d+(?:\.\d+)?)\s*(S|D)\s*\/\s*(\d+)\s*(F)?/i.exec(raw)
  if (!match) return null
  const unit = match[2].toUpperCase()
  if ((unit === "D") !== Boolean(match[4])) return null
  return match
}

function increment(map, key) {
  map.set(key, (map.get(key) ?? 0) + 1)
}

function sortedCounts(map) {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en"))
    .map(([name, count]) => ({ name, count }))
}

function rate(numerator, denominator) {
  return denominator ? Number(((numerator / denominator) * 100).toFixed(1)) : 0
}

function assertInvariant(condition, message) {
  if (!condition) throw new Error(`불변식 실패: ${message}`)
}

const files = (await readdir(inputDir)).filter((name) => filePattern.test(name)).sort()
const constructionCounts = new Map()
const ambiguousCounts = new Map()
const knownFibers = new Map()
const aliasedFibers = new Map()
const correctedFibers = new Map()
const unknownFibers = new Map()
const sustainableCounts = new Map()
const mismatchSums = new Map()
const widthsRaw = new Set()
const widthsNormalized = new Set()
const partsRaw = new Set()
const partsNormalized = new Set()
const colorsRaw = new Set()
const colorsWithParen = new Set()
const colorsWithNumber = new Set()
const colorsEmptyAfterStrip = new Set()
const buyers = new Set()
const privateLabels = new Set()

let rowCount = 0
let constructionMatched = 0
let constructionUnmatched = 0
let fiberParsedRows = 0
let fiberEmptyRows = 0
let fiberCountMismatchRows = 0
let fiberFailedRows = 0
let componentCount = 0
let sustainableRows = 0
let yarnParsed = 0
let yarnFailed = 0
let partCorrected = 0
let mismatchRows = 0

for (const file of files) {
  const text = await readFile(path.join(inputDir, file), "utf8")
  const rows = parseCsv(text)
  for (const columns of rows.slice(2)) {
    rowCount += 1

    const buyer = normalizeText(columns[0])
    const part = normalizeText(columns[2])
    const color = normalizeText(columns[4])
    const fabric = normalizeText(columns[5])
    const contents = normalizeText(columns[6])

    for (const label of [columns[0], columns[1], columns[4], columns[5]]) {
      const text = normalizeText(label)
      if (text) privateLabels.add(text.toUpperCase())
    }

    if (buyer) buyers.add(buyer)
    if (part) {
      const normalizedPart = part.toUpperCase()
      partsRaw.add(part)
      partsNormalized.add(normalizedPart)
      if (part !== normalizedPart) partCorrected += 1
    }
    const width = normalizeText(columns[13])
    if (width) {
      widthsRaw.add(width)
      widthsNormalized.add(width.replace(/\s*\/\s*/g, "/"))
    }
    if (color) {
      colorsRaw.add(color)
      if (/[()]/.test(color)) colorsWithParen.add(color)
      if (/\d/.test(color)) colorsWithNumber.add(color)
      const stripped = color.replace(/\([^)]*\)/g, "").replace(/\d+/g, "").replace(/[\s/#.,_-]+/g, "")
      if (!stripped) colorsEmptyAfterStrip.add(color)
    }

    const matchedConstruction = matchConstruction(fabric)
    const upperFabric = fabric.toUpperCase()
    const candidates = constructions.filter((name) => upperFabric.includes(name.toUpperCase()))
    if (matchedConstruction) {
      constructionMatched += 1
      increment(constructionCounts, matchedConstruction)
      if (candidates.length > 1) increment(ambiguousCounts, `${matchedConstruction}\u0000${candidates.length}`)
    } else {
      constructionUnmatched += 1
    }

    if (parseYarnCount(fabric)) yarnParsed += 1
    else yarnFailed += 1

    if (!contents) {
      fiberEmptyRows += 1
      continue
    }
    const blend = parseBlend(contents)
    if (!blend) {
      const parts = splitBlend(contents)
      if (parts && (!parts.percentages.length || parts.percentages.length !== parts.fibers.length
        || parts.percentages.some((value) => !/^\d+(?:\.\d+)?$/.test(value)))) fiberCountMismatchRows += 1
      else fiberFailedRows += 1
      continue
    }

    fiberParsedRows += 1
    const sustainableInRow = new Set()
    for (const component of blend) {
      componentCount += 1
      const alias = aliasByKey.get(component.raw)
      if (alias && alias !== component.raw) {
        increment(aliasedFibers, `${component.raw}\u0000${alias}`)
        if (sustainableFibers.has(alias)) sustainableInRow.add(alias)
        continue
      }
      let nearest = ""
      let distance = Number.POSITIVE_INFINITY
      for (const name of fiberNames) {
        const nextDistance = levenshtein(component.raw, name)
        if (nextDistance < distance) {
          nearest = name
          distance = nextDistance
        }
      }
      if (distance === 0) {
        increment(knownFibers, nearest)
        if (sustainableFibers.has(nearest)) sustainableInRow.add(nearest)
      } else if (component.raw.length >= 4 && distance <= 2) {
        increment(correctedFibers, `${component.raw}\u0000${nearest}\u0000${distance}`)
        if (sustainableFibers.has(nearest)) sustainableInRow.add(nearest)
      } else {
        increment(unknownFibers, `${component.raw}\u0000${nearest}\u0000${distance}`)
      }
    }
    if (sustainableInRow.size) {
      sustainableRows += 1
      for (const name of sustainableInRow) increment(sustainableCounts, name)
    }

    const sum = Number(blend.reduce((total, component) => total + component.percent, 0).toFixed(4))
    if (Math.abs(sum - 100) > 0.0001) {
      mismatchRows += 1
      increment(mismatchSums, String(sum))
    }
  }
}

// 3.5.1의 폭 지표는 Hanger Tag Standard/Width와 Sample Status Order Condition/Width의 합집합이다.
for (const file of (await readdir(sampleStatusDir)).filter((name) => filePattern.test(name)).sort()) {
  const text = await readFile(path.join(sampleStatusDir, file), "utf8")
  for (const columns of parseCsv(text).slice(2)) {
    const width = normalizeText(columns[17])
    if (!width) continue
    widthsRaw.add(width)
    widthsNormalized.add(width.replace(/\s*\/\s*/g, "/"))
  }
}

const aliased = [...aliasedFibers.entries()]
  .map(([key, count]) => {
    const [from, to] = key.split("\u0000")
    return { from, to, count }
  })
  .sort((a, b) => b.count - a.count || a.from.localeCompare(b.from, "en"))
const corrected = [...correctedFibers.entries()]
  .map(([key, count]) => {
    const [from, to, distance] = key.split("\u0000")
    return { from, to, distance: Number(distance), count }
  })
  .sort((a, b) => b.count - a.count || a.from.localeCompare(b.from, "en"))
const unknown = [...unknownFibers.entries()]
  .map(([key, count]) => {
    const [name, nearest, distance] = key.split("\u0000")
    return { name, nearest, distance: Number(distance), count }
  })
  .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "en"))
const sustainableByFiber = sortedCounts(sustainableCounts)
// 혼용률 칸에 다른 업무 문구가 끼어들 수 있다. 공개 JSON에는 일반 섬유명 모양만 남긴다.
const publishableFiberName = (name) => /^[A-Z ]{1,40}$/.test(name) && !privateLabels.has(name)
const publicAliased = aliased.filter((item) => publishableFiberName(item.from))
const publicCorrected = corrected.filter((item) => publishableFiberName(item.from))
const publicUnknown = unknown.filter((item) => publishableFiberName(item.name))
const withheld = aliased.filter((item) => !publishableFiberName(item.from)).reduce((sum, item) => sum + item.count, 0)
  + corrected.filter((item) => !publishableFiberName(item.from)).reduce((sum, item) => sum + item.count, 0)
  + unknown.filter((item) => !publishableFiberName(item.name)).reduce((sum, item) => sum + item.count, 0)

const report = {
  generatedAt: new Date().toISOString(),
  source: "MES031 Hanger Tag",
  fileCount: files.length,
  rowCount,
  construction: {
    matched: constructionMatched,
    unmatched: constructionUnmatched,
    matchRate: rate(constructionMatched, rowCount),
    top: sortedCounts(constructionCounts).slice(0, 15),
    ambiguous: [...ambiguousCounts.entries()]
      .map(([key, count]) => {
        const [name, candidates] = key.split("\u0000")
        return { name, candidates: Number(candidates), count }
      })
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "en")),
  },
  fiber: {
    parsedRows: fiberParsedRows,
    emptyRows: fiberEmptyRows,
    countMismatchRows: fiberCountMismatchRows,
    failedRows: fiberFailedRows,
    parseRate: rate(fiberParsedRows, rowCount - fiberEmptyRows),
    known: sortedCounts(knownFibers),
    aliased: publicAliased,
    corrected: publicCorrected,
    unknown: publicUnknown,
    componentCount,
    withheld,
  },
  sustainable: {
    rows: sustainableRows,
    ratio: rate(sustainableRows, rowCount),
    byFiber: sustainableByFiber,
  },
  yarnCount: {
    parsed: yarnParsed,
    failed: yarnFailed,
    parseRate: rate(yarnParsed, rowCount),
  },
  width: {
    rawUnique: widthsRaw.size,
    normalizedUnique: widthsNormalized.size,
    collapsed: widthsRaw.size - widthsNormalized.size,
  },
  part: {
    rawUnique: partsRaw.size,
    normalizedUnique: partsNormalized.size,
    corrected: partCorrected,
  },
  color: {
    rawUnique: colorsRaw.size,
    withParen: colorsWithParen.size,
    withNumber: colorsWithNumber.size,
    emptyAfterStrip: colorsEmptyAfterStrip.size,
  },
  buyer: { unique: buyers.size },
  blendSumMismatch: {
    rows: mismatchRows,
    examples: [...mismatchSums.entries()]
      .map(([sum, count]) => ({ sum: Number(sum), count }))
      .sort((a, b) => b.count - a.count || a.sum - b.sum)
      .slice(0, 12),
  },
}

const bucketSum = report.fiber.known.reduce((sum, item) => sum + item.count, 0)
  + report.fiber.aliased.reduce((sum, item) => sum + item.count, 0)
  + report.fiber.corrected.reduce((sum, item) => sum + item.count, 0)
  + report.fiber.unknown.reduce((sum, item) => sum + item.count, 0)
  + report.fiber.withheld

assertInvariant(report.fileCount === 107, `fileCount ${report.fileCount}`)
assertInvariant(aliasByKey.size === 57, `별칭 수 ${aliasByKey.size}`)
assertInvariant(fiberNames.length === 32, `정규명 수 ${fiberNames.length}`)
assertInvariant(report.fiber.componentCount === 154733, `성분 총장 ${report.fiber.componentCount}`)
assertInvariant(bucketSum === report.fiber.componentCount, `갈래 합계 ${bucketSum}`)
assertInvariant(report.rowCount === 91660, `rowCount ${report.rowCount}`)
assertInvariant(report.construction.matched + report.construction.unmatched === report.rowCount, "조직 행수 합계")
assertInvariant(report.fiber.parsedRows === 78689, `혼용률 파싱 ${report.fiber.parsedRows}`)
assertInvariant(report.fiber.emptyRows === 12608, `혼용률 빈칸 ${report.fiber.emptyRows}`)
assertInvariant(report.fiber.countMismatchRows === 351, `혼용률 개수 불일치 ${report.fiber.countMismatchRows}`)
assertInvariant(report.fiber.parsedRows + report.fiber.emptyRows + report.fiber.countMismatchRows + report.fiber.failedRows === report.rowCount, "혼용률 네 갈래 합계")
assertInvariant(report.fiber.failedRows === 12, `혼용률 기타 실패 ${report.fiber.failedRows}`)
assertInvariant(report.blendSumMismatch.rows === 290, `혼용률 합계 불일치 ${report.blendSumMismatch.rows}`)
assertInvariant(report.construction.matchRate >= 97, `조직 매칭률 ${report.construction.matchRate}%`)
assertInvariant(report.fiber.corrected.every((item) => item.distance <= 2 && item.from.length >= 4), "교정 거리와 길이")
assertInvariant(report.fiber.unknown.every((item) => item.distance >= 3 || item.name.length <= 3), "미지 섬유 거리와 길이")
assertInvariant(report.width.normalizedUnique < report.width.rawUnique, "폭 고유값 축소")
assertInvariant(report.sustainable.byFiber.reduce((sum, item) => sum + item.count, 0) >= report.sustainable.rows, "지속가능 소재 합계")
assertInvariant(report.sustainable.byFiber[0]?.name === "RECYCLED POLYESTER", "재생 폴리에스터 1위")
assertInvariant(report.sustainable.byFiber[0].count >= 7000, "재생 폴리에스터 7,000행 이상")

assertInvariant(report.fiber.aliased.reduce((sum, item) => sum + item.count, 0) === 745, "별칭 적중 횟수")
assertInvariant(report.fiber.unknown.length === 3, `순수 미지 ${report.fiber.unknown.length}종`)
assertInvariant(report.fiber.unknown.reduce((sum, item) => sum + item.count, 0) === 13, "순수 미지 횟수")
assertInvariant(report.fiber.corrected.length === 67, `오타 교정 ${report.fiber.corrected.length}종`)
assertInvariant(report.sustainable.rows >= 8899 && report.sustainable.rows <= 8915, `지속가능 행수 ${report.sustainable.rows}`)

await mkdir(path.dirname(outputFile), { recursive: true })
await writeFile(outputFile, `${JSON.stringify(report, null, 2)}\n`, "utf8")
console.log(JSON.stringify({
  fileCount: report.fileCount,
  rowCount: report.rowCount,
  construction: { matched: report.construction.matched, unmatched: report.construction.unmatched, matchRate: report.construction.matchRate },
  fiber: {
    parsedRows: report.fiber.parsedRows,
    emptyRows: report.fiber.emptyRows,
    countMismatchRows: report.fiber.countMismatchRows,
    failedRows: report.fiber.failedRows,
    parseRate: report.fiber.parseRate,
    aliasedCount: report.fiber.aliased.length,
    correctedCount: report.fiber.corrected.length,
    unknownCount: report.fiber.unknown.length,
    withheld: report.fiber.withheld,
  },
  blendSumMismatch: report.blendSumMismatch.rows,
  sustainable: { rows: report.sustainable.rows, ratio: report.sustainable.ratio, top: report.sustainable.byFiber[0] },
  yarnCount: report.yarnCount,
  width: report.width,
}, null, 2))
