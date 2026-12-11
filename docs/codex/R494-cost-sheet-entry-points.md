# R494 창고에서 계산서로, 계산서에서 DD 행으로. 팝업 높이도 키운다

상태: 구현 완료, 화면 확인 대기. 조사와 설계는 끝났다.

| 파일 | 조치 |
|---|---|
| `src/routes/Warehouse.tsx` | 3팀 표 가장 오른쪽에 원가 열을 더하고 계산서 자료실로 보내는 링크를 건다 |
| `src/routes/CostSheets.tsx` | `?group=` 으로 들어오면 그 계산서를 바로 띄운다. 보기 팝업에 DD 행 열기 버튼을 단다 |
| `src/components/dd/CostSheetDialog.tsx` | 팝업을 세로로 키운다. DD 행 열기 버튼을 단다 |

다른 파일은 열지 않는다. `src/data/cost-export.ts` 와 `src/data/fabric-cost.ts` 는 R493 이 따로 다룬다. **이 둘은 손대지 마라.**

## 배경

원가계산서(COST SHEET)는 `costSheets` 컬렉션에 버전별로 쌓인다. 문서 하나가 한 버전이고 `groupId` 로 묶여 `version` 이 올라간다. DD 레코드에는 포인터와 요약 `tech.costRef`(`sheetId`, `groupId`, `version`, `at`, `netKrwPerYd`, `netPerYd`, `netPerKg?`)만 들어간다.

지금 계산서로 들어가는 길은 DD MASTER 두 곳(행 우클릭, FL# 칸 클릭)과 자료실 `/cost` 뿐이다. 창고에서는 못 간다. 반대로 계산서에서 DD 행으로 가는 버튼도 자료실 버전 표에만 있다.

**요구의 핵심은 어디서 열든 같은 계산서가 열리는 것이다.** 어느 진입점도 제 사본을 만들면 안 된다. 그래서 창고는 계산서를 새로 만들지 않고 자료실로 `groupId` 를 넘겨 그 그룹의 최신 버전을 띄우기만 한다.

## 1. `src/routes/Warehouse.tsx` 에 원가 열을 더한다

### 1-1. 열 아이디

74~81행의 `WarehouseColumnId` 유니온 끝에 `| "costSheet"` 를 더한다.

### 1-2. 열 정의

149~153행 `{ key: "result", label: "결과", ... }` 묶음의 `columns` 배열 **맨 끝**, `{ id: "note", label: "Remark/Issue", width: 200 }` 다음에 넣는다.

```ts
    // 그 원단의 원가계산서로 가는 링크(R494). 계산서가 없는 행은 빈칸이다.
    // 1팀(8000번대) 표에는 넣지 않는다. 1팀 원단에는 해당이 없다.
    { id: "costSheet", label: "원가 $/yd", width: 92 },
```

`TEAM1_COLUMN_GROUPS` 는 제 `ledger` 묶음을 따로 들고 있으므로 건드리지 않아도 1팀 표에는 안 나온다. **거기에 더하지 마라.**

### 1-3. `cellValue` 에 분기를 더한다 (380행 함수)

`case "perfRate":` 줄 **앞**에 넣는다.

```ts
    case "costSheet": {
      const ref = record?.tech?.costRef
      return ref?.netPerYd != null ? ref.netPerYd.toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ""
    }
```

**이 함수가 필터·정렬·복사(TSV)·열 머리 ▼ 목록을 먹인다.** 빠뜨리면 그 열의 ▼ 목록이 통째로 빈다.

### 1-4. `coreCell` 에 분기를 더한다 (1256행 함수)

**빠뜨리면 이 열에 Remark 내용이 찍힌다.** 함수 마지막 줄이 `return <TextCell value={item.note} />` 라서 분기가 없으면 거기로 떨어지고 **타입 검사로는 안 잡힌다.**

`if (id === "completedAt") ...` 줄 **다음**에 넣는다.

```ts
    // 원가계산서로 가는 링크(R494). 자료실이 같은 groupId 의 최신 버전을 띄운다.
    // 계산서가 없는 행은 빈칸이다. 다른 값으로 메우지 않는다.
    if (id === "costSheet") {
      const ref = item.record?.tech?.costRef
      if (!ref?.groupId) return <TextCell value="" />
      const label = cellValue(item, "costSheet")
      if (costAccess !== "read" && costAccess !== "edit") return <TextCell value={label} />
      return <button
        type="button"
        title={`원가계산서 v${ref.version} · ${new Date(ref.at).toLocaleDateString("ko-KR")} · 클릭하면 자료실에서 열립니다`}
        onMouseDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onClick={(event) => { event.stopPropagation(); navigate(`/cost?group=${encodeURIComponent(ref.groupId)}`) }}
        className="block w-full truncate text-right tabular-nums text-[var(--primary)] underline decoration-dotted underline-offset-2"
      >{label}</button>
    }
```

`onMouseDown` 과 `onDoubleClick` 의 `stopPropagation` 을 빼지 마라. 창고 표는 칸을 누르면 범위 선택을 시작하고 두 번 누르면 상세 팝업을 연다. 막지 않으면 링크가 안 눌린다.

### 1-5. `navigate` 와 `costAccess` 를 만든다

- 맨 위 import 에 `import { useNavigate } from "react-router-dom"` 를 더한다.
- `import { currentUserCanEditKey, useAuthStore } from "@/data/auth"` 를 `import { currentUserCanEditKey, useAuthStore, useScreenAccess } from "@/data/auth"` 로 바꾼다.
- `Warehouse` 컴포넌트 안, 다른 훅들이 모여 있는 자리에 두 줄을 더한다.

```ts
  const navigate = useNavigate()
  // 자료실을 못 보는 사용자에게는 링크 대신 숫자만 보인다.
  const costAccess = useScreenAccess("/cost")
```

`coreCell` 은 컴포넌트 안에 선언된 함수라 둘 다 그대로 닫아 쓴다.

### 1-6. 정렬

`costSheet` 열은 `netPerYd`를 숫자로 비교한다. 계산서 또는 금액이 없는 행은 오름차순과 내림차순 모두 맨 아래에 둔다. 금액이 0인 행은 다른 금액과 함께 정렬한다.

### 1-7. 검색 배열

757~765행 검색 배열의 `item.record?.color, item.record?.dyeing, item.record?.dueDate,` 줄 다음에 한 줄 더한다.

```ts
      cellValue(item, "costSheet"),
```

## 2. `src/routes/CostSheets.tsx`

### 2-1. `?group=` 으로 들어오면 그 계산서를 띄운다

진입할 때 `fl`은 초기 검색어로, `group`은 열어야 할 `groupId`로 읽는다. 둘 중 하나가 있으면 `replace: true`로 URL의 검색 파라미터를 정리한다.

`group`이 있으면 최근 500개 문서에 해당 그룹이 있는지와 관계없이 `listCostSheets({ groupId })`로 모든 버전을 조회한다. 조회 결과를 기존 목록과 문서 ID 기준으로 중복 없이 합쳐 `docs`에 저장한다. 해당 그룹을 선택하고 그룹 조회 결과의 최신 버전을 팝업으로 열면 버전 상세에도 전체 버전이 표시된다.

별도 조회 결과가 비었거나 조회에 실패하면 `showNotice`로 안내한다. 초기 목록 조회 실패는 기존 목록 오류를 표시한다. `ScreenAccess` 는 `"none" | "read" | "edit"` 셋이다.

### 2-2. 보기 팝업에 DD 행 열기 버튼

46행 `SheetViewDialog` 의 `DialogFooter`(60~63행)에 버튼을 하나 더한다. `ExcelButton` 앞이다.

```tsx
          <Button asChild size="sm" variant="outline" className="h-6 px-2 text-[11px]">
            <Link to={`/development/workspace?focus=${encodeURIComponent(doc.rowKey)}`}>DD 행 열기</Link>
          </Button>
```

`Link` 와 `Button` 은 이 파일에 이미 import 돼 있다. 버전 표에 있는 같은 버튼(222행)과 같은 규약이다. `doc.rowKey` 가 DD 행 식별자(`시트명::행번호`)이고 DD MASTER 가 `?focus=` 를 받아 필터를 풀고 그 행을 선택한다.

## 3. `src/components/dd/CostSheetDialog.tsx`

### 3-1. 팝업을 세로로 키운다 (265행)

```tsx
    <DialogContent className="flex max-h-[92vh] w-[96vw] max-w-none flex-col xl:w-[900px]">
```

을 이렇게 바꾼다.

```tsx
    <DialogContent className="flex h-[92vh] max-h-[92vh] w-[96vw] max-w-none flex-col xl:w-[900px]">
```

`DialogBody` 가 `flex-1 overflow-y-auto` 라 내용이 넘칠 때만 스크롤이 생긴다. 본문 쪽은 고치지 않는다.

**`DialogContent` 에 `relative`, `absolute`, `static` 을 넘기지 마라.** tailwind-merge 가 기본 `fixed` 를 지워 팝업이 문서 흐름으로 떨어진다.

### 3-2. DD 행 열기 버튼 (337행 `DialogFooter`)

`닫기` 버튼 **앞**에 넣는다.

```tsx
<Button type="button" size="sm" variant="outline" onClick={() => { closeDialog(); navigate(`/development/workspace?focus=${encodeURIComponent(rowKeyOf(row))}`) }}>DD 행 열기</Button>
```

`useNavigate` 를 import 하고 컴포넌트 안에서 `const navigate = useNavigate()` 를 만든다.

```ts
import { useNavigate } from "react-router-dom"
```

팝업을 먼저 닫고 옮긴다. 순서를 바꾸면 화면이 바뀌면서 팝업이 통째로 사라져 닫기 처리가 안 돈다.

## 하지 말 것

- `cellValue` 만 고치고 `coreCell` 을 빼먹지 마라. 그 열에 Remark 가 찍히고 타입 검사로는 안 잡힌다.
- `TEAM1_COLUMN_GROUPS` 에 원가 열을 더하지 마라. 1팀 원단에는 해당이 없다.
- 계산서가 없는 행을 0 이나 `-` 로 메우지 마라. 빈칸이 맞다.
- 창고에서 계산서를 새로 만들거나 `costSheets` 에 쓰지 마라. 창고는 보기만 하는 화면이고 수정은 DD 에서 한다.
- `MANUAL_EDITABLE` 에 `costSheet` 를 넣지 마라. 사람이 고치는 칸이 아니다.
- `src/data/cost-export.ts`, `src/data/fabric-cost.ts`, `public/templates/` 를 열지 마라. R493 이 따로 다룬다.
- `DialogBody` 나 `src/components/ui/dialog.tsx` 를 고치지 마라. 다른 팝업이 전부 같이 움직인다.

## 검증

`npm run build` 한 번만 돌린다. `tsc --noEmit` 이 같이 돈다. 화면 확인은 클로드와 사용자가 따로 한다.

## 제약

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라.
- 파일을 지우지 마라. 이번 지시서에 삭제는 없다.
- 파일은 `Get-Content -Encoding UTF8` 로 읽어라. 한글 문구를 영어로 바꾸지 마라.
- `npm run build` 는 모든 수정을 마친 뒤 한 번만 돌려라.
- `public/data` 아래 JSON 을 열지 마라. `archive.json` 은 2.5MB다.
- `Warehouse.tsx` 는 2,368행이다. 위에 적은 줄 번호 근처만 열어라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 빌드 결과, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.
