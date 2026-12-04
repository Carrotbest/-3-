import { useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { RddaActualFillCounts } from "@/data/rdda-actual-fill"

export interface RddaFileSummary {
  counts: RddaActualFillCounts
  /** 파일에서 읽은 FL 건수. */
  flRows: number
}

interface RddaActualFillDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 파일 글자를 넘기면 읽어서 요약을 돌려준다. 읽지 못하면 던진다. */
  onFile: (text: string) => RddaFileSummary
  onApply: () => Promise<void>
}

export function RddaActualFillDialog({ open, onOpenChange, onFile, onApply }: RddaActualFillDialogProps) {
  const [summary, setSummary] = useState<RddaFileSummary | null>(null)
  const [error, setError] = useState("")
  const [applying, setApplying] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const reset = (next: boolean) => {
    if (!next) { setSummary(null); setError("") }
    onOpenChange(next)
  }

  const pick = async (file: File | undefined) => {
    if (!file) return
    setError("")
    try {
      setSummary(onFile(await file.text()))
    } catch (err) {
      setSummary(null)
      setError(err instanceof Error ? err.message : "파일을 읽지 못했습니다.")
    }
  }

  const apply = async () => {
    setApplying(true)
    try {
      await onApply()
      reset(false)
    } finally {
      setApplying(false)
    }
  }

  const ko = (value: number) => value.toLocaleString("ko-KR")
  const counts = summary?.counts

  return <Dialog open={open} onOpenChange={reset}>
    <DialogContent className="w-[94vw] max-w-md">
      <DialogHeader>
        <DialogTitle>RDDA 실측 채우기</DialogTitle>
        <p className="text-sm text-[var(--muted-foreground)]">RDDA에서 뽑은 폭·중량을 실측 칸의 빈 자리에 넣습니다. 한 번 쓰고 마는 작업입니다.</p>
      </DialogHeader>
      <DialogBody className="space-y-4 text-sm">
        <div className="space-y-2">
          <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}>RDDA 폭·중량 파일 고르기</Button>
          <input ref={fileRef} className="hidden" type="file" accept=".csv,text/csv" onChange={(event) => { void pick(event.target.files?.[0]); event.target.value = "" }} />
          <p className="text-[var(--muted-foreground)]">RDDA에 로그인한 탭에서 <code>RDDA_수집_폭중량.js</code>를 콘솔에 붙여넣으면 받는 <code>rdda-width-weight.csv</code>입니다.</p>
        </div>

        {error ? <p className="text-[var(--destructive)]">{error}</p> : null}

        {counts && summary ? <>
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 rounded-md border p-3 tabular-nums">
            <dt>파일에서 읽은 FL</dt><dd>{ko(summary.flRows)}건</dd>
            <dt>실측 폭</dt><dd>{ko(counts.width)}칸</dd>
            <dt>실측 중량</dt><dd>{ko(counts.weight)}칸</dd>
            <dt className="border-t pt-1.5 font-medium">채울 행</dt><dd className="border-t pt-1.5 font-medium">{ko(counts.rows)}행</dd>
          </dl>

          {counts.hasWidthSource ? null : <p className="text-[var(--destructive)]">이 파일에는 폭이 없습니다. 중량만 채웁니다.</p>}

          <p>빈 칸만 채웁니다. 사람이 적어 둔 값은 덮지 않습니다. RDDA 쪽 값이 0인 칸은 미등록으로 보고 건너뜁니다.</p>
          <p>중량이 들어가면 Balance는 저장할 때 다시 계산됩니다.</p>

          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 tabular-nums text-[var(--muted-foreground)]">
            <dt>FL#이 없어 대상이 아닌 행</dt><dd>{ko(counts.noFl)}행</dd>
            <dt>파일에서 못 찾은 행</dt><dd>{ko(counts.noSource)}행</dd>
          </dl>

          <p className="text-[var(--muted-foreground)]">이 작업은 작업 이력에 한 걸음으로 남아 관리자가 되돌릴 수 있습니다.</p>
        </> : null}
      </DialogBody>
      <DialogFooter>
        <Button type="button" size="sm" variant="outline" disabled={applying} onClick={() => reset(false)}>취소</Button>
        <Button type="button" size="sm" disabled={applying || !counts || counts.rows === 0} onClick={() => void apply()}>{applying ? "채우는 중" : "확인"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
