# R465 - GD 원단 데이터 적재 (1단계)

상태: 미착수. 신규 스크립트와 규칙 한 줄만 더한다. 대시보드 코드(`src/`)는 건드리지 않는다.

## 목적

R463/R464로 받아 둔 GD MES CSV를 arrange# 키로 정규화해 Firestore에 올린다.
2단계(R466)에서 DD MASTER가 이 자료를 읽어 **빈칸을 채운다.**
이번 지시서는 **적재까지만** 한다. 화면 기능은 만들지 않는다.

## 2026-12-03 확정 사항

박향근 결정이다. 바꾸지 마라.

- **빈칸만 채운다.** 사람이 적은 값은 어떤 경우에도 덮지 않는다.
- **기능은 관리자(앱 소유자) 전용이다.**
- 공정 SCHEDULE 네 칸(Yarn/Knitting/Dyeing/Finishing 완료일)은 **대상이 아니다.**
  R372 사고 재발이다. 자동으로 넣으면 아무도 손대지 않은 공정이 완료로 잡혀
  `processReached`, HOME 공정 카운트, 주간 보고가 함께 틀어진다.
- Wash 두 열은 대상이 아니다. GD의 Dry Condition이 대응되는지 확인된 바가 없다.

## 근거 수치 (구현 결과와 대조할 기준)

아래 수치는 R468 개편 전 14개 열을 대상으로 확인한 기록이다.
DD 전체현황 354행 중 arrange#로 GD Hanger Tag과 붙는 행이 **155행**이다.
그 155행 기준으로 대상 열의 빈칸이 1,575칸이고 그중 **1,245칸(79%)**을
GD 값으로 채울 수 있다. 양쪽 다 값이 있는 557칸 중 **501칸(90%)**이 일치한다.
Knitting 6개 열은 불일치가 **0건**이다.

GD Hanger Tag 2026년 1~12월 고유 arrange# **8,773개**.
그중 행이 2개 이상인 것이 **58개**다(Part가 다른 경우).

## 컬럼 매핑 (이것이 계약이다)

왼쪽이 DD 필드(`src/data/schema.ts`), 오른쪽이 GD Hanger Tag CSV의 머리글이다.
CSV 머리글은 두 줄이고 `묶음/하위`로 합쳐서 읽는다(R463 참조).
**DD 필드 경로는 2026-12-03에 `schema.ts`에서 실측해 고쳤다.** 편직 여섯은 `actual`이 아니라
`knitSpec`이고 글자 타입이며, 공정별 숫자는 `stageData` 아래에 둔다.
1단계는 GD 값만 다루므로 이 열은 2단계(R466)를 위한 기록이다.
적재 JSON의 숫자 필드 이름은 `normalize.mjs`가 쓰는 평평한 이름(`dryWidth`, `knitInch` 등) 그대로 둔다.
2단계에서 DD 경로로 옮긴다.

| DD 필드 | GD Hanger Tag 컬럼 | DD 타입 |
|---|---|---|
| `actual.shrinkageLength` | `Finish Condition/S.L` | 숫자 |
| `actual.shrinkageWidth` | `Finish Condition/S.W` | 숫자 |
| `knitSpec.inch` | `Knitting M/C/Width` | 글자 |
| `knitSpec.gauge` | `Knitting M/C/Gauge` | 글자 |
| `knitSpec.needles` | `Knitting M/C/Needles` | 글자 |
| `knitSpec.loopF` | `Loop Length/F` | 글자 |
| `knitSpec.loopT` | `Loop Length/T` | 글자 |
| `knitSpec.loopB` | `Loop Length/B` | 글자 |
| `stageData.greige.width` | `Fabric/Width` | 숫자 |
| `stageData.greige.weight` | `Fabric/g/㎡` | 숫자 |
| `stageData.dry.width` | `Dry Condition/Width` | 숫자 |
| `stageData.dry.weight` | `Dry Condition/g/㎡` | 숫자 |
| `stageData.dry.shrinkageLength` | `Dry Condition/S.L` | 숫자 |
| `stageData.dry.shrinkageWidth` | `Dry Condition/S.W` | 숫자 |
| `stageData.tenter.width` | `Tenter Condition/Width` | 숫자 |
| `stageData.tenter.weight` | `Tenter Condition/g/㎡` | 숫자 |
| `stageData.tenter.temp` | `Tenter Condition/Temp` | 숫자 |
| `stageData.tenter.speed` | `Tenter Condition/Speed` | 숫자 |
| `stageData.tenter.overFeed` | `Tenter Condition/Over Feed` | 숫자 |
| `stageData.finish.width` | `Finish Condition/Width` | 숫자 |
| `stageData.finish.weight` | `Finish Condition/g/㎡` | 숫자 |
| `gdRemark` | `Remark(Keeping)` | 글자 |

**`actual.balance`는 대상이 아니다.** `dd-workflow.ts`가 중량에서 다시 계산하는 값이다(R373).
올리지도 말고 쓰지도 마라.

DD 쪽 필드 이름이 위와 다르면 **고치지 말고 그대로 보고해라.** 내가 확인한다.

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `tools/gd-mes/normalize.mjs` | 신규. CSV → arrange# 키 JSON |
| `tools/gd-mes/upload.mjs` | 신규. JSON → Firestore |
| `firestore.rules` | `gdFabricData` 컬렉션 규칙 추가 |
| `tools/gd-mes/README.md` | 사용법 추가 |

`src/` 아래는 건드리지 마라.

## normalize.mjs

```
node tools/gd-mes/normalize.mjs
```

- `tools/gd-mes/out/hangertag/*.csv` 전부를 읽는다.
- CSV 파싱은 **따옴표를 제대로 다루는 파서를 직접 써라.** 줄 단위로 쪼개지 마라.
  Remark 칸에 따옴표 안 줄바꿈이 있다(R463).
- 키는 **`arrange# + Parts`** 다. 문서 ID는 `{arrangeNo}__{parts}` 꼴로 만들고
  Parts가 비면 `{arrangeNo}__` 로 둔다. arrange# 하나에 행이 둘 이상인 경우가
  8,773건 중 58건 있다. **arrange# 만으로 키를 잡지 마라.** 한 건이 조용히 덮인다.
- **같은 키가 또 나오면 칸마다 따로 합친다.** 행 하나를 통째로 고르지 마라.
  숫자 21개와 `gdRemark` 각각에 대해 **그 값이 있는 행 중 Input Date 가 가장 늦은 것**을 쓴다.
  식별용 필드(`buyer`, `styleNo`, `color`, `fabric`, `labResult`, `inputDate`)는
  Input Date 가 가장 늦은 행에서 통째로 가져온다. 날짜가 같거나 없으면 뒤에 온 것.
  **2026-12-03 실측 근거다.** 중복 키 58개 중 **30개**가 늦은 행 하나만 남기면 값을 잃는다.
  잃는 칸이 **104칸**이다. GD는 아직 안 잰 자리에 `0.00`을 넣어 두고 나중에 다시 행을 올리는데,
  나중 행에서 거꾸로 0이 되는 칸이 있다. 한 행을 통째로 고르면 그 칸이 빈다.
  `GD260115255-01/B01`이 보기다. 1월 행은 축률이 `0.00`이고 2월 행은 `-3.50`인데,
  Tenter는 1월에 값이 있고 2월에 0인 경우가 섞여 있다.
- 위 표의 22개 값과 식별용 필드(`arrangeNo`, `parts`, `inputDate`, `buyer`, `styleNo`,
  `color`, `fabric`, `labResult`)만 담는다. 57개 전부 담지 마라. 문서가 커진다.
- 숫자 칸은 숫자로 바꾼다. **빈 칸과 `0`과 `0.00`은 값이 없는 것으로 보고 키를 아예 뺀다.**
  GD는 안 적은 자리에 0을 넣는다. 0을 값으로 올리면 2단계가 멀쩡한 빈칸에 0을 채운다.
- `gdRemark`는 최상위 선택 글자 필드다. 빈 글자는 키를 만들지 않고, HTML 기호는 되돌리되
  원문의 줄바꿈은 보존한다. `actual`에는 숫자만 둔다.
  **`undefined`를 넣지 마라.** 키를 빼라. Firestore가 값 없는 키를 거부한다(R340).
- 결과는 `tools/gd-mes/out/normalized/hangertag.json` 에 쓴다.
- 끝에 요약을 찍는다: 읽은 파일 수, 전체 행, 고유 키, **다른 행과 합친 행**, 값이 하나도 없어 건너뛴 행.
  합친 행은 버린 것이 아니다. 문구를 "버린"으로 적지 마라.

## upload.mjs

```
node tools/gd-mes/upload.mjs            # 점검만 한다(기본)
node tools/gd-mes/upload.mjs --upload   # 실제로 올린다
```

- **기본은 네트워크를 쓰지 않는 점검이다.** `--upload` 가 있을 때만 올린다.
  `tools/references/upload_references.py` 가 같은 약속이다. 그 파일의 방식을 따라라.
- 로그인은 Firebase Auth REST 다. 소유자 메일과 비밀번호를 **그때 입력받는다.**
  `.env.local` 에 적지 말고 파일로 저장하지도 마라. 비밀번호는 화면에 찍지 마라.
- 컬렉션 `gdFabricData`, 문서 ID 는 normalize 가 만든 키다.
- `documents:commit` 으로 보내고 **한 번에 400개씩 끊어라.** Firestore 배치 한도가 500이다.
- 이미 있는 문서는 덮어쓴다. **지우지는 마라.**
- 올린 문서 수, 실패 수, 걸린 시간을 찍는다.

## firestore.rules

`gdFabricData` 를 더한다. 읽기는 승인 사용자, 쓰기는 소유자만이다.
`referenceItems` 가 같은 모양이니 그 블록을 보고 맞춰라.
맨 아래 `allow read, write: if false` 보다 **위에** 둬야 한다.

**규칙은 수동 배포다.** 배포는 하지 마라. README 에 `firebase deploy --only firestore:rules`
를 적어 두기만 해라.

## 하지 말 것

- `src/` 아래를 건드리지 마라. 화면 기능은 2단계다.
- `tools/gd-mes/out/` 아래 받아 둔 CSV 를 지우거나 옮기지 마라.
- `collect.mjs` 를 고치지 마라.
- 0 을 값으로 취급하지 마라. 위에 이유가 있다.
- arrange# 만으로 키를 잡지 마라.
- 실제 업로드를 돌리지 마라. 박향근이 돌린다.
- 커밋하거나 푸시하지 마라.
- 주소, 계정, 비밀번호, 실데이터, 바이어명을 코드나 문서에 넣지 마라.
- `public/data` 아래 JSON 을 열지 마라.
- `legacy/`, `legacy-vanilla/`, `backup/` 은 읽지 마라.

## 검증

```
node --check tools/gd-mes/normalize.mjs
node --check tools/gd-mes/upload.mjs
node tools/gd-mes/normalize.mjs
npm run build
git status --short
```

`normalize.mjs` 는 실제로 돌려도 된다. 네트워크를 쓰지 않는다.
**고유 키 8,773, 전체 행 8,835, 합친 행 62 가 나와야 한다**(2026-12-03 실측).
중복 키는 58개이고 그중 46개가 같은 달 파일 안에 있다. **Part 가 갈려서가 아니라
같은 Part 를 다시 올린 것이다.** 1,000 대나 20,000 대가 나오면 키나 파싱이 틀린 것이다.
