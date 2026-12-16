# R513 — 1팀 일괄 교체 업로드와 SETTING 연동 탭을 지운다

상태: 미착수. 2026-12-16 박향근 지시 두 건이다.
브랜치 `claude/setting-screen-926cde`(지금 `origin/main` 과 같은 자리),
워크트리 `C:\Users\hkpark\Desktop\fabric-rnd\.claude\worktrees\setting-screen-926cde`.

| 파일 | 조치 |
|---|---|
| `src/data/fabric1-ledger-import.ts` | **파일째 삭제** |
| `src/store/useAppStore.ts` | `replaceFabric1Ledger` 삭제 |
| `src/components/settings/DataProtectionPanel.tsx` | 「1팀 창고 데이터 일괄 교체」 카드와 딸린 것 전부 삭제 |
| `src/routes/Setting.tsx` | 「연동」 탭 삭제 |
| `src/data/teams-notify.ts` | **건드리지 마라** |

조사는 끝났다. 호출처를 다시 뒤지지 마라. 아래가 전수다.

---

## 1. 1팀 창고 데이터 일괄 교체

되돌릴 수 없는 엑셀 업로드다. R241 이 걷어낸 업로드들과 성격이 같은데 이것만 남아 있었다.
**화면 진입점만 숨기지 말고 쓰기 경로까지 지운다.**

### 1-1. `src/data/fabric1-ledger-import.ts` 를 파일째 지운다

호출처가 `DataProtectionPanel.tsx` 하나뿐이다(`parseFabric1LedgerFile`). 다른 곳에서 쓰지 않는다.

### 1-2. `useAppStore.ts` 의 `replaceFabric1Ledger` 를 지운다

1406행의 주석 두 줄부터 1504행 닫는 `}` 까지다.

```ts
/** 기존 1팀 창고 원장을 완전히 지우고 업로드한 원장으로 한 번에 교체한다. */
// R289: 1팀 대장 통째 교체라 창고 장부 검사를 걸지 않는다. 소유자 전용.
export async function replaceFabric1Ledger(inputs: readonly Fabric1IntakeInput[]): Promise<void> {
```

호출처는 `DataProtectionPanel.tsx` 하나다.

**`Fabric1IntakeInput`(1300행)과 `addFabric1Intake`(1324행)는 남긴다.**
1팀 신규 입고(R237)가 쓰는 살아 있는 경로다. **지우지 마라.**

`replaceFabric1Ledger` 를 지운 뒤 `useAppStore.ts` 안에서 **쓰이지 않게 된 import 가 있는지 직접 확인해라.**
`tsconfig` 에 `noUnusedLocals` 가 없어서 **빌드가 안 잡아 준다.**
`buildFabricLedger`, `FABRIC1_INTAKE_SHEET`, `CompletedSample`, `FabricLedgerOverride` 는
`addFabric1Intake` 등 다른 데서도 쓰므로 대개 그대로 남는다. 확인만 해라.

### 1-3. `DataProtectionPanel.tsx` 에서 카드와 딸린 것을 지운다

지울 것이 이만큼이다. **하나라도 남기지 마라.**

- `{isOwner ? <SectionCard title="1팀 창고 데이터 일괄 교체" …>` 블록 전체
- 상태 넷: `fabric1InputRef`, `fabric1Preview`, `fabric1Message`, `replacingFabric1`
- 함수 둘: `selectFabric1Ledger`, `executeFabric1Replace`
- 타입 `Fabric1Preview`
- import: `FileSpreadsheet`(lucide-react), `parseFabric1LedgerFile`, `FABRIC1_INTAKE_SHEET`,
  `replaceFabric1Ledger`, `type Fabric1IntakeInput`, `type ChangeEvent`(react)

**`useAppStore` import 는 남긴다.** 바로 위 `const state = useAppStore()` 가 쓴다.
`useRef` 도 다른 데서 쓰는지 보고 안 쓰면 같이 뺀다.

## 2. SETTING 연동 탭

탭 안에 Teams 웹훅 주소 입력칸 하나뿐이다. 다른 탭과 같이 쓰는 것은 없다.

### 2-1. `Setting.tsx` 에서 지울 것

- `<TabsTrigger value="integrations">연동</TabsTrigger>`
- `<TabsContent value="integrations" …>` 블록 전체
- 상태 셋: `teamsWebhook`, `teamsWebhookSaving`, `teamsMessage`
- `useEffect`(웹훅 불러오기)와 `saveWebhook`
- import: `useEffect`, `useState`(둘 다 다른 데서 안 쓴다), `Save`(lucide-react),
  `SectionCard`, `Button`, `Input`, `Label`, `loadTeamsWebhook`, `saveTeamsWebhook`

`currentUserIsOwner` 는 남긴다. `DataProtectionPanel isOwner={isOwner}` 가 쓴다.

### 2-2. 글자 둘을 고친다

`PageHeader` 의 `subtitle`:

```tsx
subtitle="사용자 권한, 데이터 보호, 작업 이력을 관리합니다. 엑셀 업로드는 쓰지 않습니다."
```

파일 머리 주석의 첫 줄:

```
 * SETTING(R241, R513). 실제로 동작하는 것만 둔다. 사용자와 권한, 데이터 보호, 작업 이력.
```

그 주석 끝에 한 문단 더한다.

```
 * R513에서 연동 탭을 지웠다(2026-12-16 박향근 지시). 그 안에는 Teams 웹훅 주소 입력칸 하나뿐이었다.
 * **창고 Teams 알림은 그대로 돈다.** `notifyTeams`가 `state/teamsWebhook`을 직접 읽고
 * 창고 입고·출고·출고 취소 다섯 자리에서 살아 있다. 저장된 주소도 지우지 않았다.
 * 다만 **앱 안에서 그 주소를 바꾸거나 끌 길이 없어졌다.** 다시 필요하면
 * `saveTeamsWebhook`이 그대로 있으니 입력칸만 어딘가에 붙이면 된다.
```

### 2-3. `teams-notify.ts` 는 건드리지 마라

- `notifyTeams` 는 **살아 있다.** `Warehouse.tsx` 네 자리와 `OutboundRequestMailDialog.tsx` 한 자리가 부른다.
- `loadTeamsWebhook` 도 살아 있다. `notifyTeams` 가 안에서 부른다.
- `saveTeamsWebhook` 만 부르는 데가 없어진다. **지우지 마라.** 주소를 쓰는 유일한 함수다.
  그 함수 위 주석에 한 줄 더해라.

```ts
/** R513에서 SETTING 연동 탭을 지워 지금은 부르는 데가 없다. 주소를 쓰는 유일한 함수라 남긴다. */
```

---

## 하지 말 것

- `Fabric1IntakeInput` 과 `addFabric1Intake` 를 지우지 마라. 1팀 신규 입고가 쓴다.
- `teams-notify.ts` 의 함수를 지우지 마라. `notifyTeams` 는 창고에서 살아 있다.
- `state/teamsWebhook` 문서의 값을 지우는 코드를 쓰지 마라. 값은 그대로 둔다.
- `CACHE_KEYS` 를 건드리지 마라.
- 샘플대장 관련은 아무것도 손대지 마라(2026-12-16 확정). 크기 축소도 청크 수도 주간 증가도 만들지 마라.
- 지우는 김에 다른 카드나 탭을 정리하지 마라. 위에 적힌 둘만이다.
- 새 업로드 경로를 만들지 마라(R241).
- 기존 데이터를 건드리는 이관 코드를 만들지 마라.
- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- `CLAUDE.md` 와 `release-notes.json` 은 건드리지 마라. 내가 따로 적는다.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 넣지 마라.
- `public/data` 아래 JSON 을 열지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.

## 검증

`npm run build`(`tsc --noEmit` 포함)를 **모든 수정을 마친 뒤 한 번만** 돌린다. 오류 0 이면 성공.

마지막 보고는 수정·삭제한 파일, 빌드 결과, 쓰이지 않게 된 import 를 뺐는지,
판단이 필요한 지점만 적어라. 바꾼 코드를 다시 붙이지 마라.
