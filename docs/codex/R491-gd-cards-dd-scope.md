# R491 공정 카드 대상을 DD 기준으로 좁히기

상태: R489 구현 완료, 검증 통과. 이 지시서는 그 뒤에 드러난 범위 결함 하나만 고친다.

## 무엇이 잘못됐나

R489는 대상 arrange# 목록을 이미 받아 둔 CSV(`out/hangertag`, `out/samplestatus`)에서
뽑는다. 그 CSV가 우리 범위일 것이라고 본 것이 틀렸다. 실측이다.

```
hangertag CSV      파일 107개   고유 arrange# 88,699   3개월 창 안 1,706
samplestatus CSV   파일   5개   고유 arrange#  4,169   3개월 창 안 1,963
합집합                                                 3개월 창 안 3,101

DD arrange#        186건
  그중 3개월 창 안    99건
  CSV 합집합에 있음   170건
```

MES는 한솔 전용 인스턴스라 그 CSV에 **전사 벌크와 다른 팀 작업이 다 들어 있다.**
우리 3팀 샘플만 가리는 칸이 없다.

결함이 둘이다.

1. **너무 넓다.** 3,101건을 받아 99건에 쓴다. 협력사 서버에 31배를 두드린다.
2. **동시에 너무 좁다.** DD 186건 중 3개월 창에 드는 것이 99건뿐이다. 창을 1년으로
   넓히면 받을 양이 수만 건이 된다. 어느 쪽으로도 맞출 수 없다.

지금은 `tools/gd-mes/sync-task.ps1`이 `--skip-cards`로 이 단계를 막아 두었다.
**이 작업이 끝나면 그 인자와 위의 주석 두 줄을 뗀다.**

## 무엇으로 바꾸나

대상을 **DD의 arrange# 그대로**로 바꾼다. Firestore `state/records`에서 읽는다.
186건이고 기간 창이 필요 없으며 DD에 행이 늘면 저절로 따라간다.

`upload.mjs`가 이미 같은 계정으로 Firestore REST를 쓰고 있어 길이 나 있다.
`cards.mjs`에도 `readCredential`과 `signIn`이 이미 있다.

## 자료 모양

`src/data/firestore-sync.ts`를 읽어 확인한 사실이다. **추측이 아니다.**

- 컬렉션 이름은 `state`다(`const COLLECTION = "state"`, 20행).
- 키 하나가 메타 문서 하나와 조각 문서 여러 개로 나뉜다.
  - 메타: `state/records`. 필드 `n`에 조각 수가 들어 있다.
  - 조각: `state/records__0`, `state/records__1`, ... 필드 `c`에 문자열 조각이다.
- 조각을 **0번부터 n-1번까지 순서대로 이어 붙이면** 그것이 `JSON.stringify(records)`다.
  `JSON.parse`하면 배열이다.
- arrange#는 레코드의 **`tech.arrangeNo`**다. `dd-workflow.ts`의 `arrangeNoOf`가 그 한 줄이고
  폴백이 없다.
- 조각 크기는 200,000자다(`CHUNK_CHARS`). DD 규모면 조각이 열 개 안팎이다.

REST 응답에서 값은 타입 포장으로 온다. `n`은 `fields.n.integerValue`(문자열로 온다),
`c`는 `fields.c.stringValue`다.

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `tools/gd-mes/cards.mjs` | 대상 목록 경로를 더한다 |
| `tools/gd-mes/sync-task.ps1` | `--skip-cards`와 그 위 주석 두 줄을 뗀다 |
| `tools/gd-mes/README.md` | 바뀐 인자 설명 |

**다른 파일은 건드리지 않는다.** 특히 `collect.mjs`, `normalize.mjs`, `upload.mjs`,
`firestore.rules`, `sync.mjs`는 R489에서 이미 끝났다. 손대지 마라.

### `tools/gd-mes/cards.mjs`

**인자를 하나 더한다.**

```
--source dd|csv   대상 목록을 어디서 뽑을지. 기본 dd
```

`--months`는 **`--source csv`일 때만 쓰는 창**이 된다. `--help`와 README에 그렇게 적어라.
`--source dd`일 때는 기간 창을 걸지 않는다. DD에 있는 arrange#는 오래됐어도 열려 있는 건이다.

**새 함수 둘을 만들고 `export` 해라.** 네가 돌릴 수 없는 코드라 클로드가 따로 시험한다.

```js
/** 메타의 n과 조각 맵을 받아 레코드 배열을 돌려준다. 네트워크를 쓰지 않는다. */
export function assembleStateChunks(chunkCount, chunksByIndex) { ... }

/** 레코드 배열에서 유효한 arrange#만 중복 없이 뽑는다. */
export function arrangeNumbersFromRecords(records) { ... }
```

`assembleStateChunks`가 지켜야 할 것이다.

- 0번부터 `chunkCount - 1`번까지 **순서대로** 잇는다. `Object.values`나 `Map` 순회 순서에
  기대지 마라. 숫자로 돌아라.
- 조각이 하나라도 비면 **던져라.** 빈 배열을 돌려주지 마라. 조용히 0건이 되면 그날
  카드를 한 장도 안 받고 성공으로 보인다.
- `chunkCount`가 0이면 빈 배열을 돌려준다. 그건 정상이다.
- 이어 붙인 결과가 배열이 아니면 던진다.

`arrangeNumbersFromRecords`가 지켜야 할 것이다.

- `record.tech.arrangeNo`를 읽는다. **다른 칸에서 폴백하지 마라.** `arrangeNoOf`에 폴백이 없다.
- `ARRANGE_NO_PATTERN`에 맞는 값만 받는다. 빈 칸과 메모가 섞여 있다.
- 중복을 털고 정렬해서 돌려준다.

**읽는 함수.**

```js
async function arrangeNumbersFromDd(token) { ... }
```

- `GET {DOCUMENTS_PATH}/state/records` 로 메타를 읽어 `n`을 얻는다.
- 조각은 **`documents:batchGet`에 이름 n개를 한 번에 넘겨 받는다.** 문서마다 따로 GET 하지 마라.
- **`state` 컬렉션을 통째로 읽지 마라.** 이름을 집어서만 읽는다. 다른 키가 전부 딸려 온다.
- 실패하면 던지지 말고 **CSV 경로로 떨어진다.** 경고 한 줄을 찍고 `--source csv`와 같이 돈다.
  그때는 `--months` 창이 걸린다. 규칙이 막혔거나 계정이 바뀌었을 때 아무것도 못 받는 것보다 낫다.
  떨어졌다는 사실을 요약 줄에 적어라.

`--source dd`는 **`--upload`가 없어도 자격 증명이 필요하다.** `state`를 읽어야 하기 때문이다.
자격 증명을 못 읽으면 CSV로 떨어진다.

**대상 수를 요약에 적어라.** 지금 찍는 `공정 카드 상한 적용: ...` 줄 앞에 어디서 몇 건을
뽑았는지 한 줄 넣어라. 이번 결함이 그 줄이 없어서 늦게 드러났다.

```
대상 목록: DD 186건 (출처 dd)
```

### `tools/gd-mes/sync-task.ps1`

`--skip-cards` 인자와 그 바로 위 주석 두 줄(`# R489 의 공정 카드...`, `# R491 로 ...`)을 뗀다.
다른 줄은 건드리지 마라. 특히 `[Console]::OutputEncoding` 줄을 지우지 마라.
PowerShell 5.1이 한글을 깨뜨린다.

## 하지 말 것

- `collect.mjs`, `normalize.mjs`, `upload.mjs`, `sync.mjs`, `firestore.rules`를 고치지 마라.
  R489에서 끝났고 검증도 끝났다.
- **CSV 경로를 지우지 마라.** 폴백으로 남는다.
- **`state` 컬렉션을 통째로 읽지 마라.**
- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset`이나 `git checkout`으로 되돌리지 마라.
- 파일을 지우지 마라.
- 이 저장소는 공개다. 실데이터, 실제 arrange#, 협력사명, 사람 이름, 개인 메일을 넣지 마라.
- 외부 자격증명이 드는 명령을 돌리지 마라. `cards.mjs`를 실제로 돌릴 수 없다.
- `npm run build`는 모든 수정을 마친 뒤 한 번만 돌려라.
- `public/data` 아래 JSON을 열지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.

## 검증

1. `node --check tools/gd-mes/cards.mjs` 가 통과한다.
2. `node tools/gd-mes/cards.mjs --help` 가 `--source`를 포함해 인자를 찍는다.
3. `npm run build` 가 통과한다.
4. `assembleStateChunks`와 `arrangeNumbersFromRecords`가 `export` 되어 있다.
   **클로드가 지어낸 값으로 따로 시험한다. 네가 고정 파일을 만들지 않아도 된다.**
5. `grep -n "skip-cards" tools/gd-mes/sync-task.ps1` 이 아무것도 안 찍는다.

**받은 카드 수를 성공의 근거로 삼지 마라.** 네트워크를 안 쓰므로 돌릴 수 없다.

## 마지막 보고

고친 파일, 검증 결과, 판단이 필요한 지점만 적어라. 바꾼 코드를 다시 붙이지 마라.
