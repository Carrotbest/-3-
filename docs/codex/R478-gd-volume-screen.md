# R478. GD DATA CENTER 1차. 작지 물량 추이 화면

**상태: 미착수.**

## 배경

GD MES 의 Hanger Tag 자료 9년 치를 받아 뒀다. `tools/gd-mes/out/hangertag/` 에 **107개 CSV, 91,660행, 63MB** 다.
지금 이 자료를 보는 화면이 없다. **집계 JSON 을 만드는 스크립트 하나와, 그것을 읽는 라우트 하나를 만든다.**

설계 근거는 `docs/gd-mes-datacenter.md` 의 3.1.1 과 3.1.8 이다. 읽지 않아도 이 문서만으로 작업이 된다.

## 틀렸던 가설. 다시 시도하지 말 것

| 틀린 것 | 사실 |
|---|---|
| "작지 물량에 봄 가을 두 봉우리의 계절성이 있다" | **없다.** 9년 피크 달이 11, 5, 11, 6, 6, 3, 5, 9, 8월로 흩어진다. **계절 달력 UI 를 만들지 마라.** 축은 연도 추이와 전년 동월 대비다 |
| "바이어가 24곳에서 9곳으로 줄었다" | **안 줄었다.** 연 단위 27, 20, 27, 19, 17, 34, 24, 19, 25곳이다 |
| "월별 집계는 파일명(Input Date)으로 하면 된다" | **아니다.** `Input Date` 는 행거택 입력일이라 한 파일에 전월과 전전월 작지가 섞인다. **반드시 `Arrange No` 안의 발행일로 집계한다** |

## 핵심 계약

### `Arrange No` 형식

`GD` + `YYMMDD` + 일련번호 3자리 + `-` + 꼬리 2자리. 예: `GD180115001-01`.
**91,660행 전부가 이 형식이다(100.00%). 예외 처리는 필요 없지만 정규식에 안 맞는 행은 세어서 보고해라.**

```js
const m = /^GD(\d{2})(\d{2})(\d{2})\d{3}-\d{2}$/.exec(arrangeNo.trim())
// m[1] = 연 2자리, m[2] = 월, m[3] = 일.  연도는 2000 + m[1]
```

### CSV 형식

- UTF-8 BOM 으로 시작한다.
- **머리말이 두 줄이다.** 1행과 2행을 합쳐야 열 이름이 된다. 데이터는 3행부터다.
- **RFC4180 이다. 칸 안에 줄바꿈과 따옴표가 들어 있다.** `Remark(Sending)` 은 91,660행 전부에 줄바꿈이 있다.
  **`split("\n")` 으로 쪼개면 데이터가 통째로 깨진다. 따옴표를 보는 파서를 써라.**
- 58칸이고 마지막 58번째 칸은 항상 빈 칸이다.
- 숫자에 천 단위 쉼표가 들어 있다.

열 인덱스(0부터): `0 Buyer`, `2 Parts`, `3 Input Date`, `5 Fabric`, `6 Fabric Contents`, `8 Arrange No`.

### 파일 목록

`tools/gd-mes/out/hangertag/` 안의 `^\d{6}\.csv$` 만 읽는다.
`201801.csv` 부터 `202612.csv` 까지 **107개**다. `201908.csv` 는 없다(수집 실패).
**`out/` 은 gitignore 대상이다. 커밋 대상으로 삼지 마라.**

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `tools/gd-mes/aggregate.mjs` | **신규.** CSV 107개를 읽어 `public/data/gd-agg/volume.json` 하나를 쓴다 |
| `public/data/gd-agg/volume.json` | **신규(스크립트가 생성).** 커밋 대상이다 |
| `src/data/gd-agg.ts` | **신규.** `volume.json` 을 읽는 로더와 타입. `src/data/trend.ts` 의 `readJson` 방식을 그대로 베낀다 |
| `src/routes/GdDataCenter.tsx` | **신규.** 라우트 본문 |
| `src/App.tsx` | lazy import 와 `<Route path="/gd" element={<GdDataCenter />} />` 추가 |
| `src/routes/route-config.ts` | `routeDefinitions` 와 `navigationGroups` 에 항목 추가 |
| `src/data/screen-permissions.ts` | `SCREEN_PERMISSION_OPTIONS` 에 `gdDataCenter` 추가 |

**새 의존성을 깔지 마라.** Recharts 와 lucide-react 가 이미 있다.

## 1. `tools/gd-mes/aggregate.mjs`

### 하는 일

107개 CSV 를 RFC4180 으로 파싱해 아래 JSON 을 만든다. 실행은 `node tools/gd-mes/aggregate.mjs` 다.

### 바이어 익명화. 반드시 지킬 것

**이 저장소는 공개 저장소다. `public/data/` 는 누구나 본다. 바이어 실명을 JSON 에 넣지 마라.**

- 9년 전체 건수 내림차순으로 `A`, `B`, `C` ... 를 붙인다. 동수면 이름 오름차순으로 끊는다.
- **상위 10곳만 쓰고 나머지는 `기타` 한 줄로 합산한다.**
- 실명과 알파벳의 대응표는 **어디에도 쓰지 마라.** 파일로도 콘솔로도 남기지 않는다.
- 같은 이유로 Style, Color, `Fabric` 문자열, LOT 도 이 JSON 에 넣지 마라. **이번 집계는 건수만 다룬다.**

### 출력 형식

```json
{
  "generatedAt": "2026-12-08T09:00:00.000Z",
  "source": "MES031 Hanger Tag",
  "rowCount": 91660,
  "fileCount": 107,
  "unparsedArrangeNo": 0,
  "coverage": { "from": "2018-01", "to": "2026-12" },
  "gaps": [
    { "month": "2019-08", "reason": "수집 실패" },
    { "month": "2026-12", "reason": "집계 시점에 월이 차지 않음" }
  ],
  "monthly": [{ "month": "2018-01", "count": 1508 }],
  "yearly": [{ "year": 2018, "count": 18033, "months": 12, "buyers": 27, "partial": false }],
  "buyerYearly": [{ "buyer": "A", "year": 2018, "count": 0 }],
  "buyerTotals": [{ "buyer": "A", "count": 0 }]
}
```

### 집계 규칙

1. **월과 연도는 전부 `Arrange No` 의 발행일 기준이다.** 파일명은 쓰지 않는다.
2. `monthly` 는 발행월이 **2018-01 이상인 것만** 담는다.
   2018년 파일에 2017-10 부터 2017-12 발행 작지가 308건 섞여 있는데, **2017년은 수집하지 않은 해라 부분 자료다. 버린다.**
   버린 건수를 `droppedBefore2018` 로 최상위에 적어라. **308 이 나와야 한다.**
3. `monthly` 는 2018-01 부터 2026-12 까지 **108개 달을 빠짐없이 채운다.** 한 건도 없는 달만 `count: 0` 이다.
   **결손 달도 관측된 건수를 그대로 싣는다. 0 으로 덮지 마라.** `2019-08` 은 97 이다. 그 달에 발행된 작지 97건이
   다음 달 파일(`201909.csv`)에 실려 들어와 있다. 0 으로 덮으면 그 97건이 `monthly` 에서 사라져
   **`monthly` 합계가 `yearly` 합계와 97 만큼 어긋난다.** 그 달이 불완전하다는 사실은 `gaps` 가 알려 주고
   선을 끊는 일은 화면이 한다. **JSON 은 관측값을 적고 화면이 해석한다. 두 일을 섞지 마라.**
   [정정 2026-12-08] 이 자리에 처음 `2019-08` 은 0 이라고 적었던 것은 명세가 틀린 것이다.
   그 값으로 만든 JSON 은 `monthly` 합이 91,255 로 `yearly` 합 91,352 와 맞지 않았다.
   **맞춤 검사: `monthly` 합 = `yearly` 합 = `rowCount` - `droppedBefore2018` = 91,352.** 이 셋이 같아야 한다.
4. `yearly.partial` 은 2019년과 2026년만 `true` 다. 2019는 한 달 결손, 2026은 12월 미완이다.
5. `yearly.buyers` 는 그 해에 나타난 **실명 기준 고유 바이어 수**다. 숫자만 쓰니 익명화와 무관하다.
6. `buyerYearly` 는 상위 10곳과 `기타` 를 9개 연도에 대해 전부 담는다. 건수가 0인 조합도 넣는다.

### 자기 검증. 이 숫자가 안 나오면 멈추고 보고해라

```
총 행                 91,660
파일                  107
Arrange No 파싱 실패      0
2018 미만으로 버린 행     308
```

연도별 건수(발행월 기준)다. **바이어 수도 발행월 기준이다.**

> **2026-12-08 정정.** 처음 적은 표의 2025년 바이어가 19곳이었는데 **20곳이 맞다.** 건수는 발행월 기준으로 적고 바이어 수만 파일명(Input Date) 기준으로 적는 실수가 있었다. 2025-12 에 발행돼 2026-01 파일에 들어온 작지 중에 그 해 다른 달에는 없던 바이어가 하나 있다. 다른 여덟 해는 두 기준이 같다.

| 연도 | 건수 | 고유 바이어 |
|---|---:|---:|
| 2018 | 18,033 | 27 |
| 2019 | 12,788 | 20 |
| 2020 | 10,388 | 27 |
| 2021 | 7,051 | 19 |
| 2022 | 8,240 | 17 |
| 2023 | 9,060 | 34 |
| 2024 | 8,143 | 24 |
| 2025 | 8,947 | 20 |
| 2026 | 8,702 | 25 |

월별 전량이다. 행이 연도, 열이 1월부터 12월이다.

```
2018  1508  816 1795 1469 1872 1444 1402 1681 1520 1383 2041 1102
2019  1138  919 1137 1173 1484 1450  705   97  933 1296 1414 1042
2020   609 1016  887  484  961  949  977  908  601  781 1237  978
2021   586  351  736  776  892  996  535  233  227  700  529  490
2022   317  406  716  880  664  940  595  769  721  919  708  605
2023   379  637  998  844  832  832  685  652  700  911  836  754
2024   723  478  786  599  843  684  675  476  753  791  686  649
2025   716  570  860  688  744  579  856  567 1077  688  705  897
2026   590  531  984  885  761  738  747 1007  938  743  770    8
```

**이 표와 한 건이라도 어긋나면 파서가 틀린 것이다. 고치고 다시 돌려라.**

## 2. `src/data/gd-agg.ts`

`src/data/trend.ts` 의 128행 근처 `readJson` 을 그대로 베낀다.

```ts
async function readJson<T>(name: string): Promise<T | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/gd-agg/${name}`, { cache: "no-cache" })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}
export const loadGdVolume = () => readJson<GdVolume>("volume.json")
```

타입은 위 JSON 형식 그대로 쓴다. **파일이 없으면 `null` 이고 화면은 안내 문구만 띄운다.**

## 3. `src/routes/GdDataCenter.tsx`

다른 라우트의 머리말과 카드 구조를 따른다. `src/routes/TrendMacro.tsx` 를 본보기로 삼아라.

### 올릴 것 넷. 이 순서로

**(1) 머리말 카드 한 줄.**
`91,660건 · 2018-01 ~ 2026-12 · MES031 Hanger Tag` 를 JSON 값에서 읽어 쓴다. 숫자를 코드에 박지 마라.
옆에 작게 `2019-08 수집 결손` 을 적는다. `gaps` 에서 읽는다.

**(2) 연도별 막대.** `yearly` 를 Recharts `BarChart` 로 그린다.
`partial: true` 인 해는 막대를 흐리게 하고 라벨에 `*` 를 붙인다. 범례 아래 한 줄로 무엇이 부분인지 적는다.
**이 차트가 이 화면의 중심이다. 18,033에서 7,051로 내려갔다가 8천 대에서 평평해진 모양이 보여야 한다.**

**(3) 월별 선.** `monthly` 108개를 `LineChart` 로 그린다. x축은 연도 시작에만 눈금을 둔다.
**`2019-08` 은 찍지 말고 선을 끊어라.** Recharts 는 값이 `null` 이면 선이 끊긴다. `gaps` 에 있는 달은 `null` 로 바꿔 넘긴다.
JSON 에 든 97 은 그 달의 전부가 아니라 다음 달 파일에 묻어 들어온 조각이다. **그 조각을 그대로 점으로 찍으면
작지가 97건으로 떨어진 달처럼 보인다. 0 으로 찍는 것과 똑같이 거짓말이다. 이게 이 화면에서 제일 중요한 한 가지다.**

**(4) 전년 동월 대비.** 연도 선택 드롭다운 하나(기본값은 `coverage.to` 의 해)를 두고,
그 해 12개월과 전년 같은 달을 겹쳐 그린다. 아래에 월별 증감률 표를 둔다.
전년 값이 없거나 그 달이 `gaps` 에 있으면 **증감률을 내지 말고 `-` 로 둔다.**

**바이어별은 이번에 넣지 마라.** `buyerYearly` 는 JSON 에 담아만 두고 화면은 다음 차수에 붙인다.

### 하지 말 것

- 계절성을 말하는 문구를 쓰지 마라. 없다.
- 바이어 실명을 어디에도 쓰지 마라.
- 새 상태 저장소(Zustand store)를 만들지 마라. 화면 안 `useState` 로 충분하다.
- Firestore 를 건드리지 마라. 이 화면은 정적 JSON 만 읽는다.

## 4. 라우트 등록

`src/routes/route-config.ts`

```ts
// routeDefinitions 에 추가
{ path: "/gd", title: "GD DATA CENTER", subtitle: "GD MES 9년 자료로 작지 물량 추이를 봅니다." },
```

`navigationGroups` 의 **"기술 · 분석"** 묶음에 추가한다. 아이콘은 `lucide-react` 의 `BarChart3` 를 새로 import 한다.

```ts
{ label: "GD DATA CENTER", path: "/gd", icon: BarChart3 },
```

`src/data/screen-permissions.ts` 의 `SCREEN_PERMISSION_OPTIONS` 에 `costSheet` 다음 줄로 추가한다.

```ts
{ key: "gdDataCenter", label: "GD DATA CENTER", paths: ["/gd"] },
```

**`DEFAULT_NONE_KEYS` 에는 넣지 마라.** 전사에 열 자료다.

`src/App.tsx` 는 다른 라우트와 같은 방식으로 lazy import 하고 `<Route path="/gd" element={<GdDataCenter />} />` 를 `/cost` 줄 근처에 넣는다.

## 검증

1. `node tools/gd-mes/aggregate.mjs` 를 돌리고 **위 자기 검증 표와 대조해라.** 어긋나면 멈춘다.
2. `public/data/gd-agg/volume.json` 이 생겼는지, `monthly` 가 108개인지 센다.
3. **모든 수정을 마친 뒤 `npm run build` 를 한 번만** 돌린다.
4. 화면 확인은 하지 마라. 박향근이 본다.

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 바이어명, 개인 메일을 코드나 문서에 넣지 마라.
- **파일을 지우지 마라.** 이번 작업에 삭제는 없다.
- `tools/gd-mes/collect.mjs`, `normalize.mjs`, `upload.mjs` 를 고치지 마라. 이번 범위가 아니다.
- `public/data/archive.json` 과 `hangertag.json` 을 열지 마라. 크다.
- `legacy/`, `legacy-vanilla/`, `backup/` 은 읽지 마라.
- MES 나 외부 서비스에 접속하지 마라. 자격증명이 필요한 명령을 돌리지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 자기 검증 표 대조 결과, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.
