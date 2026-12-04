# R470 RDDA 폭·중량을 실측 칸에 한 번 채운다

상태: 구현 완료. 하네스 32건 통과, `npm run build` 통과. 코덱스가 사용 한도에 걸려
박향근 지시로 클로드가 직접 지었다.

2026-12-04 박향근 지시다. **일회성이다.** 앞으로는 샘플이 끝날 때마다 담당자가 손으로
넣는다. 정기 수집이나 자동 동기화를 만들지 않는다.

R468이 실측 폭·중량을 본사 확인값 전용 칸으로 바꾸고 R469가 그 칸을 비웠다.
그 값은 RDDA에 등록된 폭·중량과 같으므로 한 번에 메운다.

## 자료를 어떻게 받나

**브라우저 수집기(v5~v7)를 쓰지 않는다. 그 길은 버렸다.**
미팅마다 제안 원단을 따로 받아 오느라 20분이 넘었고, 대시보드 수신 제한에 먼저 걸려
끝난 수집이 통째로 날아갈 뻔했다. 이 일에 필요한 것은 FL 번호와 폭과 중량 세 열뿐인데
그 느린 단계는 전혀 쓰이지 않는다.

**RDDA 엑셀 내려받기도 쓰지 않는다.** 원단을 폴더에 하나씩 모아야 받을 수 있어
손이 더 많이 간다(2026-12-04 박향근 확인).

저장소 밖 `RDDA_수집_폭중량.js`(gitignore)를 RDDA 탭 콘솔에 붙여넣으면
`/Fabric/GetFabricLibraryList` 를 2만 건씩 받아 `rdda-width-weight.csv` 를 떨군다.
열은 `FL NO,Width,Weight` 셋이고 몇 초에서 1분이면 끝난다.

**폭 필드 이름을 짐작하지 않는다.** 이름에 `width` 가 든 필드에서 나온 숫자 중
가장 큰 값을 전폭으로 본다. RDDA 목록이 `사용폭 / 전폭` 두 값을 주는데 전폭이 늘 크다.
찾은 필드 이름은 콘솔에 한 번 찍는다.

## 만든 것

### `src/data/rdda-actual-fill.ts`

React 를 모르는 순수 함수 셋이다.

```
parseRddaWidthWeightCsv(text) -> { byFl: Map<FL, {width, weight}>, fileRows }
countRddaActualFill(records, byFl) -> { width, weight, rows, noFl, noSource, hasWidthSource }
fillActualFromRdda(records, byFl) -> DevRecord[]
```

규칙 여섯이다.

1. **유효한 FL# 이 있는 행만 본다.** 판정은 `dd-workflow.ts` 의 `isCompletedFlNo`
   하나다(`FL` + 숫자 8자리). FL# 칸에는 `미등록`, `DROP` 같은 메모가 든 행이 많아서
   그 글자로 찾으면 뜻 없는 글자에 엉뚱한 값이 붙는다. CSV 쪽에도 같은 판정을 건다.
2. **빈 칸만 채운다.** 사람이 적어 둔 값을 어떤 경우에도 덮지 않는다.
3. **RDDA 값이 0 이하면 채우지 않는다.** RDDA 는 미등록을 0으로 준다.
4. **`actual.balance` 를 손대지 않는다.** `commitRecords` 가 `recalculate = true` 로
   저장해서 `recalculateDevelopmentRecords` 가 새 중량으로 다시 계산한다.
5. 안 걸린 행은 같은 객체를 그대로 돌려준다.
6. 한 행도 안 바뀌면 받은 배열을 그대로 돌려준다.

FL 대조는 `fabric-performance.ts` 의 `normalizeFlKey`(공백 제거 + 대문자) 하나다.
원단 성과 배지가 이미 같은 방식으로 맞춘다. **새 정규화를 만들지 마라.**

### `src/components/dd/RddaActualFillDialog.tsx`

파일을 고르면 요약을 보이고 확인을 받는다. 미리보기 표는 없다.
고른 파일은 상태로 들고 있지 않고 상자를 닫으면 같이 버린다. 일회성이라 그렇다.

### `src/routes/DevelopmentMasterSheet.tsx`

도구줄 `GD 데이터 채우기` 바로 뒤 `RDDA 실측 채우기`, 관리자 전용이다.
적용은 `commitRecords(build, false, "paste")` 하나를 지난다.
**`freezeOrder` 는 끈다.** 실측 값은 정렬과 무관한데 켜 두면 손대지도 않은 행의
`sortOrder` 까지 다시 쓴다(R432).

### `src/data/rdda-sync.ts`

RDDA 갱신 수신 제한을 15분에서 **45분**으로 늘렸다. 이 작업과는 별개의 버그 수정이다.
15분이던 때 대시보드가 먼저 끊겨 수집 결과를 아무도 안 받는 일이 실제로 났다.

## 검증

저장소 밖 하네스(`src/data/__check.ts`, 끝나고 지움) **32건 통과**.

- CSV: CRLF, 앞 잡줄, 열 순서 바뀜, 대소문자·공백, FL 형식 아닌 줄 버리기, 열 없으면 던지기.
- 채울 것이 없으면 받은 배열과 같은 참조. 0 값만 있는 파일도 마찬가지.
- 걸린 행만 새 객체이고 나머지는 같은 객체 참조. 원본 행은 안 바뀐다.
- `미등록`·`DROP`·빈 값·자릿수 모자란 FL 은 `noFl`, 파일에 없으면 `noSource`.
- 값 있는 칸은 그대로 두고 같은 행의 빈 칸만 채운다. `""` 와 `undefined` 는 빈 칸.
- RDDA 값이 0이면 안 채운다.
- 폭 없는 파일이면 `hasWidthSource` 거짓이고 폭 키를 아예 만들지 않는다.
- `actual.balance` 를 건드리지 않는다.
- FL 대소문자·공백이 달라도 맞고 그 FL 의 값이 들어간다.
- `tech` 가 아예 없던 행에도 `tech.actual` 을 새로 만들어 넣는다.

## 쓰고 나면

버튼은 관리자에게만 보이지만 **다 쓰면 지워도 되는 코드다.**
박향근이 끝났다고 하면 세 파일(`rdda-actual-fill.ts`, `RddaActualFillDialog.tsx`,
도구줄 버튼)을 걷어낸다.

---

## 2026-12-04 끝: 쓰고 나서 지웠다 (R472)

**실행했고 도구는 뺐다.** 박향근 지시다.

실행 결과다.

| 항목 | 값 |
|---|---|
| 파일에서 읽은 FL | 86,615건 |
| 실측 폭 | 134칸 |
| 실측 중량 | 134칸 |
| 걸린 행 | 134행 |
| FL#이 없어 대상이 아닌 행 | 224행 |
| 파일에서 못 찾은 행 | **0행** |

못 찾은 행이 0이라 FL#이 제대로 적힌 행은 하나도 빠지지 않았다. 같은 파일을 다시 올려
`채울 행 0행` 이 뜨는 것으로 저장을 확인했다.

지운 것이다.

| 파일 | 조치 |
|---|---|
| `src/data/rdda-actual-fill.ts` | 삭제 |
| `src/components/dd/RddaActualFillDialog.tsx` | 삭제 |
| `src/routes/DevelopmentMasterSheet.tsx` | import, `rddaFillOpen`, `rddaFillRef`, `loadRddaFillFile`, `applyRddaActualFill`, 도구줄 버튼, 상자 |

**채워 넣은 값은 그대로 있다.** `records` 에 저장된 값이라 도구와 무관하다.

다시 필요하면 `git show ca3a950` 에 두 파일 전문이 있다. 다만 **되살리기 전에 생각할 것이
있다.** 그 사이에 담당자가 손으로 적은 값이 쌓였을 텐데, 이 도구는 빈 칸만 채우므로 덮지는
않는다. 전폭 기준이라는 것(`Width` 필드, `CuttableWidth` 가 아니다)과 RDDA 값이 0이면
미등록으로 보고 건너뛴다는 것도 그대로 지킬 것.
