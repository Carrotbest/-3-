# R483 GD 적정 중량 화면

상태: **미착수.** R482 가 만든 `public/data/gd-agg/weight.json` 을 읽어 보이는 화면이다.
집계는 끝났고 검증도 끝났다. **집계 쪽 파일은 하나도 고치지 마라.**

## 하려는 일

개발 담당자가 **"이 조직, 이 혼용률, 이 게이지면 몇 g/㎡ 로 잡아야 하나"** 를
그 자리에서 보게 한다. 지금은 생산팀이 손으로 만든 엑셀 13시트를 본다.
언제 만든 것인지도 모르고 표본 수도 안 보인다.

## 고칠 파일

| 파일 | 조치 |
|---|---|
| `src/data/gd-agg.ts` | `GdWeight` 타입과 `loadGdWeight` 를 더한다. 기존 것은 손대지 않는다 |
| `src/components/gd/WeightGuide.tsx` | **새 파일.** 조회 패널과 결과를 그린다 |
| `src/routes/GdDataCenter.tsx` | 맨 아래에 `<WeightGuide />` 한 줄을 더한다 |

**라우트와 권한 키를 만들지 마라.** 기존 GD DATA CENTER 화면 안에 섹션 하나로 붙인다.
`src/routes/route-config.ts` 와 `src/data/screen-permissions.ts` 를 열지 마라.

## `weight.json` 의 모양

이미 만들어져 있다. 직접 열어 보되 **고치지 마라.** 479KB 다.

```ts
export interface GdWeightGroup {
  key: string            // "Single Jersey|COTTON 100|23G"
  n: number              // 표본 수. 늘 10 이상이다
  band: "iqr" | "p20" | "p10"
  gsm: { lo: number; mid: number; hi: number }
  width: number | null   // 완성 폭 중앙값
  loop: number | null    // 루프 길이 F 중앙값
  spec: { n: number; gapMid: number; within5: number } | null
}

export interface GdWeight {
  generatedAt: string
  source: string
  fileCount: number
  rowCount: number
  usableRows: number
  dropped: { noWeight: number; noConstruction: number; noBlend: number; unknownFiber: number }
  overall: { n: number; gapMid: number; within3: number; within5: number; heavier: number }
  levels: { L1: GdWeightGroup[]; L2: GdWeightGroup[]; L3: GdWeightGroup[] }
}
```

`key` 는 `|` 로 나뉜다.

| 단 | 조각 | 예 |
|---|---|---|
| `L1` | 조직 \| 성분과 5% 비율 \| 게이지 | `Single Jersey\|COTTON 100\|23G` |
| `L2` | 조직 \| 성분 \| 게이지 | `Single Jersey\|COTTON\|23G` |
| `L3` | 조직 \| 성분 | `Single Jersey\|COTTON` |

게이지 조각은 `23G` 꼴이거나 `게이지없음` 이다. **`게이지없음` 을 숨기지 마라.**
게이지를 안 적은 행이 25% 다. 숨기면 그 원단을 찾는 사람이 아무것도 못 찾는다.

## 불러오기

`loadGdWeight` 는 `loadGdVolume`, `loadGdVocab` 과 같은 `readJson` 을 쓴다.

**`GdDataCenter` 의 기존 `Promise.all` 에 넣지 마라.** 479KB 라 다른 두 섹션이 늦어진다.
`WeightGuide.tsx` 안에서 제 `useEffect` 로 따로 부른다. 오는 동안은 그 섹션만 "불러오는 중"이다.
파일이 없거나 깨지면 `null` 이 오고, 그때는 섹션을 아예 그리지 않는다.
`loadGdVolume` 이 실패했을 때와 같은 약속이다.

## 화면

`SectionCard` 로 감싼다. `title` 은 `조직별 적정 중량`,
`subtitle` 은 `` `Hanger Tag ${usableRows}행으로 집계했습니다. 표본 10건 이상인 조합만 보입니다.` `` 꼴이다.

### 1. 전체 띠

섹션 맨 위에 작은 숫자 넉 장을 가로로 놓는다. 기존 화면 23~30행의 KPI 조각과 같은 꼴이다.

| 라벨 | 값 |
|---|---|
| 집계 행 | `usableRows` |
| 조합 | `levels.L1.length` |
| 의뢰 중량 ±5% 적중 | `overall.within5` % |
| 의뢰 대비 중앙 차이 | `overall.gapMid` % |

### 2. 조회 패널

드롭다운 셋을 가로로 놓는다. 셋 다 `<select>` 하나면 된다. 새 컴포넌트를 만들지 마라.

| 칸 | 목록 | 비고 |
|---|---|---|
| 조직 | `L3` 키의 첫 조각을 중복 없이 모아 **`localeCompare(a, b, "en")` 오름차순** | 기본값 `전체`. 53종이다 |
| 성분 | 고른 조직의 `L2` 키 둘째 조각 | 조직을 고르기 전에는 비활성 |
| 게이지 | 고른 조직과 성분의 `L1`/`L2` 키 셋째 조각 | 성분을 고르기 전에는 비활성 |

**목록은 늘 실제로 있는 값만 담는다.** 고르면 결과가 0 건인 선택지를 만들지 마라.
위 칸을 바꾸면 아래 칸은 `전체` 로 되돌린다.

**게이지는 숫자로 정렬하고 `게이지없음` 을 맨 뒤에 둔다.**
글자로 정렬하면 `32G` 가 `9G` 앞에 선다. `parseInt` 한 값으로 비교해라.
실제 값은 9G 부터 32G 까지 20종에 `게이지없음` 하나다.

### 3. 결과 카드. 사다리를 탄다

조직과 성분을 고르면 답을 하나 낸다. **아래 순서로 찾고, 찾은 자리에서 멈춘다.**

1. 성분 비율까지 고른 `L1` 키가 있으면 그것
2. 없으면 `L2` 키
3. 없으면 `L3` 키
4. 그것도 없으면 `표본 10건을 넘는 조합이 없습니다` 라고 적는다

**어느 단이 답했는지 반드시 화면에 적는다.** 작은 글씨로 다음과 같이.

| 답한 단 | 적는 말 |
|---|---|
| `L1` | `조직, 혼용률, 게이지가 모두 맞는 표본입니다` |
| `L2` | `표본이 모자라 혼용률 비율을 묶어 계산했습니다` |
| `L3` | `표본이 모자라 게이지까지 묶어 계산했습니다` |

**이 문구를 빼지 마라.** 어느 범위의 숫자인지 모르면 그 숫자를 믿을 수 없다.
3.4.2 표본 문턱이 숫자를 감추는 이유와 같은 이유다.

카드에 담을 것.

- **중량 막대.** 가로 막대 하나에 `lo`, `mid`, `hi` 를 찍는다.
  `<div>` 와 `style={{ left: ... }}` 로 그린다. **Recharts 를 쓰지 마라.** 막대 하나에 과하다.
  `mid` 는 굵은 세로선, `lo`~`hi` 는 옅은 띠다. 세 숫자를 막대 아래에 적는다.
- **표본 수와 분위수 규칙.** `표본 2,655건, 하위 10%에서 상위 10%` 꼴이다.
  `band` 가 `iqr` 이면 `사분위`, `p20` 이면 `하위 20%에서 상위 20%`, `p10` 이면 `하위 10%에서 상위 10%` 다.
- **완성 폭**과 **루프 길이**. `null` 이면 `-` 를 적는다.
- **의뢰 중량 적중.** `spec.within5` % 와 `spec.gapMid` % 다. `spec` 이 `null` 이면 그 줄을 빼라.

**`gapMid` 색은 양수가 빨강, 음수가 파랑이다. 초록을 쓰지 마라.**
적록색약 때문이고 저장소 전체가 그 약속이다(`CLAUDE.md` 공정 일정 항목).
0 이면 색을 주지 않는다.

### 4. 표

조회 패널에서 고른 조건에 맞는 `L1` 묶음을 표로 보인다. 조직만 골랐으면 그 조직의 전부다.
`n` 내림차순이고 **최대 50줄**까지다. 열은 조직, 혼용률, 게이지, 표본, 중량(`lo`~`mid`~`hi`),
완성 폭, 루프 길이, 의뢰 적중(%) 이다.

줄을 누르면 그 묶음이 결과 카드에 올라온다.

기존 화면 159~185행의 표 마크업을 그대로 따른다. 새 표 컴포넌트를 만들지 마라.

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- **지금 다른 사람이 같은 폴더에서 COST SHEET 를 고치고 있다.**
  `src/components/dd/CostSheetDialog.tsx`, `CostSheetPrintSheet.tsx`,
  `src/data/cost-export.ts`, `src/data/fabric-cost.ts` 를 **열지도 고치지도 마라.**
- `tools/gd-mes/` 아래 어느 파일도 고치지 마라. 집계는 끝났다.
- `public/data/gd-agg/weight.json` 을 고치지 마라. 읽기만 한다.
- 라우트, 권한 키, 사이드바 항목을 만들지 마라.
- **화면 글에 화살표(`→`)와 가운뎃점(`·`)을 쓰지 마라.** 이 저장소의 표기 규칙이다.
- **오른쪽 아래에 떠다니는 것을 새로 만들지 마라**(`CLAUDE.md` 모서리 세 단 항목).
- 표 칸 안에 `backdrop-blur` 나 번짐 그림자를 넣지 마라(`CLAUDE.md`).
- `public/data/archive.json`, `hangertag.json` 은 크니 열지 마라.
- `legacy/`, `legacy-vanilla/`, `backup/`, `share/` 는 읽지 않는다.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.

## 검증

```
npm.cmd run build
```

`npm run build` 가 PowerShell 실행 정책에 막히면 `npm.cmd run build` 를 쓴다.
한 번만 돌린다. 타입 검사가 그 안에 들어 있다.

**화면이 실제로 어떻게 보이는지는 박향근이 연다. 개발 서버를 띄우지 마라.**

마지막 보고는 수정한 파일, 빌드 결과, 판단이 필요한 지점만.
바꾼 코드를 다시 붙이지 마라.
