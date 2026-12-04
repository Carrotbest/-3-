# R475 부팅 번들에서 SheetJS 걷어내기 + 조용히 틀린 값 고치기

상태: **미착수.**

2026-12-04 클로드와 코덱스가 교차 점검한 결과에서 **확실하고 효과가 큰 것만** 골랐다.
네 묶음이다. 서로 독립이므로 순서는 상관없다.

---

## A. 부팅 번들에서 SheetJS 걷어내기

### 무엇이 문제인가

빌드 결과 `dist/assets/index-*.js` 가 2,177,336 바이트이고 그 안에 SheetJS 전체가 들어 있다.
첫 화면을 그리기 전에 받는다. 측정값이다.

```
dist/assets/index-DBISDlMy.js   2,177,336 bytes
  sheet_to_json  4회
  SheetJS        8회
node_modules/xlsx/dist/xlsx.full.min.js   881,727 bytes
```

`src/` 에서 `import * as XLSX` 하는 파일은 16개지만 **부팅 청크로 끌고 들어오는 것은
`src/App.tsx` 20행과 21행 둘뿐이다.** 나머지는 전부 lazy 라우트 안에 있다.

- 20행 `@/data/embedded-workbooks` — 1행이 `import * as XLSX`, 6행이 `xlsx-parsers`
- 21행 `@/data/ledger-archive` — 1행이 `import * as XLSX`, 5행이 `xlsx-parsers`

### 틀렸던 가설. 다시 시도하지 말 것

**"`vite.config.ts` 에 `manualChunks` 만 넣으면 된다"는 틀렸다.** 정적으로 닿는 모듈은
청크를 나눠도 부팅에 그대로 받는다. 파일만 쪼개질 뿐 내려받는 양은 같다.
**정적 경로 자체를 끊어야 한다.**

### A-1. `src/data/ledger-archive.ts` 를 쪼갠다

이 파일에서 XLSX 를 쓰는 곳은 **39행 `downloadLedgerArchive(file)` 한 곳뿐이다.**
부팅에 도는 `loadLedgerArchive()` 는 JSON 을 `fetch` 만 한다.

그리고 `downloadLedgerArchive` 는 **저장소 전체에 호출부가 없다.** 확인했다.

조치는 이렇다.

- 새 파일 `src/data/ledger-archive-build.ts` 를 만들고 `downloadLedgerArchive` 함수를
  **통째로 옮긴다.** 함수 본문과 JSDoc 주석을 그대로 가져간다. **지우지 마라. 옮기는 것이다.**
- 새 파일에 필요한 import 는 `xlsx`, `./dd-export` 의 `downloadBlob`,
  `./xlsx-parsers` 의 `parseSamples`, 그리고 `LedgerArchiveEnvelope` 타입이다.
- `LedgerArchiveEnvelope` 인터페이스는 `ledger-archive.ts` 에 두고 `export` 를 붙여
  새 파일이 `import type` 으로 가져다 쓴다.
- `ledger-archive.ts` 에서는 1행 `import * as XLSX`, `downloadBlob` import,
  `parseSamples` import, `downloadLedgerArchive` 함수를 **뺀다.**
  남는 것은 `ARCHIVE_PATH`, `CUTOVER_DATE`, `LedgerArchiveEnvelope`, `loadLedgerArchive` 다.
- `CUTOVER_DATE` 는 두 파일 중 쓰는 쪽에 둔다. 양쪽이 다 쓰면 `ledger-archive.ts` 에서
  `export` 하고 새 파일이 가져다 쓴다.

끝나고 `ledger-archive.ts` 에 `xlsx` 와 `xlsx-parsers` 가 남아 있으면 안 된다.

### A-2. `src/data/embedded-workbooks.ts` 를 쪼갠다

이 파일은 `document.getElementById("fabric-rnd-embedded-workbooks")` 가 있을 때만 일한다.
그 요소는 `scripts/export-standalone.mjs` 가 만드는 단독 HTML 에만 들어간다.
**배포본 `index.html` 과 `dist/index.html` 에는 없다.** 확인했다(0건).
즉 배포된 앱에서는 **단 한 번도 쓰이지 않으면서 SheetJS 를 끌고 들어온다.**

조치는 이렇다.

`src/data/embedded-workbooks.ts` 에 남길 것(**xlsx 를 import 하지 않는다**):

- `ELEMENT_ID`, `SIGNATURE_KEY` 상수
- `EmbeddedFile`, `EmbeddedWorkbookManifest`, `EmbeddedAppData` 타입. 세 개 모두 `export` 한다
- `markEmbeddedAppDataApplied()` 그대로
- **새 함수** `export function hasEmbeddedManifest(): boolean`.
  본문은 `return Boolean(document.getElementById(ELEMENT_ID)?.textContent)` 한 줄이다

새 파일 `src/data/embedded-workbooks-load.ts` 로 옮길 것:

- `workbookFromBase64()`, `readManifest()`, `appliedSignature()`, `loadEmbeddedAppData()`
- import 는 `xlsx`, `@/store/useAppStore` 의 `AppState` 타입, `./sample` 의 `sampleMeta`,
  `./reconcile` 의 `reconcile`, `./xlsx-parsers` 의 세 함수,
  그리고 `./embedded-workbooks` 의 `ELEMENT_ID`, `SIGNATURE_KEY`, 타입들
- 그러려면 `ELEMENT_ID` 와 `SIGNATURE_KEY` 에 `export` 를 붙인다

### A-3. `src/App.tsx` 를 고친다

20행을 이렇게 바꾼다.

```ts
import { hasEmbeddedManifest, markEmbeddedAppDataApplied } from "@/data/embedded-workbooks"
```

136행 `const embedded = await loadEmbeddedAppData(cached).catch(() => null)` 을 이렇게 바꾼다.

```ts
      // 내장 워크북은 단독 HTML 공유본에만 있다. 배포본에는 요소가 없으므로
      // SheetJS 를 끌고 오는 로더를 부팅에 받지 않는다(R475).
      const embedded = hasEmbeddedManifest()
        ? await import("@/data/embedded-workbooks-load")
            .then((module) => module.loadEmbeddedAppData(cached))
            .catch(() => null)
        : null
```

21행과 157행은 그대로 둔다. A-1 이 끝나면 `ledger-archive` 에 xlsx 가 없다.

### A-4. `vite.config.ts` 에 청크 분리를 넣는다

`defineConfig({ ... })` 안에 `build` 키를 더한다. `base` 와 같은 깊이다.

```ts
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          recharts: ["recharts"],
          firebase: ["firebase/app", "firebase/auth", "firebase/firestore"],
        },
      },
    },
  },
```

**react 와 react-dom 은 나누지 마라.** `resolve.dedupe` 와 부딪혀 "Invalid hook call" 이
난 적이 있다. 이 둘만 나눈다.

빌드가 이 설정 때문에 깨지면 **`build` 키만 빼고 A-1 ~ A-3 은 그대로 둔 채 보고해라.**
A 의 효과는 거의 전부 A-1 과 A-2 에서 나온다.

---

## B. DD MASTER 선택 통계가 매 렌더 다시 도는 것

`src/routes/DevelopmentMasterSheet.tsx` 1903~1909행이다.

```ts
  const visibleGroups = GROUPS
    .filter((group) => openGroups[group.key])
    ...
  const displayedColumns = [...PINNED_COLUMNS, ...visibleGroups.flatMap((group) => group.columns)]
```

둘 다 그냥 식이라 **매 렌더 새 배열이다.** 그래서 2335행 `colIndexOf`,
2357행 `rect`, 2359행 `extraRects`, 2360행 `allRects`, 2363행 `selectionStats` 의
`useMemo` 가 **전부 무효가 된다.** 전체 선택 상태면 렌더 한 번에 92,477칸을 다시 읽는다.

조치는 이렇다. 두 식을 `useMemo` 로 감싼다.

```ts
  const visibleGroups = useMemo(() => GROUPS
    .filter((group) => openGroups[group.key])
    .map((group) => group.key === "detail" && !finishingOpen
      ? { ...group, columns: group.columns.filter((column) => !FINISHING_COLUMN_IDS.has(column.id)) }
      : group)
    .map((group) => ({ ...group, columns: group.columns.filter((column) => !hiddenColumns[column.id]) }))
    .filter((group) => group.columns.length > 0), [openGroups, finishingOpen, hiddenColumns])
  const displayedColumns = useMemo(
    () => [...PINNED_COLUMNS, ...visibleGroups.flatMap((group) => group.columns)], [visibleGroups])
```

**본문 로직을 한 글자도 바꾸지 마라.** 감싸기만 한다. 결과 배열의 내용은 전과 같아야 한다.
`openGroups` 와 `hiddenColumns` 가 `useState` 값인지 확인하고, 아니면 멈추고 보고해라.

---

## C. 표본이 모자란 바이어가 "팀 픽업률 0%" 로 나오는 것

### 무엇이 문제인가

`src/data/rdda-dataset.ts` 115행은 팀 제안이 임계값(20건) 미만이면 `teamPickRate` 를
`null` 로 둔다. 모르는 것을 모른다고 두는 올바른 처리다.

그런데 **143행이 그것을 `0` 으로 바꾼다.**

```ts
    teamPickRate: row.teamPickRate ?? 0,
```

그래서 표본이 모자란 바이어가 **"팀 픽업률 0%" 인 실적 부진 바이어로** 화면과
`rdda-monthly.ts` 의 월간 보고 문장에 올라간다.

### 이미 준비돼 있는 것

고치기 쉽다. 받을 쪽이 이미 다 돼 있다.

- `src/components/rdda/RateBar.tsx` 는 `value: number | null` 을 받고 `null` 이면
  **"표본 부족"** 을 그린다
- `RddaSegmentRow.teamPickRate` 는 **이미** `number | null` 이다. 브랜드·시즌·성별은 이미 맞다
- `RddaBuyerRow` 에 **이미** `limited?: boolean` 이 있고 `BuyerTab.tsx` 10행이
  `"기회 제한"` 배지를 그린다. 그런데 **아무도 `limited` 를 세우지 않는다**
- `rdda-monthly.ts` 43행 `Number.isFinite(row.teamPickRate)` 는 `null` 을 알아서 거른다.
  `0` 만 통과시키고 있었다. **이 줄은 고치지 않는다**

### 고칠 자리

| 파일 | 줄 | 조치 |
|---|---|---|
| `src/data/rdda-report.ts` | 110 | `RddaBuyerRow` 의 `teamPickRate: number` 를 `number \| null` 로 |
| `src/data/rdda-report.ts` | 41 | `RddaWeeklySnapshot.kpi` 는 **그대로 둔다.** 전체 집계라 null 이 아니다 |
| `src/data/rdda-report.ts` | 48 | 스냅샷 `buyers[]` 의 `teamPickRate: number` 를 `number \| null` 로 |
| `src/data/rdda-report.ts` | 149 | `RddaRecommend.teamPickRate: number` 를 `number \| null` 로 |
| `src/data/rdda-dataset.ts` | 143 | `teamPickRate: row.teamPickRate ?? 0` 을 아래 두 줄로 |

143행은 이렇게 바꾼다.

```ts
    teamPickRate: row.teamPickRate,
    limited: row.teamPickRate === null,
```

그 다음 `tsc --noEmit` 이 가리키는 자리를 **아래 규칙대로만** 고친다.

- **`null` 은 "표본 부족" 이다. 0 이 아니다.** 어떤 경우에도 `?? 0` 을 새로 쓰지 마라
- 표 칸은 `<RateBar value={...} />` 를 그대로 쓴다. RateBar 가 알아서 "표본 부족" 을 그린다
- 직접 `.toFixed(1)` 을 부르는 자리는 `null` 이면 문자열 `"—"` 를 그린다
- 뺄셈·비교에 들어가는 자리는 `null` 이면 그 항목을 **계산에서 빼고** "—" 로 그린다.
  `NaN` 이 번지게 두지 마라

이름을 아는 자리는 다음 넷이다. 다른 데서 걸리면 같은 규칙으로 고친다.

1. `src/components/rdda/BuyerTab.tsx` 9~10행. `buyerDecision` 이 `gap` 을 먼저 계산한다.
   **10행의 `if (row.limited)` 를 함수 맨 앞으로 올리고** 그 뒤에 `gap` 을 계산한다.
   `row.teamPickRate` 가 그 시점에도 `null` 일 수 있으면 `teamOffers < 20` 분기로 보낸다
2. `src/components/rdda/TrendTab.tsx` 113행 `row.teamPickRate.toFixed(1)`
3. `src/components/rdda/TrendTab.tsx` 114행 `row.teamPickRate - prior.teamPickRate`.
   둘 중 하나라도 `null` 이면 `"—"`
4. `src/components/rdda/RecommendTab.tsx` 15행. `KpiGrid` 의 `value` 는 문자열도 받는다.
   `data.teamPickRate === null ? "표본 부족" : { n: data.teamPickRate, decimals: 1, suffix: "%" }`
   꼴로 바꾸고, 같은 줄 "팀 우위" 항목도 `null` 이면 `"—"` 로 한다

**`rdda-report.ts` 172행의 `limited: true` 가 붙은 표본 데이터는 그대로 둔다.**

---

## D. 작은 것 둘

### D-1. 창고 작업마다 DD 전량을 직렬화하는 것

`src/store/useAppStore.ts` 1676~1682행이다. `undoRecords` 를 만들 때 record 쌍마다
`JSON.stringify` 를 두 번 부른다. **DD 를 건드리지 않는 창고 동작도 그렇게 돈다.**
DD 가 바뀌는 것은 `input.action === "COMPLETE"` 일 때뿐이다(1652행).

1676행 바로 위에 이미 `records === state.records` 를 쓰는 자리가 1673행에 있다. 같은 판정이다.

조치는 이렇다.

```ts
  // DD 를 건드리지 않은 창고 동작은 되돌릴 record 가 없다. 전량 직렬화를 건너뛴다(R475).
  const undoRecords = records === state.records ? [] : (() => {
    const beforeRecords = new Map(state.records.map((record) => [recordIdentity(record), record]))
    return records.flatMap((record) => {
      const id = recordIdentity(record)
      const before = beforeRecords.get(id)
      return before && JSON.stringify(before) !== JSON.stringify(record) ? [{ id, before, after: record }] : []
    })
  })()
```

`beforeRecords` 를 다른 데서도 쓰면 밖에 두고 분기만 건다. 확인하고 해라.

### D-2. 일괄 입고에서 원장을 입력 건마다 훑는 것

`src/store/useAppStore.ts` 1333행과 1433행이다. 같은 모양이 둘이다.

```ts
  const keys = inputs.map((input) => created.find((item) =>
    item.storageNo === input.storageNo.trim() && item.sourceSheet === FABRIC1_INTAKE_SHEET)?.key)
```

입력 `I` 건마다 원장 `L` 건을 훑으므로 `I×L` 이다. Map 하나로 바꾼다.

```ts
  // find 를 입력마다 돌리면 I×L 이다. 원장을 한 번만 색인한다(R475).
  const createdByStorageNo = new Map<string, string>()
  for (const item of created) {
    if (item.sourceSheet !== FABRIC1_INTAKE_SHEET) continue
    // find 와 같은 결과를 내려면 먼저 나온 것을 남긴다. 덮어쓰지 마라.
    if (!createdByStorageNo.has(item.storageNo)) createdByStorageNo.set(item.storageNo, item.key)
  }
  const keys = inputs.map((input) => createdByStorageNo.get(input.storageNo.trim()))
```

**`if (!...has(...))` 를 빼지 마라.** `find` 는 첫 번째를 주는데 Map 을 그냥 채우면
마지막이 남아 결과가 달라진다.

두 자리의 에러 문구는 각각 다르다(1335행 "신규 입고 원단을…", 1435행 "교체한 1팀 원단을…").
**문구를 바꾸거나 합치지 마라.**

---

## 손대지 말 것

이번 점검에서 나왔지만 **이번에 하지 않기로 한 것들이다. 건드리지 마라.**

- **`rdda-dataset.ts` 의 `tally` 를 한 번 순회로 합치는 것.** 실제 데이터셋으로 재 봤다.
  전 기간 1,367,492건 검사에 83ms 다. 합쳐도 40ms 쯤 아끼는데 집계 기준과
  임계값을 전부 재현해야 한다. 득보다 실이 크다
- **`tools/gd-mes/normalize.mjs` 의 문서 ID `arrangeNo__parts`.** 업무 판단이 필요하다
- **`tools/gd-mes/normalize.mjs` 124행의 숫자 0 처리.** 업무 판단이 필요하다
- **`tools/gd-mes/upload.mjs` 의 문서 삭제 경로.** 별건이다
- **`row-offsets.ts` 와 가상 스크롤.** 별건이다
- `DevelopmentMasterSheet.tsx` 의 고정 열 offset, `allColumns.find`,
  `xlsx-parsers.ts` 의 병합 셀 탐색. 기본 설정에서 영향이 없다

## 그 밖에 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일, 사번을 코드나 문서에 넣지 마라.
- **파일을 지우지 마라.** 이 명세에 삭제는 없다. A-1 과 A-2 는 옮기는 것이다.
- `public/data` 아래 JSON 을 열지 마라. 크다.
- `legacy/`, `legacy-vanilla/`, `backup/`, `share/` 는 읽지 마라.
- `scripts/export-standalone.mjs` 는 고치지 마라. 읽기만 해도 된다.
- 외부 자격증명이 필요한 명령을 돌리지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 고친 자리와 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.

## 검증

모든 수정을 마친 뒤 **한 번만** 돌린다.

```
npm run build
```

`tsc --noEmit` 이 포함돼 있다. 통과해야 한다.

그 다음 아래 둘을 보고해라. 나머지는 클로드가 화면에서 본다.

1. `dist/assets/index-*.js` 의 바이트 수. **기준값 2,177,336 바이트보다 줄어야 한다.**
2. 그 파일에서 `sheet_to_json` 과 `SheetJS` 가 각각 몇 번 나오는지.
   **둘 다 0이어야 한다.** 기준값은 4회와 8회였다.

---

## 2026-12-04 구현과 검증

**구현 완료. 빌드 통과. 화면 확인은 배포 뒤로 남았다.**

### 코덱스가 막힌 자리

편집은 전부 마쳤고 검증에서 둘에 걸렸다.

1. 코덱스의 PowerShell 에서 `npm run build` 가 실행 정책에 막혔다
   (`npm.ps1 파일을 로드할 수 없습니다`). **코덱스에게 빌드를 시킬 때는 Git Bash 를 쓰게 해야 한다.**
2. 그 직후 ChatGPT 사용량 한도에 걸려 `-o` 보고서를 못 남겼다.

편집 결과는 워킹트리에 온전히 남았다. 클로드가 디프를 전부 읽어 명세와 대조했고 어긋난 곳은 없었다.

### 클로드가 고친 한 줄

`src/data/rdda-monthly.ts` 43행에서 `tsc` 가 걸렸다.

```
src/data/rdda-monthly.ts(44,37): error TS18047: 'row.teamPickRate' is possibly 'null'.
```

`Number.isFinite(row.teamPickRate)` 는 **런타임에는 null 을 거르지만 타입을 좁히지 못한다.**
타입 술어로 바꿔 고쳤다.

```ts
    .filter((row): row is typeof row & { teamPickRate: number } =>
      row.teamPickRate !== null && Number.isFinite(row.teamPickRate) && Number.isFinite(row.pickRate))
```

### 측정값

| | 전 | 후 |
|---|---|---|
| 부팅 청크 `index-*.js` | 2,177,336 바이트 | **602,274 바이트** |
| 부팅 청크의 `sheet_to_json` | 4회 | **0회** |
| 부팅 청크의 `SheetJS` | 8회 | **0회** |
| 부팅에 받는 총량 | 2,177,336 바이트 | **1,746,297 바이트** |

`dist/index.html` 이 `modulepreload` 하는 것은 `recharts`(587,052)와 `firebase`(556,771)
둘뿐이다. SheetJS 는 `xlsx-*.js`(424,514) 로 떨어져 **lazy 라우트에서만 받는다.**

부팅 총량은 431,039 바이트 줄었다. 그보다 **재방문 효과가 크다.** 배포할 때마다
받던 2.1MB 가 602KB 로 줄고, recharts 와 firebase 청크는 내용이 안 바뀌면 캐시가 산다.

### 화면 확인

Vite dev(5175)에서 앱이 뜨고 로그인 게이트가 그려지는 것, 콘솔 오류가 없는 것까지 봤다.
**동적 import 로 바꾼 부팅 경로가 터지지 않는 것은 확인했다.**

그 뒤는 로그인 뒤 화면이라 배포하고 봐야 한다. 볼 것은 셋이다.

1. DD MASTER 에서 넓은 범위를 고른 뒤 메뉴를 열고 닫아 본다. 전보다 덜 버벅여야 한다
2. RDDA 바이어 표에서 팀 제안이 적은 바이어가 **"표본 부족"** 으로 나와야 한다. 0% 가 아니다
3. 창고에서 입고·출고 버튼이 전과 같이 동작하고 되돌리기가 되는지

---

## 2026-12-04 배포 후 실측. B 는 효과가 없었다

배포 buildId `2026-12-04T07:26:10.793Z`. 실제 화면에서 쟀다.

### A 는 그대로 나왔다

배포본 `index.html` 이 미리 받는 것은 `recharts`(587,052)와 `firebase`(556,771)뿐이고
진입 스크립트는 602,274 바이트다. RDDA 화면에 들어가야 `xlsx-*.js`(424,514)를 받는다.
**의도한 대로다.**

### C 도 그대로 나왔다

RDDA 바이어 표에서 팀 비중이 낮은 두 곳이 **"표본 부족" / "기회 제한"** 으로 바뀌었다.
전에는 둘 다 `0.0%` 였고 gap 판정에 걸려 "재검토" 로 나왔다.
팀 제안이 임계값을 넘는 곳은 진짜 `0.0%` 가 그대로 나온다. 둘을 가른다.

### B 는 효과가 없었다. 클로드의 순위가 틀렸다

DD MASTER(168행 58열, td 9,744개)에서 「찾기·바꾸기」를 여는 데 걸린 시간이다.
`selectionStats` 가 도는지 아닌지를 가르는 비교다.

| 상태 | 걸린 시간 |
|---|---|
| 9,072칸 선택한 채로 | 1,764ms |
| 선택 없음 | 1,848 / 1,512 / 1,503ms |

**차이가 잡음 범위 안이다.** `selectionStats` 는 병목이 아니었다.
병목은 **칸 9,744개를 매번 다시 그리는 것**이고, 그건 이미 아는 문제다.
`row-offsets.ts` 1단계만 있고 화면이 아직 안 쓴다.

메모 자체는 맞는 코드라 되돌리지 않는다. 다만 **DD MASTER 를 빠르게 하려면
가상 스크롤 2단계뿐이다.** 메모로는 안 된다. 이 줄을 남기는 이유는 다음에
같은 기대를 다시 걸지 않기 위해서다.

### D 는 화면에서 안 봤다

창고 입출고는 실데이터를 쓰는 쓰기 동작이라 돌려 보지 않았다.
`records === state.records` 는 바로 윗줄 1687행이 이미 쓰는 같은 판정이고,
undo 계산을 건너뛰는 것 말고는 바뀌는 것이 없다.
