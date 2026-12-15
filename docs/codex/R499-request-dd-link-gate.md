# R499 · REQUEST의 DD 연결 권한 게이트와 연결 해제 버튼

상태: 구현 완료, 빌드 검증 완료, 화면 확인 미완. 원인 두 건은 코드로 확인했다. 세 번째 증상(DD 행 추가 후 REQUEST 반영)은 재현 정보가 없어 이번 범위에서 뺀다.

## 1. 증상

1. REQUEST 공정 열의 `미연결`을 더블클릭하면 DD 후보 창이 떠야 하는데, 변재휘 대리(3팀) 화면에서는 안 뜬다. 관리자만 된다.
2. 공정 칩을 눌러 연 팝업에서 `연결 해제`를 누르면 확인 팝업까지는 뜨는데, 그 팝업의 `연결 해제` 버튼이 안 먹는다.
3. (이번 범위 밖) DD에 행을 추가했을 때 REQUEST에 바로 안 뜨는 것 같다는 보고. 재현 절차를 받은 뒤에 따로 본다.

## 2. 확인한 원인

### 2-1. 권한 게이트가 세 군데에서 서로 다르다

DD 연결 정보는 DD 행의 `tech.requestLink` 한 곳에만 저장된다. 그런데 같은 동작을 거는 게이트가 셋이고 기준이 다 다르다.

| 위치 | 현재 게이트 |
|---|---|
| `src/routes/FabricRequest.tsx:931` 미연결 더블클릭 | `team1`만 |
| `src/routes/FabricRequest.tsx:2898` ProcessStageDialog `canEdit` | `currentUserCanEditKey("records") && team1` |
| `src/routes/FabricRequest.tsx:2940` DdCandidateDialog `canLink` | `currentUserCanEditKey("records")`만 |

`team1`은 `canEditTeam1Only(department, isOwner)`이고 그 정의는 `src/data/request-board.ts:156`에서 `isOwner || department === "fabric1"`이다.

부서 기본 권한은 `src/data/departments.ts`에 있다.

- `fabric1`(1팀): `preset("read", { fabricRequest: "edit", ... })`. `records`는 `read`다.
- `fabric3`(3팀, 원단 R&D): `preset("edit", {})`. `records`는 `edit`다.

그래서 지금 이렇게 된다.

- 3팀(변재휘 대리)은 `team1`이 false라 931에서 막힌다. DD MASTER 편집 권한을 가지고 있는데도 후보 창이 안 뜨고 "DD 공정 연결은 1팀만 할 수 있습니다"만 뜬다. **보고된 증상 1과 일치한다.**
- 1팀은 931은 통과하지만 `records`가 `read`라 2898에서 막힌다. 후보 창은 열리고 연결 버튼만 죽어 있다.
- 결국 `isOwner`(박향근)만 전 경로가 열린다.

### 2-2. 확인 팝업이 Dialog 위에서 클릭을 못 받는다

`ProcessStageDialog`는 `src/components/ui/dialog.tsx`의 Dialog를 쓰고, 이것은 Radix `Dialog.Root`를 `modal` 기본값(true)으로 쓴다. 열려 있는 동안 Radix는 `document.body`에 `pointer-events: none`을 걸고 포털 안의 Overlay/Content에만 되살린다.

확인 팝업(`confirmPrompt`)은 `src/routes/FabricRequest.tsx:2802-2825`에서 화면 본문에 그대로 렌더된다. 포털을 쓰지 않는다. 그래서 Dialog가 떠 있는 동안에는 `pointer-events: none`을 물려받아 **보이기만 하고 클릭이 닿지 않는다.** `z-[100]`은 그리는 순서만 바꿀 뿐 pointer-events를 되살리지 못한다. 취소 버튼도 같이 안 먹는다.

`askConfirm` 호출부는 1305 · 1322 · 1338 · 1548 · 2020 · 2909행 여섯 군데다. Dialog가 열린 상태에서 부르는 것은 **2909 하나뿐**이다. 나머지는 표와 행 메뉴에서 부르므로 멀쩡하다. 그러니 `askConfirm` 자체를 포털로 옮기지 말고, 2909 한 곳에서 모달을 겹치지 않게 고친다. 모달 위에 모달을 얹지 않는 것이 이 문제의 근본 해결이다.

### 2-3. 겸사겸사 고칠 것: `undefined` 키를 Firestore에 넣는다

`src/routes/DevelopmentMasterSheet.tsx`의 `unlinkRequest`가 이렇게 돼 있다.

```ts
setIntake((current) => current?.map((record) => ({ ...record, tech: { ...record.tech, requestLink: undefined } })) ?? current)
```

`requestLink: undefined`는 키를 지우는 게 아니라 값이 `undefined`인 키를 만든다. 이 저장소는 그게 저장 거부로 이어진다는 것을 이미 알고 있다(`src/data/request-link.ts:43` 주석, R340). 키 자체를 없애야 한다.

## 3. 틀렸던 가설

- "연결 해제가 `unlinkOption`에서 실패한다"고 보지 마라. `src/routes/FabricRequest.tsx:1196`의 `unlinkOption`은 멀쩡하다. 클릭이 거기까지 도달하지 않는 것이 문제다. **`unlinkOption`, `clearRequestLinksByLineId`, `writeDevelopmentRecords`는 건드리지 마라.**
- "z-index가 낮아서 안 눌린다"고 보지 마라. 확인 팝업은 `z-[100]`, Dialog는 `z-50`이라 이미 위에 그려진다. 숫자를 올려도 안 고쳐진다.
- "`readOnly`에 걸려서 팝업이 안 뜬다"고 보지 마라. `askConfirm`은 `readOnly`면 팝업 대신 알림을 띄운다. 첨부 화면에 팝업이 떠 있으므로 `readOnly`는 false였다.

## 4. 파일별 조치

### 4-1. `src/routes/FabricRequest.tsx`

**931행** 미연결 더블클릭 게이트를 `records` 편집 권한으로 바꾼다.

현재:

```tsx
onDoubleClick={(event) => { event.stopPropagation(); if (!team1) { setNotice({ kind: "error", text: "DD 공정 연결은 1팀만 할 수 있습니다." }); return } setDdPick({ style, option }) }}
```

이후: `canLinkDd`로 판정하고 알림 문구는 `ddLinkDenyReason`을 쓴다. 두 값은 컴포넌트 머리에서 한 번 만든다.

**2898-2899행** 같은 기준으로 맞춘다.

현재:

```tsx
canEdit={currentUserCanEditKey("records") && team1}
denyReason={!team1 ? "DD 공정 연결은 1팀만 할 수 있습니다." : undefined}
```

이후: `canEdit={canLinkDd}`, `denyReason={ddLinkDenyReason}`.

**`team1` 변수는 지우지 마라.** 691 · 1500 · 1677 · 2222 · 2241행에서 `TEAM1_ONLY_COLUMNS`(Remark와 결과 열) 판정에 그대로 쓰인다. 그 쓰임은 손대지 않는다. `canEditTeam1Only` import도 그대로 둔다.

**2905-2914행** `onUnlink`에서 `askConfirm`을 걷어낸다. 확인은 ProcessStageDialog 안에서 받으므로 여기서는 바로 해제한다.

현재:

```tsx
onUnlink={() => {
  const target = stageTarget
  if (!target) return
  const linkedCount = 1 + requestDdStatus(ddByLine, target.option).extra
  askConfirm(
    { x: window.innerWidth / 2, y: window.innerHeight / 2 },
    `${target.title}의 DD 연결을 해제할까요?\n연결된 DD 행 ${linkedCount}개가 모두 풀립니다.`,
    () => { void (async () => { if (await unlinkOption(target.option)) setStageTarget(null) })() },
    { confirmLabel: "연결 해제", danger: true },
  )
}}
```

이후: `target`을 집고 바로 `void (async () => { if (await unlinkOption(target.option)) setStageTarget(null) })()`를 부른다. `askConfirm` 호출과 `linkedCount` 계산은 지운다.

`askConfirm` 선언부(976행)와 나머지 다섯 호출부는 건드리지 마라.

**2802행 근처**에 주석 한 줄을 남긴다. Dialog가 열린 상태에서 `askConfirm`을 부르지 말 것, Radix modal이 body에 `pointer-events: none`을 걸어 이 팝업이 안 눌린다는 내용으로 적는다.

### 4-2. `src/components/request/ProcessStageDialog.tsx`

연결 해제 확인을 이 창 안에서 두 단계로 받는다. 팝업을 겹치지 않는다.

- `useState`로 `confirming` 상태를 둔다. `open`이 false로 바뀌면 `false`로 되돌린다.
- 푸터의 `연결 해제` 버튼을 누르면 `onUnlink()`를 바로 부르지 말고 `confirming`을 켠다.
- `confirming`이 켜져 있으면 푸터 왼쪽 묶음을 확인 줄로 바꾼다. 문구는 `DD 행 {linkedCount}개의 연결을 모두 풉니다.`, 버튼은 `취소`(끄기)와 `해제`(`onUnlink()` 호출 후 끄기)다. `해제` 버튼은 `style={{ backgroundColor: "var(--destructive)", color: "var(--card)" }}`로 둔다.
- `confirming` 동안 `연결 변경` 버튼은 숨기거나 비활성한다. 두 동작이 같이 눌리면 안 된다.
- `canEdit`가 false면 지금처럼 `연결 해제`와 `연결 변경`을 비활성한다. 이 동작은 그대로다.
- 헤더의 `linkedCount >= 2` 경고 문구(33행)는 그대로 둔다.

`props` 모양은 바꾸지 마라. `onUnlink`는 그대로 `() => void`다. `denyReason`은 선택값이라 안 넘겨도 된다.

### 4-3. `src/routes/DevelopmentMasterSheet.tsx`

`unlinkRequest`에서 `requestLink: undefined`를 키 삭제로 바꾼다. 다른 곳에서 쓰는 방식(`const { requestLink: _removed, ...tech } = record.tech`)과 같은 모양으로 맞춘다. `record.tech`가 없을 수도 있으니 그 경우에는 그대로 돌려준다.

이 함수 밖은 건드리지 마라.

## 5. 이 변경이 바꾸는 것

- 3팀 전원이 REQUEST에서 DD 연결과 해제를 할 수 있게 된다. 전에는 관리자만 됐다.
- 1팀은 미연결 더블클릭이 알림으로 막힌다. 전에는 후보 창이 열리되 연결 버튼이 죽어 있었다. 막는 자리가 앞으로 당겨지는 것이고, 1팀이 연결을 못 한다는 결과는 전과 같다. 1팀의 보드 생성과 편집, Remark와 결과 열은 그대로다.
- 전체 탭(`readOnly`)에서도 연결 해제가 된다. 지금은 `askConfirm`의 `readOnly` 검사에 막혀 있었다. 연결은 DD 행에 저장되는 값이라 보드 편집 잠금과 무관하고, 연결 거는 쪽(`linkDdRecord`)은 이미 전체 탭에서도 됐다. 양쪽이 같아진다.

## 6. 검증

`npm run build` 한 번만 돌린다(`tsc --noEmit` 포함). 타입 오류와 미사용 변수 경고가 없어야 한다. `team1`을 지우면 안 되는 이유가 여기서도 드러난다.

화면 확인은 박향근이 한다. 돌리지 마라.

## 7. 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset`이나 `git checkout`으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라.
- 파일을 지우지 마라. 이번 작업에 삭제는 없다.
- `src/data/departments.ts`와 `src/data/request-board.ts`의 권한 정의를 고치지 마라. 부서 기본 권한은 이번 범위가 아니다.
- `src/data/request-link.ts`, `src/data/request-link-match.ts`, `src/store/useAppStore.ts`를 고치지 마라.
- `src/components/ui/dialog.tsx`를 고치지 마라. 다른 팝업 스무 개가 같이 흔들린다.
- `askConfirm` 선언부와 2909행 말고 다른 호출부를 고치지 마라.
- `npm run dev`나 미리보기 서버를 띄우지 마라.
- `public/data` 아래 JSON을 열지 마라. `archive.json`은 2.5MB다.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 빌드 결과, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.

## 8. 확정 (2026-12-15)

게이트를 `records` 편집 권한으로 두는 안을 먼저 넣었다가 부서 판정으로 바꿨다. **박향근 확정: DD 공정 연결은 3팀에만 준다. 1팀은 보드 생성과 편집은 하되 공정 연결은 안 된다.**

판정 함수는 `src/data/request-board.ts`의 `canLinkDdProcess`(`isOwner || department === "fabric3"`)다. `canEditAnalysisResult`와 같은 모양이다.

**권한 키(`currentUserCanEditKey("records")`)로 갈음하지 말 것.** 부서 기본값으로는 지금 3팀만 그 키가 편집이라 결과가 같아 보이지만, SETTING에서 1팀 사람 하나에게 DD 편집을 주는 순간 공정 연결까지 열린다. 연결 정보가 DD 행에 저장되므로 DD 편집 권한은 **함께** 본다. 둘 중 하나라도 없으면 막고 이유를 각각 다르게 알린다.

이 변경으로 CLAUDE.md 권한 표의 `DD 공정 연결 | 1팀` 줄이 두 줄로 갈렸다(R440~R443, 2026-11-23 결정을 이 항목에 한해 뒤집는다). 그 표도 같이 고쳤다.

### 남은 것

- 화면 확인(박향근). 3팀 계정으로 REQUEST 공정 열의 `미연결`을 더블클릭해 후보 창이 뜨는지, 공정 칩을 눌러 `연결 해제`가 두 단계로 받고 실제로 풀리는지 본다.
- DD 행 추가 뒤 후보 창에 안 뜨는 건은 이 지시서 범위 밖이다. 재현 절차를 받은 뒤 번호를 새로 딴다.
