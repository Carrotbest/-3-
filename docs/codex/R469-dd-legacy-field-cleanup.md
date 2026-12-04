# R469 DATA 열 정리(폐기 필드 삭제 + 실측→Finish 이관)

상태: 구현 완료. 하네스 27건 통과, `npm run build` 통과.

2026-12-04 박향근 지시다. R468이 화면과 엑셀에서 네 열을 뺐는데 **저장된 값은 남아 있다.**
그 값을 레코드에서 실제로 지운다.

## 지우는 대상과 건수

2026-12-03 DD 전체현황 353행 기준 실측이다. 모두 **94칸**이다.

| 저장 자리 | 값이 있는 칸 |
|---|---|
| `tech.stageData.wash.width` | 38 |
| `tech.stageData.wash.weight` | 38 |
| `tech.finish.brush` | 8 |
| `tech.finish.chemical` | 10 |

**이 둘만 지운다.** `tech.stageData` 의 `greige`, `dry`, `tenter`, `finish` 는 건드리지 마라.
`stageData.finish` 는 R468이 새로 만든 **살아 있는 칸**이고 `tech.finish` 와 전혀 다르다.
이름이 비슷해서 가장 헷갈리는 자리다.

`RequestStyle.finish` 도 건드리지 마라. 또 다른 값이다.

## 왜 앱 안에서 하나

**외부 Node 스크립트로 `state/records` 를 다시 쓰지 마라.** 병합 키라서 앱이 Firestore
트랜잭션 안에서 서버의 지금 값을 읽어 합친 뒤 쓴다(R240). 밖에서 통째로 덮으면 팀원이
방금 넣은 행이 서버에서 빠지고, 팀원 화면이 그걸 원격 삭제로 읽어 스스로 지운다.
실제로 그렇게 잃은 적이 있다.

`commitRecords` 를 지나면 트랜잭션과 작업 이력과 되돌리기를 전부 탄다.

## 만들 것

### `src/data/dd-legacy-cleanup.ts` (신규)

순수 함수 둘이다. React 를 모른다.

```
countLegacyFields(records) -> { washWidth, washWeight, finishBrush, finishChemical, rows }
stripLegacyFields(records) -> DevRecord[]
```

`rows` 는 하나라도 걸린 행의 수다. 칸 수의 합이 아니다.

**필드를 타입에 되살리지 마라.** R468이 `DevTechnical` 에서 뺐다. 읽을 때만
`as Record<string, unknown>` 으로 느슨하게 본다. `schema.ts` 를 고치지 마라.

`stripLegacyFields` 규칙 넷이다.

1. **키를 실제로 지운다.** `{ ...tech, finish: undefined }` 를 쓰지 마라.
   그건 키를 지우는 것이 아니라 값 없는 키를 만든다(R340). 복사본에서 `delete` 하거나
   나머지 구조분해로 뺀다.
2. **`wash` 를 뺀 뒤 `stageData` 가 빈 객체면 `stageData` 도 뺀다.**
   빈 객체가 남으면 "자료 있음" 판정이 참으로 선다.
3. **안 걸린 행은 같은 객체를 그대로 돌려준다.** 새로 만들지 마라.
   작업 이력에 손대지도 않은 행이 변경점으로 올라간다.
4. **한 행도 안 바뀌면 받은 배열을 그대로 돌려준다.** 새 배열을 만들면
   `commitRecords` 의 `edited === before` 빠져나가기가 안 먹어 353행을 통째로 다시 쓴다.

### `src/components/dd/LegacyFieldCleanupDialog.tsx` (신규)

작은 확인 상자다. 미리보기 표를 만들지 마라. 담을 것은 이것뿐이다.

- 지울 칸 수를 항목별로 적는다(Wash 폭 N, Wash 중량 N, Brush N, Chemical N).
- 걸린 행 수를 적는다.
- 지워지는 값이 **사람이 적어 넣은 실제 공정 기록**이라고 적는다. 약품명과 실측치다.
- **되돌릴 수 있다고 적는다.** 작업 이력에 한 걸음으로 남아 관리자가 되돌린다.
- 확인과 취소 두 버튼.

`OwnerCleanupDialog.tsx` 의 생김새를 따른다. `DialogContent` 에
`relative`·`absolute`·`static` 을 넘기지 마라. 팝업이 문서 흐름으로 떨어진다.

### `src/routes/DevelopmentMasterSheet.tsx`

- 도구줄 4072행 `GD 데이터 채우기` **바로 뒤**에 버튼을 둔다. 라벨은 `폐기 열 값 정리`.
- **`isAdmin` 이고 `countLegacyFields(records).rows > 0` 일 때만 그린다.**
  정리가 끝나면 저절로 사라진다. 일회성 작업이라 자리를 계속 차지하면 안 된다.
  세는 것은 `useMemo` 로 묶어 `records` 가 바뀔 때만 돈다.
- 적용은 이렇게 한다.

```js
await commitRecords((rows) => stripLegacyFields(rows), false, "clear")
```

  **`freezeOrder` 를 `false` 로 준다.** 이 작업은 정렬과 무관한데 켜 두면
  손대지도 않은 행의 `sortOrder` 를 다시 쓴다(R432에서 같은 자리를 짚었다).
  `kind` 는 `"clear"` 다. `AuditKind` 에 이미 있는 값이라 새로 만들지 마라.
- 끝나면 `notify` 로 몇 칸을 지웠는지 알린다.

### `release-notes.json`

맨 앞에 R469 항목. 실데이터와 약품명을 적지 마라. 건수만 말한다.

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 git reset 이나 git checkout 으로 되돌리지 마라.
- `schema.ts` 에 `wash` 나 `DevTechnical.finish` 를 되살리지 마라.
- `stageData.finish`, `stageData.dry`, `stageData.greige`, `stageData.tenter`,
  `RequestStyle.finish` 를 건드리지 마라.
- 열 정의, 엑셀 내보내기, GD 매핑을 건드리지 마라. R468이 이미 끝냈다.
- `tools/` 아래를 건드리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 약품명, 단가, 협력사명, 사람 이름을
  코드·문서·`release-notes.json` 에 넣지 마라.
- 외부 자격증명이 필요한 명령을 돌리지 마라.
- `npm run build` 는 모든 수정을 마친 뒤 한 번만 돌려라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 검증 결과, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.

## 검증

`src/data/dd-legacy-cleanup.ts` 는 순수 함수라 저장소 밖 하네스로 잰다.
`src/data/__check.ts` 를 임시로 만들어 아래를 확인하고 **끝나면 지운다.**
방법은 CLAUDE.md 의 COST SHEET 절에 있다(`esbuild --bundle --platform=node --format=esm` 뒤 `node`).

- 걸린 값이 없는 배열을 넣으면 **받은 배열과 같은 참조**가 나온다.
- 걸린 행 하나와 멀쩡한 행 둘을 넣으면 배열은 새것이고 **멀쩡한 두 행은 같은 객체 참조**다.
- `stageData` 에 `wash` 만 있던 행은 `stageData` 키가 통째로 사라진다.
- `stageData` 에 `wash` 와 `tenter` 가 있던 행은 `tenter` 가 남고 `wash` 만 사라진다.
- `JSON.stringify` 결과에 `"wash"` 와 `"brush"` 와 `"chemical"` 이 한 번도 안 나온다.
- `stageData.finish` 가 있던 행은 그대로 남는다.
- `countLegacyFields` 가 항목별 칸 수와 행 수를 맞게 센다.

그리고 `npm run build` 가 통과한다.

## 추가분: 실측 폭/중량을 Finish 로 옮긴다

2026-12-04 박향근 지시다. 위 삭제와 **같은 작업으로 묶었다.**

R468 이 실측 칸을 본사 실측 전용으로 바꿨는데 **이미 들어 있는 값은 GD 의 Finish
Condition 에서 온 것이다.** 그 값을 `tech.stageData.finish` 로 옮기고 실측 칸을 비운다.

`src/data/dd-legacy-cleanup.ts` 에 `countActualMoves` 와 `moveActualToFinish` 를 더했다.
규칙 셋이다.

1. **Finish 쪽에 이미 값이 있으면 옮기지 않고 실측도 안 지운다.** 두 값이 다를 수 있고
   덮으면 어느 쪽이 맞는지 알 길이 사라진다. `conflicts` 로 세어 사람이 정하게 둔다.
2. **`actual.balance` 를 손대지 않는다.** `commitRecords` 가 `recalculate = true` 로
   저장해서 `recalculateDevelopmentRecords` 가 빈 중량을 보고 null 로 다시 쓴다.
3. 삭제와 이관을 **한 번의 `commitRecords` 로 묶는다.** 따로 부르면 작업 이력이 두 걸음이
   되어 되돌릴 때 하나만 되돌리는 실수가 난다. 두 함수 모두 바뀐 것이 없으면 받은 배열을
   그대로 돌려주므로 합성해도 안전하다.

버튼 라벨은 `폐기 열 값 정리` 가 아니라 **`DATA 열 정리`** 다. 하는 일이 둘이 됐다.
뜨는 조건도 `legacyFieldCounts.rows > 0 || actualMoveCounts.rows > 0` 이다.

### Dry/Tenter 입력

같은 날 지시의 "기입되어 있지 않은 dry 및 tenter 조건도 입력할 수 있게 하자" 는
**만들 것이 없었다.** 아홉 열 모두 `TECH_PATHS` 에 자리가 있고 `isLockedCell` 이
막지 않는다. R468 직후부터 빈 칸을 더블클릭해 손으로 넣을 수 있다.

### 검증

저장소 밖 하네스(`src/data/__check.ts`, 끝나고 지움) **27건 통과**. 삭제 쪽 기존 항목에
더해 이관 쪽을 쟀다.

- 옮길 것이 없으면 받은 배열과 같은 참조가 나온다.
- 걸린 행만 새 객체이고 안 걸린 행은 같은 객체 참조다.
- Finish 로 값이 가고 실측 키가 사라지며 `balance` 는 그대로다.
- Finish 에 값이 있는 칸은 `conflicts` 로 세고 양쪽 다 안 건드린다. 같은 행의 다른 칸은 정상 이관된다.
- 빈 값(`null`)은 옮기지 않는다. `stageData` 가 없으면 새로 만든다.
- 합성(`moveActualToFinish(stripLegacyFields(rows))`)이 둘 다 해내고 결과에 `wash`·`brush` 가 없다.

---

## 2026-12-04 추가: 실측→Finish 이관을 지웠다 (R471)

**이관은 끝났다. 코드에서 뺐다. 되살리지 말 것.**

박향근이 실행해서 실측 칸에 남아 있던 GD Finish Condition 값이 Finish 로 갔다. 그 뒤
R470 이 RDDA 원장의 전폭·중량을 같은 실측 칸에 채웠다(134행 268칸). 그러자 **이 도구가
다시 떴다.** 판정이 `실측에 값이 있고 Finish 가 비었으면 옮긴다` 라서, 방금 채운 RDDA
값이 그대로 조건에 걸린다. 실데이터에서 16행이 걸려 있었고 나머지 118행은 Finish 에
값이 있어 `conflicts` 236칸으로 빠져 있었다.

눌렀으면 **본사 실측값을 Finish 로 퍼가고 실측을 비웠다.** 되돌리는 도구가 된 것이다.

지운 것은 셋이다.

| 파일 | 조치 |
|---|---|
| `src/data/dd-legacy-cleanup.ts` | `ActualMoveCounts`, `countActualMoves`, `moveActualToFinish`, `planMove` 삭제. 자리에 경고 주석 |
| `src/routes/DevelopmentMasterSheet.tsx` | `actualMoveCounts` memo, 합성 호출, 버튼 조건의 `|| actualMoveCounts.rows > 0`, 버튼 title, 상자 `moves` prop |
| `src/components/dd/LegacyFieldCleanupDialog.tsx` | `moves` prop 과 이관 표·안내 블록 |

남은 것은 폐기 열 삭제 하나다. 2026-12-04 실데이터 기준 그쪽도 0칸이라 버튼이 아예
안 뜬다. 둘 다 끝났다는 뜻이고 그게 정상이다.

**실측 폭·중량은 이제 본사가 확인한 값이 들어가는 칸이다.** 그 칸에 값이 있다는 것만
보고 옮기는 일괄 작업을 다시 만들지 말 것.
