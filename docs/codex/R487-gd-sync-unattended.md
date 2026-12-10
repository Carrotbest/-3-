# R487 GD MES 동기화를 무인으로 바꾼다 (저장된 로그인, 증분 적재, 상태 기록)

상태: **미착수**

## 왜 하는가

2026-12-10 DD MASTER `GD 데이터 채우기` 가 "채울 0칸" 으로만 나온다는 신고를 받고 조사했다.
**버튼은 정상이다.** DD 엑셀 내보내기와 `out/normalized/hangertag.json` 을 앱 밖에서 직접
조인해 화면과 똑같은 숫자를 재현했다.

```
DD 371행 / Arrange# 있음 193 / GD와 붙음 160 / GD 없음 33 / 중복 0
채울 수 있는 칸 0 · 값이 다른 칸 68
```

빈칸 371개의 정체는 셋으로 갈린다.

| 어디 | 행 | DATA 빈칸 | 채울 수 있나 |
|---|---:|---:|---|
| Arrange# 없음 | 178 | 3,529 | 불가. 조인 키가 없다 |
| Arrange# 있고 GD에 없음 | 33 | 726 | **수집이 멈춰서 못 채운다** |
| GD와 붙은 행 | 160 | 386 | 불가. GD에도 값이 없다 |

진짜 원인은 **수집이 2026-12-04 에 멈춘 것**이다.

```
tools/gd-mes/out/hangertag/202612.csv
  파일 수정일 2026-12-04
  담긴 Input Date 2026-12-01 ~ 2026-12-03
```

못 채우는 33행은 전부 2026-11(6건), 2026-12(27건) 발행 건이고 원본 CSV 107개 어디에도 없다.
12-04 이후 GD MES 에 올라온 Hanger Tag 이 통째로 빠졌다.

**이 신고가 가장 비쌌던 이유는 수집이 멈춘 것을 아무도 몰랐다는 점이다.**
그래서 이번 작업의 목표는 자료를 한 번 더 받는 것이 아니라 **사람 손 없이 매일 돌고,
멈추면 보이게** 만드는 것이다.

## 틀렸던 가설 셋. 다시 보지 말 것

1. "`gdFabricData` 에 자료가 안 올라갔다" — 아니다. 160행이 붙었다.
2. "적재 범위 24개월 밖의 과거 건이라 못 붙는다" — 정반대다. 못 붙는 33행은 가장 최근 건이다.
3. "DD 빈칸 판정에 버그가 있다" — 아니다. 외부 조인이 앱과 같은 0을 냈다. `gd-fabric.ts` 는 건드리지 않는다.
4. "서비스 계정 키로 인증하면 된다" — **못 한다.** 조직 정책 `iam.disableServiceAccountKeyCreation` 이
   키 발급을 막는다. `tools/backup/README.md` 20행에 같은 사실이 적혀 있고 주간 백업도 그래서
   계정 로그인을 쓴다. **서비스 계정 키, `firebase-admin`, GCP 키 파일 경로를 만들지 말 것.**

## 범위

이 지시서는 **`tools/gd-mes/` 안의 Node 스크립트와 `firestore.rules`, `.gitignore` 만** 바꾼다.
`src/` 아래 화면 코드는 **하나도 건드리지 않는다.** 화면 쪽(동기화 상태 표시, 못 채우는 이유 표시)은
R488 로 따로 간다.

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `tools/gd-mes/upload.mjs` | 수정. 비밀번호를 자격 증명 관리자에서 읽고, 증분 쓰기와 상태 문서 기록을 더한다 |
| `tools/gd-mes/normalize.mjs` | 수정. 출력 옆에 `meta.json` 을 쓴다 |
| `tools/gd-mes/sync.mjs` | **신규.** 수집·정규화·적재를 한 번에 돌린다 |
| `tools/gd-mes/README.md` | 수정. `--save-login` 과 `sync.mjs` 사용법, 작업 스케줄러 등록을 더한다 |
| `firestore.rules` | 수정. `gdFabricMeta` 규칙을 더한다 |
| `.gitignore` | **건드리지 않는다.** 새로 생기는 파일은 전부 이미 무시되는 `tools/gd-mes/out/` 아래다 |
| `tools/gd-mes/collect.mjs` | **건드리지 않는다** |
| `src/**` | **건드리지 않는다** |

삭제는 없다.

## 1. 저장된 로그인 (`upload.mjs`)

지금은 `promptLine` 으로 이메일을, `promptPassword` 로 비밀번호를 받아 Identity Toolkit 으로
로그인한다(`signIn`, 200~208행 부근). **로그인 방식은 그대로 두고 자격증명을 어디서 읽는지만 바꾼다.**

**Windows 자격 증명 관리자에 한 번 저장하고 그 뒤로는 읽어 쓴다.** 주간 백업
(`tools/backup/weekly_backup.py` 의 `CREDENTIAL_TARGET`)이 이미 쓰는 방식이다.
타깃 이름은 `FabricRnD-gd-mes` 로 한다. 백업의 `FabricRnD-weekly-backup` 과 겹치지 않게 한다.

**새 npm 의존성을 쓰지 마라.** 지금 `upload.mjs` 는 `fetch` 와 `node:` 내장만 쓴다. 그 모양을 유지한다.
`node:child_process` 로 `powershell.exe -NoProfile -NonInteractive -Command <스크립트>` 를 띄우고,
그 안에서 `Add-Type` 으로 `advapi32.dll` 의 `CredReadW` 와 `CredWriteW` 를 P/Invoke 한다.
읽기는 `CredentialBlob` 을 UTF-16 문자열로 풀어 stdout 에 **한 줄로만** 찍는다.
사용자 이름 칸에는 로그인 이메일을, 비밀번호 칸에는 비밀번호를 넣는다. 둘 다 그 한 곳에서 나온다.

**비밀번호를 PowerShell 명령줄 인자나 `cmdkey /pass:` 로 넘기지 마라.** 프로세스 목록에 그대로 보인다.
저장할 값은 stdin 으로 넘긴다.

인자를 셋으로 가른다.

- `--save-login`: 이메일과 비밀번호를 한 번 물어 자격 증명 관리자에 저장하고 끝낸다.
  네트워크를 쓰지 않는다. 비밀번호 입력은 기존 `promptPassword` 를 그대로 쓴다.
  저장한 뒤에는 그 값을 변수에 남기지 않는다.
- `--upload`: 자격 증명 관리자에서 읽어 로그인한다. 저장된 것이 없으면 아래 문구로 멈춘다.

```
저장된 로그인이 없습니다. node tools/gd-mes/upload.mjs --save-login 을 먼저 실행하십시오.
```

- 인자 없음: 지금처럼 점검만 하고 네트워크를 쓰지 않는다.

**PowerShell 을 못 부르거나 자격 증명 관리자를 못 읽으면 조용히 넘어가지 말고 멈춘다.**
대화형 입력으로 되돌아가는 폴백을 만들지 마라. 스케줄러가 돌릴 때 입력을 기다리며 멎는다.

`promptLine` 은 `--save-login` 의 이메일 입력과 `--upload` 확인에 계속 쓴다.
`API_KEY`, `AUTH_URL`, `signIn`, `promptPassword` 는 그대로 둔다.

`--upload` 확인 절차는 남긴다. 대화형 입력 대신 **인자로** 받는다.

- `--upload` 만: 지금처럼 점검만 하고 네트워크를 쓰지 않는다
- `--upload --yes`: 확인 없이 적재한다 (스케줄러가 쓰는 길)
- `--upload` 를 주고 `--yes` 가 없으면: 올릴 문서 수와 프로젝트 id 를 찍고 `yes` 입력을 받는다.
  `process.stdin.isTTY` 가 거짓이면 입력을 기다리지 말고 "무인 실행에는 --yes 가 필요합니다" 로 멈춘다

## 2. 증분 쓰기 (`upload.mjs`)

지금은 매번 전량을 다시 쓴다. 현재 17,401건이고 무료 쓰기 한도가 하루 20,000회라
**하루 한 번이 한계다.** 매일 돌리려면 바뀐 문서만 써야 한다.

원격을 읽어 비교하지 마라. 그러면 읽기 17,401회가 든다. **로컬 수첩**으로 한다.

- 경로 `tools/gd-mes/out/normalized/uploaded.json`
- 모양 `{ "<문서 id>": "<해시>" }`
- 해시는 `node:crypto` 의 sha1 로 `JSON.stringify(document)` 를 민 값. 짧으면 된다
- 적재 전에 읽고, 해시가 같은 문서는 쓰기 목록에서 뺀다
- 배치가 성공한 뒤에 그 배치의 해시만 수첩에 반영하고, **마지막에 한 번** 파일에 쓴다
- 실패한 배치의 문서는 수첩에 넣지 않는다. 다음 실행에서 다시 간다
- 수첩이 없으면 전량이 대상이다. 첫 실행이 그렇다
- `--full` 인자를 주면 수첩을 무시하고 전량을 쓴다. 원격이 의심스러울 때 쓰는 비상구다

점검 출력에 이 두 줄을 더한다.

```
바뀐 문서 수: <N>
건너뛴 문서 수: <M>
```

**쓰기가 15,000건을 넘으면 적재 전에 멈추고 묻는다.** `--yes` 가 있어도 멈춘다.
`--full` 일 때만 그 문턱을 넘어간다. 하루 한도를 모르고 태우는 사고를 막는 턱이다.

## 3. 상태 기록 (`normalize.mjs` → `upload.mjs` → Firestore)

### 3-1. `normalize.mjs` 가 쓸 사이드카

`OUTPUT_PATH` 와 같은 폴더에 `meta.json` 을 쓴다. `main()` 끝에서 `hangertag.json` 을 쓴 직후다.

```json
{
  "generatedAt": "<ISO 8601>",
  "floorMonth": "<FLOOR_MONTH 그대로>",
  "documentCount": <고유 키 수>,
  "latestInputDate": "<읽은 행 중 가장 늦은 Input Date, YYYY-MM-DD>",
  "sourceFileCount": <읽은 CSV 수>
}
```

`latestInputDate` 가 이번 작업의 핵심 값이다. **수집이 어디까지 왔는지를 말해 주는 유일한 숫자다.**
원본 CSV 의 `Input Date` 는 `YYYY/MM/DD` 로 들어온다. 저장할 때 `-` 로 바꾼다.
범위 밖이라 버린 행도 날짜 비교에는 센다. 버린 행 때문에 상한이 뒤로 가면 거짓 안심이 된다.

### 3-2. `upload.mjs` 가 올릴 상태 문서

적재가 끝나면 `gdFabricMeta/sync` 문서 하나를 쓴다. 실패한 배치가 있어도 쓴다.

```
collectionLatestInputDate  meta.json 의 latestInputDate
normalizedAt              meta.json 의 generatedAt
uploadedAt                이번 적재 시각 (ISO 8601)
documentCount             meta.json 의 documentCount
writtenCount              이번에 실제로 쓴 문서 수
failedCount               실패한 문서 수
floorMonth                meta.json 의 floorMonth
```

전부 문자열과 정수다. 이 일곱 칸이 R488 화면이 읽을 계약이다. **이름을 바꾸지 마라.**

### 3-3. `firestore.rules`

`gdFabricData` 규칙 바로 아래에 더한다. 주석도 같은 투로 한 줄 단다.

```
match /gdFabricMeta/{docId} {
  allow read: if isApproved();
  allow write: if isOwner();
}
```

적재는 소유자 계정으로 로그인해 쓰므로 `isOwner()` 를 지난다. 읽기를 승인 사용자로 여는 것이
목적이다. **규칙은 수동 배포다.** 코드에서 배포하지 마라.

## 4. `sync.mjs` 신규

수집, 정규화, 적재를 순서대로 돌리는 얇은 껍데기다. 로직을 새로 짜지 말고
`node:child_process` 의 `spawn` 으로 기존 스크립트를 부른다. 앞 단계가 0 이 아니면 거기서 멈춘다.

```
node tools/gd-mes/sync.mjs                 최근 2개월 수집 후 정규화, 적재는 확인을 받는다
node tools/gd-mes/sync.mjs --months 3      수집 구간을 3개월로
node tools/gd-mes/sync.mjs --yes           확인 없이 끝까지 (스케줄러가 쓰는 길)
node tools/gd-mes/sync.mjs --skip-collect  수집을 건너뛰고 정규화부터
```

1. `collect.mjs --from <YYYYMM> --to <YYYYMM> --screen hangertag`
   구간은 오늘 기준 최근 `months` 개월이다. 기본 2.
   **`--screen hangertag` 를 반드시 준다.** 생략하면 samplestatus 까지 받는데 그쪽은 이 흐름과 무관하다.
2. `normalize.mjs`
3. `upload.mjs --upload` (`--yes` 가 있으면 함께 넘긴다)

각 단계의 stdout 을 그대로 흘려보낸다. 끝에 한 줄로 요약한다.

```
동기화 완료: 수집 <구간> · 입력일 상한 <latestInputDate> · 쓴 문서 <N>
```

## 하지 말 것

- `src/` 아래 파일을 열거나 고치지 마라. 이번 범위가 아니다
- `src/data/gd-fabric.ts` 의 채우기 판정을 손대지 마라. 멀쩡하다는 것을 조인으로 확인했다
- `collect.mjs` 를 고치지 마라. MES 격자가 세션으로 그려져서 섣불리 건드리면 조용히 틀린 달이 온다
- 외부 자격증명이 드는 명령을 돌리지 마라. `collect.mjs`, `upload.mjs --upload`,
  `upload.mjs --save-login`, `firebase deploy` 를 실행하지 마라
- 서비스 계정 키, `firebase-admin`, GCP 키 파일 경로를 만들지 마라. 조직 정책이 키 발급을 막는다
- `tools/gd-mes/out/` 아래 파일을 열지 마라. `hangertag.json` 은 15MB 다
- `public/data` 아래 JSON 을 열지 마라
- 새 npm 의존성을 더하지 마라. `firebase-admin` 도 쓰지 마라
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라

## 검증

```
npm run build
node tools/gd-mes/upload.mjs
node tools/gd-mes/sync.mjs --skip-collect --help
```

- `npm run build` 가 통과한다. `tools/` 는 타입 검사 대상이 아니지만 회귀가 없는지 본다
- `node tools/gd-mes/upload.mjs` (인자 없음) 는 네트워크 없이 점검만 하고 끝난다.
  저장된 로그인이 없어도 여기서 죽으면 안 된다. 점검은 로컬 JSON 만 본다
- `node tools/gd-mes/normalize.mjs` 를 돌릴 수 있으면 돌려서 `out/normalized/meta.json` 이
  생기고 `latestInputDate` 가 `2026-12-03` 으로 나오는지 본다. 현재 CSV 의 상한이 그 날짜다.
  오래 걸리면 생략하고 보고에 적는다
- `git status --short` 에 위 표의 파일만 올라온다

## 보고

수정한 파일, 검증 결과, 판단이 필요한 지점만 적는다. 바꾼 코드를 다시 붙이지 마라.
