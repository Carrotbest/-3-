import { useEffect, useMemo, useState } from "react"
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import { readChartTheme, tooltipStyle } from "@/components/charts/chart-theme"
import { SectionCard } from "@/components/dashboard/SectionCard"
import { WeightGuide } from "@/components/gd/WeightGuide"
import { Card, CardContent } from "@/components/ui/card"
import { loadGdVolume, type GdVolume } from "@/data/gd-agg"

type VolumeView = "trend" | "yearly"
type TrendRange = "1y" | "3y" | "5y" | "all"
type DataTab = "weight" | "volume"

const tabs: { id: DataTab; label: string; hint: string }[] = [
  { id: "weight", label: "적정 중량", hint: "조직과 번수로 찾는다" },
  { id: "volume", label: "작지 물량", hint: "발행월 기준 추이" },
]

const formatCount = (value: number) => value.toLocaleString("ko-KR")
const rangeMonths: Record<Exclude<TrendRange, "all">, number> = { "1y": 12, "3y": 36, "5y": 60 }

const buttonClass = (active: boolean) => [
  "rounded-[var(--radius)] border px-3 py-1.5 text-xs font-medium transition-colors",
  active
    ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
    : "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
].join(" ")

export function GdDataCenter() {
  const theme = readChartTheme()
  const [volume, setVolume] = useState<GdVolume | null>(null)
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<DataTab>("weight")
  const [view, setView] = useState<VolumeView>("trend")
  const [trendRange, setTrendRange] = useState<TrendRange>("1y")
  const [selectedYears, setSelectedYears] = useState<number[]>([])

  useEffect(() => {
    void loadGdVolume().then((nextVolume) => {
      setVolume(nextVolume)
      const years = nextVolume?.yearly.map((item) => item.year).sort((a, b) => b - a) ?? []
      setSelectedYears(years.slice(0, 2))
      setLoading(false)
    })
  }, [])

  const gapMonths = useMemo(() => new Set(volume?.gaps.map((gap) => gap.month) ?? []), [volume])
  const monthlyData = useMemo(() => (volume?.monthly ?? []).map((item) => ({
    ...item,
    value: gapMonths.has(item.month) ? null : item.count,
  })), [gapMonths, volume])
  const trendData = useMemo(() => {
    if (trendRange === "all") return monthlyData
    return monthlyData.slice(-rangeMonths[trendRange])
  }, [monthlyData, trendRange])
  const yearTicks = useMemo(
    () => trendData.filter((item) => item.month.endsWith("-01")).map((item) => item.month),
    [trendData],
  )
  const sortedSelectedYears = useMemo(() => [...selectedYears].sort((a, b) => b - a), [selectedYears])
  const yearlyComparisonData = useMemo(() => {
    if (!volume) return []
    const byMonth = new Map(volume.monthly.map((item) => [item.month, item.count]))
    return Array.from({ length: 12 }, (_, index) => {
      const month = String(index + 1).padStart(2, "0")
      const row: Record<string, string | number | null> = { month: `${index + 1}월` }
      sortedSelectedYears.forEach((year) => {
        const key = `${year}-${month}`
        row[`year${year}`] = gapMonths.has(key) ? null : byMonth.get(key) ?? null
      })
      return row
    })
  }, [gapMonths, sortedSelectedYears, volume])
  const partialYears = useMemo(() => {
    const selected = new Set(selectedYears)
    return volume?.yearly.filter((item) => item.partial && selected.has(item.year)).map((item) => item.year) ?? []
  }, [selectedYears, volume])

  const latestYear = volume ? Math.max(...volume.yearly.map((item) => item.year)) : 0
  const collectionGap = volume?.gaps.find((gap) => gap.reason === "수집 실패")
  const toggleYear = (year: number) => {
    if (year === latestYear) return
    setSelectedYears((current) => {
      if (current.includes(year)) return current.filter((item) => item !== year)
      if (current.length >= 5) return current
      return [...current, year]
    })
  }

  return (
    <section className="min-w-0 space-y-6">
      <nav className="rounded-[12px] border border-white/70 bg-[color-mix(in_oklab,var(--card)_72%,transparent)] p-1.5 shadow-[0_14px_34px_-30px_rgba(15,23,42,0.35)] backdrop-blur-lg" role="tablist" aria-label="GD 데이터센터 탭">
        <div className="grid grid-cols-2 gap-1.5">{tabs.map((tab, index) => {
          const selected = activeTab === tab.id
          return <button key={tab.id} type="button" role="tab" aria-selected={selected} onClick={() => setActiveTab(tab.id)} className={`group relative flex min-w-0 flex-col overflow-hidden rounded-[9px] border px-3 pb-2 pt-2.5 text-left outline-none transition-[background-color,border-color,box-shadow] duration-200 focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] ${selected ? "border-[color-mix(in_oklab,var(--gradient-1)_35%,transparent)] bg-[linear-gradient(160deg,var(--card)_55%,color-mix(in_oklab,var(--gradient-1)_7%,var(--card)))] shadow-[0_7px_18px_-13px_rgba(15,23,42,0.4)]" : "border-[var(--border)]/60 bg-white/35 hover:border-[var(--border)] hover:bg-white/60"}`}>
            <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[var(--gradient-1)] to-[var(--gradient-3)] transition-opacity duration-200 ${selected ? "opacity-100" : "opacity-0"}`} />
            <span className={`absolute left-2 top-2 text-[9px] font-semibold tabular-nums tracking-[0.08em] ${selected ? "text-[var(--gradient-1)]" : "text-[var(--muted-foreground)] opacity-60"}`}>{String(index + 1).padStart(2, "0")}</span>
            <strong className={`mt-1 block w-full truncate px-4 text-center text-[13px] font-semibold uppercase tracking-[0.06em] ${selected ? "text-[var(--foreground)]" : "text-[color-mix(in_oklab,var(--foreground)_72%,transparent)]"}`}>{tab.label}</strong>
            <span className="mt-1.5 flex w-full min-w-0 items-center justify-end gap-1.5">
              <span aria-hidden="true" className={`size-1 shrink-0 rounded-full ${selected ? "bg-[var(--gradient-3)]" : "bg-[var(--muted-foreground)] opacity-40"}`} />
              <span className={`truncate rounded-full px-2 py-[1px] text-[10.5px] ${selected ? "bg-[color-mix(in_oklab,var(--gradient-1)_9%,transparent)] text-[color-mix(in_oklab,var(--gradient-1)_75%,var(--foreground))]" : "bg-[var(--muted)]/60 text-[var(--muted-foreground)]"}`}>{tab.hint}</span>
            </span>
          </button>
        })}</div>
      </nav>

      <div className="min-h-[70vh]">
        {activeTab === "weight" ? <WeightGuide /> : loading ? (
          <p className="py-16 text-center text-sm text-[var(--muted-foreground)]">GD 집계 자료를 불러오는 중입니다.</p>
        ) : !volume ? (
          <SectionCard title="GD 집계 자료가 없습니다" subtitle="집계 JSON을 찾을 수 없습니다.">
            <p className="text-sm text-[var(--muted-foreground)]">자료가 생성되면 이 화면에 작지 물량 추이가 표시됩니다.</p>
          </SectionCard>
        ) : (
          <div className="space-y-6">

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4">
          <p className="font-semibold tabular-nums text-[var(--foreground)]">
            {formatCount(volume.rowCount)}건, {volume.coverage.from} ~ {volume.coverage.to}, {volume.source}
          </p>
          {collectionGap ? <p className="text-xs text-[var(--muted-foreground)]">{collectionGap.month} 수집 결손</p> : null}
        </CardContent>
      </Card>

      <SectionCard
        title="작지 물량"
        subtitle="Arrange No 발행월 기준입니다. 수집 결손 월은 선을 끊었습니다."
        actions={(
          <div className="flex gap-1.5">
            <button type="button" className={buttonClass(view === "trend")} onClick={() => setView("trend")}>추이</button>
            <button type="button" className={buttonClass(view === "yearly")} onClick={() => setView("yearly")}>연도 비교</button>
          </div>
        )}
      >
        {view === "trend" ? (
          <>
            <div className="mb-4 flex flex-wrap gap-1.5">
              {(["1y", "3y", "5y", "all"] as const).map((range) => (
                <button key={range} type="button" className={buttonClass(trendRange === range)} onClick={() => setTrendRange(range)}>
                  {{ "1y": "1년", "3y": "3년", "5y": "5년", all: "전체" }[range]}
                </button>
              ))}
            </div>
            <div className="h-[340px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ top: 12, right: 16, bottom: 4, left: 8 }}>
                  <CartesianGrid stroke={theme.border} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="month"
                    ticks={trendRange === "5y" || trendRange === "all" ? yearTicks : undefined}
                    interval={trendRange === "3y" ? 2 : 0}
                    tickFormatter={(month) => trendRange === "5y" || trendRange === "all" ? String(month).slice(0, 4) : String(month).slice(2)}
                    tick={{ fill: theme.mutedForeground, fontSize: 11 }}
                    tickLine={false}
                    axisLine={{ stroke: theme.border }}
                  />
                  <YAxis tickFormatter={formatCount} tick={{ fill: theme.mutedForeground, fontSize: 11 }} tickLine={false} axisLine={false} width={54} />
                  <Tooltip contentStyle={tooltipStyle(theme)} formatter={(value, name) => [`${formatCount(Number(value))}건`, String(name)]} />
                  <Line type="monotone" dataKey="value" name="작지" stroke={theme.chart[1]} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap gap-1.5">
              {[...volume.yearly].sort((a, b) => b.year - a.year).map((item) => (
                <button
                  key={item.year}
                  type="button"
                  className={buttonClass(selectedYears.includes(item.year))}
                  onClick={() => toggleYear(item.year)}
                  aria-pressed={selectedYears.includes(item.year)}
                  title={item.year === latestYear ? "가장 최근 연도는 기준선입니다" : undefined}
                >
                  {item.year}년
                </button>
              ))}
            </div>
            <div className="h-[340px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={yearlyComparisonData} margin={{ top: 12, right: 16, bottom: 4, left: 8 }}>
                  <CartesianGrid stroke={theme.border} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="month" interval={0} tick={{ fill: theme.mutedForeground, fontSize: 11 }} tickLine={false} axisLine={{ stroke: theme.border }} />
                  <YAxis tickFormatter={formatCount} tick={{ fill: theme.mutedForeground, fontSize: 11 }} tickLine={false} axisLine={false} width={54} />
                  <Tooltip contentStyle={tooltipStyle(theme)} formatter={(value, name) => [`${formatCount(Number(value))}건`, String(name)]} />
                  {sortedSelectedYears.map((year, index) => (
                    <Line
                      key={year}
                      type="monotone"
                      dataKey={`year${year}`}
                      name={`${year}년`}
                      stroke={theme.chart[index]}
                      strokeWidth={index === 0 ? 2.2 : 1.8}
                      strokeDasharray={volume.yearly.find((item) => item.year === year)?.partial ? "5 4" : undefined}
                      dot={{ r: index === 0 ? 2.5 : 2 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            {partialYears.length > 0 ? (
              <p className="mt-2 text-xs text-[var(--muted-foreground)]">* {partialYears.map((year) => `${year}년`).join(", ")}은 부분 자료입니다.</p>
            ) : null}
          </>
        )}
      </SectionCard>
          </div>
        )}
      </div>
    </section>
  )
}
