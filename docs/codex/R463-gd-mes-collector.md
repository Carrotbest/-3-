# R463 - GD MES 월별 수집기

상태: 미착수. 신규 스크립트 추가만 한다. 기존 대시보드 코드는 건드리지 않는다.

## 목적

자회사 염색공장의 MES에서 두 화면을 월 단위로 긁어 CSV로 남긴다.
나중에 대시보드 DD의 `arrangeNo`와 대조할 원천 자료다. 이번 지시서는 **수집까지만** 한다.
정규화와 화면 연결은 다음 지시서에서 한다.

## 대상 화면 두 개

조회 URL은 전부 같은 모양이다.

```
{BASE}/load/detail0100.aspx?menu={MENU}&db=&param={PARAM}&TITLE={아무거나}
```

`PARAM`은 검색 조건을 순서대로 `;`로 이은 문자열이다. 빈 칸은 그냥 비운다.
URL에 넣을 때 `;`는 `%3b`로 인코딩한다.

| 키 | MENU | PARAM 템플릿 (칸 수) |
|---|---|---|
| `hangertag` | 6946 | `{FROM};{TO};;;;;;;0;` (10칸) |
| `samplestatus` | 6947 | `{FROM};{TO};;;;;;*;;;;;;;*` (15칸) |

`{FROM}`, `{TO}`는 `YYYYMMDD`. 월초와 월말을 넣는다.
`hangertag`는 9번 칸이 정렬 옵션이라 `0`이 들어간다. `samplestatus`는 8번과 15번이 "전체"라 `*`가 들어간다.
이 값들을 바꾸지 마라. 빼면 조회 결과가 달라진다.

## 반드시 읽을 것: 틀렸던 접근

**브라우저 없이 GET → POST로 CSV를 받으려 하지 마라. 이미 해 봤고 틀린 데이터가 온다.**

처음에 이렇게 하면 되겠다고 봤다. `detail0100.aspx`를 GET해서 HTML에서 `__VIEWSTATE`를
뽑고, 바로 `__EVENTTARGET=uCtl0$uContentFrame$grid0$btnCSV`로 POST하면 CSV가 떨어진다.
실제로 HTTP 200에 `Content-Type: application/vnd.ms-excel`, 정상적인 CSV가 온다.

**그런데 내용이 직전에 조회한 다른 달 데이터였다.**

실측이다. 10월(`20261001;20261031`) URL로 GET → POST 했더니 617,932바이트에 811행이 왔다.
그런데 10월의 진짜 값은 646,157바이트에 829행이다. 811행/617,932바이트는 그 직전에
브라우저로 조회했던 11월 값이다.

이유는 이렇다. 격자는 최초 GET이 아니라 Anthem 콜백(POST)이 그린다. GET만 해서는
서버 세션의 조회 조건이 갱신되지 않는다. `btnCSV`는 URL의 `param`이 아니라
**세션이 마지막으로 실제 실행한 질의**를 내보낸다.

조용히 틀린 데이터를 주는 함정이다. 오류도 안 난다. 그래서 두 가지를 강제한다.

1. 반드시 실제 브라우저로 페이지를 띄워 콜백이 끝날 때까지 기다린 뒤에 CSV를 받는다.
2. 받은 CSV의 행 수가 화면의 `*Total : N`과 **정확히 같은지 대조**한다. 다르면 저장하지 말고 실패시킨다.

## 근거 수치 (대조 기준)

구현이 맞게 돌았는지 아래 값으로 확인한다. 조회 시점은 2026-12-03이다.
데이터가 추가되면 값이 커질 수 있으니 **정확히 일치가 아니라 이 근처인지**만 본다.

| 화면 | 기간 | Total |
|---|---|---|
| `hangertag` | 2026-10-01 ~ 10-31 | 829 |
| `hangertag` | 2026-11-01 ~ 11-30 | 811 |
| `samplestatus` | 2026-11-01 ~ 11-30 | 760 |

CSV 응답 형식도 확인된 사실이다.

- `Content-Type: application/vnd.ms-excel; charset=UTF-8`
- `Content-Disposition: attachment; filename=grid0<타임스탬프>.csv`
- **UTF-8 BOM**으로 시작한다. 한글은 정상이다.
- **머리글이 두 줄이다.** 첫 줄은 묶음 이름, 둘째 줄은 하위 이름. 병합 셀이 풀린 형태다.
- 값에 따옴표 안 줄바꿈이 들어간다(Remark 칸). **줄 단위로 쪼개면 깨진다.**
  11월 `samplestatus`는 760행인데 물리적 줄은 1,428줄이었다.
- 페이지 크기(20/100/300)와 **무관하게 전체 행이 다 나온다.** 페이징 처리는 필요 없다.

행 수를 셀 때는 `"GD` + 숫자 9자리 + `-` + 숫자 2자리 형태를 세면 된다.
위 세 건 모두 이 개수가 화면 Total과 정확히 일치했다.

## 컬럼 계약

머리글 두 줄을 `묶음/하위` 꼴로 합쳐서 쓴다. 두 줄이 같으면 하나만 쓴다.

### hangertag (57칸 + 꼬리 빈 칸 1개)

```
0  Buyer                        29 Pre-Setting Condition/Width
1  Style                        30 Pre-Setting Condition/g/㎡
2  Parts                        31 Pre-Setting Condition/g/yd
3  Input Date                   32 Pre-Setting Condition/Temp
4  Color                        33 Pre-Setting Condition/Speed
5  Fabric                       34 Pre-Setting Condition/Over Feed
6  Fabric Contents              35 Dry Condition/Width
7  Ground Color                 36 Dry Condition/g/㎡
8  Arrange No                   37 Dry Condition/g/yd
9  Inhouse Lab/Req No           38 Dry Condition/S.L
10 Inhouse Lab/Result           39 Dry Condition/S.W
11 LOT/Internal                 40 Tenter Condition/Width
12 LOT/External                 41 Tenter Condition/g/㎡
13 Standard/Width               42 Tenter Condition/g/yd
14 Standard/g/㎡                43 Tenter Condition/Temp
15 Standard/g/yd                44 Tenter Condition/Speed
16 Fabric/Width                 45 Tenter Condition/Over Feed
17 Fabric/g/㎡                  46 Tenter Condition/S.L
18 Knitting M/C/Needles         47 Tenter Condition/S.W
19 Knitting M/C/Width           48 Finish Condition/Width
20 Knitting M/C/Gauge           49 Finish Condition/g/㎡
21 Fiber CTT/F                  50 Finish Condition/g/yd
22 Fiber CTT/T                  51 Finish Condition/S.L
23 Fiber CTT/B                  52 Finish Condition/S.W
24 Fiber CTT/SP                 53 Remark(Sending)
25 Loop Length/F                54 Remark(Keeping)
26 Loop Length/T                55 S/O No
27 Loop Length/B                56 S/O Line No
28 Loop Length/Span             57 (빈 칸)
```

### samplestatus (25칸 + 꼬리 빈 칸 1개)

```
0  (빈 칸)                      13 Process/Tenter
1  Mill                         14 Process/Tumble
2  Buyer                        15 Process/Inspection
3  Style                        16 Greige Kg
4  Part                         17 Order Condition/Width
5  Fabric                       18 Order Condition/g/yd
6  Color                        19 Order Condition/g/m2
7  Arrange No                   20 Finishing Condition/Width
8  Internal Lot No              21 Finishing Condition/g/yd
9  Process/Arrangement          22 Finishing Condition/g/m2
10 Process/Pre Setting          23 Remark(Sending)
11 Process/P-Dyeing             24 Remark(Keeping)
12 Process/C-Dyeing             25 (빈 칸)
```

이번 지시서에서는 **CSV를 그대로 저장만 한다.** 컬럼을 파싱하거나 변환하지 마라.
위 계약은 다음 단계에서 쓸 참고 자료이자, 받은 파일이 맞는지 보는 기준이다.

## 접속 정보는 코드에 넣지 않는다

이 저장소는 공개다. 주소도 계정도 파일에 적지 마라. 전부 환경 변수로 읽는다.

`tools/gd-mes/.env.local` (gitignore 대상, 박향근이 직접 채운다)

```
GD_MES_BASE=http://<호스트>/<앱경로>
GD_MES_ID=
GD_MES_PW=
```

`GD_MES_BASE`는 끝에 슬래시 없이 앱 경로까지다. 로그인 주소는 `{BASE}/login.aspx`,
조회 주소는 `{BASE}/load/detail0100.aspx`가 된다.

`.env.example`에는 **빈 값만** 넣는다. 실제 주소를 예시로도 적지 마라.

## 로그인

`{BASE}/login.aspx`의 ASP.NET WebForms 폼이다. 입력 칸 이름은 이렇다.

- 아이디: `txtID`
- 비밀번호: `txtPW`
- 로그인 버튼: `btnLOG_IN` (`<input type="image">`)

Playwright로 값을 채우고 버튼을 누른다. 성공하면 `default.aspx`로 넘어간다.
`login.aspx`에 그대로 남아 있으면 실패로 보고 즉시 중단한다. 재시도하지 마라.
계정이 잠길 수 있다.

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `tools/gd-mes/collect.mjs` | 신규. 수집 본체 |
| `tools/gd-mes/.env.example` | 신규. 키 이름만, 값은 전부 빈 칸 |
| `tools/gd-mes/README.md` | 신규. 설치와 실행법 |
| `.gitignore` | 아래 두 줄 추가 |
| `package.json` | `devDependencies`에 `playwright` 추가 |

`.gitignore`에 추가할 것:

```
tools/gd-mes/.env.local
tools/gd-mes/out/
```

`out/`을 반드시 막아라. 받은 CSV에는 바이어명과 스타일 정보가 그대로 들어 있다.
공개 저장소에 올라가면 안 된다.

## collect.mjs 동작

CLI:

```
node tools/gd-mes/collect.mjs --from 202609 --to 202611
node tools/gd-mes/collect.mjs --from 202611 --to 202611 --screen hangertag
```

- `--from`, `--to`: `YYYYMM`. 없으면 이번 달 하나만 받는다.
- `--screen`: `hangertag` 또는 `samplestatus`. 없으면 둘 다.

순서:

1. `.env.local`을 읽는다. 셋 중 하나라도 비면 뭐가 비었는지 찍고 종료한다.
   `dotenv`를 새로 깔지 말고 `node:fs`로 직접 파싱해라. `KEY=VALUE` 한 줄씩이면 된다.
2. Playwright를 띄운다. `chromium.launch({ channel: 'chrome', headless: true })`를 먼저 쓴다.
   실패하면 `channel` 없이 다시 시도하고, 그것도 실패하면
   "npx playwright install chromium 을 실행하라"고 안내하고 종료한다.
3. 로그인한다.
4. 월 목록을 만든다. 각 월의 첫날과 말일을 `YYYYMMDD`로 계산한다.
5. 화면 × 월마다:
   - `detail0100.aspx` URL로 이동한다.
   - 본문에 `*Total :` 이 나타날 때까지 기다린다. 최대 90초.
     조회가 무거울 수 있으니 짧게 끊지 마라.
   - 본문에서 `Total : N`의 `N`을 읽는다. 쉼표를 뗀 정수로.
   - `N === 0`이면 저장하지 않고 "0건"으로 기록하고 다음으로 넘어간다.
   - 페이지 안에서 CSV를 받는다. `page.evaluate`로 현재 폼을 그대로 직렬화해
     `__EVENTTARGET`을 `uCtl0$uContentFrame$grid0$btnCSV`로 바꿔 같은 URL에 POST한다.
     응답을 `ArrayBuffer`로 받아 UTF-8로 디코딩하고 BOM이 있으면 떼어 문자열로 돌려준다.
     `page.expect_download` 류를 쓰지 마라. 이 응답은 첨부 파일이라 다운로드로 잡으면
     브라우저 설정을 타고 지저분해진다.
   - **검증**: 받은 문자열에서 `"GD` + 숫자 9자리 + `-` + 숫자 2자리 패턴의 개수를 센다.
     이 값이 `N`과 다르면 저장하지 말고 그 월을 실패로 기록한다. 재시도는 한 번만.
   - 통과하면 저장한다. 경로는 `tools/gd-mes/out/{screen}/{YYYYMM}.csv`.
     BOM을 붙여 UTF-8로 쓴다. 엑셀에서 바로 열려야 한다.
   - 다음 요청 전에 2초 쉰다. 자회사 운영 서버다. 몰아치지 마라.
6. 끝나면 요약을 찍는다. 화면별로 월, 건수, 성공/실패 한 줄씩.
   실패가 하나라도 있으면 종료 코드 1로 끝낸다.

## 하지 말 것

- 브라우저 없이 HTTP만으로 CSV를 받지 마라. 위에 적은 대로 다른 달 데이터가 온다.
- 페이징을 구현하지 마라. CSV는 전체 행을 준다.
- CSV를 줄 단위로 쪼개지 마라. 따옴표 안에 줄바꿈이 있다. 이번 단계는 어차피
  행 수만 세면 되니 정규식으로 세고 본문은 손대지 말고 그대로 저장해라.
- 컬럼을 파싱하거나 JSON으로 바꾸지 마라. 다음 지시서 몫이다.
- `src/` 아래 대시보드 코드를 건드리지 마라. 이번 작업은 `tools/gd-mes/`와
  `.gitignore`, `package.json`만이다.
- 로그인 실패를 반복 시도하지 마라.
- 받은 CSV를 저장소에 커밋하지 마라.
- 주소나 계정을 코드, 주석, README, 예시에 적지 마라.

## 검증

```
npm run build
```

통과해야 한다. 스크립트는 빌드 대상이 아니지만 `package.json`을 건드리므로 확인한다.

```
git status --short
```

새로 생긴 것이 `tools/gd-mes/collect.mjs`, `tools/gd-mes/.env.example`,
`tools/gd-mes/README.md`와 `.gitignore`, `package.json` 수정뿐이어야 한다.
`out/` 아래가 올라와 있으면 `.gitignore`가 잘못된 것이다.

실제 수집 실행은 하지 마라. 계정 정보가 없다. 박향근이 `.env.local`을 채운 뒤
직접 돌린다.
