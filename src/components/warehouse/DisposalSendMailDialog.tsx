import { useEffect, useState } from "react"
import { Copy, Mail } from "lucide-react"

import { MailRecipientsField } from "@/components/warehouse/MailRecipientsField"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { composeMail, copyMailTable, fileDateStamp, type MailAddress } from "@/data/mail-draft"
import { DISPOSAL_SEND_COLUMNS, disposalSendLines, disposalSendRows, disposalSendSubject, type DisposalSendMeta } from "@/data/disposal-send-mail"
import type { DisposalRound } from "@/data/schema"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  round: DisposalRound | null
  defaultRequester: string
  onSent: () => void
}

const todayValue = (): string => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
}

export function DisposalSendMailDialog({ open, onOpenChange, round, defaultRequester, onSent }: Props) {
  const [meta, setMeta] = useState<DisposalSendMeta>({ requester: "", wantedDate: "" })
  const [recipients, setRecipients] = useState<MailAddress[]>([])
  const [recipientsEditing, setRecipientsEditing] = useState(false)
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null)

  useEffect(() => {
    if (!open) return
    setMeta({ requester: defaultRequester, wantedDate: todayValue() })
    setNotice(null)
  }, [open])

  const rows = round ? disposalSendRows(round) : []
  const copyTable = async () => {
    if (!round) return
    try {
      const mode = await copyMailTable(DISPOSAL_SEND_COLUMNS, rows)
      setNotice({ kind: "ok", text: mode === "html" ? "표를 복사했습니다. 메일 본문에 붙여넣으세요." : "표를 서식 없이 복사했습니다." })
    } catch {
      setNotice({ kind: "error", text: "복사에 실패했습니다. 브라우저의 클립보드 권한을 확인하세요." })
    }
  }
  const makeMail = async () => {
    if (!round) return
    try {
      const mode = await composeMail({
        fileName: `원단폐기리스트_${fileDateStamp()}.eml`,
        subject: disposalSendSubject(round),
        to: recipients,
        lines: disposalSendLines(meta, round),
        columns: DISPOSAL_SEND_COLUMNS,
        rows,
      })
      onSent()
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
        <DialogTitle>창고 전달 메일</DialogTitle>
        <DialogDescription>폐기 라운드 「{round?.title}」의 최종 리스트를 메일로 작성합니다. 받는 사람과 제목이 채워진 새 메일 창이 뜨고, 본문은 클립보드에 담아 둡니다.</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <MailRecipientsField open={open} onRecipientsChange={setRecipients} onEditingChange={setRecipientsEditing} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="disposal-send-requester">요청자</Label><Input id="disposal-send-requester" value={meta.requester} onChange={(event) => setMeta((current) => ({ ...current, requester: event.target.value }))} /></div>
          <div className="grid gap-1.5"><Label htmlFor="disposal-send-date">희망 폐기일</Label><Input id="disposal-send-date" type="date" value={meta.wantedDate} onChange={(event) => setMeta((current) => ({ ...current, wantedDate: event.target.value }))} /></div>
        </div>
        <div className="max-h-[50vh] overflow-auto rounded-[var(--radius)] border border-[var(--border)]">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead><tr>{DISPOSAL_SEND_COLUMNS.map((head) => <th key={head} className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--muted)] px-2 py-1.5 text-center font-normal text-[var(--muted-foreground)]">{head}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={round?.items.filter((item) => !item.excluded || item.included === true)[index]?.fabricKey ?? index}>{row.map((cell, column) => <td key={column} className="border-b border-[var(--border)] px-2 py-1.5">{cell}</td>)}</tr>)}</tbody>
          </table>
        </div>
        {notice ? <p role="status" className={`text-xs leading-relaxed ${notice.kind === "error" ? "text-[var(--destructive)]" : "text-[var(--chart-2)]"}`}>{notice.text}</p> : null}
      </DialogBody>
      <DialogFooter>
        <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>닫기</Button>
        <Button type="button" size="sm" variant="outline" disabled={!rows.length} onClick={() => void copyTable()}><Copy className="size-4" />표 복사</Button>
        <Button type="button" size="sm" variant="outline" disabled={!rows.length || recipientsEditing} onClick={() => void makeMail()}><Mail className="size-4" />메일로 작성</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
