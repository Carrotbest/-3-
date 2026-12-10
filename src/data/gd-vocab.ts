import { CONSTRUCTIONS } from "@/data/constructions"
import { FIBER_ALIASES } from "@/data/yarn-blend"

const normalizeText = (value: string) => value.trim().replace(/\s+/g, " ")
const constructionCandidates = [...CONSTRUCTIONS].sort((a, b) => b.length - a.length)
const fiberNames = [...new Set(Object.values(FIBER_ALIASES))]
const aliasByKey = new Map(
  Object.entries(FIBER_ALIASES).map(([key, name]) => [key.toLocaleUpperCase("en-US"), name]),
)

function levenshtein(left: string, right: string): number {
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

export function matchGdConstruction(raw: string): string | null {
  const text = normalizeText(raw)
  if (!text) return ""
  const upper = text.toLocaleUpperCase("en-US")
  return constructionCandidates.find((name) => upper.includes(name.toLocaleUpperCase("en-US"))) ?? null
}

export function correctFiberName(raw: string): string | null {
  const text = normalizeText(raw)
  if (!text) return ""
  const upper = text.toLocaleUpperCase("en-US")
  const alias = aliasByKey.get(upper)
  if (alias) return alias
  let nearest: string | null = null
  let nearestDistance = Number.POSITIVE_INFINITY
  for (const name of fiberNames) {
    const distance = levenshtein(upper, name.toLocaleUpperCase("en-US"))
    if (distance < nearestDistance) {
      nearest = name
      nearestDistance = distance
    }
  }
  return nearestDistance === 0 || (upper.length >= 4 && nearestDistance <= 2) ? nearest : null
}

export function normalizeGdWidth(raw: string): string {
  return normalizeText(raw).replace(/\s*\/\s*/g, "/")
}

export function normalizeGdPart(raw: string): string {
  return normalizeText(raw).toLocaleUpperCase("en-US")
}

export function parseGdYarnCount(raw: string): { value: number; unit: "S" | "D"; ply?: number; filament?: number } | null {
  const match = /(\d+(?:\.\d+)?)\s*(S|D)\s*\/\s*(\d+)\s*(F)?/i.exec(raw)
  if (!match) return null
  const value = Number(match[1])
  const unit = match[2].toLocaleUpperCase("en-US") as "S" | "D"
  const count = Number(match[3])
  if (!Number.isFinite(value) || !Number.isFinite(count)) return null
  if (unit === "D") return match[4] ? { value, unit, filament: count } : null
  return match[4] ? null : { value, unit, ply: count }
}

export function parseGdBlend(raw: string): { fiber: string; raw: string; percent: number }[] | null {
  const text = normalizeText(raw).replace(/^'/, "")
  if (!text) return null
  const match = /^([\d./]+)\s*%?\s*(.*)$/.exec(text)
  if (!match || !match[2].trim()) return null
  const percentages = match[1].split("/")
  if (percentages.at(-1) === "") percentages.pop()
  const fibers = match[2].split("/").map(normalizeText).filter(Boolean)
  if (!percentages.length || percentages.length !== fibers.length || percentages.some((value) => !/^\d+(?:\.\d+)?$/.test(value))) return null

  return fibers.map((name, index) => {
    const source = name.toLocaleUpperCase("en-US")
    const corrected = correctFiberName(source)
    return { fiber: corrected ?? source, raw: source, percent: Number(percentages[index]) }
  })
}
