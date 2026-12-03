# R459 DD MASTER 행 오프셋 모듈

상태: 미착수. 이 지시서는 **1단계**만이다. 화면 파일은 건드리지 않는다.

## 왜 하는가

`src/routes/DevelopmentMasterSheet.tsx` 는 `filtered.map` 하나로 전 행을 다 그린다(4080행). 열이 77개이고 행이 약 1,200개라 칸이 92,477개다. 저장소 밖 벤치마크(크롬, 같은 모양의 표)에서 이렇게 나왔다.

| 경우 | 마운트+레이아웃 | 스크롤 1회 | 칸 수 |
|---|---|---|---|
| 전 행 | 3,000~3,500 ms | 100~112 ms | 92,477 |
| 창 60행 + 스페이서 | 178 ms | 4.7 ms | 4,699 |

2단계에서 화면을 창 렌더로 바꾼다. 이 지시서는 그 창을 계산할 **순수 모듈 하나**를 만드는 것까지다. React 를 모르는 파일이라 저장소 밖 하네스로 검증할 수 있다. `src/data/fill-series.ts`(R458)와 같은 방식이다.

## 틀렸던 가설 둘. 다시 시도하지 말 것

1. **`table-fixed` + `colgroup` 으로 바꾸면 빨라진다** — 아니다. 같은 벤치에서 3,000~3,500ms 로 차이가 측정 잡음 안이었다. 창고가 `table-fixed` 인 것은 성능 때문이 아니다.
2. **고정 열 `sticky` 가 스크롤을 무겁게 한다** — 아니다. 꺼도 109ms, 켜도 119ms 다(9%).

비용은 **칸 수 하나**다. 다른 최적화를 끼워 넣지 마라.

## 행 높이를 데이터로 계산하려 하지 말 것

`\n` 개수로 높이를 구하려 했으나 실측에서 깨졌다.

| 칸 내용 | 실제 | `\n` 기반 예측 | 차이 |
|---|---|---|---|
| 줄바꿈 없음 | 32 | 32 | 0 |
| 2줄, 각 줄이 열보다 짧음 | 41.2 | 40.4 | 0.8 |
| **2줄인데 한 줄이 열보다 긺** | **73.6** | 40.4 | **33.2** |

줄바꿈이 든 칸은 `whitespace-pre-wrap break-words [overflow-wrap:anywhere]` 라 한 줄이 열 너비를 넘으면 또 접힌다. 열 너비는 사용자가 바꾼다(`colWidths`). 그래서 **창고식 `ROW_HEIGHT = 32` 고정도 못 쓰고 계산식도 못 쓴다.** 추정 32 + 그린 행 실측 캐시뿐이다.

다만 줄바꿈이 없는 칸은 `truncate` 라 **반드시 한 줄**이다. 그래서 대다수 행이 정확히 32px 이고 추정 32 가 잘 맞는다.

## 만들 파일

`src/data/row-offsets.ts` 하나. 새 파일이다. 다른 파일은 **하나도 고치지 마라.**

React, DOM, 브라우저 API 를 **쓰지 마라.** `document`, `window`, `performance` 를 부르면 안 된다. 순수 함수만이다.

**주석은 한국어로 써라.** 영어 주석을 넣지 마라.

### 공개 API

```ts
export const DEFAULT_ROW_HEIGHT = 32
export const ROW_HEIGHT_EPSILON = 0.5

export interface RowOffsets {
  readonly count: number
  readonly total: number
  offsetAt(index: number): number
  heightAt(index: number): number
  indexAt(offset: number): number
}

export interface RowWindow {
  readonly start: number
  readonly end: number
  readonly topPad: number
  readonly bottomPad: number
}

export interface RowViewport { readonly top: number; readonly height: number }
export interface RowInset { readonly head: number; readonly frozen: number }

export function buildRowOffsets(keys: readonly string[], heights: ReadonlyMap<string, number>): RowOffsets
export function rowWindow(offsets: RowOffsets, view: RowViewport, overscan: number, frozenCount: number): RowWindow
export function mergeRowHeights(current: ReadonlyMap<string, number>, measured: readonly (readonly [string, number])[]): Map<string, number> | null
export function pruneRowHeights(current: ReadonlyMap<string, number>, keys: readonly string[]): Map<string, number> | null
export function scrollTopToReveal(offsets: RowOffsets, index: number, view: RowViewport, inset: RowInset, frozenCount: number): number | null
```

### 좌표 약속

오프셋은 **`tbody` 맨 위에서 잰다.** 0번 행의 `offsetAt(0)` 은 0 이다. 머리말(`thead`) 높이는 들어가지 않는다.

스크롤 컨테이너 기준으로 보면 i번 행의 윗변은 `inset.head + offsetAt(i)` 다. 화면 위쪽에서 `inset.head + inset.frozen` 만큼은 sticky 머리말과 고정 행이 덮고 있다.

### `buildRowOffsets`

`keys.length + 1` 길이의 누적합 배열을 한 번 만든다. `tops[i]` 가 i번 행의 윗변이고 `tops[count]` 가 전체 높이다.

행 높이는 `heights.get(key)` 가 **유한하고 0보다 클 때만** 쓴다. 아니면 `DEFAULT_ROW_HEIGHT` 다.

- `offsetAt(index)`: `index` 를 `0 ~ count` 로 자른 뒤 `tops[index]`.
- `heightAt(index)`: 범위 밖이면 `DEFAULT_ROW_HEIGHT`.
- `indexAt(offset)`: 그 지점을 품은 행 번호. **이진 탐색으로 해라.** 선형 탐색 금지. `offset` 이 0보다 작으면 0, 전체 높이 이상이면 `count - 1`. `count` 가 0이면 0.
  - 높이 32 짜리 10행에서 `indexAt(0) === 0`, `indexAt(31.9) === 0`, `indexAt(32) === 1`, `indexAt(319) === 9`, `indexAt(320) === 9`, `indexAt(-5) === 0`.

### `rowWindow`

```
start = max(frozenCount, indexAt(view.top) - overscan, 0)
end   = min(count, indexAt(view.top + view.height) + 1 + overscan)
end   = max(end, start)
topPad    = offsetAt(start) - offsetAt(min(frozenCount, count))
bottomPad = total - offsetAt(end)
```

- `topPad` 와 `bottomPad` 는 **음수가 되면 안 된다.** 0으로 자른다.
- `count` 가 0이면 `{ start: 0, end: 0, topPad: 0, bottomPad: 0 }`.
- `frozenCount` 는 `0 ~ count` 로 자른다.
- `overscan` 은 음수면 0으로 본다.
- `view.top` 이나 `view.height` 가 유한하지 않으면 0으로 본다.

고정 행(0번부터 `frozenCount - 1`)은 2단계에서 창과 **별개로 항상 그린다.** 그래서 창은 `frozenCount` 부터 시작하고 `topPad` 에서도 그만큼을 뺀다.

### `mergeRowHeights`

`measured` 를 현재 캐시에 합친다. **바뀐 것이 없으면 `null` 을 돌려준다.** 호출하는 쪽이 `setState` 를 건너뛰어 무한 루프를 피하는 길이 이것이다. `frozenRowTops`(화면 파일 2114행)가 같은 이유로 같은 가드를 쓴다.

- 값이 유한하지 않거나 **0 이하이면 버린다.** 탭이 숨겨졌거나 전환 중에 재면 `getBoundingClientRect().height` 가 0 으로 나온다. **0 을 캐시에 넣으면 그 행이 접혀 오프셋이 통째로 어긋난다. 이 검사를 빼지 말 것.**
- 비교 기준은 `current.get(key) ?? DEFAULT_ROW_HEIGHT` 다. 차이가 `ROW_HEIGHT_EPSILON` 이하면 안 바뀐 것으로 본다. 캐시가 비었는데 32 를 쟀으면 `null` 이다.
- 같은 키가 `measured` 에 두 번 오면 뒤엣것이 이긴다.

### `pruneRowHeights`

`keys` 에 없는 키를 캐시에서 뺀다. 뺄 것이 없으면 `null`. 행이 들고 나는 화면이라 이게 없으면 캐시가 계속 커진다.

### `scrollTopToReveal`

그 행이 보이게 하는 데 필요한 새 `scrollTop`. 이미 보이면 `null`.

```
if (index < frozenCount) return null          // 고정 행은 늘 보인다
top    = inset.head + offsetAt(index)
bottom = top + heightAt(index)
cover  = view.top + inset.head + inset.frozen
if (top < cover)                 return max(0, top - inset.head - inset.frozen)
if (bottom > view.top + height)  return max(0, bottom - view.height)
return null
```

`index` 가 범위 밖이면 `null`. `inset` 값이 유한하지 않으면 0 으로 본다.

고정 행 가드를 **빼지 마라.** 화면 파일 2527행에 같은 가드가 이미 있고, 빼면 고정 행으로 들어갈 때마다 화면이 제 높이만큼 위로 튄다.

## 검증

`npm run build` 한 번만 돌려라. 통과하면 끝이다. 하네스는 클로드가 저장소 밖에서 따로 돌린다.

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- `src/routes/DevelopmentMasterSheet.tsx` 를 **열지도 고치지도 마라.** 이번 단계는 새 파일 하나다.
- 테스트 파일이나 하네스를 저장소 안에 만들지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라.
- `public/data` 아래 JSON 을 열지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 빌드 결과, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.
