# RDDA 자동 수집기

## 준비

`.env.example`을 `.env.local`로 복사하고 `RDDA_ID`, `RDDA_PW`를 채운다. 승인된 수집기 스크립트는 기본적으로 저장소 루트의 `RDDA_수집_v5.js`를 사용한다.

## 실행

```powershell
node tools/rdda/collect.mjs
```

다른 스크립트는 `--script <경로>`, 제한시간은 `--timeout <분>`, 브라우저 표시는 `--headed`로 지정한다.

결과는 `tools/rdda/out/rdda-dataset-YYYYMMDD.json`에 저장되며 업로드는 수행하지 않는다.
