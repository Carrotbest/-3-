import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { matchConstruction, parseBlend, resolveFiber, yarnCountKey } from "./vocab-mirror.mjs"

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const inputDir = path.join(scriptDir, "out", "hangertag")
const outputFile = path.resolve(scriptDir, "..", "..", "public", "data", "gd-agg", "weight.json")
const filePattern = /^\d{6}\.csv$/
const arrangeNoPattern = /^GD\d{9}-\d{2}$/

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

function numeric(value) {
  const number = Number(String(value ?? "").trim().replaceAll(",", ""))
  return Number.isFinite(number) ? number : 0
}

function round1(value) {
  return Number(value.toFixed(1))
}

function quantile(values, p) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) * p)]
}

function ratio(count, total) {
  return total ? round1((count / total) * 100) : 0
}

function assertInvariant(condition, message) {
  if (!condition) throw new Error(`불변식 실패: ${message}`)
}

function addGroup(groups, key, row) {
  let group = groups.get(key)
  if (!group) {
    group = {
      key,
      gsm: [],
      needles: [],
      cylinder: [],
      dryWidth: [],
      dryGsm: [],
      tenterWidth: [],
      width: [],
      loop: [],
      tenterTemp: [],
      tenterSpeed: [],
      tenterOverfeed: [],
      shrinkW: [],
      dryShrinkW: [],
      gaps: [],
    }
    groups.set(key, group)
  }
  group.gsm.push(row.finish)
  if (row.needles > 0) group.needles.push(row.needles)
  if (row.cylinder >= 10 && row.cylinder <= 100) group.cylinder.push(row.cylinder)
  if (row.dryWidth > 0) group.dryWidth.push(row.dryWidth)
  if (row.dryGsm > 0) group.dryGsm.push(row.dryGsm)
  if (row.tenterWidth > 0) group.tenterWidth.push(row.tenterWidth)
  if (row.width > 0) group.width.push(row.width)
  if (row.loop > 0) group.loop.push(row.loop)
  if (row.tenterTemp > 0) group.tenterTemp.push(row.tenterTemp)
  if (row.tenterSpeed > 0) group.tenterSpeed.push(row.tenterSpeed)
  if (row.tenterOverfeed > 0) group.tenterOverfeed.push(row.tenterOverfeed)
  if (row.shrinkW > 0) group.shrinkW.push(row.shrinkW)
  if (row.dryShrinkW > 0) group.dryShrinkW.push(row.dryShrinkW)
  if (row.standard > 0) group.gaps.push(((row.finish - row.standard) / row.standard) * 100)
}

function medianOrNull(values) {
  return values.length >= 10 ? round1(quantile(values, 0.5)) : null
}

function modeAndMixed(values) {
  if (values.length < 10) return { value: null, mixed: false }
  const counts = new Map()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  const [value] = [...counts.entries()]
    .sort(([a, countA], [b, countB]) => countB - countA || a - b)[0]
  return { value, mixed: counts.size > 1 }
}

function histogram(values) {
  const lo = quantile(values, 0.02)
  const hi = quantile(values, 0.98)
  const step = [5, 10, 20, 25, 50].find((candidate) => (hi - lo) / candidate <= 16) ?? 50
  const from = Math.floor(lo / step) * step
  const bins = Math.max(1, Math.min(16, Math.ceil((hi - from) / step)))
  const counts = Array.from({ length: bins }, () => 0)
  for (const value of values) {
    let index = Math.floor((value - from) / step)
    if (index < 0) index = 0
    if (index >= bins) index = bins - 1
    counts[index] += 1
  }
  return { step, from, counts }
}

function summarizeGroup(group) {
  const n = group.gsm.length
  const band = n >= 50 ? "p10" : n >= 30 ? "p20" : "iqr"
  const edge = band === "p10" ? 0.1 : band === "p20" ? 0.2 : 0.25
  const needles = modeAndMixed(group.needles)
  const cylinder = modeAndMixed(group.cylinder)
  return {
    key: group.key,
    n,
    band,
    gsm: {
      lo: Math.round(quantile(group.gsm, edge)),
      mid: Math.round(quantile(group.gsm, 0.5)),
      hi: Math.round(quantile(group.gsm, 1 - edge)),
    },
    hist: histogram(group.gsm),
    needles: needles.value,
    needlesMixed: needles.mixed,
    cylinder: cylinder.value,
    cylinderMixed: cylinder.mixed,
    dryWidth: medianOrNull(group.dryWidth),
    dryGsm: medianOrNull(group.dryGsm),
    tenterWidth: medianOrNull(group.tenterWidth),
    width: medianOrNull(group.width),
    loop: medianOrNull(group.loop),
    tenterTemp: medianOrNull(group.tenterTemp),
    tenterSpeed: medianOrNull(group.tenterSpeed),
    tenterOverfeed: medianOrNull(group.tenterOverfeed),
    shrinkW: medianOrNull(group.shrinkW),
    dryShrinkW: medianOrNull(group.dryShrinkW),
    spec: group.gaps.length >= 10 ? {
      n: group.gaps.length,
      gapMid: round1(quantile(group.gaps, 0.5)),
      within5: ratio(group.gaps.filter((gap) => Math.abs(gap) <= 5).length, group.gaps.length),
    } : null,
  }
}

function summarizeLevel(groups) {
  return [...groups.values()]
    .filter((group) => group.gsm.length >= 10)
    .map(summarizeGroup)
    .sort((a, b) => b.n - a.n || a.key.localeCompare(b.key, "en"))
}

const files = (await readdir(inputDir)).filter((name) => filePattern.test(name)).sort()
const groups = { L1: new Map(), L2: new Map(), L3: new Map(), L4: new Map() }
const dropped = { noWeight: 0, noConstruction: 0, noBlend: 0, unknownFiber: 0 }
const overallGaps = []
let overallHeavier = 0
let rowCount = 0
let usableRows = 0
let noYarnRows = 0

for (const file of files) {
  const text = await readFile(path.join(inputDir, file), "utf8")
  for (const columns of parseCsv(text).slice(2)) {
    const arrangeNo = String(columns[8] ?? "").trim()
    if (!arrangeNoPattern.test(arrangeNo)) continue
    rowCount += 1

    const finish = numeric(columns[49])
    const standard = numeric(columns[14])
    if (finish > 0 && standard > 0) {
      overallGaps.push(((finish - standard) / standard) * 100)
      if (finish > standard) overallHeavier += 1
    }

    if (finish <= 0) {
      dropped.noWeight += 1
      continue
    }

    const construction = matchConstruction(columns[5])
    if (!construction) {
      dropped.noConstruction += 1
      continue
    }

    const blend = parseBlend(columns[6])
    if (!blend) {
      dropped.noBlend += 1
      continue
    }

    const resolved = []
    let hasUnknownFiber = false
    for (const component of blend) {
      const name = resolveFiber(component.raw)
      if (!name) {
        hasUnknownFiber = true
        break
      }
      resolved.push({ name, percent: component.percent })
    }
    if (hasUnknownFiber) {
      dropped.unknownFiber += 1
      continue
    }

    usableRows += 1
    resolved.sort((a, b) => a.name.localeCompare(b.name, "en"))
    const fiberRatio = resolved.map(({ name, percent }) => `${name} ${Math.round(percent / 5) * 5}`).join("+")
    const yarn = yarnCountKey(columns[5], construction)
    if (!yarn) noYarnRows += 1
    const gauge = numeric(columns[20])
    const gaugeLabel = gauge > 0 ? `${Math.round(gauge)}G` : "게이지없음"
    const row = {
      finish,
      standard,
      needles: numeric(columns[18]),
      cylinder: numeric(columns[19]),
      dryWidth: numeric(columns[35]),
      dryGsm: numeric(columns[36]),
      dryShrinkW: numeric(columns[39]),
      tenterWidth: numeric(columns[40]),
      tenterTemp: numeric(columns[43]),
      tenterSpeed: numeric(columns[44]),
      tenterOverfeed: numeric(columns[45]),
      width: numeric(columns[48]),
      loop: numeric(columns[25]),
      shrinkW: numeric(columns[52]),
    }

    if (yarn) {
      addGroup(groups.L1, `${construction}|${fiberRatio}|${yarn}|${gaugeLabel}`, row)
      addGroup(groups.L2, `${construction}|${fiberRatio}|${yarn}`, row)
    }
    addGroup(groups.L3, `${construction}|${fiberRatio}|${gaugeLabel}`, row)
    addGroup(groups.L4, `${construction}|${fiberRatio}`, row)
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  source: "MES031 Hanger Tag",
  fileCount: files.length,
  rowCount,
  usableRows,
  noYarnRows,
  dropped,
  overall: {
    n: overallGaps.length,
    gapMid: round1(quantile(overallGaps, 0.5)),
    within3: ratio(overallGaps.filter((gap) => Math.abs(gap) <= 3).length, overallGaps.length),
    within5: ratio(overallGaps.filter((gap) => Math.abs(gap) <= 5).length, overallGaps.length),
    heavier: ratio(overallHeavier, overallGaps.length),
  },
  levels: {
    L1: summarizeLevel(groups.L1),
    L2: summarizeLevel(groups.L2),
    L3: summarizeLevel(groups.L3),
    L4: summarizeLevel(groups.L4),
  },
}

assertInvariant(report.fileCount === 107, `fileCount ${report.fileCount}`)
assertInvariant(report.rowCount === 91660, `rowCount ${report.rowCount}`)
assertInvariant(report.usableRows === 70010, `쓸 수 있는 행 ${report.usableRows}`)
assertInvariant(
  report.usableRows + report.dropped.noWeight + report.dropped.noConstruction
    + report.dropped.noBlend + report.dropped.unknownFiber === report.rowCount,
  "행 갈래 합계",
)
assertInvariant(report.dropped.noWeight === 10724, `중량없음 ${report.dropped.noWeight}`)
assertInvariant(report.dropped.noConstruction === 5, `조직불일치 ${report.dropped.noConstruction}`)
assertInvariant(report.dropped.noBlend === 10903, `혼용률실패 ${report.dropped.noBlend}`)
assertInvariant(report.dropped.unknownFiber === 18, `모르는섬유 ${report.dropped.unknownFiber}`)
assertInvariant(report.noYarnRows === 1673, `번수없음 ${report.noYarnRows}`)

const expectedLevels = {
  L1: { groups: 816, bands: { p10: 241, p20: 110, iqr: 465 }, rows: 55282 },
  L2: { groups: 588, bands: { p10: 202, p20: 73, iqr: 313 }, rows: 59669 },
  L3: { groups: 638, bands: { p10: 210, p20: 79, iqr: 349 }, rows: 62092 },
  L4: { groups: 372, bands: { p10: 140, p20: 44, iqr: 188 }, rows: 66413 },
}

for (const [level, expected] of Object.entries(expectedLevels)) {
  const levelGroups = report.levels[level]
  const bands = { p10: 0, p20: 0, iqr: 0 }
  for (const group of levelGroups) bands[group.band] += 1
  assertInvariant(levelGroups.length === expected.groups, `${level} 묶음 ${levelGroups.length}`)
  assertInvariant(bands.p10 === expected.bands.p10, `${level} p10 ${bands.p10}`)
  assertInvariant(bands.p20 === expected.bands.p20, `${level} p20 ${bands.p20}`)
  assertInvariant(bands.iqr === expected.bands.iqr, `${level} iqr ${bands.iqr}`)
  assertInvariant(bands.p10 + bands.p20 + bands.iqr === levelGroups.length, `${level} band 합`)
  assertInvariant(levelGroups.reduce((sum, group) => sum + group.n, 0) === expected.rows, `${level} 덮는 행`)
  assertInvariant(levelGroups.every((group) => group.n >= 10), `${level} 표본 문턱`)
  assertInvariant(
    levelGroups.every((group) => (group.needles !== null || !group.needlesMixed)
      && (group.cylinder !== null || !group.cylinderMixed)),
    `${level} 편직기 빈 값의 혼합 표시`,
  )
  assertInvariant(
    levelGroups.every((group) => group.hist.counts.reduce((sum, count) => sum + count, 0) === group.n),
    `${level} 히스토그램 합`,
  )
  assertInvariant(
    levelGroups.every((group) => Number.isInteger(group.gsm.lo)
      && Number.isInteger(group.gsm.mid) && Number.isInteger(group.gsm.hi)),
    `${level} 중량 정수`,
  )
  assertInvariant(
    levelGroups.every((group) => group.gsm.lo <= group.gsm.mid && group.gsm.mid <= group.gsm.hi),
    `${level} 분위수 순서`,
  )
}

const biggest = report.levels.L1[0]
assertInvariant(biggest.key === "Single Jersey|COTTON 95+SPANDEX 5|30s|23G", `L1 최대 묶음 ${biggest.key}`)
assertInvariant(biggest.n === 1455, `L1 최대 묶음 표본 ${biggest.n}`)
assertInvariant(biggest.gsm.lo === 188 && biggest.gsm.mid === 195 && biggest.gsm.hi === 210, "L1 최대 묶음 중량")
assertInvariant(
  biggest.needles === 2640 && biggest.needlesMixed === true
    && biggest.cylinder === 36 && biggest.cylinderMixed === true,
  "L1 최대 묶음 편직기 제원",
)
assertInvariant(biggest.hist.step === 5 && biggest.hist.from === 170, "L1 최대 묶음 히스토그램 범위")
assertInvariant(
  JSON.stringify(biggest.hist.counts) === JSON.stringify([40, 35, 48, 44, 506, 358, 197, 71, 65, 25, 17, 14, 35]),
  "L1 최대 묶음 히스토그램",
)
assertInvariant(biggest.dryWidth === 67, `L1 최대 묶음 건조 폭 ${biggest.dryWidth}`)
assertInvariant(biggest.dryGsm === 197, `L1 최대 묶음 건조 중량 ${biggest.dryGsm}`)
assertInvariant(biggest.tenterWidth === 68, `L1 최대 묶음 텐터 폭 ${biggest.tenterWidth}`)
assertInvariant(biggest.width === 68, `L1 최대 묶음 폭 ${biggest.width}`)
assertInvariant(biggest.loop === 14.5, `L1 최대 묶음 루프 ${biggest.loop}`)
assertInvariant(biggest.tenterTemp === 160, `L1 최대 묶음 텐터 온도 ${biggest.tenterTemp}`)
assertInvariant(biggest.tenterSpeed === 22, `L1 최대 묶음 텐터 속도 ${biggest.tenterSpeed}`)
assertInvariant(biggest.tenterOverfeed === 60, `L1 최대 묶음 오버피드 ${biggest.tenterOverfeed}`)
assertInvariant(biggest.shrinkW === 0.3, `L1 최대 묶음 축률 ${biggest.shrinkW}`)
assertInvariant(biggest.dryShrinkW === 1.1, `L1 최대 묶음 건조 축률 ${biggest.dryShrinkW}`)
assertInvariant(biggest.spec?.gapMid === -2.3, `L1 최대 묶음 의뢰 차이 ${biggest.spec?.gapMid}`)
assertInvariant(biggest.spec?.within5 === 93.1, `L1 최대 묶음 의뢰 적중 ${biggest.spec?.within5}`)

const biggestL3 = report.levels.L3[0]
assertInvariant(biggestL3.key === "Single Jersey|COTTON 100|23G", `L3 최대 묶음 ${biggestL3.key}`)
assertInvariant(biggestL3.n === 2655, `L3 최대 묶음 표본 ${biggestL3.n}`)
assertInvariant(
  biggestL3.gsm.lo === 139 && biggestL3.gsm.mid === 150 && biggestL3.gsm.hi === 185,
  "L3 최대 묶음 중량",
)
assertInvariant(
  biggestL3.needles === 2640 && biggestL3.needlesMixed === true
    && biggestL3.cylinder === 36 && biggestL3.cylinderMixed === true,
  "L3 최대 묶음 편직기 제원",
)
assertInvariant(biggestL3.hist.step === 10 && biggestL3.hist.from === 110, "L3 최대 묶음 히스토그램 범위")
assertInvariant(
  JSON.stringify(biggestL3.hist.counts) === JSON.stringify([128, 51, 106, 1002, 526, 355, 146, 136, 104, 101]),
  "L3 최대 묶음 히스토그램",
)
assertInvariant(
  biggestL3.dryWidth === 68 && biggestL3.dryGsm === 143.5 && biggestL3.tenterWidth === 78
    && biggestL3.width === 71 && biggestL3.loop === 15 && biggestL3.tenterTemp === 160
    && biggestL3.tenterSpeed === 30 && biggestL3.tenterOverfeed === 50
    && biggestL3.shrinkW === 0.8 && biggestL3.dryShrinkW === 3.4,
  "L3 최대 묶음 공정값",
)

const l1StepCounts = report.levels.L1.reduce((counts, group) => {
  counts[group.hist.step] = (counts[group.hist.step] ?? 0) + 1
  return counts
}, {})
assertInvariant(
  [5, 10, 20, 25, 50].every((step) => l1StepCounts[step] === ({ 5: 704, 10: 105, 20: 5, 25: 1, 50: 1 })[step]),
  `L1 히스토그램 간격 ${JSON.stringify(l1StepCounts)}`,
)

const l1NullCounts = (field) => report.levels.L1.filter((group) => group[field] === null).length
const l3NullCounts = (field) => report.levels.L3.filter((group) => group[field] === null).length
assertInvariant(l1NullCounts("needles") === 17, `L1 침수 빈 묶음 ${l1NullCounts("needles")}`)
assertInvariant(l1NullCounts("cylinder") === 153, `L1 가마 빈 묶음 ${l1NullCounts("cylinder")}`)
assertInvariant(l3NullCounts("needles") === 7, `L3 침수 빈 묶음 ${l3NullCounts("needles")}`)
assertInvariant(l3NullCounts("cylinder") === 112, `L3 가마 빈 묶음 ${l3NullCounts("cylinder")}`)
assertInvariant(l1NullCounts("shrinkW") === 665, `L1 축률 빈 묶음 ${l1NullCounts("shrinkW")}`)
assertInvariant(l1NullCounts("dryShrinkW") === 426, `L1 건조 축률 빈 묶음 ${l1NullCounts("dryShrinkW")}`)
assertInvariant(l1NullCounts("dryWidth") === 17, `L1 건조 폭 빈 묶음 ${l1NullCounts("dryWidth")}`)
assertInvariant(l1NullCounts("dryGsm") === 17, `L1 건조 중량 빈 묶음 ${l1NullCounts("dryGsm")}`)
assertInvariant(l1NullCounts("tenterWidth") === 23, `L1 텐터 폭 빈 묶음 ${l1NullCounts("tenterWidth")}`)
assertInvariant(l1NullCounts("tenterTemp") === 23, `L1 텐터 온도 빈 묶음 ${l1NullCounts("tenterTemp")}`)
assertInvariant(l1NullCounts("loop") === 18, `L1 루프 빈 묶음 ${l1NullCounts("loop")}`)

await mkdir(path.dirname(outputFile), { recursive: true })
await writeFile(outputFile, `${JSON.stringify(report, null, 2)}\n`, "utf8")
console.log(JSON.stringify({
  fileCount: report.fileCount,
  rowCount: report.rowCount,
  usableRows: report.usableRows,
  noYarnRows: report.noYarnRows,
  dropped: report.dropped,
  overall: report.overall,
  levels: {
    L1: report.levels.L1.length,
    L2: report.levels.L2.length,
    L3: report.levels.L3.length,
    L4: report.levels.L4.length,
  },
  biggest,
}, null, 2))
