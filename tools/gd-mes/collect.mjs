import { mkdir, readFile, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import path from "node:path"
import process from "node:process"
import { chromium } from "playwright"

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url))
const ENV_PATH = path.join(TOOL_DIR, ".env.local")
const OUT_DIR = path.join(TOOL_DIR, "out")
const CSV_EVENT_TARGET = "uCtl0$uContentFrame$grid0$btnCSV"
const SCREENS = {
  hangertag: {
    mode: "month",
    menu: "6946",
    param: (from, to) => `${from};${to};;;;;;;0;`,
  },
  samplestatus: {
    mode: "snapshot",
    menu: "6947",
    param: (from, to) => `${from};${to};;;;;;*;;;;;;;*`,
  },
}

function parseEnv(text) {
  const values = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const separator = line.indexOf("=")
    if (separator < 1) continue
    const key = line.slice(0, separator).trim()
    let value = line.slice(separator + 1).trim()
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1)
    }
    values[key] = value
  }
  return values
}

async function loadConfig() {
  let values
  try {
    values = parseEnv(await readFile(ENV_PATH, "utf8"))
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error("tools/gd-mes/.env.local 파일이 없습니다.")
    }
    throw new Error("tools/gd-mes/.env.local 파일을 읽지 못했습니다.")
  }

  const keys = ["GD_MES_BASE", "GD_MES_ID", "GD_MES_PW"]
  const missing = keys.filter((key) => !values[key]?.trim())
  if (missing.length) {
    throw new Error(`환경 변수 값이 비었습니다: ${missing.join(", ")}`)
  }

  let base
  try {
    base = new URL(values.GD_MES_BASE.trim().replace(/\/+$/, ""))
  } catch {
    throw new Error("GD_MES_BASE 형식이 올바르지 않습니다.")
  }

  return {
    base: base.toString().replace(/\/+$/, ""),
    id: values.GD_MES_ID,
    password: values.GD_MES_PW,
  }
}

function currentMonth() {
  const now = new Date()
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`
}

function dateKey(date) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`
}

function snapshotFallback() {
  const today = new Date()
  const future = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 120)
  return { from: `${today.getFullYear()}0101`, to: dateKey(future) }
}

function parseArgs(argv) {
  const options = {}
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!["--from", "--to", "--screen"].includes(arg)) {
      throw new Error(`알 수 없는 인자입니다: ${arg}`)
    }
    const value = argv[index + 1]
    if (!value || value.startsWith("--")) {
      throw new Error(`${arg} 값이 없습니다.`)
    }
    options[arg.slice(2)] = value
    index += 1
  }

  if (options.screen && !(options.screen in SCREENS)) {
    throw new Error("--screen은 hangertag 또는 samplestatus여야 합니다.")
  }

  for (const key of ["from", "to"]) {
    if (options[key] && !/^\d{6}(?:\d{2})?$/.test(options[key])) {
      throw new Error("--from과 --to는 YYYYMM 또는 YYYYMMDD 형식이어야 합니다.")
    }
  }

  const screens = options.screen ? [options.screen] : Object.keys(SCREENS)
  const ranges = Object.fromEntries(
    screens.map((screen) => {
      const definition = SCREENS[screen]
      const fallback = definition.mode === "month"
        ? { from: currentMonth(), to: currentMonth() }
        : snapshotFallback()
      const from = normalizeDate(options.from ?? fallback.from, definition.mode, "from")
      const to = normalizeDate(options.to ?? fallback.to, definition.mode, "to")
      if (from > to) throw new Error(`--from은 --to보다 늦을 수 없습니다: ${screen}`)
      return [screen, { from, to }]
    }),
  )

  return {
    ranges,
    screens,
  }
}

function monthParts(yyyymm) {
  const year = Number(yyyymm.slice(0, 4))
  const month = Number(yyyymm.slice(4, 6))
  if (month < 1 || month > 12) throw new Error(`올바르지 않은 월입니다: ${yyyymm}`)
  const lastDay = new Date(year, month, 0).getDate()
  return {
    from: `${yyyymm}01`,
    to: `${yyyymm}${String(lastDay).padStart(2, "0")}`,
  }
}

function validateDate(yyyymmdd) {
  const year = Number(yyyymmdd.slice(0, 4))
  const month = Number(yyyymmdd.slice(4, 6))
  const day = Number(yyyymmdd.slice(6, 8))
  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error(`올바르지 않은 날짜입니다: ${yyyymmdd}`)
  }
  return yyyymmdd
}

function normalizeDate(value, mode, boundary) {
  if (value.length === 6) {
    const range = monthParts(value)
    return mode === "month" ? value : range[boundary]
  }
  validateDate(value)
  return mode === "month" ? value.slice(0, 6) : value
}

function listMonths(from, to) {
  const months = []
  let year = Number(from.slice(0, 4))
  let month = Number(from.slice(4, 6))
  monthParts(from)
  monthParts(to)
  while (`${year}${String(month).padStart(2, "0")}` <= to) {
    months.push(`${year}${String(month).padStart(2, "0")}`)
    month += 1
    if (month === 13) {
      year += 1
      month = 1
    }
  }
  return months
}

async function launchBrowser() {
  try {
    return await chromium.launch({ channel: "chrome", headless: true })
  } catch {
    try {
      return await chromium.launch({ headless: true })
    } catch {
      throw new Error("브라우저를 시작하지 못했습니다. npx playwright install chromium 을 실행하세요.")
    }
  }
}

async function login(page, config) {
  try {
    await page.goto(`${config.base}/login.aspx`, { waitUntil: "domcontentloaded" })
  } catch {
    throw new Error("로그인 페이지를 열지 못했습니다.")
  }
  await page.locator('[name="txtID"]').fill(config.id)
  await page.locator('[name="txtPW"]').fill(config.password)
  await page.locator('[name="btnLOG_IN"]').click()
  try {
    await page.waitForURL(/default\.aspx(?:[?#]|$)/i, { timeout: 30_000 })
  } catch {
    throw new Error("로그인에 실패했습니다. 재시도하지 않고 중단합니다.")
  }
}

function makeDetailUrl(base, screen, from, to) {
  const definition = SCREENS[screen]
  const url = new URL(`${base}/load/detail0100.aspx`)
  url.searchParams.set("menu", definition.menu)
  url.searchParams.set("db", "")
  url.searchParams.set("param", definition.param(from, to))
  url.searchParams.set("TITLE", "MES")
  return url.toString()
}

async function waitForTotal(page) {
  try {
    await page.waitForFunction(
      () => /\*?\s*Total\s*:\s*[\d,]+/i.test(document.body?.innerText ?? ""),
      undefined,
      { timeout: 180_000 },
    )
  } catch {
    throw new Error("180초 안에 조회 격자의 Total이 표시되지 않았습니다.")
  }
  const totalText = await page.locator("body").innerText()
  const match = totalText.match(/\*?\s*Total\s*:\s*([\d,]+)/i)
  if (!match) throw new Error("화면의 Total 값을 읽지 못했습니다.")
  return Number(match[1].replaceAll(",", ""))
}

async function fetchCsvInPage(page) {
  return page.evaluate(async (eventTarget) => {
    const form = document.querySelector("form")
    if (!form) throw new Error("CSV 요청 폼이 없습니다.")

    const data = new URLSearchParams()
    for (const [key, value] of new FormData(form).entries()) {
      if (typeof value === "string") data.append(key, value)
    }
    data.set("__EVENTTARGET", eventTarget)
    data.set("__EVENTARGUMENT", "")

    const response = await fetch(window.location.href, {
      method: "POST",
      body: data,
      credentials: "same-origin",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    })
    if (!response.ok) throw new Error(`CSV 응답 오류: HTTP ${response.status}`)
    const contentType = response.headers.get("content-type") ?? ""
    if (!contentType.toLowerCase().includes("application/vnd.ms-excel")) {
      throw new Error("CSV가 아닌 응답을 받았습니다.")
    }
    const text = new TextDecoder("utf-8").decode(await response.arrayBuffer())
    return text.replace(/^\uFEFF/, "")
  }, CSV_EVENT_TARGET)
}

function countCsvRows(csv) {
  return csv.match(/"GD\d{9}-\d{2}/g)?.length ?? 0
}

function countUniqueArrangeNos(csv) {
  return new Set(csv.match(/"GD\d{9}-\d{2}/g) ?? []).size
}

async function collectOne(page, config, screen, job) {
  const definition = SCREENS[screen]
  const range = definition.mode === "month" ? monthParts(job.label) : job
  const detailUrl = makeDetailUrl(config.base, screen, range.from, range.to)

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await page.goto(detailUrl, { waitUntil: "domcontentloaded" })
    } catch {
      throw new Error("조회 페이지를 열지 못했습니다.")
    }
    const total = await waitForTotal(page)
    if (total === 0) return { screen, label: job.label, count: 0, status: "0건" }

    const csv = await fetchCsvInPage(page)
    const count = countCsvRows(csv)
    if (count === total) {
      const outputDir = path.join(OUT_DIR, screen)
      await mkdir(outputDir, { recursive: true })
      const collectedAt = new Date()
      const outputName = definition.mode === "month" ? job.label : dateKey(collectedAt)
      await writeFile(path.join(outputDir, `${outputName}.csv`), `\uFEFF${csv}`, "utf8")
      if (definition.mode === "snapshot") {
        const uniqueArrangeNos = countUniqueArrangeNos(csv)
        await writeFile(
          path.join(outputDir, `${outputName}.meta.json`),
          `${JSON.stringify({
            collectedAt: collectedAt.toISOString(),
            screen,
            from: range.from,
            to: range.to,
            rows: count,
          }, null, 2)}\n`,
          "utf8",
        )
        if (uniqueArrangeNos !== count) {
          console.warn(`[경고] ${screen} ${job.label}: 전체 ${count}건, 고유 arrange# ${uniqueArrangeNos}건`)
        }
      }
      return { screen, label: job.label, count, status: "성공" }
    }

    if (attempt === 1) {
      console.warn(`[재시도] ${screen} ${job.label}: 화면 ${total}건, CSV ${count}건`)
      await delay(2_000)
      continue
    }
    throw new Error(`행 수 불일치(화면 ${total}건, CSV ${count}건)`)
  }
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function main() {
  let options
  let config
  try {
    options = parseArgs(process.argv.slice(2))
    config = await loadConfig()
  } catch (error) {
    console.error(`[오류] ${error.message}`)
    process.exitCode = 1
    return
  }

  let browser
  const results = []
  try {
    browser = await launchBrowser()
    const page = await browser.newPage()
    await login(page, config)

    const jobs = options.screens.flatMap((screen) => {
      const range = options.ranges[screen]
      if (SCREENS[screen].mode === "snapshot") {
        return [{ screen, label: `${range.from}~${range.to}`, ...range }]
      }
      return listMonths(range.from, range.to).map((month) => ({ screen, label: month }))
    })
    for (let index = 0; index < jobs.length; index += 1) {
      const { screen, ...job } = jobs[index]
      try {
        results.push(await collectOne(page, config, screen, job))
      } catch (error) {
        results.push({ screen, label: job.label, count: "-", status: `실패: ${error.message}` })
      }
      if (index < jobs.length - 1) await delay(2_000)
    }
  } catch (error) {
    console.error(`[오류] ${error.message}`)
    process.exitCode = 1
  } finally {
    await browser?.close()
  }

  if (results.length) {
    console.log("\n수집 요약")
    for (const result of results) {
      console.log(`${result.screen} ${result.label} ${result.count}건 ${result.status}`)
    }
    if (results.some((result) => result.status.startsWith("실패"))) process.exitCode = 1
  }
}

await main()
