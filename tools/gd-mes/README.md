# GD MES 수집기

두 MES 화면을 실제 브라우저로 조회한 뒤 원본 CSV를 로컬에 저장하는 독립 스크립트다. 화면의 `Total`과 CSV의 데이터 행 수가 일치할 때만 저장한다.

- `hangertag`: 고정된 Input Date를 기준으로 월별 수집한다.
- `samplestatus`: 변하는 Work Date로 월별 분할하지 않고, 넓은 조회 구간을 한 번에 받아 수집일 스냅샷으로 저장한다.

## 준비

1. 저장소 루트에서 `npm install`로 의존성을 설치한다.
2. 브라우저 실행 파일이 없다는 안내가 나오면 `npx playwright install chromium`을 실행한다.
3. `.env.example`을 같은 폴더의 `.env.local`로 복사하고 세 값을 채운다. 접속 정보가 든 `.env.local`은 Git에 포함하지 않는다.

## 실행

```text
node tools/gd-mes/collect.mjs --from 202609 --to 202611
node tools/gd-mes/collect.mjs --from 202611 --to 202611 --screen hangertag
node tools/gd-mes/collect.mjs --from 20260101 --to 20270331 --screen samplestatus
```

- `--from`, `--to`: `YYYYMM` 또는 `YYYYMMDD`. 월별 화면은 월 단위로, 스냅샷 화면은 일 단위로 변환해 사용한다.
- `--screen`: `hangertag` 또는 `samplestatus`. 생략하면 둘 다 수집한다.
- 기본 조회 구간: `hangertag`는 현재 월, `samplestatus`는 올해 1월 1일부터 오늘 기준 120일 뒤까지다.
- `hangertag` 결과: `tools/gd-mes/out/hangertag/{YYYYMM}.csv`
- `samplestatus` 결과: `tools/gd-mes/out/samplestatus/{수집일 YYYYMMDD}.csv`와 같은 이름의 `.meta.json`

로그인 실패 시 계정 보호를 위해 재시도하지 않는다. 행 수 검증 실패 시 한 번만 다시 조회하며, 다시 불일치하면 해당 CSV를 저장하지 않고 종료 코드를 1로 반환한다.

## Hanger Tag 정규화와 적재

수집한 Hanger Tag CSV를 `arrangeNo__parts` 문서 ID 기준으로 정규화한다.

```text
node tools/gd-mes/normalize.mjs
```

결과는 `tools/gd-mes/out/normalized/hangertag.json`에 저장된다. 빈 값과 숫자 `0`은 올리지 않으며, 같은 문서 ID의 14개 값은 칸별로 값이 있는 행 중 Input Date가 가장 늦은 것을 쓴다. 식별 필드는 가장 늦은 행에서 가져온다.

업로드 스크립트는 기본 실행 시 로컬 JSON만 점검하며 네트워크를 사용하지 않는다.

```text
node tools/gd-mes/upload.mjs
node tools/gd-mes/upload.mjs --upload
```

`--upload`를 지정한 경우에만 소유자 이메일과 비밀번호를 실행 중 입력받아 Firebase Auth로 로그인하고 `gdFabricData`에 적재한다. 입력값은 파일에 저장하지 않는다. 기존 문서는 덮어쓰고, 원격 문서를 지우지는 않는다.

Firestore 규칙은 검토 후 수동으로 배포한다.

```text
firebase deploy --only firestore:rules
```
