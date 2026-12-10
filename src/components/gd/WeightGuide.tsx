import { useEffect, useMemo, useState } from "react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import { readChartTheme, tooltipStyle } from "@/components/charts/chart-theme"
import { SectionCard } from "@/components/dashboard/SectionCard"
import { Card, CardContent } from "@/components/ui/card"
import { loadGdWeight, type GdWeight, type GdWeightGroup } from "@/data/gd-agg"
import { cn } from "@/lib/utils"

type WeightLevel = "L1" | "L2" | "L3" | "L4"

const formatNumber = (value: number) => value.toLocaleString("ko-KR", { maximumFractionDigits: 1 })
const formatOptional = (value: number | null) => value === null ? "-" : formatNumber(value)
const formatMachine = (value: number | null, mixed: boolean, unit = "") =>
  value === null ? "-" : `${value.toLocaleString("ko-KR")}${unit}${mixed ? "*" : ""}`
const splitKey = (key: string) => key.split("|")

const yarnSort = (a: string, b: string) => {
  const firstA = a.split("+")[0]
  const firstB = b.split("+")[0]
  const countDifference = Number.parseFloat(firstA) - Number.parseFloat(firstB)
  if (countDifference) return countDifference
  const plyA = Number.parseFloat(firstA.split("/")[1] ?? "1")
  const plyB = Number.parseFloat(firstB.split("/")[1] ?? "1")
  return plyA - plyB || a.localeCompare(b, "en")
}

const gaugeSort = (a: string, b: string) => {
  if (a === "게이지없음") return b === "게이지없음" ? 0 : 1
  if (b === "게이지없음") return -1
  return Number.parseInt(a, 10) - Number.parseInt(b, 10)
}

const bandLabel = (band: GdWeightGroup["band"]) => {
  if (band === "iqr") return "사분위"
  if (band === "p20") return "하위 20%에서 상위 20%"
  return "하위 10%에서 상위 10%"
}

const levelLabel: Record<WeightLevel, string> = {
  L1: "조직, 혼용률, 번수, 게이지가 모두 맞는 표본입니다",
  L2: "표본이 모자라 게이지를 묶어 계산했습니다",
  L3: "표본이 모자라 번수를 묶어 계산했습니다",
  L4: "표본이 모자라 번수와 게이지를 묶어 계산했습니다",
}

function WeightResult({ group, level }: { group: GdWeightGroup; level: WeightLevel }) {
  const theme = readChartTheme()
  const gaugeLabel = level === "L1" || level === "L3" ? splitKey(group.key).at(-1) : "게이지 통합"
  const histogram = group.hist.counts.map((count, index) => {
    const start = group.hist.from + group.hist.step * index
    return { start, end: start + group.hist.step, count }
  })

  return (
    <Card className="mt-5">
      <CardContent className="p-5">
        <p className="text-xs text-[var(--muted-foreground)]">{levelLabel[level]}</p>
        <div className="mt-3 grid grid-cols-3 gap-3 rounded-[var(--radius)] border border-[var(--border)] p-3">
          <div>
            <p className="text-xs text-[var(--muted-foreground)]">게이지</p>
            <p className="mt-1 font-semibold tabular-nums text-[var(--foreground)]">{gaugeLabel}</p>
          </div>
          <div>
            <p className="text-xs text-[var(--muted-foreground)]">침수</p>
            <p className="mt-1 font-semibold tabular-nums text-[var(--foreground)]">{formatMachine(group.needles, group.needlesMixed)}</p>
          </div>
          <div>
            <p className="text-xs text-[var(--muted-foreground)]">가마</p>
            <p className="mt-1 font-semibold tabular-nums text-[var(--foreground)]">{formatMachine(group.cylinder, group.cylinderMixed, '\"')}</p>
          </div>
        </div>
        <div className="mt-4">
          <p className="text-sm font-semibold text-[var(--foreground)]">적정 중량</p>
          <div className="mt-3 h-[200px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={histogram} margin={{ top: 8, right: 12, bottom: 2, left: 4 }}>
                <CartesianGrid stroke={theme.border} strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="start"
                  interval={0}
                  tick={{ fill: theme.mutedForeground, fontSize: 10 }}
                  tickLine={false}
                  axisLine={{ stroke: theme.border }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: theme.mutedForeground, fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={42}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null
                    const item = payload[0].payload as (typeof histogram)[number]
                    return (
                      <div className="border px-2.5 py-1.5 text-xs tabular-nums" style={tooltipStyle(theme)}>
                        {formatNumber(item.start)} ~ {formatNumber(item.end)} g/㎡ {formatNumber(item.count)}건
                      </div>
                    )
                  }}
                />
                <Bar dataKey="count" isAnimationActive={false}>
                  {histogram.map((item) => {
                    const inBand = item.start >= group.gsm.lo && item.start <= group.gsm.hi
                    return <Cell key={item.start} fill={inBand ? theme.chart[0] : theme.mutedForeground} fillOpacity={inBand ? 1 : 0.32} />
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs tabular-nums text-[var(--muted-foreground)]">
            가장 흔한 구간 {formatNumber(group.gsm.lo)} ~ {formatNumber(group.gsm.hi)} g/㎡, 중앙 {formatNumber(group.gsm.mid)} g/㎡
          </p>
        </div>

        <p className="mt-5 text-sm text-[var(--muted-foreground)]">
          표본 {formatNumber(group.n)}건, {bandLabel(group.band)}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[var(--radius)] border border-[var(--border)] p-3">
            <p className="text-xs text-[var(--muted-foreground)]">완성 폭</p>
            <p className="mt-1 font-semibold tabular-nums text-[var(--foreground)]">{group.width === null ? "-" : formatNumber(group.width)}</p>
          </div>
          <div className="rounded-[var(--radius)] border border-[var(--border)] p-3">
            <p className="text-xs text-[var(--muted-foreground)]">루프 길이</p>
            <p className="mt-1 font-semibold tabular-nums text-[var(--foreground)]">{group.loop === null ? "-" : formatNumber(group.loop)}</p>
          </div>
          {group.spec ? (
            <>
              <div className="rounded-[var(--radius)] border border-[var(--border)] p-3">
                <p className="text-xs text-[var(--muted-foreground)]">의뢰 중량 ±5% 적중</p>
                <p className="mt-1 font-semibold tabular-nums text-[var(--foreground)]">{formatNumber(group.spec.within5)}%</p>
                <p className="mt-2 text-[11px] text-[var(--muted-foreground)]">
                  작지에 적힌 의뢰 중량과 완성 중량의 차이가 ±5% 안에 든 비율입니다. 의뢰 중량이 적힌 표본만 셉니다. (표본 {formatNumber(group.spec.n)}건)
                </p>
              </div>
              <div className="rounded-[var(--radius)] border border-[var(--border)] p-3">
                <p className="text-xs text-[var(--muted-foreground)]">의뢰 대비 중앙 차이</p>
                <p className={cn(
                  "mt-1 font-semibold tabular-nums",
                  group.spec.gapMid > 0 ? "text-red-600 dark:text-red-400"
                    : group.spec.gapMid < 0 ? "text-blue-600 dark:text-blue-400"
                      : "text-[var(--foreground)]",
                )}>
                  {group.spec.gapMid > 0 ? "+" : ""}{formatNumber(group.spec.gapMid)}%
                </p>
                <p className="mt-2 text-[11px] text-[var(--muted-foreground)]">
                  완성 중량에서 의뢰 중량을 뺀 값을 의뢰 중량으로 나눈 비율의 중앙값입니다. 음수면 의뢰보다 가볍게 나왔다는 뜻입니다.
                </p>
              </div>
            </>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

export function WeightGuide() {
  const [weight, setWeight] = useState<GdWeight | null>(null)
  const [loading, setLoading] = useState(true)
  const [construction, setConstruction] = useState("")
  const [fiber, setFiber] = useState("")
  const [yarn, setYarn] = useState("")
  const [gauge, setGauge] = useState("")
  const [selectedL1Key, setSelectedL1Key] = useState("")

  useEffect(() => {
    void loadGdWeight().then((nextWeight) => {
      setWeight(nextWeight)
      setLoading(false)
    })
  }, [])

  const constructions = useMemo(() => {
    if (!weight) return []
    return [...new Set(weight.levels.L4.map((group) => splitKey(group.key)[0]))]
      .sort((a, b) => a.localeCompare(b, "en"))
  }, [weight])

  const fibers = useMemo(() => {
    if (!weight || !construction) return []
    return [...new Set(weight.levels.L4
      .map((group) => splitKey(group.key))
      .filter(([nextConstruction]) => nextConstruction === construction)
      .map(([, nextFiber]) => nextFiber))]
      .sort((a, b) => a.localeCompare(b, "en"))
  }, [construction, weight])

  const yarns = useMemo(() => {
    if (!weight || !construction || !fiber) return []
    return [...new Set(weight.levels.L2
      .map((group) => splitKey(group.key))
      .filter(([nextConstruction, nextFiber]) => nextConstruction === construction && nextFiber === fiber)
      .map(([, , nextYarn]) => nextYarn))]
      .sort(yarnSort)
  }, [construction, fiber, weight])

  const gauges = useMemo(() => {
    if (!weight || !construction || !fiber) return []
    const exactValues = weight.levels.L1
      .map((group) => splitKey(group.key))
      .filter(([nextConstruction, nextFiber, nextYarn]) => nextConstruction === construction
        && nextFiber === fiber && (!yarn || nextYarn === yarn))
      .map((parts) => parts.at(-1) ?? "")
    const groupedValues = weight.levels.L3
      .map((group) => splitKey(group.key))
      .filter(([nextConstruction, nextFiber]) => nextConstruction === construction && nextFiber === fiber)
      .map((parts) => parts.at(-1) ?? "")
    return [...new Set([...groupedValues, ...exactValues])].sort(gaugeSort)
  }, [construction, fiber, weight, yarn])

  const rows = useMemo(() => {
    if (!weight) return []
    return weight.levels.L1
      .filter((group) => {
        const [nextConstruction, blend, nextYarn, nextGauge] = splitKey(group.key)
        return (!construction || nextConstruction === construction)
          && (!fiber || blend === fiber)
          && (!yarn || nextYarn === yarn)
          && (!gauge || nextGauge === gauge)
      })
      .sort((a, b) => b.n - a.n)
      .slice(0, 50)
  }, [construction, fiber, gauge, weight, yarn])

  const result = useMemo((): { group: GdWeightGroup; level: WeightLevel } | null => {
    if (!weight || !construction || !fiber) return null
    const candidates: { level: WeightLevel; key: string | null }[] = [
      { level: "L1", key: yarn && gauge ? `${construction}|${fiber}|${yarn}|${gauge}` : null },
      { level: "L2", key: yarn ? `${construction}|${fiber}|${yarn}` : null },
      { level: "L3", key: gauge ? `${construction}|${fiber}|${gauge}` : null },
      { level: "L4", key: `${construction}|${fiber}` },
    ]
    for (const candidate of candidates) {
      if (!candidate.key) continue
      const group = weight.levels[candidate.level].find((item) => item.key === candidate.key)
      if (group) return { group, level: candidate.level }
    }
    return null
  }, [construction, fiber, gauge, weight, yarn])

  if (loading) {
    return (
      <SectionCard title="조직별 적정 중량" subtitle="Hanger Tag 집계 자료를 불러오고 있습니다.">
        <p className="py-8 text-center text-sm text-[var(--muted-foreground)]">불러오는 중입니다.</p>
      </SectionCard>
    )
  }

  if (!weight) return null

  return (
    <SectionCard
      title="조직별 적정 중량"
      subtitle={`Hanger Tag ${formatNumber(weight.usableRows)}행으로 집계했습니다. 표본 10건 이상인 조합만 보입니다.`}
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["집계 행", formatNumber(weight.usableRows)],
          ["조합", formatNumber(weight.levels.L1.length)],
          ["의뢰 중량 ±5% 적중", `${formatNumber(weight.overall.within5)}%`],
          ["의뢰 대비 중앙 차이", `${weight.overall.gapMid > 0 ? "+" : ""}${formatNumber(weight.overall.gapMid)}%`],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardContent className="p-4">
              <p className="text-xs text-[var(--muted-foreground)]">{label}</p>
              <p className={cn(
                "mt-1 text-2xl font-semibold tabular-nums",
                label === "의뢰 대비 중앙 차이" && weight.overall.gapMid > 0
                  ? "text-red-600 dark:text-red-400"
                  : label === "의뢰 대비 중앙 차이" && weight.overall.gapMid < 0
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-[var(--foreground)]",
              )}>{value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-4">
        <label className="text-xs text-[var(--muted-foreground)]">
          조직
          <select
            value={construction}
            onChange={(event) => {
              setConstruction(event.target.value)
              setFiber("")
              setYarn("")
              setGauge("")
              setSelectedL1Key("")
            }}
            className="mt-1 block w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--foreground)] outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]"
          >
            <option value="">전체</option>
            {constructions.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="text-xs text-[var(--muted-foreground)]">
          성분
          <select
            value={fiber}
            disabled={!construction}
            onChange={(event) => {
              setFiber(event.target.value)
              setYarn("")
              setGauge("")
              setSelectedL1Key("")
            }}
            className="mt-1 block w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--foreground)] outline-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]"
          >
            <option value="">전체</option>
            {fibers.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="text-xs text-[var(--muted-foreground)]">
          번수
          <select
            value={yarn}
            disabled={!fiber}
            onChange={(event) => {
              setYarn(event.target.value)
              setGauge("")
              setSelectedL1Key("")
            }}
            className="mt-1 block w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--foreground)] outline-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]"
          >
            <option value="">전체</option>
            {yarns.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="text-xs text-[var(--muted-foreground)]">
          게이지
          <select
            value={gauge}
            disabled={!fiber}
            onChange={(event) => {
              setGauge(event.target.value)
              setSelectedL1Key("")
            }}
            className="mt-1 block w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--foreground)] outline-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]"
          >
            <option value="">전체</option>
            {gauges.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
      </div>

      <div className="min-h-[22rem]">
        {construction && fiber ? (
          result
            ? <WeightResult group={result.group} level={result.level} />
            : <p className="mt-5 rounded-[var(--radius)] border border-[var(--border)] p-5 text-sm text-[var(--muted-foreground)]">표본 10건을 넘는 조합이 없습니다</p>
        ) : null}
      </div>

      <p className="mt-5 text-xs text-[var(--muted-foreground)]">
        빈 칸은 그 묶음에서 10건 미만만 측정돼 값을 내지 않은 자리입니다. 축률은 MES 입력이 적어 대부분 비어 있습니다. 별표는 그 묶음에 다른 편직기가 섞여 있다는 뜻입니다.
      </p>
      <div className="mt-2 max-h-[28rem] overflow-auto rounded-[var(--radius)] border border-[var(--border)]">
        <table className="w-full min-w-[1600px] border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-[var(--muted)] text-xs text-[var(--muted-foreground)]">
            <tr>
              <th className="px-3 py-2 text-left font-medium">조직</th>
              <th className="px-3 py-2 text-left font-medium">혼용률</th>
              <th className="px-3 py-2 text-left font-medium">번수</th>
              <th className="px-3 py-2 text-left font-medium">게이지</th>
              <th className="px-3 py-2 text-right font-medium">침수</th>
              <th className="px-3 py-2 text-right font-medium">가마</th>
              <th className="px-3 py-2 text-right font-medium">표본</th>
              <th className="px-3 py-2 text-right font-medium">완성 중량</th>
              <th className="px-3 py-2 text-right font-medium">건조 중량</th>
              <th className="px-3 py-2 text-right font-medium">건조 폭</th>
              <th className="px-3 py-2 text-right font-medium">텐터 폭</th>
              <th className="px-3 py-2 text-right font-medium">완성 폭</th>
              <th className="px-3 py-2 text-right font-medium">루프 길이</th>
              <th className="px-3 py-2 text-right font-medium">텐터 온도</th>
              <th className="px-3 py-2 text-right font-medium">텐터 속도</th>
              <th className="px-3 py-2 text-right font-medium">오버피드</th>
              <th className="px-3 py-2 text-right font-medium">축률 W</th>
              <th className="px-3 py-2 text-right font-medium">의뢰 적중</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((group) => {
              const [nextConstruction, blend, nextYarn, nextGauge] = splitKey(group.key)
              const selectRow = () => {
                setConstruction(nextConstruction)
                setFiber(blend)
                setYarn(nextYarn)
                setGauge(nextGauge)
                setSelectedL1Key(group.key)
              }
              return (
                <tr
                  key={group.key}
                  tabIndex={0}
                  onClick={selectRow}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault()
                      selectRow()
                    }
                  }}
                  className={cn(
                    "cursor-pointer border-t border-[var(--border)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]",
                    selectedL1Key === group.key && "bg-[var(--muted)]",
                  )}
                >
                  <td className="px-3 py-2 text-[var(--foreground)]">{nextConstruction}</td>
                  <td className="px-3 py-2 text-[var(--foreground)]">{blend}</td>
                  <td className="px-3 py-2 text-[var(--foreground)]">{nextYarn}</td>
                  <td className="px-3 py-2 text-[var(--foreground)]">{nextGauge}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatMachine(group.needles, group.needlesMixed)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatMachine(group.cylinder, group.cylinderMixed, '\"')}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatNumber(group.n)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatNumber(group.gsm.lo)} ~ {formatNumber(group.gsm.mid)} ~ {formatNumber(group.gsm.hi)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatOptional(group.dryGsm)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatOptional(group.dryWidth)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatOptional(group.tenterWidth)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatOptional(group.width)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatOptional(group.loop)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatOptional(group.tenterTemp)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatOptional(group.tenterSpeed)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatOptional(group.tenterOverfeed)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{formatOptional(group.shrinkW)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--foreground)]">{group.spec ? `${formatNumber(group.spec.within5)}%` : "-"}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </SectionCard>
  )
}
