import { readFile } from "node:fs/promises"
import path from "node:path"
import process from "node:process"
import { createInterface } from "node:readline/promises"
import { Writable } from "node:stream"
import { fileURLToPath } from "node:url"

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url))
const INPUT_PATH = path.join(TOOL_DIR, "out", "normalized", "hangertag.json")
const API_KEY = "AIzaSyAIJ4hx0Ox809R2lfLvmRHwJbyNnlOfDC0"
const PROJECT_ID = "fabric-rnd-20a6b"
const AUTH_URL = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`
const DOCUMENTS_PATH = `projects/${PROJECT_ID}/databases/(default)/documents`
const COMMIT_URL = `https://firestore.googleapis.com/v1/${DOCUMENTS_PATH}:commit`
const BATCH_SIZE = 400
const IDENTIFIER_FIELDS = [
  "arrangeNo",
  "parts",
  "inputDate",
  "buyer",
  "styleNo",
  "color",
  "fabric",
  "labResult",
]
const ACTUAL_FIELDS = new Set([
  "shrinkageLength",
  "shrinkageWidth",
  "knitInch",
  "knitGauge",
  "knitNeedles",
  "loopF",
  "loopT",
  "loopB",
  "greigeWidth",
  "greigeWeight",
  "dryWidth",
  "dryWeight",
  "dryShrinkageLength",
  "dryShrinkageWidth",
  "tenterWidth",
  "tenterWeight",
  "tenterTemp",
  "tenterSpeed",
  "tenterOverFeed",
  "finishWidth",
  "finishWeight",
])

function parseArgs() {
  const args = process.argv.slice(2)
  const unknown = args.filter((argument) => argument !== "--upload")
  if (unknown.length > 0) throw new Error(`알 수 없는 인자: ${unknown.join(", ")}`)
  return { upload: args.includes("--upload") }
}

async function loadDocuments() {
  const payload = JSON.parse(await readFile(INPUT_PATH, "utf8"))
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("hangertag.json은 문서 ID를 키로 하는 객체여야 합니다.")
  }
  return payload
}

function validateDocuments(documents) {
  const errors = []
  let maxDocumentBytes = 0
  for (const [documentId, document] of Object.entries(documents)) {
    if (!document || typeof document !== "object" || Array.isArray(document)) {
      errors.push("문서가 객체가 아닙니다.")
      continue
    }
    if (documentId.includes("/")) errors.push("문서 ID에 '/'가 있습니다.")
    for (const field of IDENTIFIER_FIELDS) {
      if (typeof document[field] !== "string") errors.push(`식별 필드 형식 오류: ${field}`)
    }
    if (Object.prototype.hasOwnProperty.call(document, "gdRemark") && (
      typeof document.gdRemark !== "string" || document.gdRemark.trim() === ""
    )) {
      errors.push("GD Remark 형식 오류")
    }
    if (documentId !== `${document.arrangeNo}__${document.parts}`) {
      errors.push("문서 ID와 arrangeNo/parts가 일치하지 않습니다.")
    }
    const actual = document.actual
    if (!actual || typeof actual !== "object" || Array.isArray(actual)) {
      errors.push("actual이 객체가 아닙니다.")
      continue
    }
    const actualEntries = Object.entries(actual)
    if (actualEntries.length === 0) errors.push("actual이 비어 있습니다.")
    for (const [field, value] of actualEntries) {
      if (!ACTUAL_FIELDS.has(field)) errors.push(`허용되지 않은 actual 필드: ${field}`)
      if (typeof value !== "number" || !Number.isFinite(value) || value === 0) {
        errors.push(`actual 숫자 형식 오류: ${field}`)
      }
    }
    maxDocumentBytes = Math.max(maxDocumentBytes, Buffer.byteLength(JSON.stringify(document)))
  }

  console.log(`문서 수: ${Object.keys(documents).length}`)
  console.log(`문서 최대 크기: ${maxDocumentBytes}바이트`)
  console.log(`검증 오류: ${errors.length}건`)
  if (errors.length > 0) {
    for (const message of [...new Set(errors)].slice(0, 10)) console.error(message)
    return false
  }
  return Object.keys(documents).length > 0
}

function firestoreValue(value) {
  if (typeof value === "string") return { stringValue: value }
  if (typeof value === "number") {
    return Number.isSafeInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value }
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
      name: `${DOCUMENTS_PATH}/gdFabricData/${documentId}`,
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

async function promptLine(message) {
  const readline = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return (await readline.question(message)).trim()
  } finally {
    readline.close()
  }
}

/**
 * 비밀번호를 받는다. 화면에 글자가 찍히지 않는다.
 *
 * **raw 모드를 쓰지 말 것.** 앱 안에 붙은 터미널에서는 `setRawMode(true)` 를 걸면
 * 키 입력이 프로세스까지 오지 않아 커서만 깜빡이고 아무것도 안 들어간다(2026-12-04 실측).
 * 같은 탭에서 readline 질문(이메일)은 멀쩡히 들어오므로 readline 을 쓴다.
 *
 * **메아리는 `_writeToOutput` 을 가로채서 막지 말 것.** 실측에서 그 경로를 안 타고
 * 비밀번호가 그대로 화면에 찍혔다. readline 에 아무 데도 쓰지 않는 출력을 쥐여 줘서
 * 물리적으로 못 찍게 한다. 안내 문구만 우리가 직접 stdout 에 쓴다.
 * 글자가 안 보여도 입력은 들어가고 백스페이스도 먹는다.
 */
async function promptPassword() {
  const sink = new Writable({ write(chunk, encoding, done) { done() } })
  const readline = createInterface({ input: process.stdin, output: sink, terminal: true })
  try {
    process.stdout.write("비밀번호(화면에 안 보입니다): ")
    const value = await readline.question("")
    return value.trim()
  } finally {
    readline.close()
    process.stdout.write("\n")
  }
}

async function uploadDocuments(documents) {
  if ((await promptLine("실제 업로드를 계속하려면 yes 입력: ")) !== "yes") {
    console.log("업로드를 취소했습니다.")
    return
  }
  const email = await promptLine("소유자 이메일: ")
  if (!email) throw new Error("소유자 이메일이 비어 있습니다.")
  const password = await promptPassword()
  if (!password) throw new Error("비밀번호가 비어 있습니다.")

  const startedAt = Date.now()
  const token = await signIn(email, password)
  const entries = Object.entries(documents)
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
    } catch (error) {
      failed += batch.length
      console.error(`배치 ${Math.floor(start / BATCH_SIZE) + 1} 실패: ${error.message}`)
    }
  }

  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1)
  console.log(`올린 문서 수: ${uploaded}`)
  console.log(`실패 수: ${failed}`)
  console.log(`걸린 시간: ${seconds}초`)
  if (failed > 0) process.exitCode = 1
}

async function main() {
  const args = parseArgs()
  const documents = await loadDocuments()
  if (!validateDocuments(documents)) {
    process.exitCode = 1
    return
  }
  if (!args.upload) {
    console.log("점검만 완료했습니다. 네트워크를 사용하지 않았습니다.")
    return
  }
  await uploadDocuments(documents)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
