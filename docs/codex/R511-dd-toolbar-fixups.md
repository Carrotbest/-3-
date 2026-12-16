# R511 — DD MASTER 검색칸 넓히기, 빈 행 정리 걷기, 도구줄 흔들림 잡기

상태: 미착수. 2026-12-16 박향근 지시 셋.

고치는 파일은 `src/routes/DevelopmentMasterSheet.tsx` **하나뿐이다.** 다른 파일은 열지 마라.

줄 번호는 `origin/main` 의 `d5e8842` 기준이다. 위에서부터 지우면 번호가 밀리므로 **아래에서 위로** 작업해라.

---

## 1. 전체 열 검색칸 폭을 세 배로

4421행. `w-44`(11rem) 하나만 `w-[33rem]`(33rem)으로 바꾼다. 11 × 3 = 33 이다.

지금:

```tsx
<label className="relative block w-44 shrink-0"><span className="sr-only">DD 전체 열 검색</span>
```

바꾼 뒤:

```tsx
<label className="relative block w-[33rem] shrink-0"><span className="sr-only">DD 전체 열 검색</span>
```

**같은 `<label>` 안의 다른 것은 건드리지 마라.** `shrink-0`, `h-8`, `pl-8`, `searchRef`, placeholder 전부 그대로다. `shrink-0` 을 빼면 창이 좁을 때 칸이 쪼그라들어 세 배로 만든 뜻이 없어진다.

---

## 2. 「빈 행 정리」를 걷는다

R500·R503 에서 만든 버튼이다. 2026-12-14 사고 정리를 마쳐 쓸 일이 없어졌다.

**`src/data/orphan-rows.ts` 와 `src/components/dd/OrphanRowCleanupDialog.tsx` 두 파일은 지우지 마라.** R508 에서 `owner-cleanup.ts` 를 남긴 것과 같다. 다시 필요해지면 버튼만 붙인다.

지울 자리가 일곱이다. 아래에서 위로 지워라.

| 행 | 지울 것 |
|---|---|
| 4792 | `{isAdmin ? <OrphanRowCleanupDialog ... /> : null}` 한 줄 통째로 |
| 4426 | `{isAdmin && orphanRows.length ? <Button ...>빈 행 정리 {orphanRows.length}</Button> : null}` 한 줄 통째로 |
| 3951~3966 | `const applyOrphanCleanup = async (plan: Map<string, string>) => { ... }` 전체 |
| 3908 | `const [orphanCleanupOpen, setOrphanCleanupOpen] = useState(false)` |
| 1580 | `const orphanRows = useMemo(() => orphanOwnerRows(records), [records])` |
| 31 | `import { orphanOwnerRows, removeOrphanRows } from "@/data/orphan-rows"` |
| 15 | `import { OrphanRowCleanupDialog } from "@/components/dd/OrphanRowCleanupDialog"` |

### 주의

- **`Trash2` 아이콘 import 를 지우지 마라.** 4344, 4575, 4833 세 곳이 더 쓴다. 지우면 빌드가 깨진다.
- 4426행 바로 아래 4427~4428행이 「GD 데이터 채우기」다. **그 주석(`/* GD 데이터 채우기는 관리자 전용이다 ... */`)과 버튼은 그대로 둔다.**
- 4426행 바로 위 4425행이 「주간 보고」다. 그대로 둔다.
- 3951행 `applyOrphanCleanup` 바로 아래 3967행부터 `applyLegacyFieldCleanup` 의 JSDoc 주석이 시작한다. **그 주석과 함수는 그대로 둔다.** 둘을 붙여서 지우지 마라.
- 4792행 아래위에 다른 `Dialog` 마운트가 줄줄이 있다. 그중 `OrphanRowCleanupDialog` 한 줄만 지운다.
- `clearCopyMark`, `commitRecords`, `setRange`, `notify` 는 다른 데서도 쓰는 함수다. `applyOrphanCleanup` 만 지우고 그 함수들은 두어라.

---

## 3. 도구줄 줄이 탭마다 흔들리는 것을 잡는다

증상은 「완료 제외」 토글이 있는 줄(둘째 줄)의 내용이 전체 미리보기와 담당 탭을 오갈 때 자리가 바뀌는 것이다.

**원인을 두 개 짚었다. 둘 다 고친다.** 추측이 아니라 그 줄 안의 노드를 전수로 훑어 담당에 따라 달라지는 것이 이 둘뿐임을 확인했다. 조건부 버튼 셋(`orphanRows`, `brokenLinkRows`, `legacyFieldCounts`)은 전부 `records` 에서 계산돼 탭과 무관하고, 담당 명찰은 `h-9` 고정이라 높이가 안 변한다.

### 3-1. 「읽기 전용」 칩이 그 줄에서 통째로 사라진다 (큰 쪽)

4461행. 전체 미리보기에서만 뜨는 폭 230px 남짓한 칩이다. `flex-wrap` 줄이라 이것이 들어오고 나갈 때마다 오른쪽 `ml-auto` 묶음이 접히는 자리가 달라진다.

**한 줄 통째로 지운다.**

```tsx
{!editEnabled ? <span role="status" className="shrink-0 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-[11px] text-[var(--muted-foreground)]">읽기 전용 · 담당을 선택하면 수정할 수 있습니다</span> : null}
```

**안내가 사라지는 것이 아니다.** 바로 아래 4472행에 같은 조건(`editEnabled ? null :`)으로 `ReadOnlyBanner` 가 이미 서 있고 `reason="전체 미리보기 · 보기 전용"` 에 담당을 고르라는 `hint` 까지 달고 있다. 이 칩은 그 띠와 같은 말을 두 번 하던 것이다. **`ReadOnlyBanner` 는 건드리지 마라.** 그것은 그 줄이 아니라 그 아래에 있어서 표만 밀고 도구줄은 안 민다.

바로 아래 4462행 `{intakeNotice ? ... }` 는 그대로 둔다. 접수 직후에만 잠깐 뜨는 것이라 탭과 무관하다.

### 3-2. 행 수 글자의 폭이 탭마다 달라진다 (미세한 쪽)

4466행. 오른쪽 끝 `ml-auto` 묶음의 마지막 요소다. 부모가 `justify-end` 라 이 글자가 짧아지면 **왼쪽에 있는 열 그룹 토글 칩 열 개가 통째로 오른쪽으로 밀린다.** 탭을 옮기면 앞 숫자 자릿수가 달라져(`371 / 371행` ↔ `42 / 371행`) 매번 몇 px 씩 움직인다. 박향근이 말한 「미세하게」가 이것이다.

지금:

```tsx
<p className="shrink-0 whitespace-nowrap">{filtered.length.toLocaleString("ko-KR")} / {scoped.length.toLocaleString("ko-KR")}행</p>
```

바꾼 뒤:

```tsx
<p className="w-28 shrink-0 whitespace-nowrap text-right tabular-nums">{filtered.length.toLocaleString("ko-KR")} / {scoped.length.toLocaleString("ko-KR")}행</p>
```

폭을 `w-28`(7rem = 112px)로 못박고 오른쪽 정렬한다. `text-xs`(12px)에서 `1,234 / 1,234행` 이 100px 남짓이라 자리가 남는다. **글자 내용과 `toLocaleString` 은 그대로 두어라.** `tabular-nums` 는 숫자 글리프 폭을 고르게 해 자릿수가 같을 때도 안 흔들리게 한다.

---

## 검증

`npm run build` 를 **모든 수정을 마친 뒤 한 번만** 돌린다. `tsc --noEmit` 이 포함돼 있어 안 쓰는 import 가 남으면 거기서 잡힌다.

빌드가 통과하면 아래가 전부 0이어야 한다.

```
grep -c "orphanRows\|OrphanRowCleanup\|applyOrphanCleanup\|orphanCleanupOpen" src/routes/DevelopmentMasterSheet.tsx
grep -c "읽기 전용 · 담당을 선택하면" src/routes/DevelopmentMasterSheet.tsx
grep -c "w-44" src/routes/DevelopmentMasterSheet.tsx
```

아래는 그대로 남아 있어야 한다.

```
grep -c "Trash2" src/routes/DevelopmentMasterSheet.tsx          → 4 이상
grep -c "ReadOnlyBanner" src/routes/DevelopmentMasterSheet.tsx  → 1 이상
grep -c "applyLegacyFieldCleanup" src/routes/DevelopmentMasterSheet.tsx → 1 이상
grep -c "searchRef" src/routes/DevelopmentMasterSheet.tsx       → 3
```

`src/data/orphan-rows.ts` 와 `src/components/dd/OrphanRowCleanupDialog.tsx` 는 **지워지지 않은 채 그대로** 있어야 한다.

## 하지 말 것

- 파일을 지우지 마라. 이 지시서에 삭제 대상 파일은 없다.
- `src/routes/DevelopmentMasterSheet.tsx` 말고 다른 파일을 고치지 마라. `CLAUDE.md` 와 `release-notes.json` 은 내가 따로 쓴다.
- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 사람 이름, 개인 메일을 코드나 주석에 넣지 마라.
- `public/data` 아래 JSON 을 열지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 고친 자리와 빌드 결과, 판단이 필요한 지점만 적어라. 바꾼 코드를 다시 붙이지 마라.
