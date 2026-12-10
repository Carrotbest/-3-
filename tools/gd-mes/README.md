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

결과는 `tools/gd-mes/out/normalized/hangertag.json`에 저장된다. 수집 상태는 같은 폴더의 `meta.json`에 저장된다. 빈 값과 숫자 `0`은 올리지 않으며, 같은 문서 ID의 값은 칸별로 값이 있는 행 중 Input Date가 가장 늦은 것을 쓴다. 식별 필드는 가장 늦은 행에서 가져온다.

업로드 스크립트는 기본 실행 시 로컬 JSON만 점검하며 네트워크를 사용하지 않는다.

```text
node tools/gd-mes/upload.mjs
node tools/gd-mes/upload.mjs --save-login
node tools/gd-mes/upload.mjs --upload --yes
```

`--save-login`은 소유자 이메일과 비밀번호를 한 번 입력받아 현재 Windows 사용자의 자격 증명 관리자에 `FabricRnD-gd-mes`로 저장한다. 네트워크 로그인은 하지 않는다. 이후 `--upload`는 저장된 로그인으로 Firebase Auth에 로그인한다. `--yes`가 없으면 적재 전 `yes` 확인을 받으며, 무인 실행에는 `--yes`가 필요하다.

적재 성공 기록은 `out/normalized/uploaded.json`에 남아 다음 실행부터 바뀐 문서만 쓴다. `--full`은 이 기록을 무시하고 전량을 다시 쓰는 비상용 옵션이다. 기존 원격 문서는 덮어쓰고, 원격 문서를 지우지는 않는다. 적재 결과와 수집 상한은 `gdFabricMeta/sync`에도 기록한다.

## 공정 카드 수집과 적재

DD의 arrange#를 Firestore에서 읽어 MES 공정 카드를 순서대로 받는다. 결과는 `out/normalized/cards.json`에 기존 항목과 합쳐 저장하며, 협력사 직원명과 원본 이력은 저장하지 않는다.

```text
node tools/gd-mes/cards.mjs
node tools/gd-mes/cards.mjs --months 3 --limit 400
node tools/gd-mes/cards.mjs --all
node tools/gd-mes/cards.mjs --upload --yes
```

- `--source <곳>`: 대상 목록을 뽑을 곳이다. `dd` 또는 `csv` 이고 기본값은 `dd` 다.
  `dd` 는 Firestore `state/records` 에서 DD 의 arrange# 를 그대로 읽는다. 기간 창이 없고
  DD 에 행이 늘면 저절로 따라간다. 읽기에 자격 증명이 필요하며, 못 읽으면 `csv` 로 내려간다.
  `csv` 는 이미 받아 둔 Hanger Tag 와 Sample Status CSV 에서 뽑는다. 그 CSV 에는 전사 벌크와
  다른 팀 작업이 섞여 있어 대상이 DD 의 수십 배가 된다. 폴백으로만 쓴다.
- `--months <수>`: `--source csv` 일 때만 쓰는 발행월 창이다. 기본값은 3이다.
- `--limit <수>`: 한 실행에서 받을 카드 수 상한이다. 기본값은 400이며, 나머지는 다음 실행으로 넘긴다.
- `--all`: 오래전에 입고 완료된 카드를 포함해 대상 카드를 다시 받는다.
- `--upload`: `gdProcessCard`에 바뀐 문서만 400건씩 적재한다. 없으면 Firestore에 쓰지 않는다.
- `--yes`: 적재 확인을 생략한다. 인증은 기존 `FabricRnD-gd-mes` Windows 자격 증명을 쓴다.

적재 성공 해시는 `out/normalized/cards-uploaded.json`에 남는다. 한 카드의 실패는 건너뛰지만 10건이 연속 실패하면 세션 오류로 보고 수집을 멈춘다.

## 한 번에 동기화

수집, 정규화, 공정 카드, Hanger Tag 적재를 순서대로 실행한다. 공정 카드만 실패를 경고하고 다음 적재를 계속한다.

```text
node tools/gd-mes/sync.mjs
node tools/gd-mes/sync.mjs --months 3
node tools/gd-mes/sync.mjs --yes
node tools/gd-mes/sync.mjs --skip-collect
node tools/gd-mes/sync.mjs --skip-cards
```

- 기본 수집 범위는 현재 월을 포함한 최근 2개월이며 Hanger Tag 화면만 수집한다.
- `--months <수>`로 수집 개월 수를 바꾼다.
- `--yes`는 적재 확인을 생략하는 작업 스케줄러용 옵션이다.
- `--skip-collect`는 기존 CSV를 정규화하는 단계부터 시작한다.
- 정규화 뒤 공정 카드 수집·적재를 실행한다. 이 단계가 실패해도 Hanger Tag 적재는 계속한다.
- `--skip-cards`는 공정 카드 단계를 건너뛴다.

## Windows 작업 스케줄러

등록은 `register_task.ps1`이 한다. 실행 정책이 Restricted라 `-File`로 부른다.

```text
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "tools\gd-mes\register_task.ps1"
```

작업 이름은 `FabricRnD GD 동기화`, 기본 시각은 매일 09:30이다. `-Time`과 `-Months`로 바꾼다.
그 전에 같은 Windows 사용자로 `node tools/gd-mes/upload.mjs --save-login`을 한 번 실행해야 한다.

**로그온한 동안에만 돈다**(`LogonType Interactive`). 저장된 로그인은 자격 증명 관리자에 있고
그것은 사용자 프로필이 올라와 있어야 읽힌다. MES도 사내망 전용이다. 둘 다 로그온을 요구한다.
`StartWhenAvailable`이 켜져 있어 놓친 실행은 로그온 직후에 따라붙는다.

작업이 부르는 것은 `sync.mjs`가 아니라 래퍼 `sync-task.ps1`이다. 래퍼가 하는 일이 셋이다.

- 결과를 `%USERPROFILE%\fabric-gd-sync\sync-<날짜>.log`에 남기고 30일 지난 것을 지운다.
  **로그를 저장소 안에 두지 말 것.** 수집 결과에 협력사 자료가 섞여 있다.
- `[Console]::OutputEncoding`을 UTF-8로 바꾼다. **이 줄을 빼지 말 것.**
  Windows PowerShell 5.1이 자식 프로세스 출력을 ANSI 코드페이지로 읽어 로그의 한글이 통째로 깨진다.
- node를 부르는 동안만 `$ErrorActionPreference`를 `Continue`로 내린다.
  5.1은 네이티브 실행 파일이 stderr에 쓰면 ErrorRecord로 감싸는데, `Stop`인 채로 두면
  종료 코드를 읽기 전에 스크립트가 끊겨 실패가 성공으로 보인다.

작업 기록의 `LastTaskResult`가 0인지 확인한다. 실패하면 마지막으로 출력된 단계에서 멈춘다.

저장된 로그인은 작업을 실행하는 Windows 사용자별로 다르다. 실행 계정을 바꾸면 그 계정으로 `--save-login`을 다시 실행해야 한다.

Firestore 규칙은 검토 후 수동으로 배포한다.

```text
firebase deploy --only firestore:rules
```
