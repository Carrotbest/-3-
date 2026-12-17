import { isActiveItem, isCut, isKept, disposalSummary } from "@/data/disposal-round"
import { mailBodyHtml, mailTableHtml, shortDate } from "@/data/mail-draft"
import type { DisposalRound } from "@/data/schema"

export const DISPOSAL_SEND_COLUMNS = ["R&D No.", "Rack No.", "FL#", "원단", "처리"] as const
export interface DisposalSendMeta { requester: string; wantedDate: string }

export function disposalSendRows(round: DisposalRound): string[][] {
  return round.items.filter(isActiveItem).map((item) => [
    item.storageNo.trim().match(/^\d{1,4}(?!\d)/)?.[0] ?? "",
    item.rackNo ?? "",
    item.flNo,
    item.construction ?? "",
    isKept(item) ? "보관" : isCut(item) ? "1yd 컷팅 후 폐기" : "폐기",
  ])
}

export function disposalSendSubject(round: DisposalRound, today = new Date()): string {
  return `[원단 폐기 리스트 전달] ${round.title} (${today.getMonth() + 1}/${today.getDate()})`
}

export function disposalSendLines(meta: DisposalSendMeta, round: DisposalRound): string[] {
  const summary = disposalSummary(round)
  const body = [
    "정산관리팀 담당자님,", "", "안녕하세요.",
    `폐기 라운드 「${round.title}」 최종 리스트 전달 드립니다.`,
    `폐기 ${summary.dispose}건, 컷팅 후 폐기 ${summary.cut}건, 보관 ${summary.keeping}건입니다.`,
    "", "{table}", "",
  ]
  if (meta.requester.trim()) body.push(`요청자: ${meta.requester.trim()}`)
  if (meta.wantedDate) body.push(`희망 폐기일: ${shortDate(meta.wantedDate)}`)
  body.push("", "보관으로 적힌 건은 그대로 두시고, 폐기와 컷팅 건만 처리 부탁드립니다.", "처리 완료되면 회신 부탁드립니다.", "", "감사합니다.")
  return body
}

export function disposalSendHtml(meta: DisposalSendMeta, round: DisposalRound): string {
  return mailBodyHtml(disposalSendLines(meta, round), mailTableHtml(DISPOSAL_SEND_COLUMNS, disposalSendRows(round)))
}
