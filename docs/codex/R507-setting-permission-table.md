# R507 — SETTING 권한 표의 빈 구멍 메우기

상태: 미착수. R506 다음이다. SETTING 화면 개선 갈래 2다.
브랜치 `claude/setting-screen-926cde`, 워크트리
`C:\Users\hkpark\Desktop\fabric-rnd\.claude\worktrees\setting-screen-926cde` 에서 작업한다.

## 배경

권한 표는 실제 운영에 쓰는 화면이다. 1팀·2팀·정산관리팀·사업부서가 같은 앱을 쓴다.
그런데 네 가지가 비어 있다.

| 파일 | 조치 |
|---|---|
| `src/data/screen-permissions.ts` | `ACCESS_GROUPS` 에 `gdDataCenter` 한 줄 |
| `src/data/users-admin.ts` | 권한 변경 시각·사람을 읽어 넘김, `usePendingUserCount` 추가 |
| `src/components/settings/UserApprovalPanel.tsx` | 상태 요약, 사람 검색, 권한 변경 표시 |
| `src/components/layout/AppSidebar.tsx` | SETTING 항목에 승인 대기 뱃지 |

---

## 1. GD DATA CENTER 가 권한 표에 없다

`SCREEN_PERMISSION_OPTIONS` 에는 `gdDataCenter`(19행, `/gd`)가 있는데
`ACCESS_GROUPS` 세 묶음 어디에도 없다. 저장소 전체에서 이 키를 쓰는 곳이 그 한 줄뿐이다.

그래서 **소유자가 화면에서 이 권한을 볼 수도 고칠 수도 없다.**
`normalizeScreenAccess` 의 fallback 이 `edit` 이라, 저장값이 없는 사용자는 편집으로 열려 있다.

`ACCESS_GROUPS` 의 「분석·자료」 묶음에 `gdDataCenter` 를 더한다. `costSheet` 뒤가 좋다.

```ts
{ label: "분석·자료", keys: ["rdda", "fabricAnalysis", "costSheet", "gdDataCenter", "fabricTrend", "portfolio", "processInnovation", "ts", "study", "protocol"] },
```

**이것 말고는 아무것도 바꾸지 마라.**

- `DEFAULT_NONE_KEYS` 에 넣지 마라. 넣으면 지금 쓰고 있는 사람의 권한이 말없이 사라진다.
- `READ_ONLY_KEYS` 에 넣지 마라.
- `normalizeScreenAccess` 의 fallback 을 건드리지 마라.
- 기존 `users/{uid}` 문서를 고치는 이관 코드를 만들지 마라.

열만 생기면 소유자가 사람마다 보고 정한다. 그것이 이 변경의 전부다.

## 2. 권한을 누가 언제 바꿨는지 보이지 않는다

`users/{uid}` 에 `permissionsUpdatedAt` · `permissionsUpdatedBy` · `approvedAt` · `approvedBy`
네 필드가 쌓인다(`updateUserAccess`, `approveUser`, `rejectUser` 가 쓴다).
그런데 `ManagedUser` 가 그 값을 읽지 않아 **화면 어디에도 안 나온다.**
작업 이력 탭도 권한 변경은 안 남긴다(`logAction` 은 저장 길목 다섯 곳만 본다).
그래서 권한 사고가 나면 추적할 자료가 전혀 없다.

### 2-1. `users-admin.ts`

`ManagedUser` 에 두 필드를 더한다.

```ts
  /** 소유자가 마지막으로 권한을 고친 시각(ISO). 없으면 한 번도 안 고친 것이다. */
  permissionsUpdatedAt: string | null
  permissionsUpdatedBy: string | null
```

`listenManagedUsers` 의 `data` 타입에 `permissionsUpdatedBy?: string`을 더하고
(`permissionsUpdatedAt` 은 이미 `unknown` 으로 받고 있다) 매핑에 두 줄을 더한다.
`requestedAt` 과 같은 방식이다.

```ts
        const stamp = (value: unknown): string | null => {
          const date = (value as { toDate?: () => Date } | null | undefined)?.toDate
          return typeof date === "function" ? date.call(value).toISOString() : null
        }
```

`stamp` 는 파일 위쪽 `STATUS_ORDER` 아래에 둔다. 매핑에서는 이렇게 쓴다.

```ts
          permissionsUpdatedAt: stamp(data.permissionsUpdatedAt),
          permissionsUpdatedBy: typeof data.permissionsUpdatedBy === "string" ? data.permissionsUpdatedBy : null,
```

`requestedAt` 도 같은 `stamp` 를 쓰도록 바꾼다(지금 쓰는 식과 결과가 같다).

**`permissionsUpdatedAt` 을 쓰는 다른 자리를 건드리지 마라.** `listenManagedUsers` 안에서
승인 대기 사용자의 신청 부서 기본값을 쓸지 정하는 판정(R218)이 그 값을 본다. 그 줄은 그대로 둔다.

### 2-2. `UserApprovalPanel.tsx`

사용자 칸(이름·메일이 있는 `td`)의 메일 줄 아래에 한 줄 더한다.

```tsx
<span className="block truncate text-[10px] text-[var(--muted-foreground)]"
  title={member.permissionsUpdatedAt
    ? `권한 수정 ${fmtDateFull(member.permissionsUpdatedAt)} ${fmtTime(member.permissionsUpdatedAt)}${member.permissionsUpdatedBy ? ` · ${member.permissionsUpdatedBy}` : ""}`
    : "소유자가 아직 이 사용자의 권한을 고친 적이 없습니다"}>
  {member.permissionsUpdatedAt ? `권한 ${fmtDateFull(member.permissionsUpdatedAt)}` : "권한 미수정"}
</span>
```

`fmtDateFull` 과 `fmtTime` 은 `@/data/format` 에서 받는다.

## 3. 승인 대기가 SETTING 을 열기 전에는 안 보인다

가입 신청이 들어와도 소유자가 우연히 SETTING 에 들어가야 안다.
사이드바 SETTING 항목에 대기 건수를 띄운다.

### 3-1. `users-admin.ts` 에 훅을 더한다

```ts
/**
 * 승인 대기 건수. 소유자만 구독한다.
 *
 * **`NAV_BADGE_SOURCES`(R341) 에 넣지 마라.** 그쪽은 「마지막으로 그 화면을 본 뒤로 새것」을
 * 세는 장치라 읽음 기준선이 붙는다. 승인 대기는 **승인하기 전까지 남아 있어야 한다.**
 *
 * `isOwner` 를 인자로 받는다. `./auth` 를 import 하면 순환 참조가 생길 자리다.
 */
export function usePendingUserCount(isOwner: boolean): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!isOwner) { setCount(0); return }
    return onSnapshot(
      query(collection(db, "users"), where("status", "==", "pending")),
      (snap) => setCount(snap.size),
      // 규칙이 막혀도 화면이 죽지 않게 0으로 받는다.
      () => setCount(0),
    )
  }, [isOwner])
  return count
}
```

import 에 `useEffect`, `useState`(react)와 `query`, `where`(firebase/firestore)를 더한다.

`firestore.rules` 는 **고치지 마라.** `match /users/{uid}` 의
`allow read: if isSignedIn() && (request.auth.uid == uid || isOwner())` 가 이미 통과시킨다.
`listenManagedUsers` 가 같은 컬렉션을 조건 없이 구독해 쓰고 있는 것이 그 근거다.

### 3-2. `AppSidebar.tsx`

`badgeOf` 를 고친다(89행 근처).

```ts
  const pendingUsers = usePendingUserCount(isOwner)

  const badgeOf = (path: string): NavBadgeValue | undefined => {
    // SETTING 뱃지는 승인 대기 건수다. 읽음 기준선을 두지 않는다(위 훅 주석 참조).
    if (path === "/setting") return pendingUsers ? { kind: "count", count: pendingUsers } : undefined
    const key = navBadgeKeyForPath(path)
    return key ? badges[key] : undefined
  }
```

`isOwner` 는 이 컴포넌트에 이미 있다(98행이 쓴다).
**`NAV_BADGE_SOURCES` 에 `setting` 을 더하지 마라.**

## 4. 상태 요약과 사람 검색

표가 승인된 사람만 보여 주고, 대기는 팝업, 거부는 체크박스다.
**세 상태의 숫자를 한자리에서 볼 수 없다.** 사람 검색도 없다.

`UserApprovalPanel` 머리말 아래 범례 줄(`없음 / 읽기 / 편집` 설명이 있는 상자) **위**에
한 줄을 넣는다.

```tsx
<p className="mt-2 text-xs text-[var(--muted-foreground)]">
  승인 <strong className="tabular-nums text-[var(--foreground)]">{counts.approved}</strong>명
  · 대기 <strong className="tabular-nums text-[var(--foreground)]">{counts.pending}</strong>명
  · 거부 <strong className="tabular-nums text-[var(--foreground)]">{counts.rejected}</strong>명
</p>
```

```ts
const counts = useMemo(() => ({
  approved: managedUsers.filter((member) => member.status === "approved").length,
  pending: managedUsers.filter((member) => member.status === "pending").length,
  rejected: managedUsers.filter((member) => member.status === "rejected").length,
}), [managedUsers])
```

검색은 머리말 오른쪽 `거부됨도 보기` 체크박스 왼쪽에 둔다.

```tsx
<Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="이름·메일 검색"
  className="h-8 w-44 text-xs" aria-label="사용자 검색" />
```

`rows` memo 에 건다. 이름과 메일만 본다.

```ts
const rows = useMemo(() => {
  const needle = search.trim().toLowerCase()
  return managedUsers.filter((member) =>
    (member.status === "approved" || (showRejected && member.status === "rejected"))
    && (!needle || `${member.name ?? ""} ${member.email}`.toLowerCase().includes(needle)))
}, [managedUsers, showRejected, search])
```

**검색어를 저장하지 마라.** 다음에 열었을 때 사람이 왜 안 보이는지 헷갈린다.

**검색이 걸린 상태에서 「전체 적용」 일괄 버튼을 누르면 보이는 사람에게만 적용된다.**
지금도 `rows` 를 넘기므로 코드는 그대로이고, 확인 문구가 「표에 보이는 N명」이라 말이 맞는다.
**그 문구를 「전원」으로 바꾸지 마라.**

`Input` 은 `@/components/ui/input` 에서 받는다.

---

## 하지 말 것

- **권한 기본값을 느슨한 쪽으로 바꾸지 마라.** `normalizeScreenAccess` 의 fallback,
  `DEFAULT_NONE_KEYS`, `READ_ONLY_KEYS`, `DEPARTMENTS` 의 기본 권한은 전부 그대로 둔다.
- `OWNER_EMAIL` 과 소유자 판정을 건드리지 마라. `firestore.rules` 와 `storage.rules` 가 같은 값을 본다.
- `firestore.rules` 를 고치지 마라.
- 기존 `users/{uid}` 문서를 고치는 이관 코드를 만들지 마라.
- `state/mailRecipients` 를 `CACHE_KEYS` 에 넣지 마라.
- `UserApprovalPanel` 의 `if (!isOwner) return null` 을 지우지 마라.
- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라.
- 파일을 지우지 마라.
- `public/data` 아래 JSON 을 열지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.

## 검증

`npm run build`(`tsc --noEmit` 포함)를 **모든 수정을 마친 뒤 한 번만** 돌린다.
오류 0으로 끝나면 성공이다.

마지막 보고는 수정한 파일 목록, 빌드 결과, 판단이 필요한 지점만 적는다.
바꾼 코드를 다시 붙이지 마라.
