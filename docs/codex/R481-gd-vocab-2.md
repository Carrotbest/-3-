# R481 GD 표기 사전 2차

상태: **미착수.** R479 가 깔아 둔 어휘층 위에 올린다. R479 산출물은 그대로 두고 고치기만 한다.

## 한 줄 요약

`FIBER_ALIASES` 에 이미 들어 있는 별칭 48개를 GD 교정 함수가 **쓰지 않고 있다.**
키를 안 보고 값만 본다. 그래서 사전이 아는 말 737행을 모른다고 적었다.

## 틀렸던 가설. 다시 시도하지 말 것

**가설: `CD` 395행, `SPAN` 178행, `CM` 70행, `POLY` 67행, `ELASTANE` 27행은 뜻 모르는 약어다.**

**틀렸다.** 다섯 다 `src/data/yarn-blend.ts` 의 `FIBER_ALIASES` 에 키로 들어 있다.

| 표기 | 행수 | 사전이 말하는 뜻 |
|---|---|---|
| `CD` | 395 | Cotton (카드사) |
| `SPAN` | 178 | Spandex |
| `CM` | 70 | Cotton (코마사) |
| `POLY` | 67 | Polyester |
| `ELASTANE` | 27 | Spandex |

원인은 `src/data/gd-vocab.ts` 의 `correctFiberName` 이다.
`fiberNames` 를 `Object.values(FIBER_ALIASES)` 로 만들어 **값만 편집거리로 재고 키는 보지 않는다.**
`CD` 에서 `COTTON` 은 편집거리 5 라 영영 안 닿는다. 길이 조건과 무관한 별개 문제다.

**사전에 뜻을 물어 넣는 작업이 아니다. 이미 있는 사전을 쓰게 만드는 작업이다.**
새 뜻을 짐작해서 넣지 마라.

**별칭 키 중 값과 다른 것이 21개인데 데이터에 실제로 나오는 것은 위 다섯뿐이다.**
`LYCRA` 와 `POLYAMIDE` 는 91,660행 어디에도 없다. 두 글자 키(`T`, `C`, `SP` 등)도 없다.
실측으로 확인했으니 다시 세지 마라.

## 고칠 파일

| 파일 | 조치 |
|---|---|
| `src/data/gd-vocab.ts` | `correctFiberName` 에 별칭 키 정확일치를 편집거리보다 **앞에** 둔다 |
| `tools/gd-mes/vocab-report.mjs` | 손으로 베낀 `fiberNames` 배열을 지우고 `yarn-blend.ts` 를 읽어 만든다. 네 번째 갈래 `aliased` 를 만든다. 불변식을 아래 표로 바꾼다 |
| `src/data/yarn-blend.ts` | `FIBER_ALIASES` 에 9개를 더한다. 지우지 않는다 |

다른 파일은 손대지 마라.

## 조치 1. `correctFiberName` 이 키를 먼저 본다

`src/data/gd-vocab.ts` 현재 코드다.

```ts
const fiberNames = [...new Set(Object.values(FIBER_ALIASES))]

export function correctFiberName(raw: string): string | null {
  const text = normalizeText(raw)
  if (!text) return ""
  const upper = text.toLocaleUpperCase("en-US")
  let nearest: string | null = null
  let nearestDistance = Number.POSITIVE_INFINITY
  for (const name of fiberNames) {
    const distance = levenshtein(upper, name.toLocaleUpperCase("en-US"))
    if (distance < nearestDistance) {
      nearest = name
      nearestDistance = distance
    }
  }
  return nearestDistance === 0 || (upper.length >= 4 && nearestDistance <= 2) ? nearest : null
}
```

`fiberNames` 선언 바로 아래에 별칭 색인을 만들고, `upper` 를 만든 직후에 그것을 먼저 본다.

```ts
const aliasByKey = new Map(
  Object.entries(FIBER_ALIASES).map(([key, name]) => [key.toLocaleUpperCase("en-US"), name]),
)
```

```ts
  const upper = text.toLocaleUpperCase("en-US")
  // 사전에 그 표기가 있으면 그것이 답이다. 편집거리로 다시 재지 않는다.
  // CD 에서 COTTON 은 거리 5 라 편집거리로는 영영 안 닿는다.
  const alias = aliasByKey.get(upper)
  if (alias) return alias
```

**길이 조건을 여기에 걸지 마라.** 길이 조건은 편집거리가 엉뚱한 말을 끌어오는 것을 막는 장치다.
정확일치에는 끌어올 것이 없다. `CD` 두 글자가 `Cotton` 인 것은 팀이 정한 값이다.

**편집거리 쪽 코드는 한 글자도 고치지 마라.** 길이 4 조건과 거리 2 조건 그대로다.

## 조치 2. `vocab-report.mjs` 가 사전을 베끼지 않는다

지금 35~40행에 `fiberNames` 가 손으로 베껴져 있다. **그 배열을 지운다.**
대신 `src/data/yarn-blend.ts` 를 읽어 `FIBER_ALIASES` 블록을 긁는다.

```js
const yarnBlendFile = path.resolve(scriptDir, "..", "..", "src", "data", "yarn-blend.ts")
const yarnBlendSource = await readFile(yarnBlendFile, "utf8")
const aliasBlock = yarnBlendSource.slice(
  yarnBlendSource.indexOf("FIBER_ALIASES"),
  yarnBlendSource.indexOf("FTC_LABEL_NAME"),
)
const aliasByKey = new Map()
for (const match of aliasBlock.matchAll(/(?:"([^"]+)"|([A-Za-z][A-Za-z ]*))\s*:\s*"([^"]+)"/g)) {
  const key = (match[1] ?? match[2]).trim()
  if (key === "FIBER_ALIASES") continue
  aliasByKey.set(key.toLocaleUpperCase("en-US"), match[3].toLocaleUpperCase("en-US"))
}
const fiberNames = [...new Set(aliasByKey.values())]
```

**이 파일이 내는 섬유명은 지금 전부 대문자다. 그 표기를 바꾸지 마라.**
`yarn-blend.ts` 의 값은 `Cotton` 꼴이라 반드시 대문자로 올려서 담는다.
바꾸면 `sustainableFibers` 집합과 공개 JSON 표기가 통째로 어긋난다.

`sustainableFibers` 는 손으로 정한 판단 목록이라 **그대로 둔다. 파싱 대상이 아니다.**

읽기가 실패하거나 파싱 결과가 비면 조용히 넘어가지 말고 즉시 멈춘다. 아래 불변식이 그 자리다.

## 조치 3. 네 번째 갈래 `aliased`

지금 성분 하나는 `known`, `corrected`, `unknown` 셋 중 하나로 간다.
별칭 적중은 셋 중 어디에도 맞지 않는다. 오타가 아니고 정규명 정확일치도 아니다.

**`aliased` 를 만든다.** 268~281행 루프에서 `nearestFiber` 보다 **앞에** 판정한다.

```js
    for (const component of blend) {
      componentCount += 1
      const alias = aliasByKey.get(component.raw)
      if (alias && alias !== component.raw) {
        increment(aliasedFibers, `${component.raw}\u0000${alias}`)
        if (sustainableFibers.has(alias)) sustainableInRow.add(alias)
        continue
      }
      const { nearest, distance } = nearestFiber(component.raw)
      // 아래는 그대로
```

`alias !== component.raw` 조건을 빼지 마라. `COTTON` 처럼 키와 값이 같은 표기는
지금처럼 `known` 에 남아야 한다. 빼면 정확일치 건이 통째로 `aliased` 로 옮겨 가 숫자가 뒤집힌다.

`componentCount` 는 루프 맨 앞에서 올리는 새 변수다. 0 으로 초기화한다.

보고서에 담는다. `corrected` 와 같은 모양으로 `{ from, to, count }` 이고 count 내림차순이다.
공개 거르개 `publishableFiberName` 을 `from` 에 똑같이 걸고, 걸린 것의 count 는 `withheld` 에 더한다.

```js
  fiber: {
    ...
    known: sortedCounts(knownFibers),
    aliased: publicAliased,
    corrected: publicCorrected,
    unknown: publicUnknown,
    componentCount,
    withheld,
  },
```

콘솔 요약에도 `aliasedCount: report.fiber.aliased.length` 를 `correctedCount` 앞에 넣는다.

## 조치 4. `FIBER_ALIASES` 에 9개를 더한다

`src/data/yarn-blend.ts` 의 `FIBER_ALIASES` **맨 끝**, `"lenzing modal"` 줄 다음에 더한다.
**기존 줄을 고치거나 지우지 마라. 더하기만 한다.**

```ts
  "micro acrylic": "Micro Acrylic",
  "organic cotton": "Organic Cotton",
  cashmere: "Cashmere",
  silk: "Silk",
  "bamboo rayon": "Bamboo Rayon",
  "polyester recycled": "Recycled Polyester",
  "recycled poly": "Recycled Polyester",
  "normal polyester": "Polyester",
  "birla micro modal": "Micro Modal",
```

앞 다섯은 **새 정규명**이다. 사전에 없던 섬유라 제 이름으로 선다.
뒤 넷은 **이미 있는 이름의 다른 표기**다. 새 값을 만들지 않는다.

| 표기 | 행수 | 가는 곳 | 근거 |
|---|---|---|---|
| `MICRO ACRYLIC` | 51 | Micro Acrylic (신규) | 사전에 없던 섬유 |
| `ORGANIC COTTON` | 10 | Organic Cotton (신규) | 기존 `Organic` 과 다른 말이다 |
| `CASHMERE` | 6 | Cashmere (신규) | 사전에 없던 섬유 |
| `SILK` | 4 | Silk (신규) | 사전에 없던 섬유 |
| `BAMBOO RAYON` | 2 | Bamboo Rayon (신규) | 사전에 없던 섬유 |
| `POLYESTER RECYCLED` | 4 | Recycled Polyester | 어순만 뒤집힌 같은 말 |
| `RECYCLED POLY` | 2 | Recycled Polyester | 줄임 표기 |
| `NORMAL POLYESTER` | 1 | Polyester | `NORMAL` 은 수식어다 |
| `BIRLA MICRO MODAL` | 1 | Micro Modal | `BIRLA` 는 생산사 이름이다 |

**중복 키가 생기면 안 된다.** 더하기 전에 같은 키가 이미 있는지 확인해라.

**다음 셋은 일부러 넣지 않는다. 넣지 마라.**

| 표기 | 행수 | 이유 |
|---|---|---|
| `RECYCLED` | 11 | 무엇이 재생인지 적혀 있지 않다 |
| `PO` | 1 | 두 글자다. Polyester 인지 알 수 없다 |
| `SPA` | 1 | 세 글자다. Spandex 인지 알 수 없다 |

## 조치 5. 지속가능 목록에 한 줄

`tools/gd-mes/vocab-report.mjs` 의 `sustainableFibers` 에 `"ORGANIC COTTON"` 을 더한다.
`"ORGANIC"` 은 이미 있다. 그 줄을 지우지 마라. 둘은 다른 표기다.

**`MICRO ACRYLIC`, `CASHMERE`, `SILK`, `BAMBOO RAYON`, `PIMA` 는 넣지 마라.**
재생도 인증도 아니다.

## 조치 6. 불변식

기존 16개는 **숫자까지 그대로 둔다.** 아래를 더한다.

```js
assertInvariant(aliasByKey.size === 57, `별칭 키 ${aliasByKey.size}`)
assertInvariant(fiberNames.length === 32, `정규명 ${fiberNames.length}`)
assertInvariant(report.fiber.componentCount === 154733, `성분 등장 ${report.fiber.componentCount}`)
```

그리고 네 갈래가 하나도 새지 않는지 본다. 이것이 이번 작업의 핵심 검사다.

```js
const bucketSum = report.fiber.known.reduce((sum, item) => sum + item.count, 0)
  + report.fiber.aliased.reduce((sum, item) => sum + item.count, 0)
  + report.fiber.corrected.reduce((sum, item) => sum + item.count, 0)
  + report.fiber.unknown.reduce((sum, item) => sum + item.count, 0)
  + report.fiber.withheld
assertInvariant(bucketSum === report.fiber.componentCount, `갈래 합계 ${bucketSum}`)
```

마지막으로 이번 변경이 실제로 먹었는지 본다.

```js
assertInvariant(report.fiber.aliased.reduce((sum, item) => sum + item.count, 0) === 745, "별칭 적중 행수")
assertInvariant(report.fiber.unknown.length === 3, `남은 미지 ${report.fiber.unknown.length}종`)
assertInvariant(report.fiber.unknown.reduce((sum, item) => sum + item.count, 0) === 13, "남은 미지 행수")
assertInvariant(report.fiber.corrected.length === 67, `오타 교정 ${report.fiber.corrected.length}종`)
assertInvariant(report.sustainable.rows >= 8899 && report.sustainable.rows <= 8915, `지속가능 행수 ${report.sustainable.rows}`)
```

**오타 교정 67종이 그대로여야 한다는 것은 실측으로 확인했다.**
새로 더하는 정규명 다섯과 기존 교정 67종을 전부 맞대어 쟀다.
더 가까워지는 건이 하나도 없다. 67 이 변하면 무언가 잘못 고친 것이다.

**지속가능 행수는 범위로 둔다.** `ORGANIC COTTON` 10행과 재생 폴리에스터 별칭 6행이 더해지는데,
그 행에 이미 다른 재생 소재가 들어 있으면 행은 이미 세어져 있다. 그래서 위로 16행까지만 열어 둔다.

**745 와 3 과 13 은 추측이 아니라 산술이다.** 지금 미지 831행이
별칭 745 + 새 정규명 73 + 남을 것 13 으로 갈린다(745 + 73 + 13 = 831).

**이 숫자가 어긋나면 불변식을 고쳐서 통과시키지 마라.** 멈추고 실제 숫자를 보고해라.
어긋났다는 것은 예상하지 못한 상호작용이 있다는 뜻이고, 그것이 알아야 할 전부다.

## 검증

```
node tools/gd-mes/vocab-report.mjs
```

성공하면 불변식이 하나도 안 터지고 요약 JSON 이 나온다. 다음이 **반드시 그대로여야 한다.**

| 값 | 그대로여야 하는 수 |
|---|---|
| `rowCount` | 91660 |
| `construction.matchRate` | 100 |
| `fiber.parsedRows` | 78689 |
| `fiber.emptyRows` | 12608 |
| `fiber.countMismatchRows` | 351 |
| `fiber.failedRows` | 12 |
| `blendSumMismatch` | 290 |
| `sustainable.top` | `RECYCLED POLYESTER` 8592 |

**혼용률 파서를 건드리지 않았으므로 이 여덟은 움직일 이유가 없다.** 움직이면 잘못 고친 것이다.

바뀌어야 하는 것은 셋이다. `correctedCount` 67 그대로, `unknownCount` 17 에서 **3**,
`sustainable.rows` 8899 에서 **늘어난다**(`ORGANIC COTTON` 10행과 재생 폴리에스터 별칭 6행이 더해진다).

그다음 빌드를 **한 번만** 돌린다.

```
npm run build
```

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터 값, 단가, 협력사명, 바이어명, 개인 메일, MES 주소와 계정을 코드나 문서에 넣지 마라.
- `FIBER_ALIASES` 에서 **지우지 마라.** 원가계산이 같은 사전을 쓴다. 더하기만 한다.
- 편집거리 쪽 길이 4 조건과 거리 2 조건을 고치지 마라.
- 불변식 숫자를 결과에 맞춰 고치지 마라. 어긋나면 멈추고 보고해라.
- `tools/gd-mes/out/` 아래 CSV 를 고치거나 지우지 마라. 읽기만 한다.
- `public/data/archive.json`, `hangertag.json` 은 크니 열지 마라.
- `legacy/`, `legacy-vanilla/`, `backup/`, `share/` 는 읽지 않는다.
- MES 나 RDDA 에 로그인하지 마라. 자격증명이 필요한 명령을 돌리지 마라.
- `npm run build` 는 모든 수정을 마친 뒤 한 번만 돌려라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 요약 JSON 전문, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.
