# R486 적정 중량 분포와 REFERENCE DATA 확장

상태: **미착수.** 2026-12-09 박향근 요구 여섯 가지다. 집계와 화면을 같이 고친다.

## 고칠 파일

| 파일 | 조치 |
|---|---|
| `tools/gd-mes/weight-guide.mjs` | 중량 반올림, 분포 히스토그램, 공정 칸 추가 |
| `public/data/gd-agg/weight.json` | 위 스크립트를 돌려 다시 만든다 |
| `src/data/gd-agg.ts` | `GdWeightGroup` 타입에 새 칸을 더한다 |
| `src/components/gd/WeightGuide.tsx` | 분포 그래프, 주석, 표 확장, 10줄 |
| `src/routes/GdDataCenter.tsx` | 탭 둘로 가른다 |

**그 밖의 파일을 고치지 마라.**

## 먼저 읽을 것

`tools/gd-mes/weight-guide.mjs` 가 이미 있다. **새로 짜지 말고 고쳐라.**
칸 번호, 행 거르는 순서, 사다리 네 단, 표본 문턱은 **그대로 둔다.**
이번에 바꾸는 것은 **묶음마다 담는 값**뿐이다.

지금 묶음 수는 L1 816, L2 588, L3 638, L4 372 다. **이 숫자가 바뀌면 안 된다.**
바뀌면 묶는 규칙을 건드린 것이니 멈추고 보고해라.

---

## 조치 1. 중량을 정수로

`gsm.lo`, `gsm.mid`, `gsm.hi` 를 `Math.round` 한다.

**백분위를 계산하는 자리는 건드리지 마라.** 지금처럼 보간 없이 자리를 집고,
**집은 뒤에 반올림한다.** 순서를 바꾸면 값이 달라진다.

아래 `overall` 안의 중량 값도 같이 반올림한다.

**폭과 루프 길이는 반올림하지 마라.** 루프 길이는 14.5 같은 값이 뜻을 갖는다.

### 바뀌는 기준값

| 묶음 | 전 | 후 |
|---|---|---|
| `Single Jersey\|COTTON 95+SPANDEX 5\|30s\|23G` (L1, n 1455) | 187.5 / 195 / 210 | **188 / 195 / 210** |
| `Single Jersey\|COTTON 100\|23G` (L3, n 2655) | 138.5 / 150 / 185 | **139 / 150 / 185** |

## 조치 2. 분포 히스토그램

묶음마다 완성 중량의 분포를 담는다. `GdWeightGroup` 에 `hist` 를 더한다.

```ts
hist: { step: number; from: number; counts: number[] }
```

만드는 법이다.

1. 묶음의 완성 중량을 오름차순으로 세운다. 이미 세워 둔 배열을 쓴다.
2. `lo = p02`, `hi = p98` 을 집는다. **지금 쓰는 백분위 함수를 그대로 쓴다**(보간 없음).
3. `step` 은 `[5, 10, 20, 25, 50]` 중 `(hi - lo) / step <= 16` 을 만족하는 **첫 값**이다.
   하나도 만족하지 않으면 `50` 이다.
4. `from = Math.floor(lo / step) * step`
5. 칸 수 `bins = Math.max(1, Math.min(16, Math.ceil((hi - from) / step)))`
6. **묶음의 모든 값**을 센다. `p02` 아래와 `p98` 위 값도 버리지 않는다.
   칸을 벗어나면 첫 칸이나 끝 칸에 넣는다.
   `let i = Math.floor((v - from) / step); if (i < 0) i = 0; if (i >= bins) i = bins - 1`

**`counts` 의 합은 그 묶음의 `n` 과 같아야 한다.** 이것이 불변식이다.
스크립트 안에서 네 단 전부에 대해 확인하고, 하나라도 어긋나면 던져라.

### 기준값

`Single Jersey|COTTON 95+SPANDEX 5|30s|23G` (n 1455):

```
step 5, from 170, 칸 13
counts [40, 35, 48, 44, 506, 358, 197, 71, 65, 25, 17, 14, 35]
```

합이 1455다.

`Single Jersey|COTTON 100|23G` (L3, n 2655):

```
step 10, from 110, 칸 10
counts [128, 51, 106, 1002, 526, 355, 146, 136, 104, 101]
```

L1 816 묶음의 `step` 분포는 `5` 가 704, `10` 이 105, `20` 이 5, `25` 가 1, `50` 이 1 이다.

## 조치 3. 공정 칸 추가

묶음마다 아래를 담는다. **쓰는 칸 번호를 바꾸지 마라.**

| 새 칸 | CSV 열 | 머리글 | 전체 채움 |
|---|---:|---|---:|
| `dryWidth` | 35 | Dry Condition / Width | 95.9% |
| `dryGsm` | 36 | Dry Condition / g/㎡ | 95.9% |
| `tenterWidth` | 40 | Tenter Condition / Width | 87.2% |
| `tenterTemp` | 43 | Tenter Condition / Temp | 87.3% |
| `tenterSpeed` | 44 | Tenter Condition / Speed | 87.3% |
| `tenterOverfeed` | 45 | Tenter Condition / Over Feed | 86.4% |
| `shrinkW` | 52 | Finish Condition / S.W | 9.6% |
| `dryShrinkW` | 39 | Dry Condition / S.W | 27.8% |

`width`(48 완성 폭)와 `loop`(25)는 **이미 있다. 그대로 둔다.**

### 값을 내는 법

지금 `width` 와 `loop` 를 내는 방식과 **똑같이** 한다.

1. 그 묶음의 행 중 **그 칸이 `0` 보다 큰 행만** 모은다.
2. **10건 미만이면 `null` 이다.** 숫자를 내지 않는다.
3. 10건 이상이면 중앙값이다.

**`0.00` 을 값으로 세지 마라.** GD MES 에서 `0.00` 은 측정하지 않았다는 뜻이다.
0으로 세면 중앙값이 통째로 끌려 내려간다.

**`null` 인 묶음이 많은 칸이 있다. 정상이다.** L1 816묶음 기준으로
`shrinkW` 는 665묶음이, `dryShrinkW` 는 426묶음이 `null` 이다.
`dryWidth`/`dryGsm` 은 17묶음, `tenterWidth`/`tenterTemp` 는 23묶음, `loop` 는 18묶음이다.
**이 수가 크게 다르면 멈추고 보고해라.**

### 넣지 말 것

**16번(Fabric/Width)과 17번(Fabric/g/㎡)을 넣지 마라.**
16번은 중앙값이 묶음에 따라 `1` 로 나온다. 단위가 섞인 칸이다.
17번은 의뢰 중량(14번)과 거의 같은 값이라 공정값이 아니다.
**13번(Standard/Width)은 91,660행 전부가 비어 있다.**

### 기준값

`Single Jersey|COTTON 95+SPANDEX 5|30s|23G` (n 1455):

| 칸 | 값 |
|---|---:|
| `dryWidth` | 67 |
| `dryGsm` | 197 |
| `tenterWidth` | 68 |
| `width` | 68 |
| `loop` | 14.5 |
| `tenterTemp` | 160 |
| `tenterSpeed` | 22 |
| `tenterOverfeed` | 60 |
| `shrinkW` | 0.3 |
| `dryShrinkW` | 1.1 |

`Single Jersey|COTTON 100|23G` (L3, n 2655): `dryWidth` 68, `dryGsm` 143.5,
`tenterWidth` 78, `width` 71, `loop` 15, `tenterTemp` 160, `tenterSpeed` 30,
`tenterOverfeed` 50, `shrinkW` 0.8, `dryShrinkW` 3.4.

## 조치 4. 타입

`src/data/gd-agg.ts` 의 `GdWeightGroup` 에 위 칸과 `hist` 를 더한다.
**새 칸은 전부 `number | null` 이다**(`hist` 는 빼고). `loadGdVocab` export 를 지우지 마라.

---

## 조치 5. 적정 중량을 분포 그래프로

지금 결과 카드는 `188 ~ 195 ~ 210` 한 줄이다. **이것을 분포 막대그래프로 바꾼다.**

- Recharts `BarChart`, 높이 `h-[200px]` 쯤.
- 가로축은 칸의 시작값이다. `from + step * i` 를 정수로 적는다.
- 세로축은 건수다.
- **`gsm.lo` 이상 `gsm.hi` 이하 칸은 `theme.chart[0]`,
  나머지 칸은 `theme.muted` 계열로 흐리게** 칠한다. `Cell` 로 칸마다 색을 준다.
  밴드 바깥이 어디인지 색으로 보여야 밴드가 무슨 뜻인지 읽힌다.
- 그래프 아래 한 줄로 `` `가장 흔한 구간 {lo} ~ {hi} g/㎡, 중앙 {mid} g/㎡` `` 를 적는다.
  숫자를 아예 없애지 마라. 그래프는 눈대중이고 값은 따로 읽어야 한다.
- Tooltip 은 `` `{구간} g/㎡ {건수}건` `` 이다.

**세로축에 비율을 쓰지 마라.** 건수다. 표본 크기가 묶음마다 달라 비율은 비교가 안 된다.

## 조치 6. 의뢰 적중과 차이에 주석

두 KPI 카드 아래에 **작은 글씨**(`text-[11px] text-[var(--muted-foreground)]`)로 붙인다.

| 카드 | 주석 |
|---|---|
| `의뢰 중량 ±5% 적중` | `작지에 적힌 의뢰 중량과 완성 중량의 차이가 ±5% 안에 든 비율입니다. 의뢰 중량이 적힌 표본만 셉니다.` |
| `의뢰 대비 중앙 차이` | `완성 중량에서 의뢰 중량을 뺀 값을 의뢰 중량으로 나눈 비율의 중앙값입니다. 음수면 의뢰보다 가볍게 나왔다는 뜻입니다.` |

`spec.n` 이 그 표본 수다. 적중 카드 주석 끝에 `` `(표본 {spec.n}건)` `` 을 붙인다.

## 조치 7. REFERENCE DATA 표 확장

### 보이는 줄을 10줄로

조치 R485 에서 넣은 `max-h-[15rem]` 을 **`max-h-[28rem]`** 으로 바꾼다. 10줄쯤 된다.
담는 줄 수 `slice(0, 50)` 은 **그대로 둔다.**

### 칸 더하기

지금 칸은 `조직, 혼용률, 번수, 게이지, 표본, 중량, 완성 폭, 루프 길이, 의뢰 적중` 이다.
아래 순서로 바꾼다.

| 칸 | 값 | 정렬 |
|---|---|---|
| 조직 | | 왼쪽 |
| 혼용률 | | 왼쪽 |
| 번수 | | 왼쪽 |
| 게이지 | | 왼쪽 |
| 표본 | `n` | 오른쪽 |
| 완성 중량 | `lo ~ mid ~ hi` | 오른쪽 |
| 건조 중량 | `dryGsm` | 오른쪽 |
| 건조 폭 | `dryWidth` | 오른쪽 |
| 텐터 폭 | `tenterWidth` | 오른쪽 |
| 완성 폭 | `width` | 오른쪽 |
| 루프 길이 | `loop` | 오른쪽 |
| 텐터 온도 | `tenterTemp` | 오른쪽 |
| 텐터 속도 | `tenterSpeed` | 오른쪽 |
| 오버피드 | `tenterOverfeed` | 오른쪽 |
| 축률 W | `shrinkW` | 오른쪽 |
| 의뢰 적중 | `spec.within5` | 오른쪽 |

**`null` 은 `-` 로 적는다. 0으로 적지 마라.** 안 쟀다는 것과 0이라는 것은 다르다.

칸이 16개라 넓다. 바깥 상자에 `overflow-auto` 가 이미 있으니 가로로도 스크롤된다.
표에 `min-w-[1400px]` 을 준다. 칸이 뭉개지면 못 읽는다.

**`<thead>` 의 `sticky top-0` 과 배경색을 유지해라.** 세로로 스크롤할 때 머리말이 남아야 한다.

표 위에 한 줄로 적는다.
`` `빈 칸은 그 묶음에서 10건 미만만 측정돼 값을 내지 않은 자리입니다. 축률은 MES 입력이 적어 대부분 비어 있습니다.` ``

---

## 조치 8. 탭으로 가르기

`GdDataCenter.tsx` 를 탭 둘로 가른다.

| 탭 | 내용 |
|---|---|
| `적정 중량` (기본) | `<WeightGuide />` |
| `작지 물량` | 요약 띠와 작지 물량 섹션 |

**RDDA REPORT 와 톤을 맞춘다.** `src/routes/Rdda.tsx` 122~134행의 탭 바를 본보기로 삼는다.
거기 쓰인 것을 그대로 가져온다.

- `<nav role="tablist">` 에 `rounded-[12px] border border-white/70`,
  `bg-[color-mix(in_oklab,var(--card)_72%,transparent)] p-1.5`,
  `shadow-[0_14px_34px_-30px_rgba(15,23,42,0.35)] backdrop-blur-lg`
- 버튼마다 `role="tab"`, `aria-selected`
- 고른 탭은 위쪽에 `h-[3px]` 그라데이션 띠(`--gradient-1` 에서 `--gradient-3`)
- 왼쪽 위에 `01`, `02` 번호
- 제목은 `uppercase tracking-[0.06em]`, 그 아래 오른쪽에 알약 모양 `hint`

**다른 점 둘이다.**
- RDDA 는 탭이 8개라 `grid-cols-2 sm:grid-cols-4 xl:grid-cols-8` 이다.
  **여기는 둘이니 `grid grid-cols-2` 다.**
- RDDA 는 탭 바 아래 한 줄에 `{label} · {hint}` 를 적는다.
  **가운뎃점을 쓰지 마라.** 그 줄은 아예 넣지 않는다.

`hint` 는 이렇게 쓴다.

| 탭 | label | hint |
|---|---|---|
| 1 | `적정 중량` | `조직과 번수로 찾는다` |
| 2 | `작지 물량` | `발행월 기준 추이` |

탭 내용 바깥에 `min-h-[70vh]` 를 준다. RDDA 가 그렇게 한 이유와 같다.
탭마다 길이가 달라 바꿀 때 화면이 튄다.

**`weight.json` 을 받는 `useEffect` 는 `WeightGuide` 안에 그대로 둔다.**
827KB 라 다른 탭을 막으면 안 된다.

---

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- **지금 다른 사람이 같은 폴더에서 COST SHEET 를 고치고 있다.**
  `src/components/dd/CostSheetDialog.tsx`, `CostSheetPrintSheet.tsx`,
  `src/data/cost-export.ts`, `src/data/fabric-cost.ts` 를 **열지도 고치지도 마라.**
- **`tools/gd-mes/vocab-mirror.mjs` 를 고치지 마라.** 사전과 파서의 단일 원천이다.
- **묶는 규칙(사다리 네 단, 표본 문턱 10건, 밴드 고르는 법)을 고치지 마라.**
- 묶음 수가 L1 816, L2 588, L3 638, L4 372 에서 달라지면 멈추고 보고해라.
- 라우트, 권한 키, 사이드바 항목을 만들거나 지우지 마라.
- **집계 JSON 에 작지 번호, 바이어명, 협력사명을 넣지 마라.** 공개 저장소다.
- **화면 글에 화살표와 가운뎃점을 쓰지 마라.**
- 음수를 초록으로 칠하지 마라. 양수 빨강, 음수 파랑이다(적록색약).
- **오른쪽 아래에 떠다니는 것을 새로 만들지 마라.**
- 표 칸 안에 `backdrop-blur` 나 번짐 그림자를 넣지 마라. 탭 바에만 쓴다.
- `public/data/archive.json`, `hangertag.json` 은 크니 열지 마라.
- `legacy/`, `legacy-vanilla/`, `backup/`, `share/` 는 읽지 않는다.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.

## 검증

```
node tools/gd-mes/weight-guide.mjs
npm.cmd run build
```

집계를 먼저 돌리고 빌드는 마지막에 한 번만 한다.

집계가 끝나면 아래가 맞아야 한다. **하나라도 어긋나면 멈추고 보고해라.**

- 묶음 수 L1 816, L2 588, L3 638, L4 372
- `usableRows` 70010, `noYarnRows` 1673, `rowCount` 91660
- 모든 묶음에서 `hist.counts` 의 합이 `n` 과 같다
- 모든 묶음에서 `n >= 10`
- `gsm.lo`, `gsm.mid`, `gsm.hi` 가 전부 정수다
- 위에 적은 두 묶음의 기준값이 그대로 나온다

**개발 서버가 이미 5175 에 떠 있다. 새로 띄우지 마라.** 화면 확인은 박향근이 한다.

마지막 보고는 수정한 파일, 집계 결과 수치, 빌드 결과, 판단이 필요한 지점만.
바꾼 코드를 다시 붙이지 마라.
