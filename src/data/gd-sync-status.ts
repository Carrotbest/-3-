import { doc, getDoc } from "firebase/firestore"

import { db } from "./firebase"

/**
 * GD MES 동기화 상태. `tools/gd-mes/upload.mjs`가 적재를 마칠 때마다 덮어쓴다(R487).
 *
 * **칸 이름 일곱 개를 바꾸지 말 것.** 적재 스크립트와 맺은 계약이고 양쪽을 같이 고쳐야 한다.
 */
export interface GdSyncStatus {
  collectionLatestInputDate: string
  normalizedAt: string
  uploadedAt: string
  documentCount: number
  writtenCount: number
  failedCount: number
  floorMonth: string
}

/** 상태 문서 한 건을 읽는다. 문서가 없거나 읽기에 실패하면 상태 표시만 생략한다. */
export async function readGdSyncStatus(): Promise<GdSyncStatus | null> {
  try {
    const snapshot = await getDoc(doc(db, "gdFabricMeta", "sync"))
    if (!snapshot.exists()) return null
    const data = snapshot.data()
    const numberOf = (value: unknown): number => Number.isFinite(value) ? Number(value) : 0
    return {
      collectionLatestInputDate: String(data.collectionLatestInputDate ?? ""),
      normalizedAt: String(data.normalizedAt ?? ""),
      uploadedAt: String(data.uploadedAt ?? ""),
      documentCount: numberOf(data.documentCount),
      writtenCount: numberOf(data.writtenCount),
      failedCount: numberOf(data.failedCount),
      floorMonth: String(data.floorMonth ?? ""),
    }
  } catch {
    return null
  }
}

/**
 * 마지막으로 받은 입력일에서 오늘까지 며칠인지. 형식이 아니면 `null`.
 * 오늘은 로컬 날짜의 연·월·일로 계산한다.
 */
export function gdSyncStaleDays(latestInputDate: string, today: Date): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(latestInputDate)
  if (!match) return null
  const last = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((now - last) / 86400000)
}

/** 4일부터 경고, 8일부터 빨강. GD가 주말에 Hanger Tag을 올리지 않아 3일까지는 정상이다. */
export const GD_SYNC_WARN_DAYS = 4
export const GD_SYNC_ALERT_DAYS = 8
