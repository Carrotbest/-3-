# R480. 원가계산서 원사 행에 「연사/인팅」 체크박스

**상태: 구현 완료. 빌드와 기준값 8건 통과(2026-12-09). 화면 실물 확인 미완.**

## 배경

COST SHEET 팝업(`CostSheetDialog`)의 원사 표에는 지금 체크박스가 `선염` 하나다.
`computeFabricCost`는 **원사 그룹(`group === "yarnDye"`) 공정의 loss를 `yarnDyed` 체크된 원사에만** 건다.

그런데 원사 그룹에는 선염만 있는 것이 아니라 **연사**와 **인팅**도 있다(`FEE_LABEL_PRESETS.yarnDye = ["선염","연사","인팅"]`).
지금은 셋이 `yarnDyed` 하나를 같이 본다. 그래서 연사만 거치는 원사에 loss를 걸려면 **선염이 아닌 원사에 선염을 체크해야** 했다.
실제 저장된 건(FL26125010)이 그렇게 쓰이고 있다.

**이 작업은 원사 행에 `연사/인팅` 체크박스를 하나 더 만들고, 연사·인팅 공정의 loss가 그 체크박스를 보게 한다.**

## 틀렸던 가설. 다시 시도하지 말 것

| 틀린 것 | 사실 |
|---|---|
| "원사 그룹 공정료에 선염 원사 투입 비중을 곱해야 한다" | **아니다.** R271에서 넣었다가 R272에서 되돌렸다(2026-10-01 박향근 확정). 원본 `6085.xlsx` `K17`이 전체 중량 기준이다. **공정료 계산(`feeValues`)은 이번에도 손대지 마라** |
| "단가를 코드가 비중만큼 깎아 주면 편하다" | **아니다.** 팀이 엑셀에서 사람이 곱해 넣어 왔다. 공장 단가 1200원에 해당 원사 55%면 660을 적는다. 코드가 또 곱하면 두 번 깎인다 |
| "FeeGroup 에 `yarnTwist` 를 하나 더하면 깔끔하다" | **더하지 마라.** `FeeGroup`은 Firestore 저장값이고 엑셀 양식의 고정 행(`SLOTS.yarnDye = [17,18]`)과 소계 줄(`J19`/`K19`)에 묶여 있다. 양식에 자리가 없다. **공정명(`label`)으로 가른다** |
| "원사 표에 열을 하나 더 만들면 된다" | **만들지 마라.** 원사 표와 공정 표는 `table-fixed`이고 오른쪽 네 열 폭이 84·92·64·96으로 맞춰져 있다(R283, R285). 한쪽에 열을 더하면 두 표가 다시 어긋난다. **기존 `선염` 열 한 칸 안에 체크박스 두 개를 넣는다** |

## 계산식 (검토 완료. 이대로 구현한다)

### 지금

```
yarnValue_i = perKg(price_i) × ratio_i/100 × Π_f gate(f, yarn_i)
gate(f, yarn) = (f.group !== "yarnDye" || yarn.yarnDyed) ? (1 + f.loss/100) : 1
feeValue_i   = perKg(rate_i) × Π_{j>i} (1 + loss_j)      ← 전체 중량 기준. 건드리지 않는다
```

### 바꿀 것은 `gate` 하나뿐이다

```
gate(f, yarn):
  f.group !== "yarnDye"                      → 항상 적용
  f.group === "yarnDye" && basis(f)="twist"  → yarn.twisted  === true 일 때만 적용
  f.group === "yarnDye" && basis(f)="dye"    → yarn.yarnDyed === true 일 때만 적용
```

`basis(f)`는 **공정명 문자열**로 가른다.

```
label 에 "선염" 이 들어 있으면            → "dye"
아니면서 "연사" 또는 "인팅" 이 들어 있으면 → "twist"
둘 다 아니면                              → "dye"   (기본값. 기존 저장분이 그대로 돈다)
```

"선염" 우선이다. `선염/연사` 처럼 둘 다 들어 있으면 `dye`다.

**근거.** loss는 그 공정을 실제로 지나는 원사만 먹는다. 선염사 55%와 연사사 69%는 서로 다른 집합이다.
한 원사가 선염과 연사를 둘 다 거치면 체크박스 둘을 다 켜고 loss 두 개를 다 먹는다. 곱셈이라 순서는 상관없다.
`feeValues`는 전체 중량 기준이라 그대로다(R272).

### 회귀 기준값. 이 셋을 맞춰라

공통 입력: 환율 1200, 270gsm, 72인치, 원사 A `$590/bale` 55% + 원사 B `$6/kg` 45%,
원사 그룹 공정 1200원/kg loss 5, 편직 600원/kg loss 3. `grPerYd`는 셋 다 `451`.

| # | 공정명 | 원사 A 체크 | 기대 `netPerKg` |
|---|---|---|---|
| A | `선염` | 선염 | **6.25** (기존 회귀값. 절대 바뀌면 안 된다) |
| B | `연사` | 연사/인팅 | **6.25** (A와 대칭) |
| C | `연사` | 선염만 | **6.15** (loss가 아무 원사에도 안 걸린다) |

`A`가 `6.25`가 아니면 기존 계산이 깨진 것이다. `A`가 `5.78`이면 R271 비중 배분이 되살아난 것이다.

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `src/data/fabric-cost.ts` | `twisted` 필드, `twistedSharePct`, `yarnFeeBasis()`, gate 교체, 경고 문구 |
| `src/components/dd/CostSheetDialog.tsx` | 원사 표 체크박스 둘, 공정 표 안내 문구 둘을 basis 별로 |
| `src/components/dd/CostSheetPrintSheet.tsx` | 인쇄 원사 표에 `연사` 열 |
| `src/data/cost-export.ts` | 엑셀 `L` 열 표식에 `연사` 합치기 |
| `CLAUDE.md` | COST SHEET 절에 규칙 한 줄 |

**다른 파일은 손대지 마라.** `cost-sheets.ts`는 단가와 rate만 비교하므로 조치 없다.

---

## 1. `src/data/fabric-cost.ts`

### 1-1. `CostYarnLine` 에 필드 추가

지금 (13~15행):

```ts
  /** 이 원사가 선염사인가. true 면 yarnDye 그룹 loss 를 먹는다. */
  yarnDyed?: boolean
  spec?: YarnSpec
```

이렇게:

```ts
  /** 이 원사가 선염사인가. true 면 선염 공정 loss 를 먹는다. */
  yarnDyed?: boolean
  /** 이 원사가 연사·인팅을 거치는가. true 면 연사·인팅 공정 loss 를 먹는다. */
  twisted?: boolean
  spec?: YarnSpec
```

### 1-2. `CostResult` 에 필드 추가

지금 (48행 근처):

```ts
  /** 선염으로 표시된 원사의 투입 중량비 합(%). 이 비중의 원사에만 원사 그룹 loss 가 걸린다. 공정료는 전체 중량 기준이다. */
  dyedSharePct: number
```

바로 아래에 추가:

```ts
  /** 연사/인팅으로 표시된 원사의 투입 중량비 합(%). */
  twistedSharePct: number
```

### 1-3. `yarnFeeBasis` 추가

`feeRatePerKg` 함수 바로 아래(`computeFabricCost` 바로 위)에 넣는다.

```ts
/**
 * 원사 그룹 공정이 어느 체크박스를 보는지 공정명으로 가른다.
 * 선염이 들어 있으면 선염이다. 아니면서 연사나 인팅이 들어 있을 때만 연사/인팅이다.
 * 둘 다 아니면 선염으로 본다. 공정명을 비워 둔 기존 저장분이 그대로 돌아야 한다.
 */
export function yarnFeeBasis(fee: CostFee): "dye" | "twist" {
  const label = fee.label ?? ""
  if (label.includes("선염")) return "dye"
  if (label.includes("연사") || label.includes("인팅")) return "twist"
  return "dye"
}
```

### 1-4. 비중 합과 경고

지금 (113~118행):

```ts
  const ratioTotal = input.yarns.reduce((sum, yarn) => sum + yarn.ratio, 0)
  const dyedSharePct = input.yarns.reduce((sum, yarn) => sum + (yarn.yarnDyed ? yarn.ratio : 0), 0)
  const hasYarnDyeRate = input.fees.some((fee) => fee.group === "yarnDye" && fee.rate > 0)
  if (Math.abs(ratioTotal - 100) > 1e-9) warnings.push("원사 투입 중량비 합이 100이 아닙니다.")
  if (hasYarnDyeRate && dyedSharePct <= 0) warnings.push("원사 공정 단가가 있는데 선염 체크된 원사가 없습니다. loss가 아무 원사에도 걸리지 않습니다.")
  if (dyedSharePct > 0 && !hasYarnDyeRate) warnings.push("선염 체크된 원사가 있는데 원사 공정 단가가 비어 있습니다.")
```

이렇게:

```ts
  const ratioTotal = input.yarns.reduce((sum, yarn) => sum + yarn.ratio, 0)
  const dyedSharePct = input.yarns.reduce((sum, yarn) => sum + (yarn.yarnDyed ? yarn.ratio : 0), 0)
  const twistedSharePct = input.yarns.reduce((sum, yarn) => sum + (yarn.twisted ? yarn.ratio : 0), 0)
  const hasDyeRate = input.fees.some((fee) => fee.group === "yarnDye" && yarnFeeBasis(fee) === "dye" && fee.rate > 0)
  const hasTwistRate = input.fees.some((fee) => fee.group === "yarnDye" && yarnFeeBasis(fee) === "twist" && fee.rate > 0)
  if (Math.abs(ratioTotal - 100) > 1e-9) warnings.push("원사 투입 중량비 합이 100이 아닙니다.")
  if (hasDyeRate && dyedSharePct <= 0) warnings.push("선염 공정 단가가 있는데 선염 체크된 원사가 없습니다. loss가 아무 원사에도 걸리지 않습니다.")
  if (dyedSharePct > 0 && !hasDyeRate) warnings.push("선염 체크된 원사가 있는데 선염 공정 단가가 비어 있습니다.")
  if (hasTwistRate && twistedSharePct <= 0) warnings.push("연사·인팅 공정 단가가 있는데 연사/인팅 체크된 원사가 없습니다. loss가 아무 원사에도 걸리지 않습니다.")
  if (twistedSharePct > 0 && !hasTwistRate) warnings.push("연사/인팅 체크된 원사가 있는데 연사·인팅 공정 단가가 비어 있습니다.")
```

### 1-5. gate 교체

지금 (123~129행):

```ts
  const yarnValues = input.yarns.map((yarn) => {
    let downstream = 1
    for (const fee of input.fees) {
      if (fee.group !== "yarnDye" || yarn.yarnDyed) downstream *= 1 + fee.loss / 100
    }
    return yarnPricePerKg(yarn.price, yarn.priceUnit, input.fxRate) * yarn.ratio / 100 * downstream
  })
```

이렇게:

```ts
  const yarnValues = input.yarns.map((yarn) => {
    let downstream = 1
    for (const fee of input.fees) {
      if (fee.group === "yarnDye") {
        const flagged = yarnFeeBasis(fee) === "twist" ? yarn.twisted : yarn.yarnDyed
        if (!flagged) continue
      }
      downstream *= 1 + fee.loss / 100
    }
    return yarnPricePerKg(yarn.price, yarn.priceUnit, input.fxRate) * yarn.ratio / 100 * downstream
  })
```

**`feeValues`(131~137행)는 한 글자도 바꾸지 마라.**

### 1-6. 반환값

`return {` 안의 `dyedSharePct,` 바로 아래에 `twistedSharePct,` 를 넣는다.

---

## 2. `src/components/dd/CostSheetDialog.tsx`

### 2-1. import

13행의 `computeFabricCost, type CostFee, …` 묶음에 `yarnFeeBasis` 를 더한다.

```ts
import { computeFabricCost, yarnFeeBasis, type CostFee, type CostInput, type CostYarnLine, type FabricCostSheet, type FeeGroup, type FeeUnit, type YarnPriceUnit } from "@/data/fabric-cost"
```

### 2-2. 원사 표 머리글

**colgroup 은 그대로 둔다. 열 수도 7 그대로다.** 머리글 글자만 바꾼다.

지금:

```tsx
<th className="px-1.5 py-1 text-center">선염</th><th /></tr></thead>
```

이렇게:

```tsx
<th className="px-1.5 py-1 text-center">선염 / 연사</th><th /></tr></thead>
```

### 2-3. 원사 표 체크박스 칸

지금 (한 줄 전체):

```tsx
              <td className="px-1.5 py-1 text-center"><input aria-label="선염" type="checkbox" disabled={!canEdit} checked={Boolean(yarn.yarnDyed)} onChange={(event) => editYarn(index, { yarnDyed: event.target.checked })} /></td>
```

이렇게:

```tsx
              <td className="px-1 py-1"><div className="flex items-start justify-center gap-1.5">
                <label className="flex flex-col items-center gap-0.5 text-[9px] text-[var(--muted-foreground)]"><input aria-label="선염" title="선염 공정 loss를 이 원사에 건다" type="checkbox" disabled={!canEdit} checked={Boolean(yarn.yarnDyed)} onChange={(event) => editYarn(index, { yarnDyed: event.target.checked })} />선염</label>
                <label className="flex flex-col items-center gap-0.5 text-[9px] text-[var(--muted-foreground)]"><input aria-label="연사/인팅" title="연사·인팅 공정 loss를 이 원사에 건다" type="checkbox" disabled={!canEdit} checked={Boolean(yarn.twisted)} onChange={(event) => editYarn(index, { twisted: event.target.checked })} />연사</label>
              </div></td>
```

`editYarn(index, { twisted: event.target.checked })` 는 항상 `true`/`false`다.
**`twisted: undefined` 를 만드는 코드를 쓰지 마라.** Firestore가 값 없는 키를 만나면 저장을 통째로 거부한다(R340).

### 2-4. 공정 표 그룹 칸 아래 안내

지금:

```tsx
{fee.group === "yarnDye" ? <div className="pt-0.5 text-center text-[10px] text-[var(--muted-foreground)]">선염 {money(result.dyedSharePct, 1)}%</div> : null}
```

이렇게:

```tsx
{fee.group === "yarnDye" ? <div className="pt-0.5 text-center text-[10px] text-[var(--muted-foreground)]">{yarnFeeBasis(fee) === "twist" ? `연사 ${money(result.twistedSharePct, 1)}%` : `선염 ${money(result.dyedSharePct, 1)}%`}</div> : null}
```

### 2-5. 공정 표 단가 칸 아래 툴팁

지금 `title="원사 공정료는 원단 전체 중량에 곱해집니다. 선염 원사 비중만큼 깎은 값을 적으십시오. LOSS는 공장값 그대로 적습니다. 선염 체크된 원사에만 걸립니다."` 로 **고정**돼 있는 자리다.
그 `title={...}` 을 basis 에 따라 가른다. 나머지(`className`, 안의 글자 `비중 곱한 값`)는 그대로 둔다.

```tsx
title={yarnFeeBasis(fee) === "twist"
  ? "원사 공정료는 원단 전체 중량에 곱해집니다. 연사/인팅 원사 비중만큼 깎은 값을 적으십시오. LOSS는 공장값 그대로 적습니다. 연사/인팅 체크된 원사에만 걸립니다."
  : "원사 공정료는 원단 전체 중량에 곱해집니다. 선염 원사 비중만큼 깎은 값을 적으십시오. LOSS는 공장값 그대로 적습니다. 선염 체크된 원사에만 걸립니다."}
```

---

## 3. `src/components/dd/CostSheetPrintSheet.tsx`

49행 머리글의 `<th>선염</th>` 뒤에 `<th>연사</th>` 를 넣는다.
50행 본문의 `<td>{yarn.yarnDyed ? "Y" : ""}</td>` 뒤에 `<td>{yarn.twisted ? "Y" : ""}</td>` 를 넣는다.
원사 표가 8열에서 9열이 된다. 공정 표(58행)는 건드리지 않는다.

---

## 4. `src/data/cost-export.ts`

159행:

```ts
    put(`L${row}`, yarn.yarnDyed ? "선염" : "")
```

이렇게:

```ts
    put(`L${row}`, [yarn.yarnDyed ? "선염" : "", yarn.twisted ? "연사" : ""].filter(Boolean).join("·"))
```

**`SLOTS` 와 `SUBTOTAL` 은 바꾸지 마라.** 엑셀 양식은 병합으로 짜여 있어 행을 늘리면 아래가 전부 밀린다.

---

## 5. `CLAUDE.md`

`## COST SHEET` 절에서 아래 줄을 찾아라.

```
- **loss는 원사별로 갈린다.** 원사 그룹(선염·연사·인팅) loss는 `yarnDyed` 체크된 원사만 먹고 편직·염색·기타 loss는 전부 먹는다(`computeFabricCost`의 `yarnValues` 게이트). 엑셀 `K10`의 `IF($O10="Y", …)`가 이 자리다. **공정료를 되돌릴 때 이 게이트까지 같이 손대지 말 것.**
```

그 줄 **바로 아래**에 아래 한 줄을 그대로 끼워 넣는다. 위 줄은 지우지 마라.

```
- **원사 그룹 loss는 공정명으로 두 갈래다**(R480, 2026-12-09). 공정명에 `선염`이 있으면 `yarnDyed` 체크를, 없으면서 `연사`나 `인팅`이 있으면 `twisted` 체크를 본다. 둘 다 아니면 `yarnDyed`다(`fabric-cost.ts`의 `yarnFeeBasis`). 원사 표의 `선염 / 연사` 칸이 그 두 체크박스다. **`FeeGroup`에 `yarnTwist`를 더하지 말 것.** 저장값이자 엑셀 양식 고정 행(`SLOTS.yarnDye`)에 묶여 있어 자리가 없다. **원사 표에 열을 더하지도 말 것.** 공정 표와 오른쪽 네 열 폭을 맞춰 둔 것이 어긋난다(R283·R285). 공정료는 이번에도 전체 중량 기준 그대로다(R272). 회귀값: 환율 1200·270gsm·72인치·원사 A $590/bale 55% + B $6/kg 45%·원사 공정 1200원/kg loss5·편직 600원/kg loss3에서 공정명 `선염`+A 선염체크면 `netPerKg 6.25`, 공정명 `연사`+A 연사체크면 `6.25`, 공정명 `연사`+A 선염체크만이면 `6.15`다.
```

---

## 검증

`npm run build` 한 번만 돌려라. 통과하면 끝이다. 실패하면 고치고 다시 돌려라.
**빌드 외의 검증은 하지 마라.** 기준값 대조는 클로드가 따로 한다.

## 하지 말 것 (요약)

- `feeValues` 계산에 손대지 마라. 비중을 곱하지 마라(R272).
- 단가를 코드가 자동으로 깎지 마라. 사람이 곱해 넣는다.
- `FeeGroup` 유니온에 값을 더하지 마라.
- 원사 표와 공정 표의 `colgroup` 폭(`84`, `92`, `64`, `96`)과 열 수를 바꾸지 마라.
- `twisted: undefined` 를 만들지 마라.
- 엑셀 `SLOTS`·`SUBTOTAL` 을 바꾸지 마라.
- 한글 문구를 영어로 바꾸지 마라. 파일은 UTF-8로 읽어라.
