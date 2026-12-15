/** 표 단축키를 가로채면 안 되는 자리인가. */
export function clipboardTargetBlocked(): boolean {
  const active = document.activeElement
  if (active instanceof HTMLElement
    && active.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return true
  const selection = window.getSelection()
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim())
}

export interface GridClipboardHandlers {
  onCopy?: (cut: boolean) => string | null
  onPaste?: (text: string) => boolean
}

export function attachGridClipboard(handlers: GridClipboardHandlers): () => void {
  const onCopy = (event: ClipboardEvent) => {
    if (clipboardTargetBlocked()) return
    const text = handlers.onCopy?.(event.type === "cut")
    if (text === undefined || text === null) return
    event.clipboardData?.setData("text/plain", text)
    event.preventDefault()
  }
  const onPaste = (event: ClipboardEvent) => {
    if (clipboardTargetBlocked()) return
    if (handlers.onPaste?.(event.clipboardData?.getData("text/plain") ?? "")) event.preventDefault()
  }
  document.addEventListener("copy", onCopy)
  document.addEventListener("cut", onCopy)
  document.addEventListener("paste", onPaste)
  return () => {
    document.removeEventListener("copy", onCopy)
    document.removeEventListener("cut", onCopy)
    document.removeEventListener("paste", onPaste)
  }
}
