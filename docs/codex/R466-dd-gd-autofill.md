# R466 - DD MASTER GD 데이터 채우기 (2단계)

상태: 미착수. R465(적재)가 끝나 있어야 한다. 규칙 배포와 업로드는 박향근이 한다.

## 목적

DD MASTER 행을 GD arrange# 로 GD Hanger Tag 자료와 대조해 **빈칸을 채운다.**

## 2026-12-03 확정 사항

박향근 결정이다. 바꾸지 마라.

- **빈칸만 채운다.** 사람이 적은 값은 어떤 경우에도 덮지 않는다.
- **관리자(앱 소유자) 전용이다.** `isAdmin`(1613행, `useAuthStore(state => state.isOwner)`)
- **arrange# 가 있는 행만 대조한다.** Style No. 로 추정하지 마라.
  접수 시점에는 arrange# 를 알 수 없고 Style No. 만 안다. 그래서 진행 중 건의 arrange# 가
  비어 있는 것은 **입력 누락이 아니라 그 업무의 성질이다.** 번호가 생기면 그때 채워진다.
  Style 로 맞히면 틀린 사양이 조용히 들어간다.
- 공정 SCHEDULE 네 칸은 **대상이 아니다.** R372 사고 재발이다.
- Wash 두 열은 대상이 아니다. GD Dry Condition 대응이 확인된 바 없다.
- `actualBalance` 는 대상이 아니다. `writeDevelopmentRecords` 가 중량에서 다시 계산한다(R373).

## 근거 수치 (구현 결과와 대조할 기준)

DD 전체현황 354행 중 arrange# 로 GD 와 붙는 행이 **155행**이다.
그 155행에서 대상 14개 열의 빈칸이 **1,575칸**이고 그중 **1,245칸(79%)**을 채울 수 있다.
양쪽 다 값이 있는 557칸 중 501칸(90%)이 일치한다. Knitting 6개 열은 불일치 0건이다.
GD 쪽 문서는 8,773건이고 **arrange# 하나에 문서 하나**다(R465 정규화 결과).

## 열 매핑 (이것이 계약이다)

왼쪽이 DD 열 `id`(`GROUPS`, 409~423행), 오른쪽이 `gdFabricData` 문서의 `actual` 필드다.

| DD 열 id | GD `actual` 필드 | DD 타입 |
|---|---|---|
| `actualWidth` | `width` | 숫자 |
| `actualWeight` | `weight` | 숫자 |
| `shrinkageLength` | `shrinkageLength` | 숫자 |
| `shrinkageWidth` | `shrinkageWidth` | 숫자 |
| `knitInch` | `knitInch` | 글자 |
| `knitGauge` | `knitGauge` | 글자 |
| `knitNeedles` | `knitNeedles` | 글자 |
| `loopF` | `loopF` | 글자 |
| `loopT` | `loopT` | 글자 |
| `loopB` | `loopB` | 글자 |
| `greigeWidth` | `greigeWidth` | 숫자 |
| `greigeWeight` | `greigeWeight` | 숫자 |
| `tenterWidth` | `tenterWidth` | 숫자 |
| `tenterWeight` | `tenterWeight` | 숫자 |

이 표를 **코드 안 상수 하나**로 두고 거기서만 읽어라. 여러 곳에 펴 쓰지 마라.

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `src/data/gd-fabric.ts` | 신규. GD 문서 조회와 채움 계획 만들기 |
| `src/components/dd/GdFillDialog.tsx` | 신규. 미리보기와 적용 |
| `src/routes/DevelopmentMasterSheet.tsx` | 도구줄 버튼 + `applyGdFill` |
| `src/store/useAppStore.ts` | 손대지 마라 |

`OwnerCleanupDialog.tsx`(142행)와 `applyOwnerCleanup`(3646행)이 **이 작업의 본보기다.**
구조를 그대로 따라라. 새 방식을 만들지 마라.

## 1. GD 조회 (`src/data/gd-fabric.ts`)

**구독하지 마라. 누를 때 한 번만 가져온다.**
`collection(db, "gdFabricData")` 를 `onSnapshot` 으로 구독하면 화면을 열 때마다
8,773건을 읽는다. Firestore 무료 한도가 하루 읽기 50,000이라 몇 번 만에 넘는다.
`references.ts` 의 `useReferenceSubscription` 을 복사하지 마라. 그것은 300건짜리다.

조회는 arrange# 로 한다. **문서 ID 로 직접 찾지 마라.** 문서 ID 가 `{arrange#}__{Parts}` 인데
DD 에는 Parts 가 없다.

```
query(collection(db, "gdFabricData"), where("arrangeNo", "in", chunk))
```

`in` 은 한 번에 30개까지다. 필요한 arrange# 를 모아 30개씩 끊어 `getDocs` 한다.
단일 필드라 색인을 따로 만들 필요가 없다.

**arrange# 하나에 문서가 둘 이상 오면 그 행을 건너뛰고 건수를 보고한다.**
지금 자료에는 0건이지만 Part 가 갈리면 생긴다. **어느 쪽인지 추측하지 마라.**

## 2. 채움 계획

대상은 `records` 전체다. **`filtered` 나 `visibleRows` 를 쓰지 마라.** 검색과 탭 필터에
가린 행이 조용히 빠진다. 범위는 팝업 안 체크박스로 사람이 정한다.

행마다, 열마다 다음을 모두 만족할 때만 채운다.

1. `arrangeNoOf(record)`(`dd-workflow.ts` 98행)가 비어 있지 않고 GD 문서가 하나 있다.
2. GD 쪽에 그 값이 있다. R465 가 **0 을 아예 안 올리므로** 키가 있으면 값이 있는 것이다.
3. **DD 쪽 칸이 비어 있다.** 판정은 `column.value(record)` 가
   `undefined`, `null`, `""` 중 하나인 경우다.
   **숫자 열에서 `0` 은 빈칸이 아니다.** 사람이 적은 0 이다. GD 쪽과 반대이니 헷갈리지 마라.
4. `isLockedCell(record, column, isAdmin)`(1303행)이 거짓이다.
   이 열들은 잠기지 않지만 **검사를 빼지 마라.** 잠금 조건이 늘면 여기도 따라야 한다.

계획은 `{ rowId, columnId, before, value }` 목록으로 만든다. `before` 는 계획을 세울 때 본
DD 값이다. 적용할 때 쓴다.

## 3. 팝업 (`GdFillDialog.tsx`)

- 행 하나가 한 줄이고 체크박스가 붙는다. 기본은 모두 체크다.
- 줄에 담당, Style No., Arrange#, **채울 칸 수**, 그리고 **값이 다른 칸 수**를 적는다.
- **값이 다른 칸은 채우지 않는다. 보여만 준다.** 덮지 않는다는 결정 그대로다.
  어느 열이 얼마와 얼마로 다른지 줄을 펴서 볼 수 있게 한다. 사람이 보고 직접 고친다.
- 맨 위에 요약을 적는다: 대조한 행, 붙은 행, GD 에 없는 행, 채울 칸 수, 다른 칸 수.
- **arrange# 가 빈 행은 아예 목록에 올리지 마라.** 그 행은 대상이 아니다.
  건수만 요약에 한 줄로 적는다. 목록에 올리면 할 수 있는 것이 없는 줄로 화면이 찬다.

## 4. 적용 (`applyGdFill`)

`applyOwnerCleanup`(3646행)을 그대로 따라라.

```
await commitRecords((rows) => { ... }, false, "fill")
```

- **`freezeOrder` 는 `false` 다.** 실측값은 정렬에 쓰이지 않는다. `true` 면 손대지도 않은
  행의 `sortOrder` 를 다시 쓴다(R432).
- **세 번째 인자 `kind` 를 `commitRecords` 에 더한다**(2782행). 기본값 `"paste"` 로 두면
  기존 호출처 43곳이 그대로 돈다. `writeDevelopmentRecords(next, true, kind)` 로 넘긴다.
  `AuditKind` 의 `"fill"` 은 `audit.ts` 32행에 이미 있고 라벨도 있다. **새 kind 를 만들지 마라.**
  자동으로 채운 1,000칸이 작업 이력에 "붙여넣기"로 남으면 나중에 추적이 안 된다.
- **쓰기는 `updateRecordCell`(984행) 하나를 지난다.** 레코드를 직접 조립하지 마라.
  `isAcceptableCellValue`, `COMPUTED_COLUMN_IDS`, 숫자 변환이 전부 그 안에 있다.
  숫자는 `String(value)` 로 넘긴다. 그 함수가 다시 숫자로 만든다.
- **`updateRecordCell` 은 값이 거부되면 받은 레코드를 그대로 돌려준다. 아무 말도 하지 않는다.**
  돌려받은 것이 넣기 전과 같은 객체면 **안 들어간 것이다.** 채웠다고 세지 말고 `rejected` 로
  따로 세어 보고해라. 축률이 음수라 숫자 검사에 걸리는지 특히 확인해라.
- **적용 직전에 `before` 와 지금 값을 대조한다.** 다르면 그 칸을 건너뛰고 `skipped` 로 센다.
  팝업을 열어 둔 사이에 누가 그 칸을 채웠다는 뜻이다. 덮으면 그 사람 작업이 지워진다.
  `applyOwnerCleanup` 의 `row.owner !== pick.from` 검사가 같은 자리다.
- **바꿀 것이 없으면 원본 배열 참조를 그대로 돌려줘라.** 새 배열을 돌려주면 안 바뀐 행까지
  전부 다시 쓴다. `commitRecords` 가 `edited === before` 로 빠져나간다.
- 끝나면 `notify` 로 `채운 칸 / 건너뛴 칸 / 거부된 칸` 을 적는다.

## 5. 도구줄 버튼

4016행 `담당 묶음 정리` 바로 옆이다. 같은 모양으로 쓴다.

```
{isAdmin ? <Button type="button" size="sm" variant="outline" title="..." onClick={...}>...GD 데이터 채우기</Button> : null}
```

`isAdmin` 가드를 빼지 마라. 아이콘은 `lucide-react` 에서 쓰는 것 중 하나를 골라라.

## 하지 말 것

- 컬렉션을 통째로 구독하지 마라. 위에 이유가 있다.
- Style No. 로 맞히지 마라.
- 사람이 적은 값을 덮지 마라.
- 공정 SCHEDULE 네 칸, Wash 두 열, `actualBalance` 를 건드리지 마라.
- `updateRecordCell` 을 거치지 않는 새 쓰기 경로를 만들지 마라.
- `isLockedCell` 검사를 빼지 마라.
- `commitRecords` 의 `freezeOrder` 를 `true` 로 두지 마라.
- `useAppStore.ts` 를 고치지 마라.
- `tools/gd-mes/` 를 고치지 마라. 1단계는 끝났다.
- 타입 오류를 `as` 캐스트나 주석으로 덮지 마라. 남으면 그대로 보고해라.
- 커밋하거나 푸시하지 마라.
- 주소, 계정, 비밀번호, 실데이터, 바이어명을 코드나 문서에 넣지 마라.
- `public/data` 아래 JSON 을 열지 마라.
- `legacy/`, `legacy-vanilla/`, `backup/` 은 읽지 마라.

## 검증

```
npm run build
git status --short
```

빌드가 통과하고 바뀐 파일이 위 표의 셋뿐이어야 한다.

**화면 확인은 박향근이 한다.** 개발 서버를 띄우지 말고 Firestore 에 접속하지 마라.
GD 자료가 아직 안 올라가 있어 지금은 "GD 에 없는 행"만 나온다. 그것이 정상이다.
