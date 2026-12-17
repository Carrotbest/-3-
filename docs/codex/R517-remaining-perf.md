# R517 남은 성능과 오류 위험 항목

상태: 구현 완료(2026-12-17). Codex 가 사용 한도에 걸려 클로드가 직접 지었다. R515, R516 배포 뒤 남겨 둔 것들이다.

## 하지 말 것부터

아래 둘은 **검토했고 안 하기로 했다. 시도하지 마라.**

- **`firestore-sync.ts` 의 `pushMergedNow` 트랜잭션 구조를 바꾸지 마라.** 저장마다 전 청크를 읽고 쓰는 것은 사실이지만, 그 읽기가 3자 병합의 입력이다. 팀원 변경과 내 변경을 합치고 `NEVER_EMPTY_KEYS` 로 빈 저장을 막는 자리다. 구조를 바꾸면 데이터 유실 경로가 열린다.
- **`JSON.stringify(a) === JSON.stringify(b)` 비교를 다른 비교로 바꾸지 마라.** 2.3MB 배열에 두 번 돌려 22.7ms 로 쟀다. 네트워크 왕복이 끝난 뒤라 입력 지연 경로가 아니다. 더 싼 비교로 바꿨다가 "같다" 를 잘못 내면 팀원의 변경이 화면에 안 뜬다.

## 수정 1. `normalized()` 가 빈 값에 죽는다

파일 `src/data/fabric-ledger.ts`, 229행.

```ts
const normalized = (value: string): string => value.normalize("NFKC").replace(/\s+/g, "").toUpperCase()
```

타입은 `string` 이지만 실제로 들어오는 값은 Firestore 와 엑셀에서 온 것이라 `undefined` 가 섞일 수 있다. 그러면 `Cannot read properties of undefined (reading 'normalize')` 로 `buildFabricLedger` 가 죽고, 창고와 DD 가 함께 백지가 된다. 조사 중 합성 레코드로 실제 재현했다.

다음으로 바꾼다.

```ts
const normalized = (value: string | null | undefined): string =>
  (value ?? "").normalize("NFKC").replace(/\s+/g, "").toUpperCase()
```

**한 줄로는 안 됐다. 실제로 돌려 보고 알았다.**

`normalized()` 만 고치고 빈 값 4행으로 장부를 만들어 보니 이번에는
`Cannot read properties of undefined (reading 'localeCompare')` 로 죽었다.
같은 파일 마지막 정렬 비교자에 가드 없는 자리가 둘 더 있다.

- 778행. `left.updatedAt || left.completedAt || left.requestDate` 가 셋 다 비면
  `undefined` 다. 끝에 `|| ""` 를 붙인다.
- 782행. `left.styleNo.localeCompare(...)`. 양쪽 다 `?? ""` 로 받는다.

셋을 다 고친 뒤 빈 값 4행으로 다시 돌려 5,193건이 나왔고 안 죽었다.
멀쩡한 데이터의 창고 지문은 653건 그대로였다.

**이 셋은 표시 경로에서만 터진다.** R516 의 `omitPresentation` 이 정렬을
건너뛰므로 저장 직전 검사 경로는 원래 안전했다.

## 수정 2. `toISOString()` 이 렌더 안에서 터진다

파일 `src/routes/DevelopmentMasterSheet.tsx`, 438행과 441행. `costAt` 열이다.

```ts
value: (row) => row.tech?.costRef?.at ? new Date(row.tech.costRef.at).toISOString().slice(0, 10) : "",
...
return <span className={...}>{at ? new Date(at).toISOString().slice(0, 10) : ""}</span>
```

`at` 이 0 이 아닌 잘못된 수(NaN, 범위 밖)면 `new Date(at)` 가 Invalid Date 가 되고 `toISOString()` 이 RangeError 를 던진다. **렌더 중이라 DD 화면이 통째로 죽는다.** 빈 값만 막고 있고 잘못된 값은 안 막는다.

같은 파일 안, `costAt` 열 정의 바로 위에 헬퍼를 둔다.

```ts
/** 잘못 저장된 시각이 렌더 중 RangeError 로 DD 를 통째로 죽이지 않게 막는다(R517). */
const costDateText = (at: number | null | undefined): string => {
  // `!at` 가 undefined, null, 0, NaN 을 함께 막는다. 0 은 예전 코드도 빈칸이었다.
  if (!at || !Number.isFinite(at)) return ""
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10)
}
```

**첫 판은 `typeof at !== "number"` 로 썼다가 `at === 0` 의 동작을 바꿔 버렸다.**
예전 코드는 `at ? ... : ""` 라 0 이 빈칸이었는데, 0 은 유한한 수라서
`1970-01-01` 이 찍혔다. `!at` 로 바꿔 예전 동작을 되돌렸다.
같은 열의 `stale` 계산도 `at ?` 라 0 을 거짓으로 본다. 둘이 맞아야 한다.

438행과 441행 두 자리 모두 `costDateText(...)` 를 쓰게 바꾼다. 441행의 `stale` 계산은 그대로 둔다.

## 수정 3. 큰 JSON 을 탭 열 때마다 다시 읽는다

`public/data/gd-agg/weight.json` 이 2.2MB, `public/data/trend/feed.json` 이 2.8MB 다. 탭을 옮길 때마다 다시 받아 다시 파싱한다.

**영구 캐시로 만들지 마라.** TREND 수집기가 매일 갱신하고, 화면에는 탭을 다시 볼 때 새로 읽는 길(`HomeTrendSection`)이 있다. 영구 캐시면 하루 종일 열어 둔 사용자가 갱신을 영영 못 본다. **5분 TTL 로 한다.**

`src/data/trend.ts` 130행과 `src/data/gd-agg.ts` 122행, 두 `readJson` 에 각각 같은 모양으로 넣는다. 두 파일은 각자 제 캐시를 가진다. 공용 모듈을 새로 만들지 마라.

`readJson` 바로 위에 둔다.

```ts
/** 같은 파일을 탭 옮길 때마다 다시 받지 않는다(R517). 수집기가 매일 갱신하므로 5분만 들고 있는다. */
const JSON_TTL_MS = 5 * 60 * 1000
const jsonCache = new Map<string, { at: number; value: unknown }>()
```

`readJson` 본문을 이렇게 만든다. 이름만 `gd-agg` 쪽은 경로가 다르다.

```ts
async function readJson<T>(name: string): Promise<T | null> {
  const hit = jsonCache.get(name)
  if (hit && Date.now() - hit.at < JSON_TTL_MS) return hit.value as T
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/trend/${name}`, { cache: "no-cache" })
    if (!res.ok) return null
    const value = (await res.json()) as T
    jsonCache.set(name, { at: Date.now(), value })
    return value
  } catch {
    // 수집이 한 번도 돌지 않았거나 오프라인이면 화면은 안내 문구만 띄운다.
    return null
  }
}
```

**실패한 결과를 캐시에 넣지 마라.** `null` 은 담지 않는다. 오프라인이 5분 동안 굳는다. 위 코드가 그렇게 되어 있다. 기존 `catch` 주석은 그대로 둔다.

## 수정 4. 안 쓰는 폰트를 받고 있다

파일 `index.html`, 9행. 구글 폰트 주소에 `Roboto+Serif:wght@400;500;600;700` 이 들어 있다. **`font-serif` 를 쓰는 컴포넌트가 하나도 없다.** `src/index.css` 에 변수만 있고 쓰는 데가 없는 것을 확인했다.

주소에서 `&family=Roboto+Serif:wght@400;500;600;700` 만 지운다. **`src/index.css` 의 `--font-serif` 변수는 건드리지 마라.** 지우면 나중에 쓸 때 폰트 자체가 없어진 것인지 변수가 없어진 것인지 구분이 안 된다. 변수는 두면 시스템 serif 로 떨어진다.

**다른 폰트나 다른 굵기를 함께 지우지 마라.** Inter, Manrope, Roboto Mono 는 쓰인다.

## 수정 5. 탭을 닫을 때 마지막 편집이 날아갈 수 있다

파일 `src/store/useAppStore.ts`, 641행부터 645행.

```ts
if (typeof window !== "undefined") {
  // 탭을 닫거나 숨길 때 남은 편집을 흘려보낸다. beforeunload 에서는 비동기를 기다릴 수 없어 즉시 기동만 한다.
  window.addEventListener("beforeunload", () => { void flushDevelopmentRecords() })
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") void flushDevelopmentRecords() })
}
```

`flushDevelopmentRecords()` 를 불러도 IndexedDB 쓰기와 Firestore 전송이 비동기라 탭이 바로 닫히면 못 끝낸다. 디바운스 500ms 안의 편집과 전송 중이던 편집이 조용히 사라진다. DD 는 그러면 안 되는 데이터다.

**저장 방식은 그대로 두고 경고만 붙인다.** 아래로 바꾼다.

```ts
if (typeof window !== "undefined") {
  // 탭을 닫거나 숨길 때 남은 편집을 흘려보낸다. beforeunload 에서는 비동기를 기다릴 수 없어 즉시 기동만 한다.
  window.addEventListener("beforeunload", (event) => {
    void flushDevelopmentRecords()
    // 저장이 아직 안 끝났으면 브라우저 확인창으로 닫기를 막는다(R517).
    // 여기서 비동기를 기다릴 길이 없다. 사람에게 물어보는 것이 유일하게 확실한 방법이다.
    const state = useAppStore.getState().recordsSaveState
    if (recordsSaveTimer || state === "pending" || state === "saving") event.preventDefault()
  })
  // bfcache 와 모바일 사파리에서는 beforeunload 가 안 뜬다. pagehide 가 그 자리를 메운다.
  window.addEventListener("pagehide", () => { void flushDevelopmentRecords() })
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") void flushDevelopmentRecords() })
}
```

**지킬 것.**

- `event.returnValue` 에 문자열을 넣지 마라. 요즘 브라우저는 무시하고 자기 문구를 띄운다.
- **저장 자체를 동기로 바꾸려 하지 마라.** IndexedDB 도 Firestore 도 동기 API 가 없다.
- **`localStorage` 에 records 를 통째로 넣는 식으로 풀지 마라.** 2.4MB 를 닫는 순간 직렬화하는 것이고 용량 상한에도 걸린다.
- `RECORDS_SAVE_DELAY` 값을 바꾸지 마라. 500ms 는 연속 붙여넣기를 묶는 값이다.
- `flushDevelopmentRecords`, `persistRecordsNow`, `scheduleRecordsSave` 의 본문을 고치지 마라.
- 새로고침 배너(`UpdateBanner`)는 `flushDevelopmentRecords` 와 `awaitPendingPushes` 를 먼저 기다린 뒤 `location.reload()` 한다. 그때는 대기 중인 저장이 없으므로 이 확인창이 뜨지 않는다. **그 순서를 바꾸지 마라.**

## 검증

`npm run build` 와 `tsc --noEmit`.

수정 1 과 수정 2 는 크래시를 막는 것이라 실행으로 확인했다. 빈 값이 섞인
레코드로 장부를 만들어 안 죽는지, 멀쩡한 데이터의 창고 지문이 653건
그대로인지, `costDateText` 가 NaN, Infinity, 범위 밖 수, 0, 문자열에서
던지지 않고 예전과 같은 값을 내는지 봤다.

수정 3, 4, 5 는 브라우저가 있어야 보인다. 빌드 산출물에서 폰트 주소를
확인했고 나머지 둘은 diff 로 봤다.
