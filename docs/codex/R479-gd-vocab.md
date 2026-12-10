# R479. GD 표기 표준화 매핑 계층과 어휘 현황 (업무 0)

**상태: 미착수.** 설계 근거는 `docs/gd-mes-datacenter.md` 3.5 전체다. 먼저 읽어라.

**이 작업이 하는 일.** GD MES 의 흔들리는 표기를 우리 표기로 맞추는 **순수 함수 계층**을 만들고,
9년 자료에 돌린 **어휘 현황 집계 하나**를 내고, 그것을 `/gd` 화면에 붙인다.

**이 작업이 하지 않는 일.** 사람 판정 화면(Color 상위 50종, Buyer 25종 대응표)은 **범위 밖이다.**
그 둘은 실제 값을 봐야 하는데 이 저장소는 공개라 값을 둘 수 없다. 사실층 적재 뒤 별도 지시서로 간다.

---

## 틀렸던 가설과 함정

**(1) 2026년 한 해 수치를 9년에 그대로 기대하지 마라.**
`docs/gd-mes-datacenter.md` 3.5.1, 3.5.2, 3.5.5 의 숫자(8,836행, 섬유 토큰 35종, 조직 100.0%)는
**2026년분만 받았을 때 잰 값이다.** 지금 입력은 107개 파일 91,660행 9년치다. **숫자가 다르게 나오는 것이 정상이다.**
그 표와 맞추려고 파서를 고치지 마라.

**(2) 행 수 기준이 둘이다. 섞지 마라.**
파일명(Input Date) 기준과 `arrange#` 발행월 기준이 다르다. 한 파일에 지난달 발행분이 섞여 들어온다.
**이 작업은 파일에 든 모든 데이터 행을 센다.** 발행월로 거르지 않는다. 어휘 현황은 "받은 자료에 어떤 표기가 있나"이지
"어느 달에 발행됐나"가 아니다. `aggregate.mjs` 와 숫자가 다른 것이 정상이다.

**(3) 조직 최장일치에서 짧은 쪽을 고르면 안 된다.**
`Velour Loop Terry` 는 `Velour`, `Loop Terry`, `Terry` 에도 걸린다. **가장 긴 값이 정답이다.**
겹치는 조합 17가지를 전수로 눈으로 확인했고 17/17 이 그랬다(3.5.5). 짧은 쪽을 고르면 세부 조직이 사라진다.

**(4) 사전에 없는 섬유를 가까운 값으로 붙이지 마라.**
`RECYCLED POLYESTER` 를 `POLYESTER` 로 붙이면 3,330행짜리 재생 소재가 일반 소재로 들어간다.
**편집거리 2 이하만 오타로 고치고, 그 위는 모르는 말로 남긴다.** 2026 표본에서 오타군은 거리 2 이하,
미지 섬유는 거리 4 이상이라 사이가 비어 있었다. 문턱을 3 이상으로 올리지 마라.

**(5) 이 저장소는 공개다.** `public/data/gd-agg/vocab.json` 은 누구나 본다.
**Color 원값, Buyer 실명, Style, Fabric 문자열, 작지 번호, 단가를 넣지 마라.** 건수와 분포만 담는다.
섬유 이름과 조직 이름은 일반 소재명이고 `CONSTRUCTIONS` 가 이미 공개 코드에 있으므로 담아도 된다.

---

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `src/data/yarn-blend.ts` | `FIBER_ALIASES` 에 14종 추가. **기존 항목과 함수는 건드리지 마라** |
| `src/data/gd-vocab.ts` | **신규.** 순수 함수 매핑 계층 |
| `tools/gd-mes/vocab-report.mjs` | **신규.** 107개 CSV 를 읽어 `vocab.json` 생성 |
| `public/data/gd-agg/vocab.json` | 스크립트가 생성 |
| `src/data/gd-agg.ts` | `GdVocab` 타입과 `loadGdVocab` 추가 |
| `src/routes/GdDataCenter.tsx` | 「표기 현황」 섹션 추가 |

다른 파일은 손대지 마라.

---

## 1. `src/data/yarn-blend.ts` 의 `FIBER_ALIASES` 에 14종

3.5.2 에서 실측한 **사전에 없는 섬유 14종**이다. 2026년분만으로 3,330행(37.7%)이 걸려 있다.

| 원값 | 2026 행수 |
|---|---:|
| `RECYCLED POLYESTER` | 2,849 |
| `MICRO MODAL` | 237 |
| `RECYCLED COTTON` | 110 |
| `SUPIMA` | 38 |
| `BCI COTTON` | 21 |
| `SPANDEX COVERING` | 17 |
| `CDP` | 16 |
| `PINEAPPLE` | 13 |
| `POLYESTER METALLIC` | 11 |
| `ORGANIC` | 5 |
| `METALLIC` | 4 |
| `REGENERATIVE COTTON` | 3 |
| `POLYESTER COVERING` | 1 |
| `LENZING MODAL` | 1 |

**정규명을 무엇으로 할지가 판단이 필요한 자리다. 아래대로 해라.**

- `RECYCLED POLYESTER`, `RECYCLED COTTON`, `REGENERATIVE COTTON`, `BCI COTTON`, `ORGANIC`, `SUPIMA`,
  `MICRO MODAL`, `LENZING MODAL`, `PINEAPPLE`, `CDP`, `METALLIC` 은 **각각 제 이름으로 선다.**
  기존 `POLYESTER`, `COTTON`, `MODAL` 로 접지 마라. **접으면 재생 비중을 영영 셀 수 없다.** 그게 이 일의 목적이다.
- `POLYESTER METALLIC`, `SPANDEX COVERING`, `POLYESTER COVERING` 도 제 이름으로 둔다.
- **FTC 라벨 생성명(`FTC_LABEL_NAME`)은 건드리지 마라.** 그것은 법정 표기이고 원가계산이 쓴다.
  재생 소재의 FTC 표기는 확인된 바가 없다. **모르는 것을 지어내지 마라.**
- 기존 31종의 값을 바꾸지 마라. **더하기만 한다.**

**원가계산 회귀가 깨지면 안 된다.** `CLAUDE.md` COST SHEET 절의 회귀 기준값
(환율 1200, 270gsm, 72인치, 원사 A $590/bale 55% 선염 + B $6/kg 45%, 선염 1200원/kg loss5, 편직 600원/kg loss3 이면 `netPerKg 6.25`)
이 그대로 나와야 한다. 더하기만 하므로 깨질 이유가 없지만, 깨지면 멈추고 보고해라.

---

## 2. `src/data/gd-vocab.ts` (신규)

**순수 함수만 둔다.** React 를 import 하지 마라. Firestore 를 import 하지 마라.
저장소 밖 하네스로 검증할 수 있어야 한다. `src/data/fill-series.ts` 와 같은 성격이다.

**기존 목록을 복사하지 마라. import 해서 써라.**
`CONSTRUCTIONS` 는 `src/data/constructions.ts`, `FIBER_ALIASES` 는 `src/data/yarn-blend.ts` 에서 가져온다.
목록이 갈라지면 화면마다 다른 값이 나온다. `CLAUDE.md` 의 `DD_COMPANY_OPTIONS` 규칙과 같은 약속이다.

**반환 약속을 기존 맞춤 함수와 맞춰라.** `matchConstruction`, `matchCompany`, `matchDyeingSide` 가 모두
**빈 값은 빈 문자열, 목록 밖은 `null`** 이다. 새 함수도 그대로 한다.

내보낼 함수 여섯이다.

```ts
// 조직 이름. CONSTRUCTIONS 152종과 최장일치. 겹치면 가장 긴 값.
export function matchGdConstruction(raw: string): string | null

// 섬유 이름. FIBER_ALIASES 정규명과 편집거리 2 이하면 교정, 아니면 null.
// 정확히 일치하면 그 값을 그대로 돌려준다.
export function correctFiberName(raw: string): string | null

// 폭 표기. 슬래시 둘레 공백 제거. "68 / 70" 과 "68/70" 이 같은 값이 된다.
export function normalizeGdWidth(raw: string): string

// Parts. 대문자로 맞춘다. "b01" 이 "B01" 이 된다.
export function normalizeGdPart(raw: string): string

// 원사 번수. "30S/1", "75D/36F" 꼴. 못 읽으면 null.
export function parseGdYarnCount(raw: string): { value: number; unit: "S" | "D"; ply?: number; filament?: number } | null

// 혼용률. "60/40% COTTON/POLYESTER" 꼴을 성분과 비율로 쪼갠다. 아래 "혼용률 문법 정정" 절을 읽어라.
// 비율 합이 100 이 아니어도 고치지 않는다. 그대로 돌려주고 호출하는 쪽이 판단한다.
export function parseGdBlend(raw: string): { fiber: string; raw: string; percent: number }[] | null
```

**`parseGdBlend` 가 비율 합을 고치지 않는 것이 중요하다.** 합이 99, 101, 90, 110 인 값이 290행 있다.
**어느 성분을 늘릴지 기계가 정할 수 없다.** 합이 안 맞으면 그대로 두고 호출하는 쪽에서 센다.

**편집거리는 Levenshtein 이다.** 라이브러리를 깔지 마라. 20줄이면 된다.

### 혼용률 문법 정정 [실측, 2026-12-08]

**[정정] 처음 이 명세에 적은 `"COTTON 60% / POLYESTER 40%"` 꼴은 틀렸다. 그런 값은 9년 91,660행에 한 건도 없다.**
내가 데이터를 안 보고 지어낸 형식이고, 그대로 지은 파서가 91,660행 전부에서 실패했다. 아래가 실측한 진짜 문법이다.

**형태는 하나뿐이다. 비율이 먼저 묶여 나오고 그다음에 성분이 묶여 나온다.**

```
{비율}/{비율}/...%  {성분}/{성분}/...
```

`60/40% COTTON/POLYESTER`, `100% COTTON`, `57/38/5% COTTON/POLYESTER/SPANDEX` 꼴이다.
**비율 목록과 성분 목록을 각각 `/` 로 쪼개 같은 자리끼리 짝지으면 된다.**

**`%` 는 선택이다.** 빠진 값이 363행 있다(`60/40 CTTN/Polyester`). 선택으로 두면 파싱률이 99.13% 에서 **99.54%** 로 오른다.

| 갈래 | 행 | 비중 |
|---|---:|---:|
| `Fabric Contents` 빈칸 | **12,608** | 13.76% |
| 파싱 성공 | **78,689** | 85.85% |
| 비율과 성분 개수 불일치 | **351** | 0.38% |
| 그 밖에 못 읽음 | **12** | 0.01% |
| 합 | **91,660** | 100% |

**빈칸 12,608 행은 2018년 옛 양식이다.** 그때는 혼용률이 `Fabric` 문자열 안에 섞여 있었다(3.1.8).
**이 작업에서 그 옛 문자열을 파싱하려 들지 마라.** 별도 일감이고 2단계에 따로 적혀 있다.

**성분 개수가 비율 개수와 다르면 `null` 을 돌려주고 `blendSumMismatch` 가 아니라 따로 센다.**
`351` 행이고 대부분 Remark 가 칸을 넘어 들어온 값이다. 고치려 들지 마라.

### 편집거리에 길이 조건을 건다 [실측, 2026-12-08]

**짧은 약어가 편집거리 2 안에서 엉뚱한 섬유로 붙는다.** 9년 전량에서 `CD` 396행, `CM` 70행이 나왔다.
`CD` 는 `CDP` 와 거리 1 이라 그대로 두면 **뜻도 모르는 약어가 특정 섬유로 둔갑한다.**

**그래서 거리 교정은 원값 길이가 4 이상일 때만 건다.** 길이 3 이하는 정확히 일치할 때만 받고 나머지는 모르는 말로 남긴다.

- `CTTN`(4) 은 `COTTON` 과 거리 2 다. **교정된다.** 93행이 산다.
- `COTON`(5), `COTOTON`(7), `COTOTN`(6) 도 교정된다.
- `CD`(2), `CM`(2) 은 **교정되지 않고 `unknown` 으로 남는다. 그것이 맞다.**
- `SPAN`(4) 은 `SPANDEX` 와 거리 3 이라 어차피 `unknown` 이다.

---

## 3. `tools/gd-mes/vocab-report.mjs` (신규)

`tools/gd-mes/out/hangertag/` 의 CSV 107개를 읽어 `public/data/gd-agg/vocab.json` 하나를 만든다.

**CSV 파싱은 `tools/gd-mes/aggregate.mjs` 의 파서를 그대로 베껴라.** RFC4180 이고 머리말이 두 줄이다.
Remark 칸에 줄바꿈이 들어 있어서 `split("\n")` 으로 쪼개면 데이터가 통째로 깨진다. 데이터는 3행부터다.

**이 스크립트는 `src/data/gd-vocab.ts` 의 규칙과 같은 판정을 해야 한다.**
`.mjs` 에서 `.ts` 를 import 할 수 없으므로 **규칙을 두 번 쓰게 된다. 그래서 숫자로 맞춘다.**
아래 자기 검증의 불변식이 그 장치다.

JSON 모양이다.

```json
{
  "generatedAt": "...",
  "source": "MES031 Hanger Tag",
  "fileCount": 107,
  "rowCount": 91660,
  "construction": { "matched": 0, "unmatched": 0, "matchRate": 0.0,
                    "top": [{ "name": "Single Jersey", "count": 0 }],
                    "ambiguous": [{ "name": "...", "candidates": 3, "count": 0 }] },
  "fiber": { "parsedRows": 0, "failedRows": 0, "parseRate": 0.0,
             "known": [{ "name": "COTTON", "count": 0 }],
             "corrected": [{ "from": "COTOTON", "to": "COTTON", "distance": 2, "count": 0 }],
             "unknown": [{ "name": "...", "nearest": "...", "distance": 9, "count": 0 }] },
  "sustainable": { "rows": 0, "ratio": 0.0, "byFiber": [{ "name": "RECYCLED POLYESTER", "count": 0 }] },
  "yarnCount": { "parsed": 0, "failed": 0, "parseRate": 0.0 },
  "width": { "rawUnique": 0, "normalizedUnique": 0, "collapsed": 0 },
  "part": { "rawUnique": 0, "normalizedUnique": 0, "corrected": 0 },
  "color": { "rawUnique": 0, "withParen": 0, "withNumber": 0, "emptyAfterStrip": 0 },
  "buyer": { "unique": 0 },
  "blendSumMismatch": { "rows": 0, "examples": [{ "sum": 98, "count": 0 }] }
}
```

**`color` 와 `buyer` 는 건수만 담는다. 값을 담지 마라.** 공개 저장소다.
`construction.top` 과 `fiber.*` 의 이름은 담아도 된다. 일반 소재명이고 `CONSTRUCTIONS` 가 이미 공개 코드에 있다.

`sustainable` 은 위 14종 중 재생과 지속가능 성격인 것(`RECYCLED POLYESTER`, `RECYCLED COTTON`,
`REGENERATIVE COTTON`, `BCI COTTON`, `ORGANIC`, `SUPIMA`, `LENZING MODAL`, `PINEAPPLE`)의 행수다.
**이 목록을 코드에 상수로 두고 주석으로 근거를 적어라.**

### 자기 검증 (불변식)

**2026년 표와 맞추려 들지 마라.** 위 "틀렸던 가설 (1)" 을 읽어라. 대신 아래 불변식이 전부 맞아야 한다.

| 불변식 | 왜 |
|---|---|
| `fileCount === 107` | `aggregate.mjs` 와 같은 입력이다 |
| `rowCount === 91660` | 같은 입력, 같은 파서다. **다르면 파서가 틀린 것이다** |
| `construction.matched + construction.unmatched === rowCount` | 모든 행이 둘 중 하나다 |
| `fiber.parsedRows + fiber.failedRows === rowCount` | 같다 |
| `construction.matchRate >= 0.97` | 2026 표본에서 100.0% 였다. 9년이라도 크게 안 떨어진다. **0.97 밑이면 최장일치가 틀린 것이다** |
| `fiber.parsedRows === 78689` | **실측값이다.** 혼용률 문법 정정 절의 표와 같아야 한다 |
| `fiber.emptyRows === 12608` | 2018년 옛 양식이다 |
| `fiber.countMismatchRows === 351` | 비율과 성분 개수가 다른 행 |
| `fiber.parsedRows + fiber.emptyRows + fiber.countMismatchRows + fiber.failedRows === rowCount` | 네 갈래가 전부다. 합이 91,660 이다 |
| `fiber.failedRows === 12` | 나머지다. **이 넷이 다 맞아야 파서가 맞은 것이다** |
| `blendSumMismatch.rows === 290` | 비율 합이 100 이 아닌 행 |
| `fiber.corrected` 의 모든 `distance <= 2` **이고 `from.length >= 4`** | 문턱이다. 길이 조건을 빼지 마라 |
| `fiber.unknown` 의 모든 `distance >= 3` **또는 `name.length <= 3`** | 짧은 약어는 거리와 무관하게 남는다 |
| `width.normalizedUnique < width.rawUnique` | 공백만 걷어도 줄어야 한다 |
| `sustainable.byFiber` 합이 `sustainable.rows` 이상 | 한 행에 재생 소재가 둘일 수 있다 |

**`RECYCLED POLYESTER` 가 `sustainable.byFiber` 에서 1위여야 한다.**
**9년 전량으로 따로 세어 확인했다. 8,577행으로 2위(`RECYCLED COTTON` 641행)의 13배다.**
`sustainable.byFiber[0].count` 가 **7,000 이상**이어야 한다. 1위가 아니거나 그보다 적으면 별칭 추가나 혼용률 파싱이 안 먹은 것이다.

**[정정] 이 검사가 처음 실패한 것은 이 검사가 틀려서가 아니라 혼용률 파서가 0건을 내서였다.**
빈 결과에서는 위 불변식 중 여럿이 그냥 참이 된다. 그래서 파싱률 실측값을 불변식에 더했다.

**돌린 뒤 위를 전부 대조하고 결과를 보고해라. 하나라도 어긋나면 고치고 다시 돌려라. 두 번 고쳐도 안 맞으면 멈추고 보고해라.**

---

## 4. `src/data/gd-agg.ts`

`volume.json` 을 읽는 기존 `readJson` 을 그대로 쓴다. `GdVocab` 타입과 `loadGdVocab()` 만 더한다.
**기존 `GdVolume` 과 `loadGdVolume` 을 건드리지 마라.**

---

## 5. `src/routes/GdDataCenter.tsx` 에 「표기 현황」 섹션

기존 화면 **아래에** 섹션 하나를 더한다. **기존 차트 넷을 건드리지 마라.**
`vocab.json` 이 없거나 `null` 이면 그 섹션만 안 그린다. 화면 전체가 죽으면 안 된다.

담을 것 넷이다.

1. **KPI 네 칸.** 조직 매칭률, 혼용률 파싱률, 번수 파싱률, 재생 소재 비중.
2. **재생과 지속가능 소재 막대.** `sustainable.byFiber` 를 건수 내림차순으로. **이 화면의 중심이다.**
   "재생 비중이 얼마냐"에 답하는 것이 이 일의 목적이다.
3. **조직 상위 15종 막대.** `construction.top`.
4. **손봐야 할 것 표.** 교정된 오타(`fiber.corrected`), 모르는 섬유(`fiber.unknown`),
   비율 합이 안 맞는 행(`blendSumMismatch`), Color 와 Buyer 는 **건수만**.
   **Color 와 Buyer 자리에는 "사람이 한 번 봐야 하는 N종" 이라고만 적어라.** 값이 없으니 목록을 만들지 마라.

색과 모양은 기존 섹션을 따른다. 새 디자인 언어를 만들지 마라.

---

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 파일을 지우지 마라. 이번 작업에 삭제는 없다.
- 새 의존성을 깔지 마라. 편집거리는 직접 짜라.
- `tools/gd-mes/collect.mjs`, `normalize.mjs`, `upload.mjs`, `aggregate.mjs` 를 고치지 마라. 범위 밖이다.
- `src/data/constructions.ts` 를 고치지 마라. 닫힌 목록이고 작지 파서와 REQUEST 드롭다운이 같이 쓴다.
- `yarn-blend.ts` 에서 **더하기 말고는 아무것도 하지 마라.** 원가계산이 그 위에 선다.
- `public/data/archive.json` 과 `public/data/ledger` 아래를 열지 마라. 크다.
- `legacy/`, `legacy-vanilla/`, `backup/` 은 읽지 마라.
- MES 나 외부 서비스에 접속하지 마라. 자격증명이 필요한 명령을 돌리지 마라.
- 화면을 열어 확인하지 마라. 사용자가 본다.
- `npm run build` 는 모든 수정을 마친 뒤 한 번만 돌려라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정한 파일, 불변식 대조 결과, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.
