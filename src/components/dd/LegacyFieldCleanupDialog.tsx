import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { ActualMoveCounts, LegacyFieldCounts } from "@/data/dd-legacy-cleanup"

interface LegacyFieldCleanupDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  counts: LegacyFieldCounts
  moves: ActualMoveCounts
  onApply: () => Promise<void>
}

export function LegacyFieldCleanupDialog({ open, onOpenChange, counts, moves, onApply }: LegacyFieldCleanupDialogProps) {
  const [applying, setApplying] = useState(false)

  const apply = async () => {
    setApplying(true)
    try {
      await onApply()
      onOpenChange(false)
    } finally {
      setApplying(false)
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="w-[94vw] max-w-md">
      <DialogHeader>
        <DialogTitle>DATA 열 정리</DialogTitle>
        <p className="text-sm text-[var(--muted-foreground)]">한 번에 두 가지를 합니다. 되돌리기도 한 걸음입니다.</p>
      </DialogHeader>
      <DialogBody className="space-y-4 text-sm">
        <div className="font-medium">폐기된 열의 저장값 지우기</div>
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 rounded-md border p-3 tabular-nums">
          <dt>Wash 폭</dt><dd>{counts.washWidth.toLocaleString("ko-KR")}칸</dd>
          <dt>Wash 중량</dt><dd>{counts.washWeight.toLocaleString("ko-KR")}칸</dd>
          <dt>Brush</dt><dd>{counts.finishBrush.toLocaleString("ko-KR")}칸</dd>
          <dt>Chemical</dt><dd>{counts.finishChemical.toLocaleString("ko-KR")}칸</dd>
          <dt className="border-t pt-1.5 font-medium">걸린 행</dt><dd className="border-t pt-1.5 font-medium">{counts.rows.toLocaleString("ko-KR")}행</dd>
        </dl>
        <p>지워지는 값은 사람이 적어 넣은 실제 공정 기록이며 약품명과 실측치가 포함됩니다.</p>

        <div className="font-medium">실측 폭·중량을 Finish로 옮기기</div>
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 rounded-md border p-3 tabular-nums">
          <dt>실측 폭 → Finish 폭</dt><dd>{moves.width.toLocaleString("ko-KR")}칸</dd>
          <dt>실측 중량 → Finish 중량</dt><dd>{moves.weight.toLocaleString("ko-KR")}칸</dd>
          <dt className="border-t pt-1.5 font-medium">걸린 행</dt><dd className="border-t pt-1.5 font-medium">{moves.rows.toLocaleString("ko-KR")}행</dd>
        </dl>
        <p>옮기고 나면 실측 폭·중량은 비고 Balance도 함께 비워집니다. 본사에서 직접 확인한 값을 적는 칸입니다.</p>
        {moves.conflicts > 0
          ? <p className="text-[var(--destructive)]">Finish에 이미 값이 있는 {moves.conflicts.toLocaleString("ko-KR")}칸은 옮기지 않고 그대로 둡니다. 두 값이 다를 수 있어 덮지 않습니다.</p>
          : null}

        <p className="text-[var(--muted-foreground)]">이 작업은 작업 이력에 한 걸음으로 남아 관리자가 되돌릴 수 있습니다.</p>
      </DialogBody>
      <DialogFooter>
        <Button type="button" size="sm" variant="outline" disabled={applying} onClick={() => onOpenChange(false)}>취소</Button>
        <Button type="button" size="sm" disabled={applying} onClick={() => void apply()}>{applying ? "정리 중" : "확인"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
