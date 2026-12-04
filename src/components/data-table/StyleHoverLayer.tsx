import { forwardRef, useCallback, useEffect, useImperativeHandle, useState, type RefObject } from "react"

export type StyleTone = "late" | "due" | "progress" | "done" | null

/** 띠 하나의 세로 좌표. 스크롤 컨테이너 기준이라 **스크롤해도 바뀌지 않는다.** */
export interface StyleHoverBlock { top: number; height: number }

export interface StyleHoverLayerHandle {
  show: (key: string, blocks: readonly StyleHoverBlock[], rowCount: number) => void
  hide: () => void
}

interface Props {
  containerRef: RefObject<HTMLDivElement | null>
  toneOf: (key: string) => StyleTone
}

interface LayerState {
  key: string
  blocks: StyleHoverBlock[]
  rowCount: number
  left: number
  width: number
}

export const StyleHoverLayer = forwardRef<StyleHoverLayerHandle, Props>(function StyleHoverLayer({ containerRef, toneOf }, ref) {
  const [layer, setLayer] = useState<LayerState | null>(null)

  const hide = useCallback(() => setLayer(null), [])

  /** 가로 위치만 잰다. 세로는 부모가 행 오프셋으로 계산해 넘긴다. */
  const measureFrame = useCallback(() => {
    const container = containerRef.current
    const table = container?.querySelector<HTMLTableElement>("table[data-dd-master-grid]")
    if (!container || !table) return null
    return { left: container.scrollLeft, width: Math.min(container.clientWidth, table.scrollWidth - container.scrollLeft) }
  }, [containerRef])

  /**
   * 띠의 `top`·`height` 는 부모가 `rowOffsets` 로 계산해 넘긴다.
   *
   * **DOM 을 훑어서 재지 말 것(R476).** 가상 스크롤이 창 밖 행을 안 그리기 때문에,
   * `tbody > tr` 을 훑으면 띠가 화면 경계에서 잘리고 한 덩어리가 두 곳으로 읽힌다.
   * 「N행」과 「N곳」 숫자도 보이는 행만 세게 된다.
   */
  const show = useCallback((key: string, blocks: readonly StyleHoverBlock[], rowCount: number) => {
    const frame = measureFrame()
    if (!key || !blocks.length || !frame) {
      hide()
      return
    }
    setLayer({ key, blocks: [...blocks], rowCount, left: frame.left, width: frame.width })
  }, [hide, measureFrame])

  useImperativeHandle(ref, () => ({ show, hide }), [hide, show])

  // 스크롤·리사이즈로 바뀌는 것은 가로뿐이다. 같은 값으로 setState 하면 스크롤 프레임마다
  // 다시 그리므로 달라졌을 때만 바꾼다.
  const visible = layer !== null
  useEffect(() => {
    if (!visible) return
    const container = containerRef.current
    if (!container) return
    let frame: number | null = null
    const schedule = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(() => {
        frame = null
        const next = measureFrame()
        if (!next) return
        setLayer((current) => !current || (Math.abs(current.left - next.left) < 0.5 && Math.abs(current.width - next.width) < 0.5)
          ? current
          : { ...current, ...next })
      })
    }
    container.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)
    return () => {
      container.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [containerRef, measureFrame, visible])

  if (!layer) return null

  const tone = toneOf(layer.key)
  const color = tone === "late"
    ? "var(--destructive)"
    : tone === "due"
      ? "var(--warning)"
      : tone === "done"
        ? "var(--chart-2)"
        : tone === "progress"
          ? "var(--chart-1)"
          : "var(--grid-selection)"

  return <>
    <style>{`@keyframes style-hover-lift { from { opacity: 0; transform: translateY(3px) scale(.997); } to { opacity: 1; transform: translateY(-1px) scale(1); } } @media (prefers-reduced-motion: reduce) { .dd-style-hover { animation: none !important; transform: none !important; } }`}</style>
    {layer.blocks.map((block, index) => <div
      key={`${layer.key}-${index}`}
      className="dd-style-hover pointer-events-none absolute left-0 top-0 z-[25]"
      style={{
        top: block.top,
        height: block.height,
        left: layer.left,
        width: layer.width,
        border: `2px solid ${color}`,
        borderRadius: 5,
        background: `color-mix(in oklab, ${color} 9%, transparent)`,
        boxShadow: `inset 0 1px 0 rgba(255,255,255,.55), 0 10px 24px -10px color-mix(in oklab, ${color} 55%, transparent), 0 3px 8px rgba(0,0,0,.14)`,
        animation: "style-hover-lift 180ms cubic-bezier(.2,.8,.2,1) both",
      }}
    >
      <span className="absolute -top-5 left-2 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm" style={{ backgroundColor: color }}>
        {index === 0
          ? `${layer.key} · ${layer.rowCount}행${layer.blocks.length >= 2 ? ` · ${layer.blocks.length}곳` : ""}`
          : layer.key}
      </span>
    </div>)}
  </>
})
