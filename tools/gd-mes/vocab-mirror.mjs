import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const dataDir = path.resolve(scriptDir, "..", "..", "src", "data")

const yarnBlendSource = await readFile(path.join(dataDir, "yarn-blend.ts"), "utf8")
const aliasBlock = yarnBlendSource.slice(
  yarnBlendSource.indexOf("FIBER_ALIASES"),
  yarnBlendSource.indexOf("FTC_LABEL_NAME"),
)

export const aliasByKey = new Map()
for (const match of aliasBlock.matchAll(/(?:"([^"]+)"|([A-Za-z][A-Za-z ]*))\s*:\s*"([^"]+)"/g)) {
  const key = (match[1] ?? match[2]).trim()
  if (key === "FIBER_ALIASES") continue
  aliasByKey.set(key.toLocaleUpperCase("en-US"), match[3].toLocaleUpperCase("en-US"))
}
export const fiberNames = [...new Set(aliasByKey.values())]

const constructionsSource = await readFile(path.join(dataDir, "constructions.ts"), "utf8")
const constructionsStart = constructionsSource.indexOf("= [")
const constructionsEnd = constructionsSource.indexOf("]", constructionsStart + 3)
const constructionsBlock = constructionsSource.slice(constructionsStart + 3, constructionsEnd)
export const constructions = [...constructionsBlock.matchAll(/"([^"]+)"/g)]
  .map((match) => match[1])
  .sort((a, b) => b.length - a.length)

if (constructions.length !== 149) throw new Error(`조직 ${constructions.length}`)
if (aliasByKey.size !== 57) throw new Error(`별칭 ${aliasByKey.size}`)
if (fiberNames.length !== 32) throw new Error(`정규명 ${fiberNames.length}`)

export function levenshtein(left, right) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    let diagonal = previous[0]
    previous[0] = leftIndex
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const above = previous[rightIndex]
      previous[rightIndex] = Math.min(
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + 1,
        diagonal + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      )
      diagonal = above
    }
  }
  return previous[right.length]
}

export function normalizeText(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ")
}

export function matchConstruction(raw) {
  const upper = normalizeText(raw).toLocaleUpperCase("en-US")
  return constructions.find((name) => upper.includes(name.toLocaleUpperCase("en-US"))) ?? null
}

export function resolveFiber(raw) {
  const normalized = normalizeText(raw).toLocaleUpperCase("en-US")
  const alias = aliasByKey.get(normalized)
  if (alias) return alias

  let nearest = ""
  let distance = Number.POSITIVE_INFINITY
  for (const name of fiberNames) {
    const nextDistance = levenshtein(normalized, name)
    if (nextDistance < distance) {
      nearest = name
      distance = nextDistance
    }
  }
  return normalized.length >= 4 && distance <= 2 ? nearest : null
}

export function splitBlend(raw) {
  const text = normalizeText(raw).replace(/^'/, "")
  if (!text) return null
  const match = /^([\d./]+)\s*%?\s*(.*)$/.exec(text)
  if (!match || !match[2].trim()) return null
  const percentages = match[1].split("/")
  if (percentages.at(-1) === "") percentages.pop()
  const fibers = match[2].split("/").map(normalizeText).filter(Boolean)
  return { percentages, fibers }
}

export function parseBlend(raw) {
  const parts = splitBlend(raw)
  if (!parts || !parts.percentages.length || parts.percentages.length !== parts.fibers.length
    || parts.percentages.some((value) => !/^\d+(?:\.\d+)?$/.test(value))) return null
  return parts.fibers.map((name, index) => ({ raw: name.toUpperCase(), percent: Number(parts.percentages[index]) }))
}

const SPUN_RE = /(\d+(?:\.\d+)?)\s*S\s*(\/\/?)\s*(\d+)/i
const FILAMENT_RE = /(\d+(?:\.\d+)?)\s*D\s*\/\s*(\d+)\s*F/i

export function parseYarnFeeds(fabric, construction) {
  const text = String(fabric ?? "")
  const constructionText = String(construction ?? "")
  const constructionIndex = constructionText
    ? text.toLocaleUpperCase("en-US").lastIndexOf(constructionText.toLocaleUpperCase("en-US"))
    : -1
  const yarnText = constructionIndex > 0 ? text.slice(0, constructionIndex) : text
  const feeds = yarnText.split("*").map((part) => part.trim()).filter(Boolean)
  if (!feeds.length) return null

  const parsed = []
  for (const feed of feeds) {
    const spun = SPUN_RE.exec(feed)
    if (spun) {
      parsed.push({ kind: "S", count: Number(spun[1]), ply: Number(spun[3]) })
      continue
    }
    const filament = FILAMENT_RE.exec(feed)
    if (filament) {
      parsed.push({ kind: "D", count: Number(filament[1]), filaments: Number(filament[2]) })
      continue
    }
    return null
  }
  return parsed
}

export function yarnCountKey(fabric, construction) {
  const feeds = parseYarnFeeds(fabric, construction)
  if (!feeds) return null
  const spun = feeds.filter((feed) => feed.kind === "S")
  if (!spun.length) return null
  return spun.map(({ count, ply }) => ply === 1 ? `${count}s` : `${count}s/${ply}`).join("+")
}
