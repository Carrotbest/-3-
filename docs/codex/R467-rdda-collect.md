# R467 RDDA 자동 수집기

상태: 미착수.

## 무엇을 만드나

지금은 사람이 RDDA 창을 열고 북마크를 눌러야 집계가 돈다. 그 자리를 Node 스크립트로 바꾼다.
`tools/gd-mes/collect.mjs` 와 같은 모양으로 `tools/rdda/collect.mjs` 를 새로 만든다.

**수집까지만 한다. 업로드는 범위 밖이다**(2026-12-04 박향근 확정).
결과 JSON 을 파일로 떨구는 데서 끝낸다. 그 파일은 사람이 `/rdda` 화면의
`집계 JSON 업로드` 로 올린다. Firestore 에 쓰는 코드를 만들지 마라.

## 이미 재 본 것. 다시 시도하지 말 것

- **브라우저에서 직접 `fetch` 로 가져오는 길은 막혀 있다**(R208). 세션 쿠키 인증이고 CORS 허용이 없다.
  연동 계정은 IT 협의 사항이라 접었다. 그래서 실제 브라우저로 도는 Playwright 를 쓴다.
- **집계 로직을 Node 로 옮기지 마라.** 수집기 스크립트 안에 270줄짜리 집계가 이미 있고
  그게 정답이다. 옮기면 두 벌이 되고 어긋난다.
- **수집기 스크립트를 저장소 안으로 복사하지 마라.** 팀원 사번이 들어 있어서 `.gitignore` 로
  막아 둔 파일이다. 읽기만 한다.

## 되는 근거

수집기 스크립트에 **대시보드 없이 돌 때의 경로가 이미 있다.** 연 창(`window.opener`)이 없으면
같은 결과 객체를 만들어 `rdda-dataset-MMDD.json` 으로 내려받는다. Playwright 로 띄운 페이지에는
`opener` 가 없으므로 저절로 이 경로를 탄다. 내려받기만 받으면 된다.

로그인 폼은 평범하다(2026-12-04 실측).

| 항목 | 값 |
|---|---|
| 로그인 주소 | `https://rdda.hansoll.com/Account/Login` |
| 아이디 칸 | `#input_id` (name `LoginId`) |
| 비밀번호 칸 | `#input_password` (name `Password`) |
| 보내기 | `form input[type="submit"]` (name 이 없다) |
| 위조 방지 토큰 | `__RequestVerificationToken` 숨은 칸이 있다 |

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `tools/rdda/collect.mjs` | 신규. 아래 흐름대로 |
| `tools/rdda/.env.example` | 신규. `RDDA_ID=` 과 `RDDA_PW=` 두 줄만 |
| `tools/rdda/README.md` | 신규. 준비물, 실행법, 결과 위치. 짧게 |
| `.gitignore` | `tools/rdda/.env.local`, `tools/rdda/out/`, `rdda-dataset-*.json` 세 줄 추가 |

`.env.local` 은 만들지 마라. 사람이 직접 채운다.
`playwright` 는 `package.json` 에 이미 있다(`^1.57.0`). 설치하지 마라.

## collect.mjs 흐름

`tools/gd-mes/collect.mjs` 의 `parseEnv`, `loadConfig`, `launchBrowser`, `delay`,
`main` 의 오류 처리 모양을 그대로 따른다. 복사해 와서 고쳐라.

1. **설정 읽기.** `tools/rdda/.env.local` 에서 `RDDA_ID`, `RDDA_PW`.
   없거나 비면 한 줄 오류로 끝낸다. 주소는 `https://rdda.hansoll.com` 상수로 둔다.
2. **인자.** 셋뿐이다.
   - `--script <경로>` 수집기 스크립트 위치. 기본값은 저장소 뿌리의 `RDDA_수집_v5.js`.
   - `--timeout <분>` 기본 30.
   - `--headed` 주면 창을 띄운다. 기본은 headless.
   그 밖의 인자는 `알 수 없는 인자입니다` 로 막는다.
3. **브라우저.** `launchBrowser` 는 GD 것 그대로(chrome 채널 먼저, 실패하면 기본 chromium).
   컨텍스트는 `browser.newContext({ acceptDownloads: true })`.
4. **로그인.** `/Account/Login` 으로 가서 두 칸을 채우고 보내기를 누른다.
   **직접 POST 를 만들지 마라.** 위조 방지 토큰 때문에 폼을 그대로 보내야 한다.
   주소가 `/Account/Login` 을 벗어나는 것으로 성공을 본다. 30초 안에 안 벗어나면
   `로그인에 실패했습니다` 로 끝낸다. **재시도하지 마라.** 틀린 비밀번호로 두 번 치면 계정이 잠긴다.
5. **스크립트 넣기.** 뿌리(`/`)로 간 뒤 파일을 읽어 `page.addScriptTag({ content })` 로 넣는다.
   **`page.evaluate(소스)` 를 쓰지 마라.** 그 스크립트는 async IIFE 라 evaluate 가 끝날 때까지
   붙잡혀서 기본 제한시간에 걸린다. `addScriptTag` 는 넣고 바로 돌아온다.
6. **기다리기.** 넣기 **전에** 내려받기 대기를 먼저 걸어 둔다.

   ```js
   const downloaded = page.waitForEvent("download", { timeout: timeoutMs })
   await page.addScriptTag({ content: source })
   ```

   그리고 **실패 감시와 경주시킨다.** 스크립트가 실패하면 내려받기가 영영 안 와서
   30분을 꼬박 기다리게 된다. 수집기는 오른쪽 아래 진행 상자에 `실패: ...` 를 쓴다.
   그 상자는 `z-index` 가 `2147483647` 이라 그것으로 찾는다.

   ```js
   const failed = page.waitForFunction(() => {
     const box = [...document.querySelectorAll("div")]
       .find((d) => d.style.zIndex === "2147483647")
     const text = box?.innerText ?? ""
     return text.includes("실패:") ? text : false
   }, undefined, { timeout: timeoutMs, polling: 2000 })
   ```

   `Promise.race` 로 받고, 실패 쪽이 먼저 오면 그 글자를 오류 문구에 담아 끝낸다.
   **이긴 쪽만 쓰고 진 쪽은 버려라.** 진 쪽이 나중에 거부를 던지면 처리 안 된 거부가 된다.
7. **저장.** `tools/rdda/out/` 에 `rdda-dataset-YYYYMMDD.json` 으로 저장한다
   (`download.saveAs`). 같은 날 다시 돌리면 덮어쓴다.
8. **검사.** 저장한 뒤 읽어서 아래를 본다. 하나라도 어긋나면 **파일은 남기고** 실패로 끝낸다.

   ```
   kind === "rdda-dataset"
   version === 3
   meta.lastMonth 가 글자
   dict.fl, flCon, team, meets, cumulative.ledger 가 전부 배열
   ```

   `src/data/rdda-dataset.ts` 의 `isRddaDataset` 과 같은 검사다. 그 파일을 import 하지 마라.
   TypeScript 라 Node 에서 바로 못 읽는다. 같은 내용을 여기 평범한 JS 로 적는다.
9. **요약 출력.** 마지막에 이것만 찍는다.

   ```
   저장: tools/rdda/out/rdda-dataset-20261204.json
   크기: 1.7MB
   원장 <meta.ledgerTotal>건 · 팀 <meta.teamTotal>건 · 원단 <team.length>건 · 미팅 <meets.length>건
   생성 <meta.generatedAt>
   ```

   실패하면 `[오류] <문구>` 한 줄과 `process.exitCode = 1`.

## 대조 기준

수집기가 쓰는 전 기간 데이터셋은 약 1.7MB 다. 결과가 **200KB 보다 작으면 경고를 찍어라.**
세션이 반쯤 끊겨 원장만 받고 끝난 모양일 수 있다. 막지는 말고 알리기만 한다.

처음 돌릴 때 걸리는 시간은 모른다. 원장 8만 5천여 건에 미팅마다 제안 원단을 또 부른다.
그래서 기본 제한시간이 30분이다. 짧게 잡지 마라.

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 git reset 이나 git checkout 으로 되돌리지 마라.
- **아이디와 비밀번호를 코드, 문서, 예시, 로그에 적지 마라.** `.env.example` 은 값이 빈 두 줄뿐이다.
  오류 문구에 입력값을 담지 마라.
- **수집기 스크립트를 열어 고치거나 저장소로 옮기지 마라.** 읽기만 한다.
- `RDDA_수집*.js`, `RDDA_수집_북마크설치.html` 을 `.gitignore` 에서 빼지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 사람 이름, 사번, 개인 메일을 넣지 마라.
- `src/` 아래를 고치지 마라. 이번 작업은 `tools/rdda/` 와 `.gitignore` 뿐이다.
- `npm run build` 는 모든 수정을 마친 뒤 한 번만 돌려라.
- 실제로 RDDA 에 접속해 보지 마라. 자격 증명이 없다. 만들기만 한다.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 검증 결과, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.

## 검증

- `npm run build` 가 통과한다(`tsc --noEmit` 포함).
- `node tools/rdda/collect.mjs --help` 같은 없는 인자는 `알 수 없는 인자입니다` 로 막힌다.
- `.env.local` 이 없는 상태에서 `node tools/rdda/collect.mjs` 를 돌리면
  파일이 없다는 한 줄만 나오고 브라우저가 뜨지 않는다.
- `git status --short` 에 `tools/rdda/collect.mjs`, `tools/rdda/.env.example`,
  `tools/rdda/README.md`, `.gitignore` 넷만 올라온다.
