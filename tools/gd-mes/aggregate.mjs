import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const inputDir = path.join(scriptDir, "out", "hangertag")
const outputFile = path.resolve(scriptDir, "..", "..", "public", "data", "gd-agg", "volume.json")
const filePattern = /^\d{6}\.csv$/
const arrangeNoPattern = /^GD(\d{2})(\d{2})(\d{2})\d{3}-\d{2}$/
const firstMonth = "2018-01"
const lastMonth = "2026-12"
const gaps = [
  { month: "2019-08", reason: "수집 실패" },
  { month: "2026-12", reason: "집계 시점에 월이 차지 않음" },
]

const expectedMonthly = {
  2018: [1508, 816, 1795, 1469, 1872, 1444, 1402, 1681, 1520, 1383, 2041, 1102],
  2019: [1138, 919, 1137, 1173, 1484, 1450, 705, 97, 933, 1296, 1414, 1042],
  2020: [609, 1016, 887, 484, 961, 949, 977, 908, 601, 781, 1237, 978],
  2021: [586, 351, 736, 776, 892, 996, 535, 233, 227, 700, 529, 490],
  2022: [317, 406, 716, 880, 664, 940, 595, 769, 721, 919, 708, 605],
  2023: [379, 637, 998, 844, 832, 832, 685, 652, 700, 911, 836, 754],
  2024: [723, 478, 786, 599, 843, 684, 675, 476, 753, 791, 686, 649],
  2025: [716, 570, 860, 688, 744, 579, 856, 567, 1077, 688, 705, 897],
  2026: [590, 531, 984, 885, 761, 738, 747, 1007, 938, 743, 770, 8],
}

const expectedYearly = {
  2018: { count: 18033, buyers: 27 },
  2019: { count: 12788, buyers: 20 },
  2020: { count: 10388, buyers: 27 },
  2021: { count: 7051, buyers: 19 },
  2022: { count: 8240, buyers: 17 },
  2023: { count: 9060, buyers: 34 },
  2024: { count: 8143, buyers: 24 },
  2025: { count: 8947, buyers: 20 },
  2026: { count: 8702, buyers: 25 },
}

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

function monthRange(from, to) {
  const months = []
  let [year, month] = from.split("-").map(Number)
  const [endYear, endMonth] = to.split("-").map(Number)
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${String(month).padStart(2, "0")}`)
    month += 1
    if (month === 13) {
      year += 1
      month = 1
    }
  }
  return months
}

function increment(map, key) {
  map.set(key, (map.get(key) ?? 0) + 1)
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: 예상 ${expected}, 실제 ${actual}`)
}

const files = (await readdir(inputDir)).filter((name) => filePattern.test(name)).sort()
const monthlyCounts = new Map()
const buyerTotalsRaw = new Map()
const buyerYearCountsRaw = new Map()
const buyersByYear = new Map()
let rowCount = 0
let unparsedArrangeNo = 0
let droppedBefore2018 = 0

for (const file of files) {
  const text = await readFile(path.join(inputDir, file), "utf8")
  const rows = parseCsv(text)
  for (const columns of rows.slice(2)) {
    rowCount += 1
    const buyer = columns[0].trim()
    const arrangeNo = columns[8].trim()
    const match = arrangeNoPattern.exec(arrangeNo)
    if (!match) {
      unparsedArrangeNo += 1
      continue
    }

    const year = 2000 + Number(match[1])
    const month = `${year}-${match[2]}`
    if (month < firstMonth) {
      droppedBefore2018 += 1
      continue
    }
    if (month > lastMonth) continue

    increment(monthlyCounts, month)
    increment(buyerTotalsRaw, buyer)
    const buyerYearKey = `${year}\u0000${buyer}`
    increment(buyerYearCountsRaw, buyerYearKey)
    if (!buyersByYear.has(year)) buyersByYear.set(year, new Set())
    buyersByYear.get(year).add(buyer)
  }
}

const months = monthRange(firstMonth, lastMonth)
const rawMonthly = months.map((month) => ({ month, count: monthlyCounts.get(month) ?? 0 }))
// 결손 달도 관측된 건수를 그대로 싣는다. 0 으로 덮으면 그 달에 작지가 없었다는 거짓말이 되고
// monthly 합계가 yearly 합계와 어긋난다. 선을 끊는 일은 화면이 gaps 를 보고 한다.
const monthly = rawMonthly
const years = Object.keys(expectedYearly).map(Number)
const yearly = years.map((year) => ({
  year,
  count: rawMonthly.filter((item) => item.month.startsWith(`${year}-`)).reduce((sum, item) => sum + item.count, 0),
  months: 12,
  buyers: buyersByYear.get(year)?.size ?? 0,
  partial: year === 2019 || year === 2026,
}))

const rankedBuyers = [...buyerTotalsRaw.entries()].sort((a, b) => {
  if (b[1] !== a[1]) return b[1] - a[1]
  return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
})
const topBuyers = rankedBuyers.slice(0, 10).map(([buyer], index) => ({
  buyer,
  alias: String.fromCharCode(65 + index),
}))
const topBuyerNames = new Set(topBuyers.map((item) => item.buyer))
const aliases = [...topBuyers.map((item) => item.alias), "기타"]
const buyerYearly = years.flatMap((year) => aliases.map((alias) => {
  if (alias === "기타") {
    let count = 0
    for (const [buyer] of rankedBuyers) {
      if (!topBuyerNames.has(buyer)) count += buyerYearCountsRaw.get(`${year}\u0000${buyer}`) ?? 0
    }
    return { buyer: alias, year, count }
  }
  const buyer = topBuyers.find((item) => item.alias === alias)?.buyer ?? ""
  return { buyer: alias, year, count: buyerYearCountsRaw.get(`${year}\u0000${buyer}`) ?? 0 }
}))
const buyerTotals = aliases.map((alias) => {
  if (alias === "기타") {
    const count = rankedBuyers.reduce((sum, [buyer, buyerCount]) => sum + (topBuyerNames.has(buyer) ? 0 : buyerCount), 0)
    return { buyer: alias, count }
  }
  const buyer = topBuyers.find((item) => item.alias === alias)?.buyer ?? ""
  return { buyer: alias, count: buyerTotalsRaw.get(buyer) ?? 0 }
})

assertEqual(files.length, 107, "파일 수")
assertEqual(rowCount, 91660, "총 행")
assertEqual(unparsedArrangeNo, 0, "Arrange No 파싱 실패")
assertEqual(droppedBefore2018, 308, "2018 미만으로 버린 행")
assertEqual(monthly.length, 108, "월 수")
for (const item of yearly) {
  assertEqual(item.count, expectedYearly[item.year].count, `${item.year}년 건수`)
  assertEqual(item.buyers, expectedYearly[item.year].buyers, `${item.year}년 고유 바이어`)
}
for (const item of monthly) {
  const [year, month] = item.month.split("-").map(Number)
  assertEqual(item.count, expectedMonthly[year][month - 1], `${item.month} 건수`)
}

const monthlySum = monthly.reduce((sum, item) => sum + item.count, 0)
const yearlySum = yearly.reduce((sum, item) => sum + item.count, 0)
assertEqual(monthlySum, yearlySum, "월별 합계와 연도별 합계")
assertEqual(monthlySum, rowCount - droppedBefore2018, "월별 합계와 (총 행 - 버린 행)")

const volume = {
  generatedAt: new Date().toISOString(),
  source: "MES031 Hanger Tag",
  rowCount,
  fileCount: files.length,
  unparsedArrangeNo,
  droppedBefore2018,
  coverage: { from: firstMonth, to: lastMonth },
  gaps,
  monthly,
  yearly,
  buyerYearly,
  buyerTotals,
}

await mkdir(path.dirname(outputFile), { recursive: true })
await writeFile(outputFile, `${JSON.stringify(volume, null, 2)}\n`, "utf8")
console.log(`검증 완료: ${rowCount.toLocaleString("en-US")}행, ${files.length}파일, 108개월, 연도·월별 표 일치`)
