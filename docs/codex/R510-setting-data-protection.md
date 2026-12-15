# R510 — SETTING 데이터 보호 탭을 사실과 맞추기

상태: 미착수. SETTING 화면 개선 갈래 3이다. R506(작업 이력)과 R507(권한 표)은 끝났다.
브랜치 `claude/setting-screen-926cde`, 워크트리
`C:\Users\hkpark\Desktop\fabric-rnd\.claude\worktrees\setting-screen-926cde` 에서 작업한다.

고치는 파일은 둘이다.
- `src/data/backup-export.ts`
- `src/components/settings/DataProtectionPanel.tsx`

샘플대장 44% 를 줄이는 이야기(크기 축소, 청크 수 표시, 폐기분 분리)는 **여기 넣지 않는다.**
박향근 답을 기다리는 건이다.

---

## 1. JSON 백업 설명이 사실과 다르다 (가장 큰 건)

지금 화면 글자: **"전체 데이터를 복원용 JSON 한 파일로 내려받습니다."**

`buildJsonBackup` 은 이렇다.

```ts
const state = useAppStore.getState()
const data = Object.fromEntries(CACHE_KEYS.map((key) => [key, state[key]]))
```

**`CACHE_KEYS` 25개가 전부고, 서버가 아니라 이 브라우저 스토어에서 뜬다.**
빠지는 것이 이만큼이다.

| 빠지는 것 | 어디 사는가 | 없으면 |
|---|---|---|
| 사용자와 화면 권한 | `users` 컬렉션 | **권한을 통째로 다시 깔아야 한다** |
| 원가계산서 전 버전 | `costSheets` 컬렉션 | 견적 이력이 사라진다 |
| 자료 라이브러리 | `referenceItems` 컬렉션 | 304건 분류가 사라진다 |
| 작업 이력 | `auditLog` 컬렉션 | 되돌리기 근거가 사라진다 |
| GD MES 사실층 | `gdFabricData` 컬렉션 | 다시 수집하면 된다 |
| 메일 수신자 | `state/mailRecipients` | `CACHE_KEYS` 밖이라 안 담긴다 |
| Teams 웹훅 | `state/teamsWebhook` | 같다 |
| 의뢰·분석 사진 | Firebase Storage | 파일이 통째로 없다 |

소유자가 이 버튼 하나로 전부 지킨다고 믿고 있는 것이 문제다. **백업 범위를 넓히지 않는다.**
`users` 를 파일에 담는 것은 권한 정보를 평문으로 내려받는 일이고, Storage 사진까지 담으면
파일이 수백 MB 가 된다. **담는 것을 늘리는 대신 무엇이 안 담기는지 적는다.**

### 할 것

`backup-export.ts` 의 `buildJsonBackup` 위에 주석을 단다.

```ts
/**
 * 복원용 JSON 백업. **`CACHE_KEYS` 25개뿐이고 서버가 아니라 이 브라우저 스토어에서 뜬다.**
 *
 * 다음은 **들어가지 않는다.** 별도 컬렉션이거나 `state/` 밖이거나 파일이다.
 * `users`(사용자와 화면 권한), `costSheets`, `referenceItems`, `auditLog`, `gdFabricData`,
 * `presence`, `state/mailRecipients`, `state/teamsWebhook`, Firebase Storage 사진.
 *
 * **범위를 넓히지 말 것.** `users` 는 권한을 평문으로 내려받는 일이고
 * Storage 사진까지 담으면 파일이 수백 MB 가 된다. 화면이 무엇이 빠지는지 적는 쪽으로 푼다.
 * 그 목록은 `DataProtectionPanel` 의 `EXTRA_COLLECTIONS` 와 **같이 고쳐야 한다.**
 */
```

화면 글자를 바꾼다.

```tsx
<p className="mt-1 text-xs text-[var(--muted-foreground)]">
  이 브라우저에 있는 위 표의 데이터만 담습니다. 사용자와 화면 권한, 원가계산서, 자료 라이브러리,
  작업 이력, 의뢰·분석 사진은 들어가지 않습니다. 주간 자동 백업도 범위가 같습니다.
</p>
```

**"전체 데이터" 라는 말을 되살리지 말 것.**

## 2. 표가 이 브라우저 값인지 서버 값인지 안 적혀 있다

`항목 수`·`크기`·`한도 대비` 세 열은 `useAppStore` 값이고 `서버 마지막 저장`·`저장한 사람` 두 열만
`readStateMetas` 가 읽은 서버 값이다. 섞여 있는데 표에 그 말이 없다.

표 머리를 둘로 묶는다. `<thead>` 에 줄을 하나 더 얹어 `colSpan` 으로 가른다.

```tsx
<tr>
  <th className="px-4 py-1" />
  <th className="px-3 py-1 text-left text-[10px] font-medium" colSpan={4}>이 브라우저</th>
  <th className="px-3 py-1 text-left text-[10px] font-medium" colSpan={2}>서버</th>
</tr>
```

맨 아래 안내문에 한 줄 더한다.

```
항목 수와 크기는 지금 이 브라우저에 있는 값입니다. 서버 값과 다르면 아직 전송 중이거나 저장이 실패한 것입니다.
```

## 3. 쓰지 않는 키가 그냥 서 있다

`CACHE_KEYS` 에 `study` 와 `studyFiles` 가 남아 있다. `/study` 는 R321 에서 `referenceItems`
컬렉션으로 옮겨 갔고 `study` 스토어 키는 **호출처 없는 죽은 코드**다(CLAUDE.md 자료 라이브러리 절).

**`CACHE_KEYS` 에서 빼지 말 것.** `tools/backup` 의 `KEYS` 와 짝이고, 빼면 그 키의 서버 문서가
동기화에서 사라져 옛 값을 다시 볼 길이 없어진다. 표에서 쓰지 않는다고 적기만 한다.

```ts
/** 화면이 더 읽지 않는 키. 지우지 않고 표에 쓰지 않는다고만 적는다(R321 에서 referenceItems 로 옮겼다). */
const RETIRED_KEYS = new Set(["study", "studyFiles"])
```

이름 칸에 뱃지를 붙이고 행을 흐리게 한다.

```tsx
<td className={cn("px-4 py-2 font-medium", RETIRED_KEYS.has(row.key) && "text-[var(--muted-foreground)]")}>
  {row.label}
  {RETIRED_KEYS.has(row.key)
    ? <Badge variant="secondary" className="ml-1.5 text-[10px]" title="화면이 더 읽지 않습니다. 옛 값만 남아 있습니다.">사용 안 함</Badge>
    : null}
</td>
```

## 4. 가장 큰 데이터가 표에 아예 없다

`state/` 밖에 사는 것이 표에 한 줄도 없다. `gdFabricData` 는 17,401건이고
`referenceItems` 304건, `auditLog` 는 90일치가 쌓인다. 「저장 상태」를 보는 자리인데
가장 큰 것들이 빠져 있다.

새 카드 「별도 컬렉션」을 「저장 실패」 **위**에 둔다.

```ts
/**
 * `state/{key}` 밖에 사는 데이터. **JSON 백업에 들어가지 않는다.**
 * `buildJsonBackup` 의 주석과 **같이 고쳐야 한다.**
 */
const EXTRA_COLLECTIONS: { id: string; label: string; note: string }[] = [
  { id: "users", label: "사용자와 화면 권한", note: "문서 하나가 사람 하나입니다" },
  { id: "costSheets", label: "원가계산서", note: "문서 하나가 버전 하나입니다" },
  { id: "referenceItems", label: "자료 라이브러리", note: "문서 하나가 자료 하나입니다" },
  { id: "auditLog", label: "작업 이력", note: "90일이 지나면 사라집니다" },
  { id: "gdFabricData", label: "GD MES 원본", note: "최근 2년치입니다. 다시 수집할 수 있습니다" },
]
```

건수는 **버튼을 눌렀을 때만** 센다.

```ts
const countExtras = async () => {
  setCounting(true)
  try {
    const entries = await Promise.all(EXTRA_COLLECTIONS.map(async (item) => {
      try {
        const snap = await getCountFromServer(collection(db, item.id))
        return [item.id, snap.data().count] as const
      } catch {
        return [item.id, null] as const
      }
    }))
    setExtraCounts(Object.fromEntries(entries))
  } finally {
    setCounting(false)
  }
}
```

**`getDocs` 로 바꾸지 말 것.** `getCountFromServer` 는 집계 질의라 문서를 하나도 돌려주지 않는다.
`gdFabricData` 를 `getDocs` 로 세면 **한 번에 읽기 17,401회**다. 무료 한도가 하루 50,000 이다
(CLAUDE.md 주의 절). 같은 이유로 **화면을 열 때 저절로 세게 하지 말 것.** 버튼이라야 한다.

카드 설명에 적는다.

```
state 문서 밖에 따로 사는 데이터입니다. 위 표에도 JSON 백업에도 들어가지 않습니다.
건수는 누를 때만 셉니다.
```

import 는 `firebase/firestore` 의 `collection`, `getCountFromServer` 와 `@/data/firebase` 의 `db` 다.

---

## 손대지 않는 것 (사람이 정할 일)

- **「1팀 창고 데이터 일괄 교체」** 가 이 탭에 있다. 되돌릴 수 없는 엑셀 업로드다.
  R241 이 걷어낸 업로드 경로들과 성격이 같은데 이것만 남아 있다. 옮기거나 없애는 것은 박향근이 정한다.
- 샘플대장 크기 축소, 청크 수 표시, 주간 증가 표시.
- 백업에 담는 범위를 넓히는 것.

## 하지 말 것

- `CACHE_KEYS` 에서 키를 빼지 마라. `tools/backup` 의 `KEYS` 와 짝이다.
- 백업에 담는 범위를 넓히지 마라.
- 새 업로드 경로를 만들지 마라(R241).
- `gdFabricData` 를 구독하거나 `getDocs` 로 읽지 마라.
- `state/mailRecipients` 와 `state/teamsWebhook` 을 `CACHE_KEYS` 에 넣지 마라.
- 기존 데이터를 건드리는 이관 코드를 만들지 마라.
- 커밋하거나 푸시하지 마라.
- 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 넣지 마라.

## 검증

`npm run build` 를 모든 수정을 마친 뒤 한 번만. 오류 0 이면 성공.
