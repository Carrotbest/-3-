import { mkdir, readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import path from "node:path"
import process from "node:process"
import { chromium } from "playwright"

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_DIR = path.resolve(TOOL_DIR, "..", "..")
const ENV_PATH = path.join(TOOL_DIR, ".env.local")
const OUT_DIR = path.join(TOOL_DIR, "out")
const DEFAULT_SCRIPT_PATH = path.join(REPO_DIR, "RDDA_수집_v5.js")
const RDDA_BASE = "https://rdda.hansoll.com"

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
      throw new Error("tools/rdda/.env.local 파일이 없습니다.")
    }
    throw new Error("tools/rdda/.env.local 파일을 읽지 못했습니다.")
  }

  const keys = ["RDDA_ID", "RDDA_PW"]
  const missing = keys.filter((key) => !values[key]?.trim())
  if (missing.length) {
    throw new Error(`환경 변수 값이 비었습니다: ${missing.join(", ")}`)
  }

  return {
    base: RDDA_BASE,
    id: values.RDDA_ID,
    password: values.RDDA_PW,
  }
}

function parseArgs(argv) {
  const options = {
    script: DEFAULT_SCRIPT_PATH,
    timeoutMs: 30 * 60_000,
    headed: false,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--headed") {
      options.headed = true
      continue
    }
    if (!["--script", "--timeout"].includes(arg)) {
      throw new Error(`알 수 없는 인자입니다: ${arg}`)
    }
    const value = argv[index + 1]
    if (!value || value.startsWith("--")) {
      throw new Error(`${arg} 값이 없습니다.`)
    }
    if (arg === "--script") {
      options.script = path.resolve(value)
    } else {
      const minutes = Number(value)
      if (!Number.isFinite(minutes) || minutes <= 0) {
        throw new Error("--timeout은 0보다 큰 분 단위 숫자여야 합니다.")
      }
      options.timeoutMs = Math.round(minutes * 60_000)
    }
    index += 1
  }

  return options
}

async function loadSource(scriptPath) {
  try {
    return await readFile(scriptPath, "utf8")
  } catch (error) {
    if (error?.code === "ENOENT") throw new Error("수집기 스크립트 파일이 없습니다.")
    throw new Error("수집기 스크립트 파일을 읽지 못했습니다.")
  }
}

async function launchBrowser(headed) {
  const launchOptions = { headless: !headed }
  try {
    return await chromium.launch({ channel: "chrome", ...launchOptions })
  } catch {
    try {
      return await chromium.launch(launchOptions)
    } catch {
      throw new Error("브라우저를 시작하지 못했습니다. npx playwright install chromium 을 실행하세요.")
    }
  }
}

async function login(page, config) {
  try {
    await page.goto(`${config.base}/Account/Login`, { waitUntil: "domcontentloaded" })
  } catch {
    throw new Error("로그인 페이지를 열지 못했습니다.")
  }

  try {
    await page.locator("#input_id").fill(config.id)
    await page.locator("#input_password").fill(config.password)
    await Promise.all([
      page.waitForURL((url) => {
        const pathname = new URL(url).pathname.replace(/\/+$/, "").toLowerCase()
        return pathname !== "/account/login"
      }, { timeout: 30_000 }),
      page.locator('form input[type="submit"]').click(),
    ])
  } catch {
    throw new Error("로그인에 실패했습니다.")
  }
}

function settled(promise, type) {
  return promise.then(
    (value) => ({ type, value }),
    (error) => ({ type: `${type}-error`, error }),
  )
}

async function collect(page, source, timeoutMs) {
  await page.goto(`${RDDA_BASE}/`, { waitUntil: "domcontentloaded" })

  const downloaded = settled(
    page.waitForEvent("download", { timeout: timeoutMs }),
    "downloaded",
  )
  const failed = settled(
    page.waitForFunction(() => {
      const box = [...document.querySelectorAll("div")]
        .find((element) => element.style.zIndex === "2147483647")
      const text = box?.innerText ?? ""
      return text.includes("실패:") ? text : false
    }, undefined, { timeout: timeoutMs, polling: 2000 })
      .then((handle) => handle.jsonValue()),
    "failed",
  )

  await page.addScriptTag({ content: source })
  const winner = await Promise.race([downloaded, failed])
  if (winner.type === "downloaded") return winner.value
  if (winner.type === "failed") throw new Error(String(winner.value))
  throw new Error("제한 시간 안에 수집 결과를 받지 못했습니다.")
}

function dateKey(date) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`
}

function isRddaDataset(value) {
  return Boolean(
    value && typeof value === "object"
    && value.kind === "rdda-dataset"
    && value.version === 3
    && value.meta && typeof value.meta.lastMonth === "string"
    && value.dict && Array.isArray(value.dict.fl)
    && Array.isArray(value.flCon)
    && Array.isArray(value.team)
    && Array.isArray(value.meets)
    && value.cumulative && Array.isArray(value.cumulative.ledger)
  )
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function main() {
  let options
  let config
  let source
  try {
    options = parseArgs(process.argv.slice(2))
    config = await loadConfig()
    source = await loadSource(options.script)
  } catch (error) {
    console.error(`[오류] ${error.message}`)
    process.exitCode = 1
    return
  }

  let browser
  try {
    browser = await launchBrowser(options.headed)
    const context = await browser.newContext({ acceptDownloads: true })
    const page = await context.newPage()
    await login(page, config)
    await delay(250)

    const download = await collect(page, source, options.timeoutMs)
    await mkdir(OUT_DIR, { recursive: true })
    const outputPath = path.join(OUT_DIR, `rdda-dataset-${dateKey(new Date())}.json`)
    await download.saveAs(outputPath)

    let text
    let dataset
    try {
      text = await readFile(outputPath, "utf8")
      dataset = JSON.parse(text)
    } catch {
      throw new Error("저장한 파일을 JSON으로 읽지 못했습니다.")
    }
    if (!isRddaDataset(dataset)) {
      throw new Error("저장한 파일의 RDDA 데이터셋 형식이 올바르지 않습니다.")
    }

    const sizeBytes = Buffer.byteLength(text)
    if (sizeBytes < 200 * 1024) {
      console.warn("[경고] 결과 파일이 200KB보다 작습니다.")
    }
    const relativePath = path.relative(REPO_DIR, outputPath).split(path.sep).join("/")
    console.log(`저장: ${relativePath}`)
    console.log(`크기: ${(sizeBytes / 1024 / 1024).toFixed(1)}MB`)
    console.log(`원장 ${dataset.meta.ledgerTotal}건 · 팀 ${dataset.meta.teamTotal}건 · 원단 ${dataset.team.length}건 · 미팅 ${dataset.meets.length}건`)
    console.log(`생성 ${dataset.meta.generatedAt}`)
  } catch (error) {
    console.error(`[오류] ${error.message}`)
    process.exitCode = 1
  } finally {
    await browser?.close()
  }
}

await main()
