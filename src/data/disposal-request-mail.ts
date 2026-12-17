import { storageNoLabel, type FabricLedgerItem } from "@/data/fabric-ledger"
import { mailBodyHtml, mailTableHtml, shortDate, storageNoSummary } from "@/data/mail-draft"
import { stockYds } from "@/data/outbound-request-mail"

export interface DisposalRequestLine { item: FabricLedgerItem; note: string }
export interface DisposalRequestMeta {
  division: string
  requester: string
  /** yyyy-mm-dd. 창을 열 때 오늘 날짜가 채워진다 */
  wantedDate: string
  /** DISPOSAL_REASONS 중 하나 */
  reason: string
}

export const DISPOSAL_REQUEST_COLUMNS = ["R&D No.", "Rack No.", "FL#", "원단", "재고(yds)", "비고"] as const

export function disposalRequestRows(lines: readonly DisposalRequestLine[]): string[][] {
  return lines.map(({ item, note }) => {
    const stock = stockYds(item)
    return [storageNoLabel(item), item.rackNo ?? "", item.flNo, item.construction, stock === null ? "" : String(stock), note.trim()]
  })
}

export function disposalRequestSubject(lines: readonly DisposalRequestLine[], today = new Date()): string {
  return `[원단 폐기 요청] R&D No. ${storageNoSummary(lines.map((line) => line.item.storageNo))} (${today.getMonth() + 1}/${today.getDate()})`
}

export function disposalRequestLines(meta: DisposalRequestMeta, lines: readonly DisposalRequestLine[]): string[] {
  const body = ["정산관리팀 담당자님,", "", "안녕하세요.", `아래 원단 ${lines.length}건 폐기 요청 드립니다.`, "", "{table}", ""]
  if (meta.division.trim()) body.push(`부서: ${meta.division.trim()}`)
  if (meta.requester.trim()) body.push(`요청자: ${meta.requester.trim()}`)
  if (meta.wantedDate) body.push(`희망 폐기일: ${shortDate(meta.wantedDate)}`)
  if (meta.reason.trim()) body.push(`폐기 사유: ${meta.reason.trim()}`)
  body.push("", "폐기 완료되면 회신 부탁드립니다. 회신 확인 후 대시보드에서 폐기 확정으로 이력에 남기겠습니다.", "", "감사합니다.")
  return body
}

export function disposalRequestHtml(meta: DisposalRequestMeta, lines: readonly DisposalRequestLine[]): string {
  return mailBodyHtml(disposalRequestLines(meta, lines), mailTableHtml(DISPOSAL_REQUEST_COLUMNS, disposalRequestRows(lines)))
}
