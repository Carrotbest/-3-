import * as XLSX from "xlsx"

import { downloadBlob } from "./dd-export"
import type { LedgerArchiveEnvelope } from "./ledger-archive"
import { parseSamples } from "./xlsx-parsers"

const CUTOVER_DATE = "2026-09-02"

/** 앱의 실전 파서로 대장 엑셀을 읽어 저장소용 아카이브 JSON을 내려받는다. */
export async function downloadLedgerArchive(file: File): Promise<number> {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true })
  const samples = parseSamples(workbook)
  const archive: LedgerArchiveEnvelope = {
    generatedAt: new Date().toISOString(),
    sourceFile: file.name,
    cutoverDate: CUTOVER_DATE,
    count: samples.length,
    samples,
  }
  downloadBlob(new Blob([JSON.stringify(archive)], { type: "application/json;charset=utf-8" }), "archive.json")
  return samples.length
}
