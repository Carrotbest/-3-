# R516 DD 셀 입력 지연 제거

상태: 미착수

DD MASTER에서 셀 하나를 확정할 때마다 창고 장부 전체를 처음부터 다시 만든다. 그 장부에서 실제로 쓰는 값은 창고보관 행의 지문뿐인데, 화면 표시용 필드 2만 개를 만들고 정렬까지 한 뒤 버린다. 그 낭비만 걷어낸다.

**검사 자체는 그대로 둔다.** 막는 조건, 경고 문구, 지문 값은 하나도 바뀌지 않는다. 2026-10-02에 창고보관 3건이 사라진 사고를 막는 가드라 동작을 건드리면 안 된다.

## 근거 수치

실제 코드를 Node에서 돌려 쟀다. 완료 샘플 5,190행에 DD 행을 더해 측정했다.

| DD 행 | 현재 | 수정 후 |
|---:|---:|---:|
| 1,000 | 37ms | 21ms |
| 3,000 | 89ms | 38ms |
| 6,000 | 161ms | 54ms |

브라우저는 이보다 느리다. 측정값은 실행마다 흔들리지만 배수는 일정하다.

CPU 프로파일에서 전체의 3분의 2가 `buildFabricLedger` 마지막 `map` 과 `sort` 에 몰려 있었다. 항목마다 `deriveFields` 로 20개짜리 객체를 만들고 객체 전개를 한 번 더 한 뒤, 1만 건을 `localeCompare(..., "ko-KR", { numeric: true })` 로 정렬한다.

지문을 만드는 `warehouseFingerprint` 자체는 1.1ms다. 그 지문은 `deriveFields` 결과도 정렬 순서도 쓰지 않는다. 같은 데이터로 수정 전후 지문이 완전히 같은 것을 확인했다.

## 틀렸던 가설

처음에는 `blockedByWarehouseDrift` 가 셀마다 장부를 **두 번** 만든다고 봤다. 틀렸다. `ledgerCache` 가 직전 저장의 `after` 를 들고 있어서 다음 저장의 `before` 는 캐시에 맞는다. 셀 한 번에 한 번이다. **캐시 칸 수를 늘리는 쪽으로 가지 마라. 효과가 없다.**

## 파일별 조치

| 파일 | 조치 |
|---|---|
| src/data/fabric-ledger.ts | 수정 1 |
| src/store/useAppStore.ts | 수정 2 |

다른 파일은 건드리지 않는다.

---

## 수정 1. buildFabricLedger 에 표시용 계산을 건너뛰는 선택지를 더한다

`src/data/fabric-ledger.ts` 다.

### 1-a. 옵션 타입

`buildFabricLedger` 의 `options` 매개변수다. 지금은 이렇다.

```ts
  options: { includeRemoved?: boolean } = {},
```

이렇게 바꾼다.

```ts
  options: { includeRemoved?: boolean; omitPresentation?: boolean } = {},
```

### 1-b. 빈 fields 상수

`function deriveFields(item: FabricLedgerItem): Record<string, string> {` 바로 위에 한 줄을 더한다. 항목마다 새 객체를 만들지 않으려고 하나를 돌려 쓴다.

```ts
const EMPTY_FIELDS: Record<string, string> = Object.freeze({})
```

### 1-c. fields 계산 건너뛰기

함수 끝의 `return [...items.values()].map(...)` 안, 마지막 return 이다. 지금은 이렇다.

```ts
    return { ...stocked, fields: { ...deriveFields(stocked), ...(override?.fields ?? {}) } }
```

앞에 한 줄을 넣는다.

```ts
    if (options.omitPresentation) return { ...stocked, fields: EMPTY_FIELDS }
    return { ...stocked, fields: { ...deriveFields(stocked), ...(override?.fields ?? {}) } }
```

### 1-d. 정렬 건너뛰기

같은 함수의 마지막 체인이다. 지금은 이렇다.

```ts
  return [...items.values()].map((item) => {
    ...
  }).filter((item) => options.includeRemoved || item.status !== "REMOVED").sort((left, right) => {
```

`map` 결과를 변수에 받고, 정렬 앞에서 빠져나가게 바꾼다.

```ts
  const visibleItems = [...items.values()].map((item) => {
    ...
  }).filter((item) => options.includeRemoved || item.status !== "REMOVED")
  if (options.omitPresentation) return visibleItems
  return visibleItems.sort((left, right) => {
```

`...` 안의 내용과 `sort` 비교 함수 본문은 한 글자도 바꾸지 마라.

### 반드시 지킬 것

`stocked` 까지 가는 계산은 전부 그대로 둔다. `applyCoreFieldOverrides`, `validYds`, `shownBalance`, `outbound` 누적을 건너뛰면 안 된다. 지문이 읽는 `status`, `storageNo`, `yds`, `balance`, `rackNo`, `confirmedAt`, `roll` 이 거기서 나온다. **건너뛰는 것은 `fields` 계산과 정렬 둘뿐이다.**

---

## 수정 2. 저장 직전 검사만 그 길로 보낸다

`src/store/useAppStore.ts` 다.

### 왜 ledgerOf 를 그대로 두는가

`ledgerOf` 를 쓰는 곳이 네 군데다. 그중 둘은 `fields` 를 읽는 쪽으로 항목이 흘러간다.

| 줄 | 쓰는 곳 | fields 필요 |
|---|---|---|
| 488 | `storageNumbersOf` | 아니오 |
| 505 | `blockedByWarehouseDrift` | 아니오 |
| 984 | `applyDisposalRoundCompletion` | **예** (`disposal-round.ts` 가 `item.fields?.yarnDetail` 을 읽는다) |
| 1460 | `applyFabricActions` | 안전하지만 건드리지 않는다 |

그래서 `ledgerOf` 의 동작은 그대로 두고, 검사 전용 함수를 따로 만든다. **`ledgerOf` 를 통째로 바꾸면 폐기 라운드 확정에서 원사 정보가 빈칸으로 저장된다.**

### 무엇을

`ledgerOf`(476행) 아래에 같은 모양의 함수를 하나 더 만든다. 캐시는 따로 둔다.

```ts
let guardLedgerCache: { inputs: readonly unknown[]; items: FabricLedgerItem[] } | null = null

/**
 * 저장 직전 창고 검사 전용 장부(R516). 화면 표시용 `fields` 와 정렬을 건너뛴다.
 * 셀을 하나 고칠 때마다 도는 길이라 1만 건짜리 표시용 계산을 할 여유가 없다.
 *
 * **여기서 나온 항목을 화면이나 내보내기로 넘기지 마라.** `fields` 가 빈 객체다.
 * 지문(`warehouseFingerprint`)과 R&D No. 수집만 쓴다. 둘 다 `fields` 를 읽지 않는다.
 */
function guardLedgerOf(state: FabricState): FabricLedgerItem[] {
  const inputs = [state.records, state.completed, state.fabricOverrides, state.fabricEvents]
  if (guardLedgerCache && guardLedgerCache.inputs.every((value, index) => value === inputs[index])) return guardLedgerCache.items
  const items = buildFabricLedger(state.records, state.completed, state.fabricOverrides, state.fabricEvents, { omitPresentation: true })
  guardLedgerCache = { inputs, items }
  return items
}
```

그다음 두 곳만 `ledgerOf` 를 `guardLedgerOf` 로 바꾼다.

- 488행 `storageNumbersOf` 안의 `states.forEach((state) => ledgerOf(state).forEach(...))`
- 505행 `blockedByWarehouseDrift` 안의 `warehouseDrift(warehouseFingerprint(ledgerOf(before)), warehouseFingerprint(ledgerOf(after)), options.allowed)`

984행과 1460행은 `ledgerOf` 그대로 둔다.

### 하지 말 것

- `ledgerOf` 와 `ledgerCache` 를 지우거나 합치지 마라.
- 캐시 칸 수를 늘리지 마라. 위에 적은 대로 효과가 없다.
- `blockedByWarehouseDrift` 의 판정 로직, 경고 문구, `integrityNotice` 모양을 바꾸지 마라.
- 검사를 저장 시점으로 미루거나 비동기로 돌리지 마라. 지금처럼 저장 직전에 동기로 막아야 한다.

---

## 검증

수정을 모두 마친 뒤 `npm run build` 를 한 번 돌린다. `tsc --noEmit` 이 그 안에 있다.

성공 기준은 빌드가 오류 없이 끝나는 것 하나다. 속도와 지문 일치는 작업을 맡긴 쪽에서 따로 잰다. **벤치마크나 테스트 스크립트를 만들지 마라.**

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 git reset 이나 git checkout 으로 되돌리지 마라.
- 파일을 지우지 마라. 이번 작업에 삭제는 없다.
- 명세에 적힌 두 파일만 고쳐라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라.
- `npm run build` 는 모든 수정을 마친 뒤 한 번만 돌려라.
- `public/data` 아래 JSON 을 열지 마라. archive.json 은 2.5MB 다.
- `legacy/`, `legacy-vanilla/`, `backup/` 은 읽지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 빌드 결과, 판단이 필요한 지점만 적어라. 바꾼 코드를 다시 붙이지 마라.
