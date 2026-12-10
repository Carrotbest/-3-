import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import process from "node:process"
import { createInterface } from "node:readline/promises"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url))
const ENV_PATH = path.join(TOOL_DIR, ".env.local")
const OUT_DIR = path.join(TOOL_DIR, "out")
const CARDS_PATH = path.join(OUT_DIR, "normalized", "cards.json")
const UPLOADED_PATH = path.join(OUT_DIR, "normalized", "cards-uploaded.json")
const CREDENTIAL_TARGET = "FabricRnD-gd-mes"
const API_KEY = "AIzaSyAIJ4hx0Ox809R2lfLvmRHwJbyNnlOfDC0"
const PROJECT_ID = "fabric-rnd-20a6b"
const AUTH_URL = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`
const DOCUMENTS_PATH = `projects/${PROJECT_ID}/databases/(default)/documents`
const COMMIT_URL = `https://firestore.googleapis.com/v1/${DOCUMENTS_PATH}:commit`
const BATCH_SIZE = 400
const BATCH_GET_URL = `https://firestore.googleapis.com/v1/${DOCUMENTS_PATH}:batchGet`
const STATE_COLLECTION = "state"
const RECORDS_KEY = "records"
const BATCH_GET_SIZE = 100
const ARRANGE_NO_PATTERN = /^GD(\d{2})(\d{2})\d{2}\d{3}-\d{2}$/
const ARRANGE_NO_GLOBAL_PATTERN = /GD\d{9}-\d{2}/g
const GROUP_FIELDS = [
  "arrangement",
  "preSetting",
  "pDyeing",
  "cDyeing",
  "netDry",
  "tenter",
  "tumble",
  "inspection",
]
const PROCESS_FIELDS = new Map([
  ["Complete Arrange", "arrangement"],
  ["Pre Setting", "preSetting"],
  ["Poly Dyeing Start", "pDyeing"],
  ["Cotton Dyeing Start", "cDyeing"],
  ["Bleaching Dyeing Start", "cDyeing"],
  ["Soaping Dyeing Start", "cDyeing"],
  ["Net Dry", "netDry"],
  ["Normal Tenter", "tenter"],
  ["Functional Tenter", "tenter"],
  ["Spray wash tumble", "tumble"],
  ["Final Inspection", "inspection"],
])

function usage() {
  console.log(`사용법: node tools/gd-mes/cards.mjs [옵션]

  --source <곳>   대상 목록을 뽑을 곳. dd 또는 csv (기본 dd)
  --months <수>   --source csv 일 때만 쓰는 발행월 창. 기본 3
  --limit <수>    한 번에 받을 카드 수 상한 (기본 400)
  --all           이미 받은 카드도 다시 받기
  --upload        수집 결과를 Firestore에 적재
  --yes           적재 확인 없이 실행
  --help          도움말 표시`)
}

function parseArgs(raw) {
  const args = { source: "dd", months: 3, limit: 400, all: false, upload: false, yes: false, help: false }
  for (let index = 0; index < raw.length; index += 1) {
    const argument = raw[index]
    if (argument === "--months" || argument === "--limit") {
      const value = raw[index + 1]
      if (!/^\d+$/.test(value ?? "") || Number(value) < 1) {
        throw new Error(`${argument}는 1 이상의 정수여야 합니다.`)
      }
      args[argument === "--months" ? "months" : "limit"] = Number(value)
      index += 1
    } else if (argument === "--source") {
      const value = raw[index + 1]
      if (value !== "dd" && value !== "csv") {
        throw new Error("--source는 dd 또는 csv여야 합니다.")
      }
      args.source = value
      index += 1
    } else if (argument === "--all") {
      args.all = true
    } else if (argument === "--upload") {
      args.upload = true
    } else if (argument === "--yes") {
      args.yes = true
    } else if (argument === "--help" || argument === "-h") {
      args.help = true
    } else {
      throw new Error(`알 수 없는 인자: ${argument}`)
    }
  }
  return args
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
      value.length >= 2
      && ((value.startsWith('"') && value.endsWith('"'))
        || (value.startsWith("'") && value.endsWith("'")))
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
    if (error?.code === "ENOENT") throw new Error("tools/gd-mes/.env.local 파일이 없습니다.")
    throw new Error("tools/gd-mes/.env.local 파일을 읽지 못했습니다.")
  }
  const keys = ["GD_MES_BASE", "GD_MES_ID", "GD_MES_PW"]
  const missing = keys.filter((key) => !values[key]?.trim())
  if (missing.length) throw new Error(`환경 변수 값이 비었습니다: ${missing.join(", ")}`)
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

function issueMonthOf(arrangeNo) {
  const match = ARRANGE_NO_PATTERN.exec(arrangeNo)
  if (!match) return null
  return `20${match[1]}-${match[2]}`
}

function floorMonth(months) {
  const now = new Date()
  const floor = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1)
  return `${floor.getFullYear()}-${String(floor.getMonth() + 1).padStart(2, "0")}`
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function readJsonObject(filePath) {
  try {
    const value = JSON.parse(await readFile(filePath, "utf8"))
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`${path.basename(filePath)}은 객체여야 합니다.`)
    }
    return value
  } catch (error) {
    if (error?.code === "ENOENT") return {}
    throw error
  }
}

async function csvFiles(directory) {
  try {
    return (await readdir(directory, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".csv"))
      .map((entry) => path.join(directory, entry.name))
  } catch (error) {
    if (error?.code === "ENOENT") return []
    throw error
  }
}

async function arrangeNumbersFromCsv() {
  const files = [
    ...await csvFiles(path.join(OUT_DIR, "hangertag")),
    ...await csvFiles(path.join(OUT_DIR, "samplestatus")),
  ]
  const arrangeNumbers = new Set()
  for (const filePath of files) {
    const text = await readFile(filePath, "utf8")
    for (const match of text.matchAll(ARRANGE_NO_GLOBAL_PATTERN)) arrangeNumbers.add(match[0])
  }
  return [...arrangeNumbers].sort()
}

/**
 * state 청크를 이어 붙여 레코드 배열로 만든다. 네트워크를 쓰지 않는다.
 * **조각 순서는 번호로 정한다.** 맵 순회 순서에 기대면 조용히 어긋난 JSON 이 나온다.
 * **조각이 하나라도 비면 던진다.** 빈 배열을 돌려주면 그날 카드를 한 장도 안 받고
 * 성공으로 보인다.
 */
export function assembleStateChunks(chunkCount, chunksByIndex) {
  if (!Number.isInteger(chunkCount) || chunkCount < 0) {
    throw new Error("state 조각 수가 올바르지 않습니다.")
  }
  if (chunkCount === 0) return []
  let json = ""
  for (let index = 0; index < chunkCount; index += 1) {
    const part = chunksByIndex.get(index)
    if (typeof part !== "string") {
      throw new Error(`state 조각 ${index}번을 받지 못했습니다.`)
    }
    json += part
  }
  const parsed = JSON.parse(json)
  if (!Array.isArray(parsed)) throw new Error("state 조립 결과가 배열이 아닙니다.")
  return parsed
}

/** 레코드에서 arrange# 만 중복 없이 뽑는다. 폴백 없이 tech.arrangeNo 하나만 본다. */
export function arrangeNumbersFromRecords(records) {
  const arrangeNumbers = new Set()
  for (const record of records) {
    const arrangeNo = String(record?.tech?.arrangeNo ?? "").trim()
    if (ARRANGE_NO_PATTERN.test(arrangeNo)) arrangeNumbers.add(arrangeNo)
  }
  return [...arrangeNumbers].sort()
}

/** 이름을 집어서만 읽는다. state 컬렉션을 통째로 읽지 않는다. */
async function batchGetDocuments(token, names) {
  const found = new Map()
  for (let start = 0; start < names.length; start += BATCH_GET_SIZE) {
    const slice = names.slice(start, start + BATCH_GET_SIZE)
    const response = await requestJson(BATCH_GET_URL, {
      token,
      payload: { documents: slice.map((name) => `${DOCUMENTS_PATH}/${name}`) },
    })
    // batchGet 응답은 순서를 보장하지 않는다. 반드시 이름으로 짝지어야 한다.
    for (const item of Array.isArray(response) ? response : []) {
      const name = item?.found?.name
      if (typeof name !== "string") continue
      found.set(name.slice(name.lastIndexOf("/") + 1), item.found.fields ?? {})
    }
  }
  return found
}

async function arrangeNumbersFromDd() {
  const credential = await readCredential()
  const token = await signIn(credential.email, credential.password)
  credential.email = ""
  credential.password = ""

  const meta = await batchGetDocuments(token, [`${STATE_COLLECTION}/${RECORDS_KEY}`])
  const metaFields = meta.get(RECORDS_KEY)
  if (!metaFields) throw new Error("state/records 메타 문서가 없습니다.")
  const chunkCount = Number(metaFields.n?.integerValue ?? metaFields.n?.doubleValue ?? 0)
  if (!Number.isInteger(chunkCount) || chunkCount < 1) {
    throw new Error("state/records 의 조각 수를 읽지 못했습니다.")
  }

  const names = Array.from(
    { length: chunkCount },
    (_, index) => `${STATE_COLLECTION}/${RECORDS_KEY}__${index}`,
  )
  const documents = await batchGetDocuments(token, names)
  const chunksByIndex = new Map()
  for (let index = 0; index < chunkCount; index += 1) {
    const value = documents.get(`${RECORDS_KEY}__${index}`)?.c?.stringValue
    if (typeof value === "string") chunksByIndex.set(index, value)
  }
  return arrangeNumbersFromRecords(assembleStateChunks(chunkCount, chunksByIndex))
}

function isOldCompletedCard(card, cutoff) {
  if (card?.lastStep !== "Product Import" || !/^\d{4}-\d{2}-\d{2}$/.test(card.lastAt ?? "")) {
    return false
  }
  const lastAt = new Date(`${card.lastAt}T00:00:00`)
  return Number.isFinite(lastAt.getTime()) && lastAt < cutoff
}

export function groupProcessRows(rows) {
  const grouped = Object.fromEntries(GROUP_FIELDS.map((field) => [field, ""]))
  for (const row of rows) {
    const field = PROCESS_FIELDS.get(row.process)
    if (field) grouped[field] = row.date
  }
  const last = rows.at(-1)
  return {
    stepCount: rows.length,
    lastStep: last?.process ?? "",
    lastAt: last?.date ?? "",
    ...grouped,
  }
}

function normalizeRoute(value) {
  return value.trim().replace(/\s+-\s*$/, "")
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

async function readCard(page, base, arrangeNo) {
  const url = new URL(`${base}/user_page/OrderControl/HST_MES012_Order_Work_Process.aspx`)
  url.searchParams.set("param", arrangeNo)
  await page.goto(url.toString(), { waitUntil: "domcontentloaded", timeout: 30_000 })
  const card = await page.locator("body").evaluate((body) => {
    const tables = [...body.querySelectorAll("table")]
    const rowsOf = (table) => [...table.querySelectorAll("tr")].map((row) => (
      [...row.querySelectorAll(":scope > th, :scope > td")].map((cell) => cell.textContent.trim())
    ))
    const allRows = tables.flatMap(rowsOf)
    let route = ""
    for (const cells of allRows) {
      const index = cells.findIndex((value) => value === "Process")
      if (index >= 0 && cells[index + 1]) {
        route = cells[index + 1]
        break
      }
    }
    const historyRows = tables.map(rowsOf).sort((left, right) => right.length - left.length)[0] ?? []
    const history = historyRows.slice(2).flatMap((cells) => {
      const date = cells[3]?.trim() ?? ""
      const processName = cells[5]?.trim() ?? ""
      return /^\d{4}-\d{2}-\d{2}$/.test(date) && processName
        ? [{ date, process: processName }]
        : []
    })
    return { route, history, tableCount: tables.length }
  })
  if (card.tableCount === 0) throw new Error("카드 표를 찾지 못했습니다.")
  return {
    arrangeNo,
    route: normalizeRoute(card.route),
    ...groupProcessRows(card.history),
    collectedAt: new Date().toISOString(),
  }
}

function documentHash(document) {
  return createHash("sha1").update(JSON.stringify(document)).digest("hex")
}

function firestoreValue(value) {
  if (typeof value === "string") return { stringValue: value }
  if (typeof value === "number") {
    return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value }
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { mapValue: { fields: firestoreFields(value) } }
  }
  throw new Error("지원하지 않는 Firestore 값입니다.")
}

function firestoreFields(document) {
  return Object.fromEntries(
    Object.entries(document).map(([field, value]) => [field, firestoreValue(value)]),
  )
}

function makeWrite(documentId, document) {
  return {
    update: {
      name: `${DOCUMENTS_PATH}/gdProcessCard/${documentId}`,
      fields: firestoreFields(document),
    },
  }
}

async function requestJson(url, { token, payload }) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = body?.error?.message || "요청 실패"
    throw new Error(`HTTP ${response.status}: ${message}`)
  }
  return body
}

async function signIn(email, password) {
  const response = await requestJson(AUTH_URL, {
    payload: { email, password, returnSecureToken: true },
  })
  if (typeof response.idToken !== "string" || !response.idToken) {
    throw new Error("로그인 응답에 idToken이 없습니다.")
  }
  return response.idToken
}

const CREDENTIAL_NATIVE_SOURCE = String.raw`
using System;
using System.Runtime.InteropServices;

public static class CredentialNative {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct Credential {
    public UInt32 Flags;
    public UInt32 Type;
    [MarshalAs(UnmanagedType.LPWStr)] public string TargetName;
    [MarshalAs(UnmanagedType.LPWStr)] public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public UInt32 CredentialBlobSize;
    public IntPtr CredentialBlob;
    public UInt32 Persist;
    public UInt32 AttributeCount;
    public IntPtr Attributes;
    [MarshalAs(UnmanagedType.LPWStr)] public string TargetAlias;
    [MarshalAs(UnmanagedType.LPWStr)] public string UserName;
  }

  [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredRead(string target, UInt32 type, UInt32 flags, out IntPtr credential);
  [DllImport("advapi32.dll", SetLastError = false)]
  public static extern void CredFree(IntPtr credential);
}
`

function runPowerShell(script) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    )
    let stdout = ""
    let stderr = ""
    child.stdout.setEncoding("utf8")
    child.stderr.setEncoding("utf8")
    child.stdout.on("data", (chunk) => { stdout += chunk })
    child.stderr.on("data", (chunk) => { stderr += chunk })
    child.on("error", reject)
    child.on("close", (code) => {
      if (code === 0) resolve(stdout.trim())
      else {
        const error = new Error(stderr.trim() || `PowerShell 종료 코드 ${code}`)
        error.exitCode = code
        reject(error)
      }
    })
  })
}

async function readCredential() {
  const script = `
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
${CREDENTIAL_NATIVE_SOURCE}
'@
$pointer = [IntPtr]::Zero
if (-not [CredentialNative]::CredRead("${CREDENTIAL_TARGET}", 1, 0, [ref]$pointer)) {
  $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
  if ($code -eq 1168) { [Console]::Error.Write("NOT_FOUND"); exit 2 }
  [Console]::Error.Write("CredReadW 실패: " + $code)
  exit 1
}
try {
  $credential = [Runtime.InteropServices.Marshal]::PtrToStructure(
    $pointer, [type][CredentialNative+Credential]
  )
  $password = if ($credential.CredentialBlobSize -eq 0) { "" } else {
    [Runtime.InteropServices.Marshal]::PtrToStringUni(
      $credential.CredentialBlob, [int]($credential.CredentialBlobSize / 2)
    )
  }
  @{ email = $credential.UserName; password = $password } | ConvertTo-Json -Compress
} finally {
  [CredentialNative]::CredFree($pointer)
}
`
  let output
  try {
    output = await runPowerShell(script)
  } catch (error) {
    if (error?.exitCode === 2) {
      throw new Error("저장된 로그인이 없습니다. node tools/gd-mes/upload.mjs --save-login 을 먼저 실행하십시오.")
    }
    throw new Error(`Windows 자격 증명 관리자를 읽지 못했습니다: ${error.message}`)
  }
  try {
    const credential = JSON.parse(output)
    if (typeof credential.email !== "string" || !credential.email
      || typeof credential.password !== "string" || !credential.password) {
      throw new Error("필드 누락")
    }
    return credential
  } catch {
    throw new Error("Windows 자격 증명 관리자 응답 형식이 올바르지 않습니다.")
  }
}

async function promptLine(message) {
  const readline = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return (await readline.question(message)).trim()
  } finally {
    readline.close()
  }
}

async function uploadDocuments(entries, uploadedHashes, args) {
  console.log(`올릴 공정 카드 수: ${entries.length}`)
  if (entries.length === 0) return { uploaded: 0, failed: 0 }
  if (!args.yes && !process.stdin.isTTY) throw new Error("무인 실행에는 --yes 가 필요합니다.")
  if (!args.yes && (await promptLine("실제 업로드를 계속하려면 yes 입력: ")) !== "yes") {
    console.log("업로드를 취소했습니다.")
    return { uploaded: 0, failed: 0 }
  }
  const credential = await readCredential()
  const token = await signIn(credential.email, credential.password)
  credential.email = ""
  credential.password = ""
  let uploaded = 0
  let failed = 0
  for (let start = 0; start < entries.length; start += BATCH_SIZE) {
    const batch = entries.slice(start, start + BATCH_SIZE)
    try {
      await requestJson(COMMIT_URL, {
        token,
        payload: { writes: batch.map(([id, document]) => makeWrite(id, document)) },
      })
      uploaded += batch.length
      for (const [id, document] of batch) uploadedHashes[id] = documentHash(document)
    } catch (error) {
      failed += batch.length
      console.error(`공정 카드 배치 ${Math.floor(start / BATCH_SIZE) + 1} 실패: ${error.message}`)
    }
  }
  await mkdir(path.dirname(UPLOADED_PATH), { recursive: true })
  await writeFile(UPLOADED_PATH, `${JSON.stringify(uploadedHashes, null, 2)}\n`, "utf8")
  console.log(`올린 공정 카드 수: ${uploaded}`)
  console.log(`실패한 공정 카드 수: ${failed}`)
  return { uploaded, failed }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    usage()
    return
  }

  const existing = await readJsonObject(CARDS_PATH)
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - 30)
  // 대상을 어디서 몇 건 뽑았는지 반드시 찍는다. 범위가 넓어진 것을 늦게 알면 협력사
  // 서버를 헛되이 두드린다(R491).
  let source = args.source
  let pool = []
  if (source === "dd") {
    try {
      pool = await arrangeNumbersFromDd()
      console.log(`대상 목록: DD ${pool.length}건 (출처 dd)`)
    } catch (error) {
      console.warn(`[경고] DD 목록을 읽지 못해 CSV 로 내려갑니다: ${error.message}`)
      source = "csv"
    }
  }
  if (source === "csv") {
    const floor = floorMonth(args.months)
    pool = (await arrangeNumbersFromCsv()).filter((arrangeNo) => {
      const issueMonth = issueMonthOf(arrangeNo)
      return Boolean(issueMonth) && issueMonth >= floor
    })
    console.log(`대상 목록: CSV ${pool.length}건 (출처 csv, 최근 ${args.months}개월)`)
  }

  const candidates = pool.filter(
    (arrangeNo) => args.all || !isOldCompletedCard(existing[arrangeNo], cutoff),
  )
  const targets = candidates.slice(0, args.limit)
  if (candidates.length > targets.length) {
    console.log(`공정 카드 상한 적용: 이번 ${targets.length}건, 다음 실행 ${candidates.length - targets.length}건 남음`)
  }

  let browser
  let received = 0
  let failed = 0
  let consecutiveFailures = 0
  try {
    if (targets.length > 0) {
      const config = await loadConfig()
      browser = await launchBrowser()
      const page = await browser.newPage()
      await login(page, config)
      for (let index = 0; index < targets.length; index += 1) {
        const arrangeNo = targets[index]
        try {
          existing[arrangeNo] = await readCard(page, config.base, arrangeNo)
          received += 1
          consecutiveFailures = 0
        } catch (error) {
          failed += 1
          consecutiveFailures += 1
          const message = String(error?.message ?? error).replaceAll(arrangeNo, "[arrange]")
          console.warn(`[경고] 공정 카드 1건 실패: ${message}`)
          if (consecutiveFailures >= 10) {
            console.warn("[경고] 공정 카드가 10건 연속 실패해 수집을 중단합니다.")
            break
          }
        } finally {
          await delay(300)
        }
        if ((index + 1) % 10 === 0) {
          console.log(`공정 카드 진행: ${index + 1}/${targets.length}`)
        }
      }
      await mkdir(path.dirname(CARDS_PATH), { recursive: true })
      await writeFile(CARDS_PATH, `${JSON.stringify(existing, null, 2)}\n`, "utf8")
    }
  } finally {
    await browser?.close()
  }

  console.log(`공정 카드 출처: ${source}${source === args.source ? "" : " (폴백)"}`)
  console.log(`받은 공정 카드 수: ${received}`)
  console.log(`실패한 공정 카드 수: ${failed}`)

  if (args.upload) {
    const uploadedHashes = await readJsonObject(UPLOADED_PATH)
    const entries = Object.entries(existing).filter(
      ([id, document]) => uploadedHashes[id] !== documentHash(document),
    )
    await uploadDocuments(entries, uploadedHashes, args)
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
