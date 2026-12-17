import { useEffect, useState } from "react"
import { Copy, Mail } from "lucide-react"

import { MailRecipientsField } from "@/components/warehouse/MailRecipientsField"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { DISPOSAL_REASONS } from "@/data/disposal-round"
import { storageNoLabel, type FabricLedgerItem } from "@/data/fabric-ledger"
import { composeMail, copyMailTable, fileDateStamp, type MailAddress } from "@/data/mail-draft"
import { stockYds } from "@/data/outbound-request-mail"
import { DISPOSAL_REQUEST_COLUMNS, disposalRequestLines, disposalRequestRows, disposalRequestSubject, type DisposalRequestLine, type DisposalRequestMeta } from "@/data/disposal-request-mail"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: readonly FabricLedgerItem[]
  defaultRequester: string
  defaultDivision: string
}

const todayValue = (): string => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
}
const EMPTY_META: DisposalRequestMeta = { division: "", requester: "", wantedDate: "", reason: "용량 초과" }

export function DisposalRequestMailDialog({ open, onOpenChange, items, defaultRequester, defaultDivision }: Props) {
  const [meta, setMeta] = useState<DisposalRequestMeta>(EMPTY_META)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [recipients, setRecipients] = useState<MailAddress[]>([])
  const [recipientsEditing, setRecipientsEditing] = useState(false)
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null)

  useEffect(() => {
    if (!open) return
    setMeta({ ...EMPTY_META, division: defaultDivision, requester: defaultRequester, wantedDate: todayValue() })
    setNotes(Object.fromEntries(items.map((item) => [item.key, ""])))
    setNotice(null)
    // 열린 동안 선택이 바뀌어도 작성 중인 입력은 지우지 않는다.
  }, [open])

  const requestLines: DisposalRequestLine[] = items.map((item) => ({ item, note: notes[item.key] ?? "" }))
  const copyTable = async () => {
    try {
      const mode = await copyMailTable(DISPOSAL_REQUEST_COLUMNS, disposalRequestRows(requestLines))
      setNotice({ kind: "ok", text: mode === "html" ? "표를 복사했습니다. 메일 본문에 붙여넣으세요." : "표를 서식 없이 복사했습니다." })
    } catch {
      setNotice({ kind: "error", text: "복사에 실패했습니다. 브라우저의 클립보드 권한을 확인하세요." })
    }
  }
  const makeMail = async () => {
    try {
      const mode = await composeMail({
        fileName: `원단폐기요청_${fileDateStamp()}.eml`,
        subject: disposalRequestSubject(requestLines),
        to: recipients,
        lines: disposalRequestLines(meta, requestLines),
        columns: DISPOSAL_REQUEST_COLUMNS,
        rows: disposalRequestRows(requestLines),
      })
      setNotice(mode === "mailto"
        ? { kind: "ok", text: "Outlook 새 메일 창을 열었습니다. 본문 첫 줄에 Ctrl+V로 붙여넣고 보내세요. 서명은 그대로 남습니다." }
        : { kind: "ok", text: "클립보드 복사에 실패해 .eml 파일을 내려받았습니다. 파일을 열면 표까지 채워진 새 메일이 뜹니다(서명 없음)." })
    } catch {
      setNotice({ kind: "error", text: "메일을 작성하지 못했습니다. 다시 시도해 주세요." })
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="w-[94vw] max-w-4xl">
      <DialogHeader>
        <DialogTitle>폐기 요청 메일</DialogTitle>
        <DialogDescription>선택한 원단 {items.length}건의 폐기 요청 메일을 만듭니다. 받는 사람과 제목이 채워진 Outlook 새 메일 창이 뜨고, 본문은 클립보드에 담아 둡니다.</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <MailRecipientsField open={open} onRecipientsChange={setRecipients} onEditingChange={setRecipientsEditing} />
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="grid gap-1.5"><Label htmlFor="disposal-request-division">부서</Label><Input id="disposal-request-division" value={meta.division} onChange={(event) => setMeta((current) => ({ ...current, division: event.target.value }))} /></div>
          <div className="grid gap-1.5"><Label htmlFor="disposal-request-requester">요청자</Label><Input id="disposal-request-requester" value={meta.requester} onChange={(event) => setMeta((current) => ({ ...current, requester: event.target.value }))} /></div>
          <div className="grid gap-1.5"><Label htmlFor="disposal-request-date">희망 폐기일</Label><Input id="disposal-request-date" type="date" value={meta.wantedDate} onChange={(event) => setMeta((current) => ({ ...current, wantedDate: event.target.value }))} /></div>
          <div className="grid gap-1.5"><Label htmlFor="disposal-request-reason">폐기 사유</Label><select id="disposal-request-reason" className="h-9 w-full rounded-md border bg-[var(--background)] px-2 text-sm" value={meta.reason} onChange={(event) => setMeta((current) => ({ ...current, reason: event.target.value }))}>{DISPOSAL_REASONS.map((reason) => <option key={reason}>{reason}</option>)}</select></div>
        </div>
        <div className="max-h-[50vh] overflow-auto rounded-[var(--radius)] border border-[var(--border)]">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead><tr>{DISPOSAL_REQUEST_COLUMNS.map((head) => <th key={head} className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--muted)] px-2 py-1.5 text-center font-normal text-[var(--muted-foreground)]">{head}</th>)}</tr></thead>
            <tbody>{requestLines.map((line) => { const stock = stockYds(line.item); return <tr key={line.item.key}>
              <td className="border-b border-[var(--border)] px-2 py-1.5 font-mono">{storageNoLabel(line.item)}</td>
              <td className="border-b border-[var(--border)] px-2 py-1.5 font-mono">{line.item.rackNo ?? ""}</td>
              <td className="border-b border-[var(--border)] px-2 py-1.5 font-mono">{line.item.flNo}</td>
              <td className="max-w-40 truncate border-b border-[var(--border)] px-2 py-1.5" title={line.item.construction}>{line.item.construction}</td>
              <td className="border-b border-[var(--border)] px-2 py-1.5 text-right tabular-nums">{stock === null ? "" : stock.toLocaleString("ko-KR")}</td>
              <td className="w-40 border-b border-[var(--border)] px-2 py-1"><Input aria-label={`${line.item.storageNo} 비고`} value={line.note} onChange={(event) => setNotes((current) => ({ ...current, [line.item.key]: event.target.value }))} className="h-7 text-xs" /></td>
            </tr> })}</tbody>
          </table>
        </div>
        <p className="text-[11px] leading-relaxed text-[var(--muted-foreground)]">메일은 자동으로 보내지 않습니다. 창고팀이 실물 폐기를 마치고 회신하면 창고보관 탭에서 폐기 확정을 눌러 이력으로 옮깁니다.</p>
        {notice ? <p role="status" className={`text-xs leading-relaxed ${notice.kind === "error" ? "text-[var(--destructive)]" : "text-[var(--chart-2)]"}`}>{notice.text}</p> : null}
      </DialogBody>
      <DialogFooter>
        <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>닫기</Button>
        <Button type="button" size="sm" variant="outline" disabled={!items.length} onClick={() => void copyTable()}><Copy className="size-4" />표 복사</Button>
        <Button type="button" size="sm" variant="outline" disabled={!items.length || recipientsEditing} onClick={() => void makeMail()}><Mail className="size-4" />메일로 작성</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
