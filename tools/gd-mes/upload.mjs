import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import process from "node:process"
import { createInterface } from "node:readline/promises"
import { Writable } from "node:stream"
import { fileURLToPath } from "node:url"

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url))
const INPUT_PATH = path.join(TOOL_DIR, "out", "normalized", "hangertag.json")
const META_PATH = path.join(TOOL_DIR, "out", "normalized", "meta.json")
const UPLOADED_PATH = path.join(TOOL_DIR, "out", "normalized", "uploaded.json")
const CREDENTIAL_TARGET = "FabricRnD-gd-mes"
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
  const allowed = new Set(["--upload", "--save-login", "--yes", "--full"])
  const unknown = args.filter((argument) => !allowed.has(argument))
  if (unknown.length > 0) throw new Error(`알 수 없는 인자: ${unknown.join(", ")}`)
  const upload = args.includes("--upload")
  const saveLogin = args.includes("--save-login")
  if (upload && saveLogin) throw new Error("--upload과 --save-login은 함께 쓸 수 없습니다.")
  if (!upload && (args.includes("--yes") || args.includes("--full"))) {
    throw new Error("--yes와 --full은 --upload과 함께 써야 합니다.")
  }
  return {
    upload,
    saveLogin,
    yes: args.includes("--yes"),
    full: args.includes("--full"),
  }
}

async function loadDocuments() {
  const payload = JSON.parse(await readFile(INPUT_PATH, "utf8"))
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("hangertag.json은 문서 ID를 키로 하는 객체여야 합니다.")
  }
  return payload
}

async function loadMeta() {
  const meta = JSON.parse(await readFile(META_PATH, "utf8"))
  const stringFields = ["generatedAt", "floorMonth", "latestInputDate"]
  for (const field of stringFields) {
    if (typeof meta?.[field] !== "string") throw new Error(`meta.json 형식 오류: ${field}`)
  }
  if (!Number.isSafeInteger(meta.documentCount) || meta.documentCount < 0) {
    throw new Error("meta.json 형식 오류: documentCount")
  }
  return meta
}

async function loadUploaded() {
  try {
    const uploaded = JSON.parse(await readFile(UPLOADED_PATH, "utf8"))
    if (!uploaded || typeof uploaded !== "object" || Array.isArray(uploaded)) {
      throw new Error("uploaded.json은 문서 ID를 키로 하는 객체여야 합니다.")
    }
    for (const hash of Object.values(uploaded)) {
      if (typeof hash !== "string") throw new Error("uploaded.json 해시 형식이 올바르지 않습니다.")
    }
    return uploaded
  } catch (error) {
    if (error?.code === "ENOENT") return {}
    throw error
  }
}

function documentHash(document) {
  return createHash("sha1").update(JSON.stringify(document)).digest("hex")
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

function makeMetaWrite(meta) {
  return {
    update: {
      name: `${DOCUMENTS_PATH}/gdFabricMeta/sync`,
      fields: firestoreFields(meta),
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

const CREDENTIAL_NATIVE_SOURCE = String.raw`
using System;
using System.Runtime.InteropServices;

public static class CredentialNative {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct Credential {
    public UInt32 Flags;
    public UInt32 Type;
    [MarshalAs(UnmanagedType.LPWStr)]
    public string TargetName;
    [MarshalAs(UnmanagedType.LPWStr)]
    public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public UInt32 CredentialBlobSize;
    public IntPtr CredentialBlob;
    public UInt32 Persist;
    public UInt32 AttributeCount;
    public IntPtr Attributes;
    [MarshalAs(UnmanagedType.LPWStr)]
    public string TargetAlias;
    [MarshalAs(UnmanagedType.LPWStr)]
    public string UserName;
  }

  [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredRead(string target, UInt32 type, UInt32 flags, out IntPtr credential);

  [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredWrite(ref Credential credential, UInt32 flags);

  [DllImport("advapi32.dll", SetLastError = false)]
  public static extern void CredFree(IntPtr credential);
}
`

function credentialPowerShell(body) {
  return `
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
${CREDENTIAL_NATIVE_SOURCE}
'@
${body}
`
}

function runPowerShell(script, input = "") {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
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
    child.stdin.end(input, "utf8")
  })
}

async function readCredential() {
  const script = credentialPowerShell(String.raw`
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
`)
  let output
  try {
    output = await runPowerShell(script)
  } catch (error) {
    if (error?.exitCode === 2) {
      throw new Error(
        "저장된 로그인이 없습니다. node tools/gd-mes/upload.mjs --save-login 을 먼저 실행하십시오.",
      )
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

async function writeCredential(email, password) {
  const script = credentialPowerShell(String.raw`
$inputValue = [Console]::In.ReadToEnd() | ConvertFrom-Json
$passwordBytes = [Text.Encoding]::Unicode.GetBytes([string]$inputValue.password)
$blob = [Runtime.InteropServices.Marshal]::AllocHGlobal($passwordBytes.Length)
try {
  [Runtime.InteropServices.Marshal]::Copy($passwordBytes, 0, $blob, $passwordBytes.Length)
  $credential = [CredentialNative+Credential]::new()
  $credential.Type = 1
  $credential.TargetName = "${CREDENTIAL_TARGET}"
  $credential.CredentialBlobSize = $passwordBytes.Length
  $credential.CredentialBlob = $blob
  $credential.Persist = 2
  $credential.UserName = [string]$inputValue.email
  if (-not [CredentialNative]::CredWrite([ref]$credential, 0)) {
    $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
    [Console]::Error.Write("CredWriteW 실패: " + $code)
    exit 1
  }
} finally {
  [Runtime.InteropServices.Marshal]::FreeHGlobal($blob)
}
`)
  try {
    await runPowerShell(script, JSON.stringify({ email, password }))
  } catch (error) {
    throw new Error(`Windows 자격 증명 관리자에 저장하지 못했습니다: ${error.message}`)
  }
}

async function saveLogin() {
  let email = await promptLine("소유자 이메일: ")
  if (!email) throw new Error("소유자 이메일이 비어 있습니다.")
  let password = await promptPassword()
  if (!password) throw new Error("비밀번호가 비어 있습니다.")
  try {
    await writeCredential(email, password)
    console.log("Windows 자격 증명 관리자에 로그인을 저장했습니다.")
  } finally {
    email = ""
    password = ""
  }
}

async function uploadDocuments(entries, uploadedHashes, meta, args) {
  console.log(`올릴 문서 수: ${entries.length}`)
  console.log(`프로젝트 id: ${PROJECT_ID}`)
  if (!args.yes && !process.stdin.isTTY) {
    throw new Error("무인 실행에는 --yes 가 필요합니다.")
  }
  if (!args.yes && (await promptLine("실제 업로드를 계속하려면 yes 입력: ")) !== "yes") {
    console.log("업로드를 취소했습니다.")
    return
  }

  const credential = await readCredential()

  const startedAt = Date.now()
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
      console.error(`배치 ${Math.floor(start / BATCH_SIZE) + 1} 실패: ${error.message}`)
    }
  }

  await mkdir(path.dirname(UPLOADED_PATH), { recursive: true })
  await writeFile(UPLOADED_PATH, `${JSON.stringify(uploadedHashes, null, 2)}\n`, "utf8")
  await requestJson(COMMIT_URL, {
    token,
    payload: {
      writes: [makeMetaWrite({
        collectionLatestInputDate: meta.latestInputDate,
        normalizedAt: meta.generatedAt,
        uploadedAt: new Date().toISOString(),
        documentCount: meta.documentCount,
        writtenCount: uploaded,
        failedCount: failed,
        floorMonth: meta.floorMonth,
      })],
    },
  })

  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1)
  console.log(`올린 문서 수: ${uploaded}`)
  console.log(`실패 수: ${failed}`)
  console.log(`걸린 시간: ${seconds}초`)
  if (failed > 0) process.exitCode = 1
}

async function main() {
  const args = parseArgs()
  if (args.saveLogin) {
    await saveLogin()
    return
  }
  const documents = await loadDocuments()
  if (!validateDocuments(documents)) {
    process.exitCode = 1
    return
  }
  const uploadedHashes = await loadUploaded()
  const entries = Object.entries(documents).filter(([id, document]) => (
    args.full || uploadedHashes[id] !== documentHash(document)
  ))
  console.log(`바뀐 문서 수: ${entries.length}`)
  console.log(`건너뛴 문서 수: ${Object.keys(documents).length - entries.length}`)
  if (!args.upload) {
    console.log("점검만 완료했습니다. 네트워크를 사용하지 않았습니다.")
    return
  }
  if (entries.length > 15_000 && !args.full) {
    throw new Error("바뀐 문서가 15,000건을 넘습니다. 확인 후 --full로만 적재할 수 있습니다.")
  }
  const meta = await loadMeta()
  if (meta.documentCount !== Object.keys(documents).length) {
    throw new Error("meta.json의 documentCount와 hangertag.json 문서 수가 다릅니다.")
  }
  await uploadDocuments(entries, uploadedHashes, meta, args)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
