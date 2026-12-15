# R509 — GD 버튼 새 자료 표시와 전체 미리보기 미러링

상태: 미착수. 2026-12-15 박향근 지시 여섯 가지 중 **4번과 6번**이다.
1·2·3번은 R508에서 끝났다. **5번(엑셀 전 열)은 코드 변경 없음으로 정해졌다.**
2026-12-15 박향근 확정: 숨긴 열은 애초에 내보내기에 영향이 없고(`dd-export.ts`는
화면 열이 아니라 제 고정 70열을 쓴다), 웹 전용 열을 빼 둔 기존 결정도 유지한다.
**`src/data/dd-export.ts`를 열지도 고치지도 말 것.**

고치는 파일은 둘이다.
| 파일 | 조치 |
|---|---|
| `src/data/view-prefs.ts` | 문자열 보기 설정 한 줄을 읽는 `loadViewText` 추가 |
| `src/routes/DevelopmentMasterSheet.tsx` | 4번·6번 본문 |

---

## 4. 「GD 데이터 채우기」 버튼에 새 자료 표시

아침 MES 수집이 돌아 새로 적재된 것이 있으면 버튼이 눈에 띄게 만든다.

### 신호는 이미 있다. 새로 만들지 말 것

`gdFabricMeta/sync` 문서 하나(R487)다. `tools/gd-mes/upload.mjs` 465~467행이 적재를
마칠 때마다 `uploadedAt`(ISO), `documentCount`, `writtenCount`를 덮어쓴다.
`readGdSyncStatus()`가 그 한 건을 읽고 **DD MASTER가 관리자에게 이미 부르고 있다**
(3914~3922행 `useEffect`). 그러니 **읽기는 지금과 같은 한 건 그대로다.**

**`gdProcessCard`나 `gdFabricData` 컬렉션을 구독하거나 통째로 읽지 말 것.**
`CLAUDE.md`가 양쪽 다 금지한다. 한 사람이 화면을 한 번 여는 데 읽기 수천 회가 되어
무료 한도가 찬다. 실제로 채울 것이 몇 칸인지는 대화상자가 열릴 때 `loadGdFillPlan`이
`where("arrangeNo","in",chunk)`로 세므로 버튼에서 미리 세지 말 것.

### view-prefs에 문자열 하나 읽기를 더한다

`src/data/view-prefs.ts`에 `loadViewFlag` 바로 아래로 넣는다. 기존 함수들과 같은 꼴로
`try`/`catch`를 두고 저장소가 막혀도 기본값을 준다.

```ts
/** 문자열 하나짜리 보기 값(마지막으로 본 표시 등). 저장은 saveViewPref 가 JSON 으로 한다. */
export function loadViewText(key: string, fallback: string): string {
  if (typeof window === "undefined") return fallback
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    const stored = JSON.parse(raw) as unknown
    return typeof stored === "string" ? stored : fallback
  } catch {
    return fallback
  }
}
```

### 화면 쪽

`DevelopmentMasterSheet.tsx` 상단 저장 키 상수 자리(71행 `OPEN_GROUPS_STORAGE_KEY` 근처)에:

```ts
/** 마지막으로 GD 채우기 창을 열었을 때의 수집 시각. 개인 브라우저 값이다. */
const GD_FILL_SEEN_STORAGE_KEY = "dd-gd-fill-seen-v1"
```

3913~3922행의 `gdSyncStale` 상태와 `useEffect`를 아래로 바꾼다. 상태 하나를 더 두고
받은 상태 문서를 통째로 들고 있는다.

```ts
  const [gdSyncStale, setGdSyncStale] = useState<number | null>(null)
  const [gdSyncAt, setGdSyncAt] = useState("")
  const [gdSyncWritten, setGdSyncWritten] = useState(0)
  const [gdSeenAt, setGdSeenAt] = useState(() => loadViewText(GD_FILL_SEEN_STORAGE_KEY, ""))
  useEffect(() => {
    if (!isAdmin) return
    let active = true
    void readGdSyncStatus().then((status) => {
      if (!active || !status) return
      setGdSyncStale(gdSyncStaleDays(status.collectionLatestInputDate, new Date()))
      setGdSyncAt(status.uploadedAt)
      setGdSyncWritten(status.writtenCount)
      // 이 브라우저에서 한 번도 창을 연 적이 없으면 조용히 기준만 세운다.
      // 그러지 않으면 처음 여는 사람에게 늘 "새 자료"가 떠서 표시가 뜻을 잃는다.
      if (status.uploadedAt) setGdSeenAt((current) => {
        if (current) return current
        saveViewPref(GD_FILL_SEEN_STORAGE_KEY, status.uploadedAt)
        return status.uploadedAt
      })
    }).catch(() => undefined)
    return () => { active = false }
  }, [isAdmin])
  /**
   * 마지막으로 창을 연 뒤 수집이 다시 돌았고 그때 적재된 문서가 있으면 새 자료다(R509).
   * **`writtenCount` 검사를 빼지 말 것.** 수집기는 받아올 것이 없어도 매일 돌면서
   * `uploadedAt` 을 갱신한다. 그것만 보면 날마다 "새 자료"가 떠서 아무도 안 본다.
   */
  const gdFresh = Boolean(gdSyncAt && gdSeenAt && gdSyncAt !== gdSeenAt && gdSyncWritten > 0)
  const openGdFill = () => {
    if (gdSyncAt) { setGdSeenAt(gdSyncAt); saveViewPref(GD_FILL_SEEN_STORAGE_KEY, gdSyncAt) }
    setGdFillOpen(true)
  }
```

`loadViewText`와 `saveViewPref`를 `@/data/view-prefs` import 줄에 더한다
(`saveViewPref`는 이미 들어와 있다).

버튼(R508 뒤 기준 4404행 근처, `{isAdmin ? <Button ... Database ...`)을 이렇게 바꾼다.
**`isAdmin` 게이트 셋(버튼, `GdFillDialog` 마운트, `applyGdFill` 앞머리)을 풀지 말 것.**
2026-12-14 확정이고 이유는 `applyGdFill` 주석에 있다.

```tsx
{isAdmin ? <Button type="button" size="sm" variant="outline"
  className={`relative ${gdFresh ? "border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-400/60 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-100 dark:hover:bg-amber-500/25" : ""}`}
  title={gdFresh
    ? `GD 수집이 다시 돌았습니다. 새로 적재된 ${gdSyncWritten.toLocaleString("ko-KR")}건이 있습니다. 눌러서 채울 것을 보십시오.`
    : gdSyncStale !== null && gdSyncStale >= GD_SYNC_WARN_DAYS
      ? `GD 수집이 ${gdSyncStale}일 밀려 있습니다. 눌러서 확인하십시오.`
      : "Arrange#로 GD Hanger Tag와 대조해 DD의 빈칸만 채웁니다"}
  onClick={openGdFill}><Database className="size-4" />{gdSyncStale !== null && gdSyncStale >= GD_SYNC_WARN_DAYS ? <span className={`absolute right-1 top-1 size-1.5 rounded-full ${gdSyncStale >= GD_SYNC_ALERT_DAYS ? "bg-[var(--destructive)]" : "bg-amber-500"}`} /> : null}GD 데이터 채우기{gdFresh ? <span className="ml-1 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">새 자료</span> : null}</Button> : null}
```

- 수집이 밀렸음을 알리는 **빨강·앰버 점은 그대로 둔다.** 새 자료 표시와 뜻이 다르다.
  하나는 "자료가 안 들어온다", 하나는 "들어왔으니 눌러라"다.
- **깜빡이는 애니메이션을 넣지 말 것.** 도구줄에 늘 떠 있는 버튼이라 눈을 끈다.
  테두리와 바탕색, 「새 자료」 알약으로 충분하다.
- `onClick`을 `openGdFill` 하나로 두고 `setGdFillOpen(true)`를 직접 부르지 말 것.
  그 자리가 "봤다"를 적는 유일한 자리다.

---

## 6. 전체 미리보기를 담당 탭의 미러링으로 바꾼다

지금 전체 미리보기(`owner === ALL`)는 도구줄 「완료 제외」 토글과 **무관하게** 완료·DROP·
REJECT 행을 늘 감춘다. 담당 탭은 토글이 정한다. 둘을 같게 만든다.
기본값은 `hideClosed = true`(1717행)라 **처음 보이는 모습은 지금과 똑같다.**
달라지는 것은 토글을 껐을 때 전체 미리보기에도 완료 행이 나온다는 것뿐이다.

고칠 줄은 둘이다(R508 뒤 기준 1970행대, 2010행대).

1) `passesBaseFilters` 안

```ts
    // 전체 탭은 진행 중인 건만 본다. 담당 탭은 숨김을 켰을 때만 감춘다.
    if ((owner === ALL || hideClosed) && status === ALL && isClosedRecord(record)) return false
```
를 이렇게 바꾼다.
```ts
    // 완료 제외는 전체 미리보기와 담당 탭이 같다(R509). 토글 하나가 양쪽을 정한다.
    if (hideClosed && status === ALL && isClosedRecord(record)) return false
```

2) `ordered`의 두 번째 `.sort` 안

```ts
        // 담당 탭에서는 끝난 건을 위로 모은다. 상태를 바꾸는 즉시 자리가 올라간다.
        if (owner === ALL || hideClosed) return 0
```
를 이렇게 바꾼다.
```ts
        // 완료 제외를 끄면 끝난 건을 위로 모은다. 전체 미리보기도 같다(R509).
        if (hideClosed) return 0
```

### 반드시 지킬 것

- **전체 미리보기는 읽기 전용 그대로다.** 2034행 `editEnabled = owner !== ALL && ...`을
  건드리지 말 것. R307에서 열었다가 R310에서 같은 날 되돌린 자리다. `dragEnabled`,
  `editDeniedMessage`, 1704~1711행 `previewNotice` 전부 그대로다.
- **담당이 비었거나 명단 밖인 행은 계속 전체 미리보기에만 보인다.** 그 행들은
  `createBlankDevRecord`가 `devStatus: "진행중"`을 넣으므로(`dd-workflow.ts` 352행)
  완료 판정(`CLOSED_STATUSES` = 완료·DROP·REJECT)에 절대 안 걸린다. 토글을 어느 쪽으로
  두어도 사라지지 않는다. **이 사실이 이번 변경이 안전한 근거다.**
  2026-12-14에 메일 한 통이 360행으로 들어가 하루 넘게 쌓인 이유가 그 행들이 어느
  담당 탭에도 안 뜨기 때문이었다(R500). 보이는 길을 좁히지 말 것.
- `owner` 필터 자체(1970행 `if (owner !== ALL && !ownerIncludes(...))`)는 그대로다.
  전체 미리보기는 여전히 모든 행을 담는다. 담당 탭 여섯의 합으로 바꾸지 말 것.
- `ordered`의 `useMemo` 의존성 배열에서 `owner`를 빼지 말 것. 1번 줄 위쪽의
  담당 거르기가 아직 `owner`를 쓴다.

## 하지 말 것

- `src/data/dd-export.ts`를 열지도 고치지도 말 것(5번은 변경 없음으로 확정).
- `src/data/gd-fabric.ts`, `src/components/dd/GdFillDialog.tsx`를 고치지 말 것.
  대화상자는 지금도 같은 상태 문서를 읽어 제 안내문을 그린다.
- `tools/gd-mes/` 아래를 고치지 말 것. 표시 문서는 이미 쓰고 있다.
- `CACHE_KEYS`에 `dd-gd-fill-seen-v1`을 넣지 말 것. 개인 브라우저 값이다.
- 1·2·3번으로 고친 자리(열 보기 버튼, 검색칸, 담당 묶음 정리)를 되돌리지 말 것.

## 검증

`npm run build`(= `tsc --noEmit && vite build`) 한 번만 돌린다. 통과해야 한다.
