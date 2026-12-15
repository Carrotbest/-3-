# R508 — DD MASTER 도구줄 정리 (1차: 프리셋·편집도구·담당 묶음 정리)

상태: 미착수. 2026-12-15 박향근 지시 여섯 가지 중 **1·2·3번만** 이 문서의 범위다.
4·5·6번(GD 버튼 신호, 엑셀 전 열, 전체 미리보기 미러링)은 확인 사항이 남아 뒤로 미룬다.

고치는 파일은 `src/routes/DevelopmentMasterSheet.tsx` **하나뿐이다.**

## 1. 열 묶음 프리셋 버튼 셋을 하나로 합친다

지금 4417~4421행에 「핵심 보기」·「공정·결과」·「전체 64열」 세 버튼이 한 묶음으로 있다.
셋을 지우고 **전체 열 보기 버튼 하나만** 남긴다. 화면 꾸미기는 각자 제 브라우저에서
열 숨기기와 너비로 한다는 것이 이유다.

- 3824~3829행 `applyPreset`을 인자 없는 `showAllGroups`로 바꾼다. 몸통은 지금
  `preset === "all"` 가지 하나만 남긴다(열 묶음 열 개를 전부 `true`).
- `DEFAULT_OPEN`(448행)은 **지우지 말 것.** 1681행 `useState` 초기값이 그대로 쓴다.
  `dd-open-groups-v1` 저장값이 거기로 들어온다. 프리셋이 없어졌다고 저장된 펼침 상태를
  버리면 안 된다.
- 새 버튼은 `<Button type="button" size="sm" variant="outline">`에 `Columns3` 아이콘,
  글자는 `전체 열 보기`다. **열 개수를 글자에 넣지 말 것.** 지금 「전체 64열」이 실제
  84열과 어긋나 있다. 묶음 테두리(`inline-flex ... role="group"`)도 같이 지운다.
  버튼이 하나뿐이면 스위치로 보일 이유가 없다.
- `title`은 `접은 열 묶음을 모두 펴서 전체 열을 보입니다`로 둔다.

## 2. 되돌리기·다시 실행·찾기·바꾸기 버튼을 없애고 검색칸을 윗줄로 올린다

4433~4437행의 「편집 도구」 묶음(`<div ... role="group" aria-label="편집 도구">`과 그 안
버튼 셋)을 통째로 지운다. 그 자리에 둘째 줄 맨 왼쪽 검색칸(4456행 `<label className="relative block w-44 shrink-0">` 통째)을 옮긴다.

**키보드 단축키는 전부 그대로 산다. 3713~3716행을 건드리지 말 것.**

| 키 | 동작 | 위치 |
|---|---|---|
| Ctrl+Z | 되돌리기 | 3714행 |
| Ctrl+Shift+Z / Ctrl+Y | 다시 실행 | 3713·3715행 |
| Ctrl+H | 찾기·바꾸기 창 | 3708행 |
| Ctrl+F | 검색칸 포커스(`searchRef`) | 3716행 |

- `undoLast`, `redoLast`, `undoStack`, `redoStack`은 **그대로 둔다.** 셀 우클릭 메뉴
  4600~4610행이 같은 함수를 쓴다. 거기 「되돌리기」·「다시 실행」 항목도 그대로 둔다.
- `replaceOpen` 상태와 4735행 「찾기·바꾸기」 `<Dialog>`도 **그대로 둔다.** Ctrl+H로
  계속 열려야 한다.
- 검색칸은 옮기기만 한다. `ref={searchRef}`, `value`, `onChange`, `placeholder`,
  `className`, `<span className="sr-only">`까지 지금 그대로다. 이것이 Ctrl+F의 과녁이다.
- 옮긴 자리: 윗줄 `신규 작지 접수` 버튼 다음, 전체 열 보기 버튼 앞이 아니라 **편집 도구
  묶음이 있던 자리**(`저장 중/저장됨` 알림 다음, `정렬 해제` 앞)다. 윗줄 버튼 높이가
  `size="sm"`이므로 검색칸 `className`의 `h-7`은 `h-8`로 올리고 나머지는 그대로 둔다.
- 둘째 줄은 이제 담당 드롭다운부터 시작한다. 줄 자체는 남는다.
- `Undo2`·`Redo2`·`Search`·`Columns3` 아이콘 import는 **지우지 말 것.** 우클릭 메뉴와
  검색칸이 계속 쓴다.

## 3. 「담당 묶음 정리」 버튼을 없앤다

R432로 만든 관리자 전용 버튼이다. 버튼과 창 마운트만 뗀다.

지울 것:
- 4442행 버튼 한 줄(`담당 묶음 정리`)
- 4803행 `<OwnerCleanupDialog ... />` 한 줄
- 3909행 `const [ownerCleanupOpen, setOwnerCleanupOpen] = useState(false)`
- 3932~3961행 `applyOwnerCleanup` 함수와 그 위 JSDoc 주석 통째
- 15행 `import { OwnerCleanupDialog } from "@/components/dd/OwnerCleanupDialog"`
- 3행 lucide import에서 `Users` (이 파일에서 쓰는 자리가 그 버튼 하나뿐이다)

**남길 것(지우면 안 된다):**
- `src/data/owner-cleanup.ts`, `src/components/dd/OwnerCleanupDialog.tsx` 두 파일.
  파일 삭제는 따로 승인을 받는다.
- **4443행 「빈 행 정리」 버튼과 4804행 `<OrphanRowCleanupDialog>`.** 이름이 비슷하고
  둘 다 관리자 전용이라 헷갈리기 쉽다. 그쪽은 R500·R503으로 방금 넣은 것이고
  2026-12-14 사고 정리에 쓰고 있다. `orphanRows`, `applyOrphanCleanup`,
  `src/data/orphan-rows.ts`, 32행 import 전부 그대로다.
- `commitRecords`, `recordIdentity`, `notify`는 다른 데서도 쓴다.

## 하지 말 것

- 열 묶음 저장 키 `dd-open-groups-v1`과 `loadViewGroups`·`saveViewPref` 배선을 건드리지 말 것.
- 단축키 핸들러(`onKey`)에서 z·y·h·f 가지를 지우지 말 것. 2026-12-14 사고 때
  되돌리기가 복구 경로였고 잘못 붙여넣은 것을 되돌리는 유일한 길이다.
- `src/data/dd-export.ts`, `src/data/orphan-rows.ts`, `src/data/owner-cleanup.ts`를
  열지도 고치지도 말 것. 이번 범위가 아니다.
- `passesBaseFilters`(1970행)와 `hideClosed`를 건드리지 말 것. 6번 지시의 자리다.
- 「GD 데이터 채우기」 버튼(4444~4445행)을 건드리지 말 것. 4번 지시의 자리다.

## 검증

`npm run build`(= `tsc --noEmit && vite build`) 한 번만 돌린다. 통과해야 한다.
안 쓰는 import가 남으면 거기서 걸린다.
