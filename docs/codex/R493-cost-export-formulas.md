# R493 원가계산서 엑셀에 수식을 걸고 표를 다듬는다

상태: 구현 완료, 화면 확인 대기. 조사와 설계는 끝났고 수치 기준값도 실측으로 확인했다.

대상 파일은 둘뿐이다.

| 파일 | 조치 |
|---|---|
| `src/data/fabric-cost.ts` | 상수 셋과 단위 환산 함수 둘을 `export` 로 바꾼다. 계산 로직은 한 글자도 고치지 않는다. |
| `src/data/cost-export.ts` | 값만 쓰던 자리에 수식을 건다. 표의 빠진 선을 메운다. 소계 loss 서식을 바로잡는다. |

다른 파일은 열지 않는다. 화면 쪽(`CostSheetDialog.tsx`)은 이번 지시서 대상이 아니다.

## 배경

`cost-export.ts` 는 원가계산서를 엑셀로 내보낸다. 서식은 `public/templates/cost-sheet-form.json` 에 원본 양식에서 떠낸 그대로 들어 있고, 지금은 계산된 **값만** 적는다. 받은 사람이 엑셀에서 단가나 loss 를 고쳐도 결과가 안 따라 움직인다.

이번에 그 칸들을 수식으로 바꾼다. 계산식은 `src/data/fabric-cost.ts` 의 `computeFabricCost` 가 이미 검증된 기준값으로 돌고 있다. **그 식을 셀 참조로 옮기는 일이다. 식을 새로 추정하지 마라.**

### 틀렸던 가설. 다시 시도하지 말 것

- **`÷(1-loss)` 가 아니다.** 누적 마크업이라 `×(1+loss)` 다. 원본 `6085.xlsx` 구조가 그렇다.
- **공정료에 비중을 배분하지 마라.** 공정료는 그룹과 무관하게 원단 전체 중량에 곱한다. 2026-10-01 에 비중 배분을 넣었다가 되돌렸다(R271 폐기, R272 확정). 아래 회귀값 2번이 이것을 잡아낸다.
- **원사 그룹 loss 는 체크된 원사에만 걸린다.** 편직, 염색, 기타 loss 는 전부 걸린다. `computeFabricCost` 의 `yarnValues` 게이트가 그 자리다.
- **공정 행 순서가 금액을 바꾼다.** `feeValues` 가 각 공정료에 자기보다 **뒤에 있는** 공정들의 loss 를 전부 곱한다. 수식도 그 순서를 그대로 따라야 한다. 엑셀 시트의 줄 순서가 아니라 `input.fees` 배열 순서다.

## 1. `src/data/fabric-cost.ts` 에서 내보내기

지금 모듈 안에만 있는 것 다섯을 `export` 로 바꾼다. 값과 본문은 그대로 둔다.

```ts
export const AREA_FACTOR = 1.3935
export const KG_PER_BALE = 181.44
export const LB_PER_KG = 2.2046

export function yarnPricePerKg(price: number, unit: YarnPriceUnit, fxRate: number): number { /* 그대로 */ }

export function feeRatePerKg(rate: number, unit: FeeUnit, fxRate: number, grPerYd: number): number { /* 그대로 */ }
```

`cost-export.ts` 가 같은 환산을 다시 적지 않게 하려는 것이다. 숫자를 복사해 두면 한쪽만 고쳐져 어긋난다.

## 2. `src/data/cost-export.ts`

### 2-1. 파일 머리 주석을 고친다

13~15행의 "**수식은 넣지 않는다**" 문단을 지우고 아래로 바꾼다.

```
 * **수식을 건다**(R493, 2026-12-11 요구). 받은 사람이 단가나 loss 를 고치면
 * 결과가 따라 움직여야 한다. 식은 `fabric-cost.ts` 의 `computeFabricCost` 를 셀 참조로
 * 옮긴 것이다. **새로 추정한 식을 넣지 말 것.** 누적 마크업이며 `×(1+loss)` 다.
 * 수식 칸에는 계산 결과도 같이 넣는다(`{ formula, result }`). 엑셀이 다시 계산하기
 * 전에도 숫자가 보인다.
 *
 * **양식 칸이 모자라 빠진 줄이 있으면 수식을 걸지 않는다**(`live` 판정). 합계 수식은
 * 시트에 있는 줄만 더하므로 빠진 줄만큼 총액이 웹 화면과 어긋난다. 그 때는 지금까지처럼
 * 계산된 값만 적는다.
```

### 2-2. import 를 값 import 로 바꾼다

```ts
import { AREA_FACTOR, feeRatePerKg, KG_PER_BALE, LB_PER_KG, yarnFeeBasis, yarnPricePerKg, type FeeGroup } from "./fabric-cost"
```

(지금은 `import type { FeeGroup } from "./fabric-cost"` 한 줄이다.)

### 2-3. 워크북을 만든 직후에 한 줄 더한다

```ts
  // 엑셀이 열자마자 수식을 다시 계산하게 한다. 캐시 결과와 화면이 어긋나지 않는다.
  workbook.calcProperties.fullCalcOnLoad = true
```

### 2-4. 표의 빠진 선을 메운다

`applyStyles()` 호출 **바로 다음**, `for (const entry of template.cells) if (entry.length > 2) ...` 줄 **앞**에 아래를 넣는다. 병합(`sheet.mergeCells`)보다 반드시 앞이다.

```ts
  /**
   * 표가 표로 보이게 데이터 줄의 빠진 선만 메운다.
   *
   * 원본 양식 자체가 투입% 칸(J)과 Price+Loss 칸(K)의 가로선을 빠뜨리고 있어 그대로
   * 떠내면 숫자가 허공에 뜬다. **이미 있는 선은 건드리지 않는다.** 원본의 굵기와 색이
   * 자리마다 다른데 덮으면 그 구분이 사라진다. 병합 칸은 `mergeBorders` 가 병합 뒤에
   * 다시 입히므로 여기서 손대도 그쪽이 이긴다.
   */
  const GRID_ROWS = [
    ...SLOTS.yarn, 15,
    ...SLOTS.yarnDye, 19, ...SLOTS.knitting, 22, ...SLOTS.dyeing, 25, ...SLOTS.other, 32,
    33, 34, 35, 36, 40,
  ]
  const GRID_COLS = ["C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N"]
  const THIN = { style: "thin" as const, color: { argb: "FF333333" } }
  for (const row of GRID_ROWS) {
    for (const column of GRID_COLS) {
      const cell = sheet.getCell(`${column}${row}`)
      const box = cell.border ?? {}
      cell.border = { top: box.top ?? THIN, bottom: box.bottom ?? THIN, left: box.left ?? THIN, right: box.right ?? THIN }
    }
  }
```

**열 너비는 손대지 마라.** `template.cols` 가 원본 값이다. 머리글 음영과 글꼴도 그대로 둔다. 이미 원본에서 떠낸 것이 들어 있다.

### 2-5. 값 쓰는 블록을 수식 블록으로 바꾼다

`const { input, result } = doc.sheet` 부터 `put("K43", ...)` 까지를 아래로 통째로 갈아 끼운다. `if (doc.note?.trim()) ...` 아래 세 줄은 그대로 둔다.

```ts
  const { input, result } = doc.sheet
  const lines = result.lines
  const put = (ref: string, value: string | number | Date | null | undefined) => {
    if (value === null || value === undefined || value === "") return
    sheet.getCell(ref).value = value as string | number | Date
  }
  /** 수식 칸. 결과값도 같이 넣어 엑셀이 다시 계산하기 전에도 숫자가 보인다. */
  const putFormula = (ref: string, formula: string, value: number) => {
    sheet.getCell(ref).value = { formula, result: Number.isFinite(value) ? value : 0 }
  }

  /*
   * 자리부터 모두 정한다. 원사 수식이 공정 줄의 loss 칸을 가리키고 공정 수식이 자기보다
   * 뒤에 있는 공정의 loss 칸을 가리키므로, 한 칸이라도 쓰기 전에 어느 공정이 몇 행인지
   * 다 알고 있어야 한다.
   */
  const yarnSlots = SLOTS.yarn
  const yarns = input.yarns.slice(0, yarnSlots.length)
  /** 공정. 묶음마다 양식의 자리와 소계 줄이 정해져 있다. */
  const SUBTOTAL: Record<FeeGroup, { rows: number[]; loss: string; sum: string }> = {
    yarnDye: { rows: SLOTS.yarnDye, loss: "J19", sum: "K19" },
    knitting: { rows: SLOTS.knitting, loss: "J22", sum: "K22" },
    dyeing: { rows: SLOTS.dyeing, loss: "J25", sum: "K25" },
    other: { rows: SLOTS.other, loss: "J32", sum: "K32" },
  }
  const groupItems = (group: FeeGroup) => input.fees
    .map((fee, index) => ({ fee, index, line: lines[input.yarns.length + index] }))
    .filter((item) => item.fee.group === group)
  /** `input.fees` 인덱스 -> 엑셀 행. 양식에 자리가 없어 빠진 공정은 들어가지 않는다. */
  const feeRowAt = new Map<number, number>()
  let dropped = input.yarns.length - yarns.length
  for (const group of Object.keys(SUBTOTAL) as FeeGroup[]) {
    const slot = SUBTOTAL[group]
    const all = groupItems(group)
    const items = all.slice(0, slot.rows.length)
    dropped += all.length - items.length
    items.forEach((item, at) => feeRowAt.set(item.index, slot.rows[at]))
  }
  /*
   * 수식을 걸어도 되는가. 빠진 줄이 하나라도 있으면 합계 수식이 그만큼 적게 더해
   * 웹 화면과 총액이 갈린다. 환율이나 gr/yd 가 0 이면 나누기가 터진다. 그 때는 값만 적는다.
   */
  const live = dropped === 0 && input.fxRate > 0 && result.grPerYd > 0

  /* 머리 */
  put("E2", new Date(doc.at))
  put("L2", input.fxRate)
  put("E3", doc.buyer)
  put("L3", doc.owner)
  put("E4", doc.styleNo)
  put("E5", doc.storageNo ?? "")
  put("E6", doc.flNo)
  put("E7", [doc.construction, doc.blend?.labelText].filter(Boolean).join("   "))
  put("J5", input.gsm)
  put("L5", input.widthInch)
  // gr/yd = ROUND(gsm × 1.3935 × 폭inch ÷ 60). computeFabricCost 의 grPerYd 와 같은 식이다.
  if (live) putFormula("M5", `ROUND(J5*${AREA_FACTOR}*L5/60,0)`, result.grPerYd)
  else put("M5", Math.round(result.grPerYd))

  /*
   * 원사.
   * H 는 $/kg 환산 칸이다. Ring($/bale), Lbs($/lb) 로 들어온 단가도 여기서 kg 으로 모으고
   * I 와 K 가 H 를 본다. 그래서 F 나 G 를 고치면 결과가 따라 움직인다.
   * I = H × 이 원사에 걸리는 loss 전부. K = I × 투입% ÷ 100.
   */
  yarns.forEach((yarn, index) => {
    const row = yarnSlots[index]
    const line = lines[index]
    put(`D${row}`, yarn.name)
    const column = PRICE_COLUMN[yarn.priceUnit] ?? null
    if (column) put(`${column}${row}`, yarn.price)
    const perKg = yarnPricePerKg(yarn.price, yarn.priceUnit, input.fxRate)
    if (yarn.priceUnit === "USD/kg") put(`H${row}`, yarn.price)
    else if (!live) put(`H${row}`, perKg)
    else if (yarn.priceUnit === "USD/bale") putFormula(`H${row}`, `F${row}/${KG_PER_BALE}`, perKg)
    else if (yarn.priceUnit === "USD/lb") putFormula(`H${row}`, `G${row}*${LB_PER_KG}`, perKg)
    // 원화 원사 단가는 양식에 칸이 없다. 금액을 수식 안에 두어 환율만이라도 따라가게 한다.
    else putFormula(`H${row}`, `${yarn.price}/$L$2`, perKg)

    // 원사 그룹 공정(선염, 연사, 인팅)은 그 원사에 체크가 있을 때만 걸린다.
    // 편직, 염색, 기타는 전부 걸린다. computeFabricCost 의 yarnValues 게이트와 같은 판정이다.
    const factors: string[] = []
    let downstream = 1
    input.fees.forEach((fee, feeIndex) => {
      if (fee.group === "yarnDye") {
        const flagged = yarnFeeBasis(fee) === "twist" ? yarn.twisted : yarn.yarnDyed
        if (!flagged) return
      }
      downstream *= 1 + fee.loss / 100
      const feeRow = feeRowAt.get(feeIndex)
      if (feeRow) factors.push(`(1+J${feeRow}/100)`)
    })
    if (live) putFormula(`I${row}`, [`H${row}`, ...factors].join("*"), perKg * downstream)
    else put(`I${row}`, line?.perKg != null && yarn.ratio ? line.perKg / (yarn.ratio / 100) : null)
    put(`J${row}`, yarn.ratio)
    if (live) putFormula(`K${row}`, `I${row}*J${row}/100`, line?.perKg ?? 0)
    else put(`K${row}`, line?.perKg ?? 0)
    put(`L${row}`, [yarn.yarnDyed ? "선염" : "", yarn.twisted ? "연사" : ""].filter(Boolean).join(", "))
  })
  const yarnFirst = yarnSlots[0]
  const yarnLast = yarnSlots[yarnSlots.length - 1]
  const ratioTotal = yarns.reduce((sum, yarn) => sum + yarn.ratio, 0)
  const yarnTotal = yarns.reduce((sum, _yarn, index) => sum + (lines[index]?.perKg ?? 0), 0)
  if (live) {
    putFormula("J15", `SUM(J${yarnFirst}:J${yarnLast})`, ratioTotal)
    putFormula("K15", `SUM(K${yarnFirst}:K${yarnLast})`, yarnTotal)
  } else {
    put("J15", ratioTotal)
    put("K15", yarnTotal)
  }

  /*
   * 공정.
   * I 는 $/kg 칸이다. 원화 단가는 양식 머리글이 "원화단가" 인 M 칸에 그대로 두고 I 가
   * 거기서 환산한다. K = I × 자기보다 **뒤에 있는** 공정들의 loss 전부. 자기 loss 는 안 먹는다.
   * computeFabricCost 의 feeValues 와 같다. 시트의 줄 순서가 아니라 input.fees 순서다.
   */
  for (const group of Object.keys(SUBTOTAL) as FeeGroup[]) {
    const slot = SUBTOTAL[group]
    const items = groupItems(group).slice(0, slot.rows.length)
    items.forEach((item) => {
      const row = feeRowAt.get(item.index)
      if (!row) return
      put(`D${row}`, [item.fee.label, item.fee.remark].filter(Boolean).join(" ,  "))
      const ratePerKg = feeRatePerKg(item.fee.rate, item.fee.unit, input.fxRate, result.grPerYd)
      if (item.fee.unit === "KRW/kg" || item.fee.unit === "KRW/yd") put(`M${row}`, item.fee.rate)
      if (!live) put(`I${row}`, ratePerKg)
      else if (item.fee.unit === "KRW/kg") putFormula(`I${row}`, `M${row}/$L$2`, ratePerKg)
      else if (item.fee.unit === "KRW/yd") putFormula(`I${row}`, `M${row}/$L$2/$M$5*1000`, ratePerKg)
      else if (item.fee.unit === "USD/yd") putFormula(`I${row}`, `${item.fee.rate}/$M$5*1000`, ratePerKg)
      else put(`I${row}`, item.fee.rate)
      put(`J${row}`, item.fee.loss)
      const later: string[] = []
      input.fees.forEach((_fee, feeIndex) => {
        if (feeIndex <= item.index) return
        const feeRow = feeRowAt.get(feeIndex)
        if (feeRow) later.push(`(1+J${feeRow}/100)`)
      })
      if (live) putFormula(`K${row}`, [`I${row}`, ...later].join("*"), item.line?.perKg ?? 0)
      else put(`K${row}`, item.line?.perKg ?? 0)
      put(`L${row}`, item.fee.mill ?? "")
    })
    const lossSum = items.reduce((sum, item) => sum + item.fee.loss, 0)
    const feeSum = items.reduce((sum, item) => sum + (item.line?.perKg ?? 0), 0)
    const first = slot.rows[0]
    const last = slot.rows[slot.rows.length - 1]
    /*
     * 소계 loss 칸의 서식이 `0%` 다. 100 으로 나눈 값을 넣어야 3 이 3% 로 보인다.
     * 그냥 3 을 넣으면 300% 로 뜬다. 지금까지 그랬다.
     */
    if (live) {
      putFormula(slot.loss, `SUM(J${first}:J${last})/100`, lossSum / 100)
      putFormula(slot.sum, `SUM(K${first}:K${last})`, feeSum)
    } else {
      put(slot.loss, lossSum / 100)
      put(slot.sum, feeSum)
    }
  }

  /* 결과. 원본은 K 가 $/kg, M 이 $/yd, N 이 ₩/yd 다. */
  const profit = input.profitPct ?? 0
  const totalKrwPerYd = Math.round(result.totalPerYd * input.fxRate)
  if (live) {
    putFormula("K33", "ROUND(K15+K19+K22+K25+K32,2)", result.netPerKg)
    putFormula("M33", "K33*$M$5/1000", result.netPerYd)
    putFormula("N33", "ROUND(M33*$L$2,0)", result.netKrwPerYd)
    putFormula("K34", `ROUND(K33/${LB_PER_KG},2)`, result.netPerLb)
    // 이익률은 사람이 고치는 칸이다. 0 이어도 적어 둔다. 숫자를 바꾸면 아래가 따라 움직인다.
    put("I35", profit)
    putFormula("K35", "K33*I35/100", result.totalPerKg - result.netPerKg)
    putFormula("M35", "K35*$M$5/1000", result.totalPerYd - result.netPerYd)
    putFormula("K36", "K33+K35", result.totalPerKg)
    putFormula("M36", "M33+M35", result.totalPerYd)
    putFormula("N36", "ROUND(M36*$L$2,0)", totalKrwPerYd)
    putFormula("N35", "N36-N33", totalKrwPerYd - result.netKrwPerYd)
    // 보험, 운임, 수수료는 웹이 받지 않는 값이다. 0 으로 채우지 않고 비워 사람이 적게 둔다.
    // CIF 는 그래서 이익 포함 값과 같다. 나중에 웹이 이 셋을 받으면 여기도 같이 더한다.
    putFormula("K40", "K36", result.totalPerKg)
    putFormula("M40", "M36", result.totalPerYd)
    putFormula("N40", "N36", totalKrwPerYd)
    putFormula("K43", `K40/${LB_PER_KG}`, result.totalPerKg / LB_PER_KG)
  } else {
    put("K33", result.netPerKg)
    put("M33", result.netPerYd)
    put("N33", result.netKrwPerYd)
    put("K34", result.netPerLb)
    if (profit !== 0) {
      put("I35", profit)
      put("K35", result.totalPerKg - result.netPerKg)
      put("M35", result.totalPerYd - result.netPerYd)
      put("N35", totalKrwPerYd - result.netKrwPerYd)
      put("K36", result.totalPerKg)
      put("M36", result.totalPerYd)
      put("N36", totalKrwPerYd)
    } else {
      put("K36", result.netPerKg)
      put("M36", result.netPerYd)
      put("N36", result.netKrwPerYd)
    }
    put("K40", profit !== 0 ? result.totalPerKg : result.netPerKg)
    put("M40", profit !== 0 ? result.totalPerYd : result.netPerYd)
    put("N40", profit !== 0 ? totalKrwPerYd : result.netKrwPerYd)
    put("K43", (profit !== 0 ? result.totalPerKg : result.netPerKg) / LB_PER_KG)
  }
```

`result.totalPerKg` 는 이익률이 0 이면 `netPerKg` 와 같다. 그래서 `live` 쪽은 분기 없이 한 줄로 간다.

## 하지 말 것

- `computeFabricCost` 의 계산을 고치지 마라. 이번 일은 그 식을 셀 참조로 옮기는 것뿐이다.
- `public/templates/cost-sheet-form.json` 을 열거나 고치지 마라. 2.5MB 급은 아니지만 원본에서 떠낸 서식표라 손대면 양식이 어긋난다.
- 수식에 `=` 를 붙이지 마라. ExcelJS 는 `{ formula: "SUM(A1:A2)" }` 처럼 받는다.
- 병합 뒤에 서식을 다시 입히지 마라. ExcelJS 는 병합 칸의 `getCell` 을 대표 칸으로 연결해서 글꼴과 정렬까지 덮어쓴다.
- 열 너비, 글꼴, 머리글 음영, 인쇄 배율을 바꾸지 마라.
- 보험(I37), 운임(I38), 수수료(I39) 칸에 수식이나 0 을 넣지 마라. 사람이 적는 칸이다.

## 검증

`npm run build` 한 번만 돌린다. `tsc --noEmit` 이 같이 돈다. 엑셀 결과 대조는 클로드가 따로 한다.

엑셀에서 수식을 다시 계산하고 `M5`, `K33`, `M33`, `N33` 셀을 화면의 계산 결과와 대조한다. 공개 문서에는 검증에 사용한 단가를 기록하지 않는다.

## 제약

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라.
- 파일을 지우지 마라. 이번 지시서에 삭제는 없다.
- 파일은 `Get-Content -Encoding UTF8` 로 읽어라. 한글 문구를 영어로 바꾸지 마라.
- `npm run build` 는 모든 수정을 마친 뒤 한 번만 돌려라.
- `public/data` 아래 JSON 을 열지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 빌드 결과, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.
