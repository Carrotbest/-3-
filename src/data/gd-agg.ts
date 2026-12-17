export interface GdCoverage {
  from: string
  to: string
}

export interface GdGap {
  month: string
  reason: string
}

export interface GdMonthly {
  month: string
  count: number
}

export interface GdYearly {
  year: number
  count: number
  months: number
  buyers: number
  partial: boolean
}

export interface GdBuyerYearly {
  buyer: string
  year: number
  count: number
}

export interface GdBuyerTotal {
  buyer: string
  count: number
}

export interface GdVolume {
  generatedAt: string
  source: string
  rowCount: number
  fileCount: number
  unparsedArrangeNo: number
  droppedBefore2018: number
  coverage: GdCoverage
  gaps: GdGap[]
  monthly: GdMonthly[]
  yearly: GdYearly[]
  buyerYearly: GdBuyerYearly[]
  buyerTotals: GdBuyerTotal[]
}

export interface GdVocabCount {
  name: string
  count: number
}

export interface GdVocab {
  generatedAt: string
  source: string
  fileCount: number
  rowCount: number
  construction: {
    matched: number
    unmatched: number
    matchRate: number
    top: GdVocabCount[]
    ambiguous: { name: string; candidates: number; count: number }[]
  }
  fiber: {
    parsedRows: number
    emptyRows: number
    countMismatchRows: number
    failedRows: number
    parseRate: number
    known: GdVocabCount[]
    corrected: { from: string; to: string; distance: number; count: number }[]
    unknown: { name: string; nearest: string; distance: number; count: number }[]
    withheld: number
  }
  sustainable: { rows: number; ratio: number; byFiber: GdVocabCount[] }
  yarnCount: { parsed: number; failed: number; parseRate: number }
  width: { rawUnique: number; normalizedUnique: number; collapsed: number }
  part: { rawUnique: number; normalizedUnique: number; corrected: number }
  color: { rawUnique: number; withParen: number; withNumber: number; emptyAfterStrip: number }
  buyer: { unique: number }
  blendSumMismatch: { rows: number; examples: { sum: number; count: number }[] }
}

export interface GdWeightGroup {
  key: string
  n: number
  band: "iqr" | "p20" | "p10"
  gsm: { lo: number; mid: number; hi: number }
  hist: { step: number; from: number; counts: number[] }
  needles: number | null
  needlesMixed: boolean
  cylinder: number | null
  cylinderMixed: boolean
  dryWidth: number | null
  dryGsm: number | null
  tenterWidth: number | null
  width: number | null
  loop: number | null
  tenterTemp: number | null
  tenterSpeed: number | null
  tenterOverfeed: number | null
  shrinkW: number | null
  dryShrinkW: number | null
  spec: { n: number; gapMid: number; within5: number } | null
}

export interface GdWeight {
  generatedAt: string
  source: string
  fileCount: number
  rowCount: number
  usableRows: number
  noYarnRows: number
  dropped: { noWeight: number; noConstruction: number; noBlend: number; unknownFiber: number }
  overall: { n: number; gapMid: number; within3: number; within5: number; heavier: number }
  levels: { L1: GdWeightGroup[]; L2: GdWeightGroup[]; L3: GdWeightGroup[]; L4: GdWeightGroup[] }
}

/** 같은 파일을 탭 옮길 때마다 다시 받지 않는다(R517). weight.json 이 2.2MB다. */
const JSON_TTL_MS = 5 * 60 * 1000
const jsonCache = new Map<string, { at: number; value: unknown }>()

async function readJson<T>(name: string): Promise<T | null> {
  const hit = jsonCache.get(name)
  if (hit && Date.now() - hit.at < JSON_TTL_MS) return hit.value as T
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/gd-agg/${name}`, { cache: "no-cache" })
    if (!res.ok) return null
    const value = (await res.json()) as T
    // 실패(null)는 담지 않는다. 오프라인이 5분 동안 굳는다.
    jsonCache.set(name, { at: Date.now(), value })
    return value
  } catch {
    return null
  }
}

export const loadGdVolume = () => readJson<GdVolume>("volume.json")
export const loadGdVocab = () => readJson<GdVocab>("vocab.json")
export const loadGdWeight = () => readJson<GdWeight>("weight.json")
