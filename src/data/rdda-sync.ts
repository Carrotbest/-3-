import { setIngestState, useAppStore } from "../store/useAppStore"
import { ingestRddaMessage } from "./upload"

export const RDDA_ORIGIN = "https://rdda.hansoll.com"

let activePopup: Window | null = null

export function startRddaSync(): void {
  if (activePopup) {
    activePopup.focus()
    return
  }

  const popup = window.open(`${RDDA_ORIGIN}/`, "rdda-sync")
  if (!popup) {
    setIngestState({
      active: true,
      kind: "rdda-report",
      fileName: "RDDA 자동 수집",
      step: "error",
      message: "팝업이 차단되었습니다. 이 사이트의 팝업을 허용해 주세요.",
    })
    return
  }

  activePopup = popup
  setIngestState({
    active: true,
    kind: "rdda-report",
    fileName: "RDDA 자동 수집",
    step: "reading",
    message: "RDDA 창에서 북마크 'RDDA 수집'을 눌러 주세요.",
  })

  let finished = false
  let closeInterval: number
  let timeout: number

  const cleanup = () => {
    window.removeEventListener("message", onMessage)
    window.clearInterval(closeInterval)
    window.clearTimeout(timeout)
    activePopup = null
  }

  const onMessage = async (event: MessageEvent) => {
    if (event.origin !== RDDA_ORIGIN) return
    if (event.source !== popup) return
    if (event.data?.source !== "rdda-collector") return
    if (finished) return

    if (event.data.type === "progress") {
      setIngestState({ step: "parsing", message: String(event.data.message) })
      return
    }

    if (event.data.type === "error") {
      finished = true
      setIngestState({ step: "error", message: String(event.data.message) })
      cleanup()
      return
    }

    if (event.data.type === "report") {
      finished = true
      const ok = await ingestRddaMessage(event.data.report)
      popup.postMessage({
        source: "fabric-rnd",
        type: "ack",
        ok,
        message: ok ? "대시보드에 반영했습니다." : (useAppStore.getState().ingest.message ?? "반영에 실패했습니다."),
      }, RDDA_ORIGIN)
      if (ok) setIngestState({ message: "RDDA 집계를 반영했습니다." })
      cleanup()
    }
  }

  window.addEventListener("message", onMessage)
  closeInterval = window.setInterval(() => {
    if (!popup.closed || finished) return
    finished = true
    setIngestState({ step: "error", message: "RDDA 창이 닫혀 갱신을 취소했습니다." })
    cleanup()
  }, 1_000)
  /**
   * **45분이다. 15분으로 되돌리지 말 것.**
   * 수집기는 미팅 하나하나의 제안 원단을 따로 받아 오는데 2026-12-04 기준 6,214건이라
   * 20분을 넘는다. 15분이던 때는 대시보드가 먼저 끊겨 수신을 멈췄고, 그 뒤 수집기가
   * 보낸 결과를 아무도 안 받아 수십 분 걸린 수집이 통째로 날아갔다.
   * 수집기 v7 이 응답 없으면 파일로 내려받게 바뀌었지만 그건 마지막 그물이다.
   */
  timeout = window.setTimeout(() => {
    if (finished) return
    finished = true
    setIngestState({ step: "error", message: "RDDA 갱신 시간이 초과되었습니다." })
    cleanup()
  }, 45 * 60 * 1_000)
}
