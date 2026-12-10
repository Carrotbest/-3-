# R482 GD 조직별 적정 중량 집계

상태: **미착수.** R481 이 깔아 둔 어휘층 위에 올린다. 집계 파일까지다. **화면은 이 지시서에 없다.**

## 하려는 일

Hanger Tag 9년치에서 **"이 조직, 이 혼용률, 이 게이지면 보통 몇 g/㎡ 가 나오는가"** 를 낸다.
덤으로 **"의뢰서에 적어 낸 중량대로 실제로 나오는가"** 를 함께 낸다.

산출물은 `public/data/gd-agg/weight.json` 하나다. 공개 저장소에 올라가는 정적 파일이다.

## 실측 전제. 다시 세지 마라

전부 2026-12-09 에 91,660행 전량으로 쟀다.

| 항목 | 값 |
|---|---|
| 전체 행 | 91,660 |
| `Finish Condition / g/㎡` 가 0 보다 큰 행 | 80,936 (88.3%) |
| `Standard / g/㎡` 가 0 보다 큰 행 | 91,660 (100%) |
| `Knitting M/C / Gauge` 가 0 보다 큰 행 | 69,015 (75.3%) |
| 조직 매칭 + 혼용률 파싱 + Finish 중량이 모두 되는 행 | **70,010 (76.4%)** |

**게이지는 바늘수 ÷ (실린더 지름 × π) 로 계산된 값이라 `23.35` 처럼 소수다.**
2640 ÷ (36 × π) = 23.34 이고 기록값이 23.35 다. 실측으로 확인했다.
그래서 **반올림해서 쓴다.** 반올림하면 14G~28G 에 99%가 모인다.
소수 그대로 키에 넣지 마라. 206종으로 흩어져 묶음이 산산조각 난다.

**혼용률 비율은 5% 단위로 반올림해서 쓴다.** 정확 비율과 비교해 쟀다.

| 묶음 키 | 묶음수 | 10건 이상 | 30건 이상 | 50건 이상 | 10건 이상이 덮는 행 |
|---|---|---|---|---|---|
| 조직+성분+정확비율+게이지 | 5,030 | 680 | 288 | 204 | 85.5% |
| **조직+성분+5%비율+게이지** | **3,845** | **638** | **289** | **210** | **88.7%** |
| 조직+성분+게이지 | 2,216 | 518 | 246 | 185 | 93.5% |
| 조직+성분 | 716 | 228 | 132 | 97 | 97.9% |

5% 반올림이 정확 비율보다 **큰 묶음이 더 많고 덮는 행도 많다.**
60/40 과 62/38 을 가르는 것은 중량에 뜻이 없다는 뜻이다.

## 조치 1. 사전 거울을 모듈 하나로 뺀다

지금 `tools/gd-mes/vocab-report.mjs` 안에 조직 목록 149개가 손으로 베껴져 있고,
별칭 사전은 R481 이 `yarn-blend.ts` 를 읽어 만들게 바꿨다. **새 집계 스크립트가 또 베끼면 셋이 된다.**

**`tools/gd-mes/vocab-mirror.mjs` 를 새로 만든다.** 저장소의 TS 두 개를 읽어 거울을 만든다.

내보낼 것.

```js
export const aliasByKey      // KEY대문자 -> 정규명대문자
export const fiberNames      // 정규명대문자 배열
export const constructions   // 조직명 배열. 긴 것부터 정렬해서 내보낸다
export function levenshtein(a, b)
export function normalizeText(value)
export function matchConstruction(raw)   // 최장일치. 없으면 null
export function resolveFiber(raw)        // 별칭 정확일치 -> 편집거리(길이4이상, 거리2이하) -> null
export function splitBlend(raw)
export function parseBlend(raw)
```

`yarn-blend.ts` 파싱은 **R481 이 `vocab-report.mjs` 에 넣은 코드를 그대로 옮긴다.** 새로 짜지 마라.
`constructions.ts` 는 `= [` 다음부터 처음 나오는 `]` 까지를 잘라 `"..."` 를 긁는다.
`readonly string[]` 의 대괄호에 걸리지 않게 **`= [` 를 기준점으로 삼아라.**

모듈 안에서 바로 검사한다. 하나라도 어긋나면 import 하는 쪽이 돌기 전에 멈춘다.

```js
if (constructions.length !== 149) throw new Error(`조직 ${constructions.length}`)
if (aliasByKey.size !== 57) throw new Error(`별칭 ${aliasByKey.size}`)
if (fiberNames.length !== 32) throw new Error(`정규명 ${fiberNames.length}`)
```

**`vocab-report.mjs` 를 이 모듈로 갈아끼운다.** 거기 있는 조직 목록 배열, 별칭 파싱,
`levenshtein`, `nearestFiber`, `splitBlend`, `parseBlend`, `matchConstruction` 중
모듈이 대신하는 것을 지운다. `sustainableFibers` 는 판단 목록이라 **그 파일에 남긴다.**

**갈아끼운 뒤 `vocab-report.mjs` 가 내는 `vocab.json` 이 지금과 글자 하나까지 같아야 한다.**
`generatedAt` 만 다르다. 이것이 이 조치의 회귀 검사다. 아래 검증 절차에 적어 두었다.

## 조치 2. `tools/gd-mes/weight-guide.mjs`

`aggregate.mjs` 와 `vocab-report.mjs` 의 CSV 읽기 방식을 따른다. 입력은
`tools/gd-mes/out/hangertag` 아래 CSV 107개다. **읽기만 한다. 고치거나 지우지 마라.**

### 쓰는 칼럼

머리말이 두 줄이고 `/` 로 이어 읽는다. 0부터 센 자리다.

| 자리 | 머리말 | 쓰임 |
|---|---|---|
| 5 | `Fabric` | 조직. `matchConstruction` 에 넣는다 |
| 6 | `Fabric Contents` | 혼용률. `parseBlend` 에 넣는다 |
| 8 | `Arrange No` | 행 판별에만 쓴다 |
| 14 | `Standard / g/㎡` | 의뢰 중량 |
| 20 | `Knitting M/C / Gauge` | 게이지 |
| 25 | `Loop Length / F` | 루프 길이 |
| 48 | `Finish Condition / Width` | 완성 폭 |
| 49 | `Finish Condition / g/㎡` | **완성 중량. 이것이 주인공이다** |

**`0.00` 은 측정하지 않았다는 뜻이다. 0 을 값으로 세지 마라.** `> 0` 인 것만 쓴다.

### 행 거르기

`Arrange No` 가 `/^GD\d{9}-\d{2}$/` 인 행만 센다. 그중 다음을 모두 만족해야 쓴다.

1. `Finish g/㎡` 가 0 보다 크다
2. `matchConstruction(Fabric)` 이 null 이 아니다
3. `parseBlend(Fabric Contents)` 가 null 이 아니다
4. 성분 전부가 `resolveFiber` 로 풀린다. 하나라도 null 이면 그 행을 버린다

**버린 행의 수를 이유별로 세어 보고서에 담아라.** 조용히 버리지 마라.

### 묶음 키 세 단

같은 행이 세 단 모두에 들어간다. 단마다 따로 센다.

| 단 | 키 | 비고 |
|---|---|---|
| `L1` | `조직 \| 성분5%비율 \| 게이지` | 가장 잘다 |
| `L2` | `조직 \| 성분 \| 게이지` | 비율을 버린다 |
| `L3` | `조직 \| 성분` | 게이지까지 버린다 |

- 성분은 **이름 오름차순으로 정렬해서** 잇는다. 순서가 다르면 같은 원단이 두 묶음이 된다.
- 5% 비율은 `Math.round(percent / 5) * 5` 다.
- 게이지 라벨은 0 보다 크면 `` `${Math.round(gauge)}G` `` 이고 아니면 `"게이지없음"` 이다.
- `성분5%비율` 은 `` `${name} ${pct5}` `` 를 `+` 로 잇는다. `성분` 은 이름만 `+` 로 잇는다.

### 묶음마다 담을 것

**표본이 10건 미만인 묶음은 파일에 넣지 않는다.** 건수조차 넣지 않는다.
3.4.2 표본 문턱이자 공개 저장소 규칙이다. 10건 미만은 특정 오더가 드러날 수 있다.

| 키 | 뜻 |
|---|---|
| `key` | 위 묶음 키 문자열 |
| `n` | 표본 수 |
| `band` | `"iqr"`, `"p20"`, `"p10"` 중 하나. 아래 규칙이 고른 것 |
| `gsm` | `{ lo, mid, hi }`. 중량 g/㎡ |
| `width` | 완성 폭 중앙값. 값이 있는 표본이 10건 미만이면 `null` |
| `loop` | 루프 길이 F 중앙값. 같은 규칙 |
| `spec` | `{ n, gapMid, within5 }`. 아래 설명 |

**`band` 규칙은 3.4.2 에서 이미 정한 것이다. 새로 만들지 마라.**

| 표본 수 | `band` | `lo` | `mid` | `hi` |
|---|---|---|---|---|
| 10~29 | `iqr` | p25 | 중앙값 | p75 |
| 30~49 | `p20` | p20 | 중앙값 | p80 |
| 50 이상 | `p10` | p10 | 중앙값 | p90 |

**분위수는 최근접 순위로 낮은 쪽을 쓴다.** 오름차순 배열 `v` 에서
`v[Math.floor((v.length - 1) * p)]` 다. **보간하지 마라.** 검증하는 쪽이 같은 식으로 센다.

`spec` 은 그 묶음 안에서 `Standard g/㎡` 와 `Finish g/㎡` 가 **둘 다 0 보다 큰** 행만 본다.

- `n` 그 표본 수
- `gapMid` `(Finish - Standard) / Standard × 100` 의 중앙값. 소수 첫째 자리까지
- `within5` 그 차이가 ±5% 안에 든 비율. 소수 첫째 자리까지

표본이 10건 미만이면 `spec` 을 `null` 로 둔다.

### 파일 맨 위에 전체 수치

```json
{
  "generatedAt": "...",
  "source": "MES031 Hanger Tag",
  "fileCount": 107,
  "rowCount": 91660,
  "usableRows": 70010,
  "dropped": { "noWeight": 0, "noConstruction": 0, "noBlend": 0, "unknownFiber": 0 },
  "overall": { "n": 0, "gapMid": 0, "within3": 0, "within5": 0, "heavier": 0 },
  "levels": { "L1": [], "L2": [], "L3": [] }
}
```

`dropped` 는 실제로 센 값을 넣는다. 위 0 은 자리표시다.
`overall` 은 전체에서 `Standard` 와 `Finish` 가 둘 다 있는 행으로 낸 값이다.
`heavier` 는 Finish 가 Standard 보다 무거운 행의 비율이다.

각 단의 배열은 **`n` 내림차순**으로 정렬한다. 같으면 `key` 오름차순이다.

### 숫자 자릿수

중량, 폭, 루프 길이는 **소수 첫째 자리까지** 반올림한다. 비율도 같다.
자릿수를 안 줄이면 파일이 쓸데없이 커진다.

## 조치 3. 불변식

`vocab-report.mjs` 와 같은 모양으로 `assertInvariant` 를 쓴다. 어긋나면 던지고 멈춘다.

```js
assertInvariant(report.fileCount === 107, `fileCount ${report.fileCount}`)
assertInvariant(report.rowCount === 91660, `rowCount ${report.rowCount}`)
assertInvariant(report.usableRows === 70010, `쓸 수 있는 행 ${report.usableRows}`)
assertInvariant(
  report.usableRows + report.dropped.noWeight + report.dropped.noConstruction
    + report.dropped.noBlend + report.dropped.unknownFiber === report.rowCount,
  "행 갈래 합계",
)
assertInvariant(report.dropped.noWeight === 10724, `중량없음 ${report.dropped.noWeight}`)
assertInvariant(report.dropped.noConstruction === 5, `조직불일치 ${report.dropped.noConstruction}`)
assertInvariant(report.dropped.noBlend === 10903, `혼용률실패 ${report.dropped.noBlend}`)
assertInvariant(report.dropped.unknownFiber === 18, `모르는섬유 ${report.dropped.unknownFiber}`)
assertInvariant(report.levels.L1.length === 638, `L1 ${report.levels.L1.length}`)
assertInvariant(report.levels.L2.length === 518, `L2 ${report.levels.L2.length}`)
assertInvariant(report.levels.L3.length === 228, `L3 ${report.levels.L3.length}`)
assertInvariant(report.levels.L1.every((g) => g.n >= 10), "L1 표본 문턱")
assertInvariant(report.levels.L2.every((g) => g.n >= 10), "L2 표본 문턱")
assertInvariant(report.levels.L3.every((g) => g.n >= 10), "L3 표본 문턱")
assertInvariant(report.levels.L1.every((g) => g.gsm.lo <= g.gsm.mid && g.gsm.mid <= g.gsm.hi), "L1 분위수 순서")
assertInvariant(report.levels.L3.reduce((sum, g) => sum + g.n, 0) >= report.levels.L1.reduce((sum, g) => sum + g.n, 0), "넓은 단이 더 많이 덮는다")
```

그리고 가장 큰 묶음 하나를 못으로 박는다. 실측값이다.

```js
const biggest = report.levels.L1[0]
assertInvariant(biggest.key === "Single Jersey|COTTON 100|23G", `최대 묶음 ${biggest.key}`)
assertInvariant(biggest.n === 2655, `최대 묶음 표본 ${biggest.n}`)
assertInvariant(biggest.gsm.mid === 150, `최대 묶음 중앙 중량 ${biggest.gsm.mid}`)
```

**위 숫자는 전부 추측이 아니라 2026-12-09 실측이다.**
버린 행 네 갈래는 **위에 적은 1, 2, 3, 4 순서로 걸렀을 때의 값이다.**
순서를 바꾸면 합계는 같아도 갈래별 수가 달라진다. 순서를 지켜라.
`Single Jersey|COTTON 100|23G` 2,655건의 p10 은 138.5, 중앙은 150, p90 은 185 였다.

**어긋나면 불변식 숫자를 고쳐서 통과시키지 마라.** 멈추고 실제 숫자를 보고해라.

## 검증

순서대로 한 번씩만 돌린다.

```
node tools/gd-mes/vocab-report.mjs
node tools/gd-mes/weight-guide.mjs
npm run build
```

**첫 줄이 회귀 검사다.** 조치 1로 모듈을 갈아끼운 뒤에도 요약 JSON 이 아래와 같아야 한다.

| 값 | 그대로여야 하는 수 |
|---|---|
| `rowCount` | 91660 |
| `construction.matchRate` | 100 |
| `fiber.parsedRows` | 78689 |
| `fiber.componentCount` | 154733 |
| `fiber.aliasedCount` | 9 |
| `fiber.correctedCount` | 67 |
| `fiber.unknownCount` | 3 |
| `sustainable.rows` | 8915 |

**하나라도 움직이면 모듈을 잘못 옮긴 것이다.** 고쳐서 맞추지 말고 멈추고 보고해라.

`npm run build` 가 PowerShell 실행 정책에 막히면 `npm.cmd run build` 로 한 번 더 시도해라.
그것도 막히면 빌드만 건너뛰고 그 사실을 보고해라. 다른 검증은 모두 마쳐라.

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- **지금 다른 사람이 같은 폴더에서 COST SHEET 를 고치고 있다.**
  `src/components/dd/CostSheetDialog.tsx`, `CostSheetPrintSheet.tsx`,
  `src/data/cost-export.ts`, `src/data/fabric-cost.ts` 를 **열지도 고치지도 마라.**
- 화면이나 라우트를 만들지 마라. 이번은 집계 파일까지다.
- 이 저장소는 공개 저장소다. 바이어명, 스타일 번호, 컬러명, 작지번호, 단가, 협력사명을
  `weight.json` 에 넣지 마라. 조직명과 섬유명과 수치만 넣는다.
- 표본 10건 미만 묶음을 파일에 넣지 마라.
- `tools/gd-mes/out/` 아래 CSV 를 고치거나 지우지 마라.
- `public/data/archive.json`, `hangertag.json` 은 크니 열지 마라.
- `legacy/`, `legacy-vanilla/`, `backup/`, `share/` 는 읽지 않는다.
- MES 나 RDDA 에 로그인하지 마라. 자격증명이 필요한 명령을 돌리지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정한 파일, 두 스크립트의 요약 출력, 빌드 결과, 판단이 필요한 지점만.
  바꾼 코드를 다시 붙이지 마라.
