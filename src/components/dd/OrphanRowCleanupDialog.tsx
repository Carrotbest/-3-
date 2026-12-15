import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { OrphanRow } from "@/data/orphan-rows"

interface OrphanRowCleanupDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rows: OrphanRow[]
  onApply: (plan: Map<string, string>) => Promise<void>
}

export function OrphanRowCleanupDialog({ open, onOpenChange, rows, onApply }: OrphanRowCleanupDialogProps) {
  const [applying, setApplying] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copyList = async () => {
    const text = ["접수일\t담당", ...rows.map((row) => `${row.requestDate}\t${row.owner}`)].join("\n")
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const apply = async () => {
    if (!rows.length) return
    setApplying(true)
    try {
      await onApply(new Map(rows.map((row) => [row.key, row.owner])))
      onOpenChange(false)
    } finally {
      setApplying(false)
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="w-[94vw] max-w-3xl">
      <DialogHeader>
        <DialogTitle>내용이 없는 행 {rows.length}건</DialogTitle>
        <p className="text-sm text-[var(--muted-foreground)]">담당이 비었거나 팀원 명단 밖이고, 나머지 칸이 전부 빈 행입니다. 지우면 되돌리기로 복구할 수 있습니다.</p>
      </DialogHeader>
      <DialogBody>
        <div className="max-h-[50vh] overflow-auto rounded-md border">
          <table className="w-full table-fixed text-xs">
            <thead className="sticky top-0 bg-[var(--card)]"><tr className="border-b text-left"><th className="w-32 px-2 py-2">접수일</th><th className="px-2 py-2">담당 칸 글</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.key} className="border-b last:border-b-0"><td className="px-2 py-1.5 whitespace-nowrap">{row.requestDate}</td><td className="px-2 py-1.5"><div className="truncate" title={row.owner}>{row.owner.trim() ? row.owner : "(담당 없음)"}</div></td></tr>)}</tbody>
          </table>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button type="button" size="sm" variant="outline" className="mr-auto" disabled={applying} onClick={() => void copyList()}>{copied ? "복사함" : "목록 복사"}</Button>
        <Button type="button" size="sm" variant="outline" disabled={applying} onClick={() => onOpenChange(false)}>취소</Button>
        <Button type="button" size="sm" variant="destructive" disabled={applying || rows.length === 0} onClick={() => void apply()}>{applying ? <Loader2 className="size-4 animate-spin" /> : null}삭제</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
