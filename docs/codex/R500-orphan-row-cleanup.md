# R500 — DD MASTER 담당 칸만 찬 유령 행 정리

상태: 미착수.

## 1. 무슨 일이 있었나

2026-12-14 오전 이후 DD MASTER 에 **담당 칸에만 글이 든 행 약 360건**이 한꺼번에 들어왔다.
담당 칸에는 사람 이름이 아니라 개발 진행 메모 글이 한 줄씩 들어 있고, Style No. 를 비롯한
나머지 칸은 전부 비어 있다. Status 는 진행중이고 Request Date 는 들어온 날짜다.

주간 백업 대조(`records` 기준):

| 시점 | 전체 행 | 진행중 | 담당 칸만 찬 행 |
|---|---|---|---|
| 12/07 08:30 | 358 | 154 | 0 |
| 12/10 14:23 | 371 | 147 | 0 |
| 12/14 08:30 | 371 | 145 | 0 |
| 지금 | — | 504 | 약 360 |

12/14 오전까지 그런 행은 **한 건도 없었다.** 504 − 145 = 359 다.
HOME 「신규 접수」가 376 으로 뛴 것도 같은 행이다. 12/14 백업에서 Request Date 가
12.07~12.15 인 행은 13 건이었다. 376 − 13 = 363 이다.

집계는 정상이다. 고칠 것은 데이터다.

## 2. 들어온 경로 (확인 완료, 추정 아님)

우클릭 「복사한 행 삽입」 = `insertCopiedRows`(`DevelopmentMasterSheet.tsx` 3141행) 하나다.
클립보드를 줄 단위로 쪼개 **줄마다 행을 하나씩** 만들고, 각 줄의 첫 칸을 지금 커서가 있는
열에 넣는다. 커서가 담당 칸(고정 첫 열)이었다. 확인 창도 건수 상한도 없어서 한 번 눌러
360행이 들어갔다.

이 함수만 `createBlankDevRecord` 를 쓴다. 그 함수가 `devStatus: "진행중"` 과
`requestDate: 오늘` 을 찍으므로 HOME 두 카드가 같이 뛴다.

나머지 행 생성 경로는 전부 아니다. 재확인하지 마라.

- `insertBlankRows`(3297행)는 `createEmptyGridRecord` 라 Status 와 Request Date 가 빈다
- `duplicateSelectedRows`(3243행 부근)는 `createBlankDevRecord(row.owner)` 라 담당이 실명이다
- `pasteRange`(3386행)는 `if (!record) break` 라 행을 안 늘린다
- `saveIntake` 는 `INTAKE_REQUIRED_IDS` 검사로 막힌다
- `requestToIntakeRecords`, `zajiToRecord` 는 옵션 수만큼이고 담당이 실명이다

## 3. 하지 말 것

- **작업 이력 되돌리기로 풀려 하지 마라.** `planRevert`(`audit.ts` 263행)는 칸 값만 되돌린다.
  행 추가는 `{ c: "*", a: "(추가)" }` 로 기록되는데 `readCell(key, "*")` 가 늘 빈 값을 주므로
  `row.ok` 가 영영 거짓이고 전부 충돌로 빠진다. 행이 안 지워진다.
- **`insertCopiedRows` 가 `createBlankDevRecord` 를 쓰는 것을 고치지 마라.**
  신규 작지를 복붙으로 넣는 정식 경로라 Status 와 접수일이 들어가는 것이 맞다(R384).
  `createEmptyGridRecord` 로 바꾸면 그 경로가 깨진다.
- **백업으로 통째 복원하지 마라.** 12/14 이후 하루 반의 정상 작업이 날아간다.
- **`isLockedCell` 이나 기존 삭제 경로를 손대지 마라.** 새 경로를 따로 만든다.
- 사람 이름이나 실데이터를 코드와 주석에 적지 마라. 공개 저장소다.

## 4. 판정 조건 (이 조건 그대로 쓴다)

행 하나가 **유령 행**이려면 셋 다 참이어야 한다.

1. `owner` 가 공백이 아니다.
2. 아래 키를 뺀 **모든 필드가 깊은 의미로 비어 있다.**
   뺄 키: `opt`, `stage`, `devStatus`, `requestDate`, `registeredAt`, `sortOrder`,
   `processReached`, `_src`, `owner`, `devType`
   (전부 사람이 적는 값이 아니라 기계가 넣는 기본값이거나 파생값이다)
3. `owner` 를 `/` 로 쪼갠 **모든 토큰이 명단 밖**이다.
   명단은 `schema.ts` 의 `MEMBERS` 이름들 ∪ `RETIRED_MEMBERS` 다.

"깊은 의미로 비어 있다"의 정의:

- `null`, `undefined` → 빈 것
- 문자열 → `trim()` 이 `""` 면 빈 것
- `false` → 빈 것, `true` → 찬 것
- 숫자 → 0 이라도 **찬 것** (사람이 0 을 적었을 수 있다)
- 배열 → 모든 원소가 빈 것
- 객체 → 모든 값이 빈 것 (`tech` 가 여기 걸린다)

3번을 빼지 마라. 팀원이 담당 칸에 제 이름만 치고 나머지를 아직 안 채운 행이
2번만으로 걸린다. 3번이 그 행을 지킨다.

**검증 근거.** 이 조건을 12/07·12/10·12/14 백업의 실데이터 371행에 걸어 보니
세 번 모두 **0건**이었다(2026-12-15 실측). 멀쩡한 행이 걸리지 않는다는 근거가 이것이다.
조건을 느슨하게 바꾸면 이 근거가 무효가 된다.

## 5. 파일별 조치

| 파일 | 조치 |
|---|---|
| `src/data/orphan-rows.ts` | 신규. 판정과 삭제 빌더. React 를 모르는 순수 모듈 |
| `src/components/dd/OrphanRowCleanupDialog.tsx` | 신규. 목록 확인 창 |
| `src/routes/DevelopmentMasterSheet.tsx` | 도구줄 버튼, 창 마운트, `applyOrphanCleanup`, `insertCopiedRows` 확인 창 |

### 5.1 `src/data/orphan-rows.ts` (신규)

```ts
import { MEMBERS, RETIRED_MEMBERS, ownerNames, type DevRecord } from "./schema"

export interface OrphanRow {
  /** `recordIdentity` 와 같은 값이어야 한다. `sheet::row` */
  key: string
  /** 담당 칸에 든 글 원문 */
  owner: string
  requestDate: string
}
```

- `isOrphanOwnerRow(record: DevRecord): boolean` — 4장 조건 그대로.
  명단 Set 은 모듈 최상단에서 한 번 만든다.
- `orphanOwnerRows(records: readonly DevRecord[]): OrphanRow[]` — 걸린 행을 원래 순서대로.
- `removeOrphanRows(records, plan)` — `plan` 은 `Map<string, string>`(key → 계획이 본 담당).
  - 돌려주는 값: `{ next: DevRecord[]; removed: number; skipped: number }`
  - 지우는 조건: plan 에 key 가 있고, **지금 그 행의 `owner` 가 plan 이 본 값과 같고**,
    **지금도 `isOrphanOwnerRow` 가 참**일 때만. 하나라도 어긋나면 남기고 `skipped` 를 센다.
    창을 열어 둔 사이에 누가 그 행을 고쳤다는 뜻이다. `owner-cleanup.ts` 와 같은 약속이다.
  - **지울 것이 하나도 없으면 `next` 로 원본 배열 참조를 그대로 돌려준다.**
    `commitRecords` 가 `edited === before` 로 빠져나가는 길이다. 새 배열을 만들면
    안 바뀐 370행이 통째로 다시 저장된다.

### 5.2 `src/components/dd/OrphanRowCleanupDialog.tsx` (신규)

`GdFillDialog.tsx` 와 `OwnerCleanupDialog.tsx` 의 모양을 따른다.

props: `{ open, onOpenChange, rows: OrphanRow[], onApply: (plan: Map<string, string>) => Promise<void> }`

- 머리말: `담당 칸만 찬 행 ${rows.length}건`
- 설명 한 줄: 담당 외 모든 칸이 비어 있고 담당 글이 팀원 명단 밖인 행이다. 지우면 되돌리기로 복구할 수 있다.
- 본문: 세로 스크롤 목록(최대 높이 `max-h-[50vh]`). 한 줄에 `접수일`과 `담당 칸 글`.
  글이 길면 `truncate` 하고 `title` 에 전문을 넣는다.
- 바닥 버튼 셋
  - `목록 복사` — 전체를 TSV(`접수일\t담당`) 로 클립보드에 넣는다. 머리줄 한 줄 포함.
    지우기 전에 글을 건질 길이다. 복사하면 버튼 글자를 잠깐 `복사함` 으로 바꾼다.
  - `취소`
  - `삭제` — `variant="destructive"`. `rows.length === 0` 이면 비활성.
    누르면 `onApply(new Map(rows.map((r) => [r.key, r.owner])))` 를 부르고 창을 닫는다.
- **창 안에서 `askConfirm` 이나 또 다른 `Dialog` 를 열지 마라**(R499).
  Radix modal 이 `document.body` 에 `pointer-events: none` 을 걸어 눌리지 않는다.
  한 번 더 물어야 하면 이 창 안에서 두 단계로 받는다(`ProcessStageDialog.tsx` 와 같은 방식).

### 5.3 `src/routes/DevelopmentMasterSheet.tsx`

**(a) 목록 계산**

`records`(화면에 걸린 `filtered`·`scoped` 아니다) 전체에 `useMemo` 로 건다.

```ts
const orphanRows = useMemo(() => orphanOwnerRows(records), [records])
```

**(b) 도구줄 버튼** — 4282행 「담당 묶음 정리」 바로 옆.

```tsx
{isAdmin && orphanRows.length ? <Button ... onClick={() => setOrphanCleanupOpen(true)}>…담당만 찬 행 {orphanRows.length}</Button> : null}
```

- **`isAdmin` 만 본다. `editEnabled` 를 같이 보지 마라.** 이 행들은 담당이 명단 밖이라
  어느 담당 탭에도 안 뜨고 **전체 미리보기에서만 보인다.** 전체 미리보기는 `editEnabled`
  가 거짓이라(R310) 그걸 같이 보면 손댈 길이 영영 없다. 창고 지문 검사와 권한은
  `writeDevelopmentRecords` 안쪽에서 그대로 걸린다.
- 걸린 행이 0 이면 버튼을 아예 안 그린다. 다 지우고 나면 사라진다.
- 아이콘은 이미 import 된 것 중 하나를 쓴다(`Eraser` 나 `Trash2`).

**(c) 창 마운트** — 4641행 `OwnerCleanupDialog` 옆.

```tsx
{isAdmin ? <OrphanRowCleanupDialog open={orphanCleanupOpen} onOpenChange={setOrphanCleanupOpen} rows={orphanRows} onApply={applyOrphanCleanup} /> : null}
```

**(d) `applyOrphanCleanup`** — `applyOwnerCleanup`(3793행) 바로 아래.

```ts
const applyOrphanCleanup = async (plan: Map<string, string>) => {
  if (!isAdmin || !plan.size) return
  let removed = 0, skipped = 0
  setCopyMark(null)
  await commitRecords((rows) => {
    const result = removeOrphanRows(rows, plan)
    removed = result.removed; skipped = result.skipped
    return result.next
  }, false)
  setRange(null)
  notify(skipped ? `${removed}개 행을 지웠습니다. ${skipped}행은 그 사이 값이 바뀌어 건너뛰었습니다.` : `${removed}개 행을 지웠습니다.`)
}
```

- 둘째 인자 `false` 는 `freezeOrder` 다. 담당은 정렬에 안 쓰이고 삭제는 남은 행의
  상대 순서를 안 바꾼다. 켜 두면 손대지도 않은 행의 `sortOrder` 를 다시 쓴다(R432).
- `commitRecords` 안에서 `pushUndoEntry` 가 돌므로 Ctrl+Z 로 한 번에 되살아난다.

**(e) `insertCopiedRows` 확인 창** — 3141행.

`const created = grid.map(...)` 로 행을 다 만든 **뒤**, `if (!created.length) return` 다음에
한 줄을 넣는다.

```ts
if (created.length > 20 && !window.confirm(`${created.length}개 행을 새로 만들어 아래에 끼워 넣습니다. 계속할까요?\n\n붙여넣기로 값만 채우려면 취소하고 Ctrl+V 를 쓰십시오.`)) return
```

- 문턱 20 이다. 작지 옵션 복붙은 몇 줄이라 평소에는 안 묻는다.
- `window.confirm` 을 쓴다. 이 함수는 Dialog 안이 아니라 표 본문에서 불린다.
  같은 파일 `unlinkSelectedRequests`, `clearBrokenRequestLinks` 가 이미 그렇게 쓴다.

## 6. 검증

- `npm run build` 가 통과한다.
- `git status --short` 에 위 세 파일만 뜬다.
- 화면 확인은 사람이 한다. 코덱스가 개발 서버를 띄우지 마라.
