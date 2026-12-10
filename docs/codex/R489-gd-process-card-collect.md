# R489 GD 공정 카드 수집과 적재

상태: 미착수. 조사는 끝났고 자료 모양과 숫자가 아래에 전부 있다.

## 무엇을 만드는가

GD MES의 arrange 공정 카드를 매일 받아 Firestore `gdProcessCard` 컬렉션에 넣는다.
화면 작업은 R490에서 따로 한다. 이 지시서는 `tools/gd-mes`와 규칙 파일만 건드린다.

## 왜 필요한가

DD의 공정 칸은 원사, 편직, 염색, 가공 네 개다. GD는 그 사이를 여러 단계로 나눠 돌리는데
그 이력이 어디에도 안 들어온다. MES의 조회 화면 13개를 전수로 열어 봤고 단계별 날짜를 주는
화면이 없다는 것을 확인했다. 단계 이력은 arrange 하나하나의 공정 카드에만 있다.

## 확인한 사실

### 카드 주소

```
{GD_MES_BASE}/user_page/OrderControl/HST_MES012_Order_Work_Process.aspx?param={arrangeNo}
```

`arrangeNo`는 `GD260914133-02` 형식이다. 실제로 열어 확인했다. 로그인 세션이 필요하고
`collect.mjs`의 `login()`과 같은 절차를 쓴다.

**다른 질의 문자열 이름을 시도하지 말 것.** `?ARRANGE_NO=`, `?param1=` 따위를 찍어 보면
협력사 서버에 뜻 없는 요청이 쌓인다. `?param=` 하나가 맞는 것을 확인했다.

### 카드의 구조

머리에 라벨과 값이 짝으로 늘어선 표가 있다. 쓰는 것은 `Process` 하나다. 그 arrange가 거칠
공정 경로가 ` - `로 이어진 문자열이다.

```
Arrangement - Enzyme - Poly Dyeing - Cotton Dyeing - Scutch - Net Dry - Normal Tenter - Spray wash tumble - Fabric Inspection -
```

그 아래에 가장 행이 많은 표가 이력이다. 머리 두 줄을 건너뛰고 세 번째 행부터 읽는다.
열 순서는 이렇다.

```
0 No. | 1 Seq | 2 Mill | 3 Date | 4 Process Time | 5 Process | 6 Worker
7 Contents | 8 Qty | 9 Start Time | 10 End Time | 11 Duration | 12 Input User
```

쓰는 것은 `3 Date`와 `5 Process` 둘이다. 날짜는 `YYYY-MM-DD`다.

**`6 Worker`와 `12 Input User`를 저장하지 말 것.** 협력사 직원 이름이다.
`7 Contents`도 저장하지 않는다. 지금 쓸 곳이 없다.

### 실측 숫자 (2026-12-10, DD arrange 186건)

```
카드를 받은 arrange      186건
이력이 있는 arrange      161건   나머지 25건은 12월 발행분이라 아직 작업 전
이력 줄 합             2,565줄
선언된 경로 가짓수         48가지
```

단계 어휘는 20개이고 등장률이 이렇다. **이 숫자가 R490 화면의 빈 칸 비율이 된다.**

```
Complete Arrange      161건 100%      Spray wash tumble      91건 57%
Dyeing Plan           160건  99%      Pre Setting            59건 37%
Dyeing Complete       160건  99%      Poly Dyeing Start      56건 35%
Scutch                159건  99%      Functional Tenter      23건 14%
Net Dry               157건  98%      Raising (B)            22건 14%
Cotton Dyeing Start   153건  95%      Bleaching Dyeing Start 16건 10%
Normal Tenter         154건  96%      Brush (F)               9건  6%
Cutting Yard (Final)  152건  94%      Compact (Finishing)     7건  4%
In-House Test (Final) 146건  91%      Complete Reprocess      4건  2%
Final Inspection      145건  90%      Request Reprocess       1건  1%
QC Judgement(Final)   142건  88%
Product Import        142건  88%
```

## 저장할 모양

컬렉션 `gdProcessCard`, 문서 ID는 arrange# 그대로(`GD260914133-02`). arrange 하나가 문서 하나다.

```
arrangeNo    string   GD260914133-02
route        string   카드 머리의 Process 문자열. 양끝 공백과 끝의 " -" 를 턴다
stepCount    number   이력 줄 수
lastStep     string   마지막 줄의 Process
lastAt       string   마지막 줄의 Date (YYYY-MM-DD)
collectedAt  string   ISO 문자열
arrangement  string   아래 묶음표 참조. 값이 없으면 빈 문자열
preSetting   string
pDyeing      string
cDyeing      string
netDry       string
tenter       string
tumble       string
inspection   string
```

### 단계를 여덟 칸으로 묶는 표

| 칸 | 받는 Process 값 |
|---|---|
| `arrangement` | `Complete Arrange` |
| `preSetting` | `Pre Setting` |
| `pDyeing` | `Poly Dyeing Start` |
| `cDyeing` | `Cotton Dyeing Start`, `Bleaching Dyeing Start`, `Soaping Dyeing Start` |
| `netDry` | `Net Dry` |
| `tenter` | `Normal Tenter`, `Functional Tenter` |
| `tumble` | `Spray wash tumble` |
| `inspection` | `Final Inspection` |

**한 칸에 여러 줄이 걸리면 마지막 줄의 날짜를 쓴다.** 2욕 염색(Poly와 Cotton을 따로 염색)이
32%, 재작업이 2%다. 첫 줄을 쓰면 재염색 전 날짜가 박힌다.

**묶음표에 없는 Process 값은 버린다.** `Dyeing Plan`, `Scutch`, `QC Judgement(Final)`,
`Product Import`, `In-House Test (Final)`, `Raising (B)`, `Brush (F)`, `Compact (Finishing)`,
`Shearing (B)`, `Request Reprocess`, `Complete Reprocess`, `Style Diversion`이 그렇다.
`lastStep`에는 그대로 들어간다. **칸을 늘리지 말 것.** 여덟 칸은 박향근이 고른 것이다.

**값이 없을 때 `undefined`를 넣지 말 것.** Firestore가 값 없는 키를 거부한다(R340).
빈 문자열을 넣는다.

**배열을 저장하지 말 것.** `upload.mjs`의 `firestoreValue`가 배열을 모른다. 원본 이력 줄을
통째로 넣으려면 그 함수를 고쳐야 하는데 지금은 그럴 이유가 없다.

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `tools/gd-mes/cards.mjs` | 신규. 카드 수집과 적재 |
| `tools/gd-mes/sync.mjs` | `cards.mjs` 단계를 더한다 |
| `tools/gd-mes/README.md` | 새 단계와 인자 설명 |
| `firestore.rules` | `gdProcessCard` 읽기 규칙 |

다른 파일은 건드리지 않는다.

### `tools/gd-mes/cards.mjs`

`collect.mjs`의 `parseEnv`, `loadConfig`, `login`, `delay`와 같은 모양을 쓴다.
그 함수들을 `collect.mjs`에서 `export` 하게 고쳐 가져다 써도 되고 `cards.mjs` 안에 다시
써도 된다. **`collect.mjs`의 기존 동작을 바꾸지 말 것.** 매일 돌고 있는 경로다.

인자:

```
--months <수>   arrange# 발행월 기준 최근 몇 개월을 대상으로 할지. 기본 3
--limit <수>    한 번에 받을 카드 수 상한. 기본 400
--all           이미 받아 둔 카드도 다시 받는다
--help
```

대상 arrange# 목록은 **이미 받아 둔 CSV에서 뽑는다.** `out/hangertag/*.csv`와
`out/samplestatus/*.csv`를 전부 읽어 `"GD\d{9}-\d{2}` 를 모아 중복을 턴다.
MES에 arrange 목록을 따로 조회하지 않는다. 이미 매일 받고 있는 자료로 충분하다.

거르는 순서:

1. arrange# 발행월이 `--months` 창 밖이면 뺀다. 판정은 `normalize.mjs`의
   `ARRANGE_NO_PATTERN`과 `issueMonthOf`와 같은 식이다. **그 식을 고치지 말고 같은 모양으로 쓴다.**
2. `--all`이 아니면, 이미 `out/normalized/cards.json`에 있고 `lastStep`이
   `Product Import`이며 `lastAt`이 30일보다 오래된 건을 뺀다. 창고에 들어간 뒤로는 안 바뀐다.
3. 남은 건이 `--limit`보다 많으면 **거기서 멈추고 몇 건이 남았는지 알린다.**
   잘라서 받고 나머지는 다음 실행에 넘긴다.

수집:

- 페이지 하나로 **순서대로** 돈다. 동시 요청을 만들지 말 것. 협력사 서버다.
- 카드 하나마다 `await delay(300)`을 둔다.
- 카드 하나가 실패하면 그 건만 건너뛰고 수를 센다. 전체를 멈추지 않는다.
- 연달아 10건이 실패하면 멈춘다. 세션이 끊겼다는 뜻이다.
- 10건마다 진행 상황을 한 줄 찍는다.

결과를 `out/normalized/cards.json`에 `{ [arrangeNo]: 문서 }` 꼴로 쓴다. 기존 파일을 읽어
합치고 쓴다. **기존 항목을 지우지 말 것.**

적재는 `upload.mjs`를 흉내 낸다. `--upload`를 줬을 때만 Firestore에 쓴다. 기본은 점검만 하고
멈춘다. 쓰기는 `documents:commit`에 400건씩 끊어 보내고 문서 경로는
`{DOCUMENTS_PATH}/gdProcessCard/{arrangeNo}`다. 인증은 `upload.mjs`의 `readCredential`,
`signIn`과 같은 길이다. 그 함수들을 `upload.mjs`에서 `export` 해서 쓰는 쪽이 낫다.
**비밀번호를 파일이나 명령줄 인자로 받는 길을 새로 만들지 말 것.** Windows 자격 증명
관리자(`FabricRnD-gd-mes`)에 있는 것만 쓴다.

해시 건너뛰기도 `upload.mjs`와 같이 한다. `out/normalized/cards-uploaded.json`에
arrange#별 sha1을 두고 안 바뀐 문서는 안 쓴다.

### `tools/gd-mes/sync.mjs`

`normalize.mjs` 뒤, `upload.mjs` 앞에 `cards.mjs` 단계를 끼운다.

```js
await runScript("cards.mjs", args.yes ? ["--upload", "--yes"] : ["--upload"])
```

**`cards.mjs`가 실패해도 동기화 전체를 실패시키지 말 것.** 물성 적재는 이미 매일 돌고 있고
공정 카드는 거기에 얹는 것이다. 실패를 `try`로 받아 경고 한 줄을 찍고 넘어간다.
마지막 요약 줄에 받은 카드 수를 더한다.

`--skip-cards` 인자를 둬서 건너뛸 수 있게 한다.

### `firestore.rules`

`gdFabricData` 블록(136행) 바로 아래에 같은 모양으로 둔다. 적재는 `upload.mjs`와 같은
소유자 계정으로 하므로 조건이 같다.

```
    // GD MES 공정 카드. 승인 사용자는 읽고 소유자만 갱신한다.
    match /gdProcessCard/{docId} {
      allow read: if isApproved();
      allow write: if isOwner();
    }
```

**규칙은 수동 배포다.** 파일만 고치고 `firebase deploy --only firestore:rules`는
돌리지 마라. 박향근이 한다.

## 하지 말 것

- **`collect.mjs`, `normalize.mjs`, `upload.mjs`의 기존 동작을 바꾸지 마라.** 매일 자동으로
  돌고 있다. `export`를 더하는 것은 괜찮지만 로직과 출력은 그대로다.
- **외부 자격증명이 드는 명령을 돌리지 마라.** `collect.mjs`, `cards.mjs`,
  `upload.mjs --upload`, `firebase deploy`가 그렇다. 사내망과 비밀번호가 필요하다.
- **실데이터를 저장소에 넣지 마라.** 이 저장소는 공개다. 시험용 고정 파일을 만들 때
  실제 arrange#, 스타일명, 바이어명, 협력사명을 쓰지 말고 지어낸 값을 써라.
  `out/` 아래는 이미 gitignore다.
- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset`이나 `git checkout`으로 되돌리지 마라.
- 파일을 지우지 마라.
- `npm run build`는 모든 수정을 마친 뒤 한 번만 돌려라.
- `public/data` 아래 JSON을 열지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.

## 검증

1. `node --check tools/gd-mes/cards.mjs` 가 통과한다.
2. `node tools/gd-mes/cards.mjs --help` 가 인자 설명을 찍고 끝난다.
3. 지어낸 값으로 고정 파일을 만들어 묶음 함수만 따로 돌린다. 스크래치 폴더에 만들고 끝나면
   지운다. 저장소에 남기지 마라. 다음이 나와야 한다.
   - `Cotton Dyeing Start`와 `Bleaching Dyeing Start`가 둘 다 `cDyeing`으로 간다
   - 같은 Process가 두 줄이면 **뒤 날짜**가 남는다
   - 묶음표에 없는 값은 여덟 칸 어디에도 안 들어가고 `lastStep`에는 들어간다
   - 값이 없는 칸이 빈 문자열이고 `undefined`가 아니다
4. `npm run build` 가 통과한다.

**받아 온 카드 수를 성공의 근거로 삼지 마라.** 네트워크를 안 쓰므로 0이 나오는 것이 정상이다.

## 마지막 보고

고친 파일, 검증 결과, 판단이 필요한 지점만 적어라. 바꾼 코드를 다시 붙이지 마라.
