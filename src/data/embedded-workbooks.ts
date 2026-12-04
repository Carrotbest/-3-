import type { AppState } from "@/store/useAppStore"

export const ELEMENT_ID = "fabric-rnd-embedded-workbooks"
export const SIGNATURE_KEY = "fabric-rnd-embedded-signature"

export interface EmbeddedFile {
  name: string
  base64: string
}

export interface EmbeddedWorkbookManifest {
  signature: string
  generatedAt: string
  development: EmbeddedFile
  samples: EmbeddedFile
}

export interface EmbeddedAppData {
  signature: string
  patch: Pick<AppState, "records" | "completed" | "meta">
}

export function hasEmbeddedManifest(): boolean {
  return Boolean(document.getElementById(ELEMENT_ID)?.textContent)
}

export function markEmbeddedAppDataApplied(signature: string): void {
  try {
    window.localStorage.setItem(SIGNATURE_KEY, signature)
  } catch {
    // 파일 URL에서 저장소가 제한되어도 현재 세션의 내장 데이터는 계속 사용한다.
  }
}
