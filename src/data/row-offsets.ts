/**
 * DD MASTER 가상 스크롤의 행 오프셋 계산(R459 1단계).
 *
 * 화면은 아직 이것을 쓰지 않는다. 붙이는 것은 2단계다.
 * React 와 DOM 을 모르는 순수 모듈이라 저장소 밖 하네스로 검증한다(2026-11-26 66건 통과).
 * `src/data/fill-series.ts` 와 같은 방식이다. **여기에 `document` 나 `window` 를 들이지 말 것.**
 *
 * 왜 가상 스크롤인가. DD 는 열이 77개이고 행이 약 1,200개라 칸이 92,477개다.
 * 같은 모양의 표로 잰 결과 전 행을 그리면 마운트 3,000~3,500ms, 스크롤 한 번 100~112ms 다.
 * 창 60행만 그리면 178ms 와 4.7ms 다.
 *
 * **다음 둘은 재서 아니었다. 다시 시도하지 말 것.**
 * `table-fixed` 와 `colgroup` 으로 바꿔도 같은 3,000~3,500ms 였고(차이가 측정 잡음 안이다),
 * 고정 열 `sticky` 를 꺼도 109ms 였다(켜면 119ms). **비용은 칸 수 하나다.**
 */

/**
 * 재지 못한 행의 추정 높이. 화면 파일의 `h-8` 과 같아야 한다. **한쪽만 바꾸지 말 것.**
 *
 * DD 는 줄바꿈이 없는 칸을 `truncate` 로 두어 **반드시 한 줄**이라 대다수 행이 정확히 이 높이다.
 */
export const DEFAULT_ROW_HEIGHT = 32

/** 실측 높이가 이만큼 안쪽으로 달라진 것은 안 바뀐 것으로 본다. 소수점 떨림으로 다시 그리지 않으려는 값이다. */
export const ROW_HEIGHT_EPSILON = 0.5

/**
 * 오프셋은 **`tbody` 맨 위에서 잰다.** `offsetAt(0)` 이 0 이고 머리말 높이는 안 들어간다.
 * 스크롤 컨테이너 기준으로 i번 행의 윗변은 `inset.head + offsetAt(i)` 다.
 */
export interface RowOffsets {
  readonly count: number
  readonly total: number
  offsetAt(index: number): number
  heightAt(index: number): number
  indexAt(offset: number): number
}

/** `start` 부터 `end` 앞까지를 그리고 위아래를 빈 `tr` 높이로 메운다. `end` 는 포함하지 않는다. */
export interface RowWindow {
  readonly start: number
  readonly end: number
  readonly topPad: number
  readonly bottomPad: number
}

export interface RowViewport { readonly top: number; readonly height: number }

/** 화면 위쪽에서 가려지는 두 겹. `head` 는 sticky 머리말, `frozen` 은 그 아래 고정 행 전체 높이다. */
export interface RowInset { readonly head: number; readonly frozen: number }

/**
 * 누적합을 한 번 만들어 둔다. 행이 1,200개라 매번 만들어도 싸다.
 *
 * **행 높이를 데이터로 계산하려 하지 말 것.** `\n` 개수로 맞혀 보려 했으나 실측에서 깨졌다.
 * 줄바꿈이 든 칸은 `pre-wrap` 에 `break-words` 라 **한 줄이 열 너비를 넘으면 또 접힌다.**
 * 2줄짜리 메모 한 칸이 예측 40.4 에 실제 73.6 이었다. 게다가 열 너비는 사용자가 바꾼다.
 * 그래서 창고식 `ROW_HEIGHT = 32` 고정도 못 쓴다. 추정 32 와 실측 캐시뿐이다.
 */
export function buildRowOffsets(keys: readonly string[], heights: ReadonlyMap<string, number>): RowOffsets {
  const count = keys.length
  const tops = new Array<number>(count + 1)
  const rowHeights = new Array<number>(count)
  tops[0] = 0

  for (let index = 0; index < count; index += 1) {
    const measured = heights.get(keys[index])
    // 0 이나 못 믿을 값은 추정으로 돌린다. 탭이 숨겨졌을 때 잰 높이가 0 으로 들어온다.
    const height = measured !== undefined && Number.isFinite(measured) && measured > 0
      ? measured
      : DEFAULT_ROW_HEIGHT
    rowHeights[index] = height
    tops[index + 1] = tops[index] + height
  }

  const total = tops[count]

  return {
    count,
    total,
    offsetAt(index: number): number {
      const clamped = Math.min(count, Math.max(0, Number.isFinite(index) ? Math.trunc(index) : 0))
      return tops[clamped]
    },
    heightAt(index: number): number {
      if (!Number.isInteger(index) || index < 0 || index >= count) return DEFAULT_ROW_HEIGHT
      return rowHeights[index]
    },
    /** 그 지점을 품은 행 번호. **선형 탐색으로 바꾸지 말 것.** 스크롤 한 틱마다 불린다. */
    indexAt(offset: number): number {
      if (count === 0 || offset <= 0 || !Number.isFinite(offset)) return 0
      if (offset >= total) return count - 1

      let low = 0
      let high = count
      while (low < high) {
        const middle = Math.floor((low + high) / 2)
        if (tops[middle + 1] <= offset) low = middle + 1
        else high = middle
      }
      return low
    },
  }
}

/**
 * 지금 그려야 할 구간.
 *
 * **고정 행(0번부터 `frozenCount - 1`)은 창과 따로 늘 그린다.** sticky 로 떠 있어야 하는데
 * 창 밖으로 밀려나면 사라지기 때문이다. 그래서 창은 `frozenCount` 부터 시작하고
 * `topPad` 에서도 고정 행 높이를 뺀다. 안 빼면 고정 행 높이만큼 표가 아래로 밀린다.
 */
export function rowWindow(offsets: RowOffsets, view: RowViewport, overscan: number, frozenCount: number): RowWindow {
  const { count } = offsets
  if (count === 0) return { start: 0, end: 0, topPad: 0, bottomPad: 0 }

  const safeTop = Number.isFinite(view.top) ? view.top : 0
  const safeHeight = Number.isFinite(view.height) ? view.height : 0
  const safeOverscan = Number.isFinite(overscan) && overscan > 0 ? Math.trunc(overscan) : 0
  const safeFrozenCount = Math.min(count, Math.max(0, Number.isFinite(frozenCount) ? Math.trunc(frozenCount) : 0))

  const start = Math.max(safeFrozenCount, offsets.indexAt(safeTop) - safeOverscan, 0)
  let end = Math.min(count, offsets.indexAt(safeTop + safeHeight) + 1 + safeOverscan)
  end = Math.max(end, start)
  const topPad = Math.max(0, offsets.offsetAt(start) - offsets.offsetAt(Math.min(safeFrozenCount, count)))
  const bottomPad = Math.max(0, offsets.total - offsets.offsetAt(end))

  return { start, end, topPad, bottomPad }
}

/**
 * 실측 높이를 캐시에 합친다. **바뀐 것이 없으면 `null` 이다.**
 *
 * `null` 일 때 호출하는 쪽이 `setState` 를 건너뛰는 것이 무한 루프를 막는 길이다.
 * 화면 파일의 `frozenRowTops` 가 같은 이유로 같은 가드를 쓴다.
 * **`null` 경로를 지우고 늘 새 맵을 돌려주게 바꾸지 말 것.** 재면 다시 그리고 다시 재는 고리가 된다.
 *
 * **0 이하와 못 믿을 값을 버리는 줄을 빼지 말 것.** 탭이 숨겨졌거나 전환 중에 재면
 * `getBoundingClientRect().height` 가 0 으로 나온다. 0 이 캐시에 들어가면 그 행이 접히고
 * 그 아래 오프셋이 통째로 어긋난다. 값은 저장되는데 화면에 엉뚱한 행이 보이는 사고가 그것이다.
 */
export function mergeRowHeights(current: ReadonlyMap<string, number>, measured: readonly (readonly [string, number])[]): Map<string, number> | null {
  const latest = new Map<string, number>()
  for (const [key, height] of measured) {
    if (Number.isFinite(height) && height > 0) latest.set(key, height)
  }

  let next: Map<string, number> | null = null
  for (const [key, height] of latest) {
    // 캐시에 없던 행은 추정값과 견준다. 32 를 재서 넣어 봐야 오프셋이 그대로라 바뀐 것이 아니다.
    const previous = current.get(key) ?? DEFAULT_ROW_HEIGHT
    if (Math.abs(previous - height) <= ROW_HEIGHT_EPSILON) continue
    if (next === null) next = new Map(current)
    next.set(key, height)
  }
  return next
}

/**
 * 목록에서 사라진 행의 캐시를 버린다. 뺄 것이 없으면 `null`.
 * 담당 탭과 필터로 행이 계속 들고 나는 화면이라 이것이 없으면 캐시가 끝없이 커진다.
 */
export function pruneRowHeights(current: ReadonlyMap<string, number>, keys: readonly string[]): Map<string, number> | null {
  const retained = new Set(keys)
  let next: Map<string, number> | null = null

  for (const key of current.keys()) {
    if (retained.has(key)) continue
    if (next === null) next = new Map(current)
    next.delete(key)
  }
  return next
}

/**
 * 그 행이 보이게 하는 데 필요한 새 `scrollTop`. 이미 보이면 `null`.
 *
 * 2단계에서 `scrollCellIntoView`(화면 파일 2510행)가 이것을 먼저 부른다. 지금 그 함수는
 * `document.querySelectorAll("tr[data-row-id]")` 로 대상 행을 찾는데, 창 밖 행은 DOM 에 없어
 * **화살표와 PageDown 과 Ctrl+End 가 조용히 아무것도 안 하게 된다.** 그래서 오프셋으로 먼저
 * 옮기고, 그려진 뒤에 기존 보정 로직을 돌린다.
 *
 * **고정 행 가드를 빼지 말 것.** 고정 행은 sticky 라 늘 보이는데 보정하면 들어갈 때마다
 * 제 높이만큼 위로 튄다. 화면 파일 2527행에 같은 가드가 이미 있고 이유도 같다.
 */
export function scrollTopToReveal(offsets: RowOffsets, index: number, view: RowViewport, inset: RowInset, frozenCount: number): number | null {
  if (!Number.isInteger(index) || index < 0 || index >= offsets.count) return null

  const safeFrozenCount = Math.min(offsets.count, Math.max(0, Number.isFinite(frozenCount) ? Math.trunc(frozenCount) : 0))
  if (index < safeFrozenCount) return null

  const viewTop = Number.isFinite(view.top) ? view.top : 0
  const viewHeight = Number.isFinite(view.height) ? view.height : 0
  const head = Number.isFinite(inset.head) ? inset.head : 0
  const frozen = Number.isFinite(inset.frozen) ? inset.frozen : 0
  const top = head + offsets.offsetAt(index)
  const bottom = top + offsets.heightAt(index)
  const cover = viewTop + head + frozen

  if (top < cover) return Math.max(0, top - head - frozen)
  if (bottom > viewTop + viewHeight) return Math.max(0, bottom - viewHeight)
  return null
}
