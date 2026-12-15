# R502 — 표 세 화면의 복사·붙여넣기를 네이티브 클립보드 이벤트로 옮긴다

상태: 미착수. R500·R501(커밋 `eabcd17`) 다음이다.

## 1. 왜 바꾸나

2026-12-14 사고(R500)의 바로 앞 단계가 여기다.
"Ctrl+C 가 안 먹은 것 같다" 는 2026-12-15 박향근 제보가 코드와 맞아떨어졌다.

지금 세 화면이 전부 **비동기 Clipboard API** 만 쓰고 네이티브 클립보드 이벤트가 없다.

```
DevelopmentMasterSheet.tsx 3618  if (mod && key === "c") { event.preventDefault(); void copyRange(); return }
DevelopmentMasterSheet.tsx 3397  try { await navigator.clipboard.writeText(text) } catch { /* 무시 */ }
DevelopmentMasterSheet.tsx 3399  setCopyMark({ ...rect })      ← 실패해도 점선을 그린다
DevelopmentMasterSheet.tsx 3401  notify(`${count}개 셀 복사`)   ← 실패해도 복사했다고 말한다
```

**틀어지는 길이 둘이다.**

1. **Ctrl+C 가 표에 닿지도 않는 경우.** `onKey` 앞머리가 `input, textarea, select,
   [contenteditable]` 안이면 돌아간다. 검색칸을 눌렀거나 셀 편집을 막 닫은 직후가 그렇다.
   점선도 안 생기고 OS 클립보드는 그 전 것을 그대로 들고 있다.
2. **표에 닿아도 `writeText` 가 조용히 실패하는 경우.** 크롬은 문서에 포커스가 없으면
   `NotAllowedError: Document is not focused` 로 거부한다. 그 오류를 `catch {}` 가 삼킨다.
   점선과 토스트는 그대로 뜬다.

둘 다 끝이 같다. OS 클립보드에 옛것이 남고, 다음 붙여넣기와 「복사한 행 삽입」이 그걸 쓴다.
붙여넣기 쪽이 **OS 클립보드를 앱 내부 버퍼보다 우선**하기 때문이다
(`if (!text) text = clipRef.current?.text ?? ""` — OS 읽기가 *빈* 경우에만 내부 버퍼를 쓴다).

덤으로 파이어폭스는 `navigator.clipboard.readText()` 를 웹페이지에 주지 않는다.
지금 구조면 파이어폭스에서 **엑셀에서 복사해 온 값을 표에 붙여넣는 것이 원래부터 안 된다.**

## 2. 무엇으로 바꾸나

네이티브 `copy` / `cut` / `paste` 이벤트다. 웹에서 표를 만드는 쪽이 쓰는 표준 방식이다.

- `event.clipboardData.setData("text/plain", text)` 는 **동기이고 권한이 필요 없고
  포커스 조건이 없다.** 실패할 여지가 구조적으로 없다.
- `event.clipboardData.getData("text/plain")` 은 권한 창도 안 뜨고 늘 진짜 클립보드다.
  파이어폭스에서도 된다.

저장소 안에 이미 쓰는 곳이 있다. `Fabric1IntakeDialog.tsx` 420행의 `onPaste` 다.

## 3. 절대 건드리지 말 것 (2026-12-15 박향근 지시)

**기존 데이터를 건드리지 마라.** 이 작업은 **클립보드 글자를 어디서 얻느냐만** 바꾼다.

- 어떤 값이 어느 칸에 들어가는지, 어떻게 검증하는지, 어떻게 저장하는지는 **한 줄도 바꾸지 않는다.**
  `updateRecordCell`, `isAcceptableCellValue`, `isBulkAcceptableCellValue`, `parseTsvGrid`,
  `rangeToTsv`, `combineRangeTsv`, `commitRecords`, `writeDevelopmentRecords`,
  `saveMutation`, `saveRequests`, `saveFabricRackNos` 를 손대지 마라.
- 데이터 이관이나 일괄 수정 스크립트를 만들지 마라. 마이그레이션 코드를 넣지 마라.
- `ReadOnlyGuard.tsx` 를 손대지 마라. 거기 capture 단계 `paste`·`cut` 리스너가 읽기 권한자를
  막는다. 새 리스너는 그것보다 뒤(버블 단계)에서 받으므로 그대로 두면 된다.
- R501 이 넣은 확인 창과 담당 가드를 지우지 마라.
- `insertCopiedRows` 를 **복사 표식(`copyMark`)이 있을 때만 켜지게 만들지 마라.**
  엑셀에서 복사해 와 새 작지를 넣는 것이 그 메뉴의 주 용도다(R384). 표식으로 막으면
  그 길이 통째로 끊긴다. 잘못 넣는 것은 R501 의 확인 창과 미리보기가 막는다.

## 4. 공통 모듈 — `src/lib/grid-clipboard.ts` (신규)

세 화면이 같은 가드를 쓴다. **화면마다 복사하지 마라.**

```ts
/**
 * 표 단축키를 가로채면 안 되는 자리인가.
 * 각 화면 `onKey` 앞머리 가드와 같은 판정에 `[role=dialog]` 를 더했다.
 * 팝업 안에서 누른 Ctrl+C 가 뒤에 깔린 표를 복사하면 안 된다.
 */
export function clipboardTargetBlocked(): boolean {
  const active = document.activeElement
  return active instanceof HTMLElement
    && Boolean(active.closest("input, textarea, select, [contenteditable=true], [role=dialog]"))
}

export interface GridClipboardHandlers {
  /** 복사할 글. 이 화면이 처리할 것이 없으면 `null` 을 준다(그러면 preventDefault 하지 않는다). */
  onCopy?: (cut: boolean) => string | null
  /** 붙여넣기. 처리했으면 true. */
  onPaste?: (text: string) => boolean
}

/** document 에 copy/cut/paste 를 걸고 떼는 함수를 돌려준다. */
export function attachGridClipboard(handlers: GridClipboardHandlers): () => void
```

`attachGridClipboard` 안에서:

- 세 이벤트 모두 **맨 먼저 `clipboardTargetBlocked()` 를 보고 참이면 그냥 돌아간다.**
- `copy`·`cut`: `onCopy` 가 문자열을 주면 `event.clipboardData?.setData("text/plain", text)`
  와 `event.preventDefault()`. `null` 이면 아무것도 하지 않는다.
- `paste`: `event.clipboardData?.getData("text/plain") ?? ""` 를 `onPaste` 에 넘기고,
  `true` 를 받으면 `event.preventDefault()`.
- 리스너는 **버블 단계**에 단다(`capture` 를 주지 마라). `ReadOnlyGuard` 가 capture 에서 먼저 막는다.

## 5. 네이티브 이벤트가 안 올 때를 위한 안전망

**이것을 빼지 마라.** 이 변경의 유일한 회귀 위험이 "Ctrl+C 를 눌렀는데 `copy` 이벤트가
안 와서 복사가 통째로 안 되는" 것이다. 포커스가 어디 있느냐에 따라 생길 수 있다.

각 화면 `onKey` 의 `c`·`x`·`v` 세 줄을 이렇게 바꾼다.

- **`event.preventDefault()` 를 지운다.** 남겨 두면 `copy`·`paste` 이벤트가 아예 안 온다.
  **이 한 줄이 이 작업에서 가장 틀리기 쉬운 자리다.**
- 그 자리에서 `copyRange()`·`pasteRange()` 를 직접 부르지 않는다.
- 대신 `nativeClipPendingRef.current = "copy" | "cut" | "paste"` 를 세우고 `setTimeout(…, 0)`
  을 건다. 타임아웃이 돌 때까지 ref 가 그대로면 네이티브 이벤트가 안 온 것이므로
  **예전 비동기 경로**(`copyRange()` / `pasteRange()`)를 그때 부른다.
- `copy`·`cut`·`paste` 핸들러는 맨 앞에서 `nativeClipPendingRef.current = null` 로 지운다.

`copy` 는 keydown 기본 동작이라 같은 작업(task) 안에서 동기로 날아오고 `setTimeout(0)` 은
그다음 작업이다. 순서가 어긋나지 않는다.

## 6. 화면별 조치

### 6.1 DD MASTER (`src/routes/DevelopmentMasterSheet.tsx`)

| 자리 | 조치 |
|---|---|
| 3384 `copyRange` | 글 만드는 부분(`rangeToTsv`·`combineRangeTsv`)을 `buildCopyText(cut): string \| null` 로 떼어 낸다. 네이티브 핸들러와 예전 경로가 **같은 함수**를 쓴다 |
| 3397 `writeText` 의 `catch {}` | **삼키지 마라.** 실패하면 `notify("브라우저 클립보드에 넣지 못했습니다. 이 화면 안에서는 붙여넣을 수 있습니다.")` 를 띄우고 `clipRef.current.inOs = false` 로 적는다. 성공하면 `true` |
| 1737 `clipRef` | 타입에 `inOs: boolean` 을 더한다. 네이티브 `copy` 로 넣었으면 늘 `true` |
| 3423 `pasteRange` | 인자 `text?: string` 을 받는다. 주어지면 클립보드를 읽지 않고 그 값을 쓴다. 안 주어지면 아래 `clipboardText()` 를 쓴다. **그 아래 로직은 한 줄도 바꾸지 마라** |
| 3166 `insertCopiedRows` | 클립보드 읽는 앞머리 세 줄을 `clipboardText()` 호출로 바꾼다. 나머지는 그대로 |
| 3618~3620 | 5장대로 바꾼다 |
| `useEffect` | `attachGridClipboard` 를 건다. `onCopy` 는 `buildCopyText`, `onPaste` 는 `pasteRange(text)` |

새 헬퍼:

```ts
/**
 * 붙여넣을 글을 어디서 가져올까.
 *
 * **이 화면이 복사한 것이 OS 클립보드에 못 들어갔으면 내부 버퍼가 진실이다.**
 * 예전에는 OS 읽기가 빈 경우에만 내부 버퍼를 썼는데, `writeText` 가 조용히 실패하면
 * OS 에는 **남의 옛 내용**이 그대로 남아 있고 그것이 이겼다. 2026-12-14 에 메일 본문이
 * 그렇게 DD 행으로 들어갔다(R500).
 */
const clipboardText = async (): Promise<string> => {
  const mine = clipRef.current
  if (mine && !mine.inOs) return mine.text
  try { const os = await navigator.clipboard.readText(); if (os) return os } catch { /* 권한 없음 */ }
  return mine?.text ?? ""
}
```

### 6.2 DEVELOPMENT REQUEST (`src/routes/FabricRequest.tsx`)

같은 모양이다. 1985 `copyRange`, 1998 `writeText` 의 `catch`, 2000 `pasteRange`,
2002~2003 읽는 자리, 2055~2057 단축키. `clipRef`(1000행)에 `inOs` 를 더한다.
**`rect` 를 들고 있는 것(잘라내기 원본)은 그대로 둔다.**

### 6.3 WAREHOUSE (`src/routes/Warehouse.tsx`)

**복사만 있고 붙여넣기가 없다.** `onPaste` 를 새로 만들지 마라.

1812 `copyRange` 의 글 만드는 부분을 떼어 `onCopy` 에 쓰고, 1817 `writeText` 의
`catch {}` 가 삼키던 것을 `setSelectionNotice(…)` 로 알린다.
1750 부근 keydown 의 `c` 분기에서 `event.preventDefault()` 를 지우고 5장 안전망을 건다.
Rack No. 지우기(Delete) 등 다른 분기는 건드리지 마라.

## 7. 검증

- `npm run build` 통과.
- `git status --short` 에 `src/lib/grid-clipboard.ts` 와 화면 세 파일만 뜬다.
- 화면 확인은 사람이 한다. 개발 서버를 띄우지 마라.
