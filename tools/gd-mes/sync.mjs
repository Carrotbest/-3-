import { spawn } from "node:child_process"
import { readFile } from "node:fs/promises"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url))
const META_PATH = path.join(TOOL_DIR, "out", "normalized", "meta.json")

function usage() {
  console.log(`사용법: node tools/gd-mes/sync.mjs [옵션]

  --months <수>    수집할 최근 개월 수 (기본 2)
  --yes            업로드 확인 없이 실행
  --skip-collect   수집을 건너뛰고 정규화부터 실행
  --skip-cards     공정 카드 수집과 적재를 건너뛰기
  --help           도움말 표시`)
}

function parseArgs() {
  const raw = process.argv.slice(2)
  const args = { months: 2, yes: false, skipCollect: false, skipCards: false, help: false }
  for (let index = 0; index < raw.length; index += 1) {
    const argument = raw[index]
    if (argument === "--months") {
      const value = raw[index + 1]
      if (!/^\d+$/.test(value ?? "") || Number(value) < 1) {
        throw new Error("--months는 1 이상의 정수여야 합니다.")
      }
      args.months = Number(value)
      index += 1
    } else if (argument === "--yes") {
      args.yes = true
    } else if (argument === "--skip-collect") {
      args.skipCollect = true
    } else if (argument === "--skip-cards") {
      args.skipCards = true
    } else if (argument === "--help" || argument === "-h") {
      args.help = true
    } else {
      throw new Error(`알 수 없는 인자: ${argument}`)
    }
  }
  return args
}

function monthText(date) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}`
}

function collectionRange(months) {
  const today = new Date()
  const from = new Date(today.getFullYear(), today.getMonth() - (months - 1), 1)
  return { from: monthText(from), to: monthText(today) }
}

function runScript(fileName, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(TOOL_DIR, fileName), ...args], {
      cwd: process.cwd(),
      stdio: ["inherit", "pipe", "inherit"],
      windowsHide: true,
    })
    let stdout = ""
    child.stdout.setEncoding("utf8")
    child.stdout.on("data", (chunk) => {
      stdout += chunk
      process.stdout.write(chunk)
    })
    child.on("error", reject)
    child.on("close", (code) => {
      if (code === 0) resolve(stdout)
      else reject(new Error(`${fileName} 단계가 종료 코드 ${code}로 실패했습니다.`))
    })
  })
}

async function main() {
  const args = parseArgs()
  if (args.help) {
    usage()
    return
  }

  const range = collectionRange(args.months)
  if (!args.skipCollect) {
    await runScript("collect.mjs", [
      "--from", range.from,
      "--to", range.to,
      "--screen", "hangertag",
    ])
  }

  await runScript("normalize.mjs")
  let cardsReceived = "건너뜀"
  if (!args.skipCards) {
    try {
      const cardsOutput = await runScript(
        "cards.mjs",
        args.yes ? ["--upload", "--yes"] : ["--upload"],
      )
      const cardsMatch = /^받은 공정 카드 수: (\d+)$/m.exec(cardsOutput)
      cardsReceived = cardsMatch?.[1] ?? "확인 불가"
    } catch (error) {
      cardsReceived = "실패"
      console.warn(`[경고] 공정 카드 단계를 건너뜁니다: ${error.message}`)
    }
  }
  const uploadOutput = await runScript(
    "upload.mjs",
    args.yes ? ["--upload", "--yes"] : ["--upload"],
  )
  const writtenMatch = /^올린 문서 수: (\d+)$/m.exec(uploadOutput)
  if (!writtenMatch) throw new Error("업로드가 완료되지 않아 동기화 요약을 만들 수 없습니다.")

  const meta = JSON.parse(await readFile(META_PATH, "utf8"))
  const collected = args.skipCollect ? "건너뜀" : `${range.from}~${range.to}`
  console.log(
    `동기화 완료: 수집 ${collected}. 받은 공정 카드 ${cardsReceived}. 입력일 상한 ${meta.latestInputDate}. 쓴 문서 ${writtenMatch[1]}`,
  )
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
