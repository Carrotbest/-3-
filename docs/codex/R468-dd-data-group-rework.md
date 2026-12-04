# R468 DD MASTER DATA 묶음 개편과 GD 매핑 교체

상태: 미착수.

2026-12-04 박향근 요구다. R465(수집·정규화), R466(빈칸 채우기)에 이어진다.
그 둘이 깔아 둔 길은 그대로 두고 **무엇을 어느 칸에 넣는지만** 바꾼다.

## 왜 바꾸나

실측 폭과 중량은 **본사에서 직접 확인한 결과를 적는 칸**이다. GD가 준 값을 거기 넣으면
우리가 잰 값과 GD가 잰 값이 한 칸에 섞인다. GD의 Finish Condition 값은 제 이름을 단
Finish 칸으로 옮기고, 실측 칸은 사람만 쓰는 칸으로 비워 둔다.

함께 공정 자료를 넓힌다. GD 원본에 Dry Condition과 Tenter의 온도·속도·오버피드가
이미 있는데 안 가져오고 있었다. Wash는 GD 원본에 아예 없는 칸이라 접는다.

## 바뀐 뒤 DATA 묶음 (25열, 이 순서 그대로)

| 묶음 | 열 | 저장 자리 | GD가 채우나 |
|---|---|---|---|
| 실측 | 폭 | `actual.width` | **아니오. 사람이 적는다** |
| 실측 | 중량 | `actual.weight` | **아니오. 사람이 적는다** |
| 실측 | Balance | `actual.balance` | 자동 계산(그대로) |
| 편직 사양 | Inch | `knitSpec.inch` | 예 |
| 편직 사양 | Gauge | `knitSpec.gauge` | 예 |
| 편직 사양 | Needles | `knitSpec.needles` | 예 |
| 편직 사양 | Loop F | `knitSpec.loopF` | 예 |
| 편직 사양 | Loop T | `knitSpec.loopT` | 예 |
| 편직 사양 | Loop B | `knitSpec.loopB` | 예 |
| Greige | 폭 | `stageData.greige.width` | 예 |
| Greige | 중량 | `stageData.greige.weight` | 예 |
| **Dry** | 폭 | `stageData.dry.width` | 예 |
| **Dry** | 중량 | `stageData.dry.weight` | 예 |
| **Dry** | 축률L% | `stageData.dry.shrinkageLength` | 예 |
| **Dry** | 축률W% | `stageData.dry.shrinkageWidth` | 예 |
| Tenter | 폭 | `stageData.tenter.width` | 예 |
| Tenter | 중량 | `stageData.tenter.weight` | 예 |
| **Tenter** | Temp | `stageData.tenter.temp` | 예 |
| **Tenter** | Speed | `stageData.tenter.speed` | 예 |
| **Tenter** | Over Feed | `stageData.tenter.overFeed` | 예 |
| **Finish** | 폭 | `stageData.finish.width` | 예 |
| **Finish** | 중량 | `stageData.finish.weight` | 예 |
| Finish | 축률L% | `actual.shrinkageLength` | 예 |
| Finish | 축률W% | `actual.shrinkageWidth` | 예 |
| **GD Remark** | GD Remark | `gdRemark` | 예 |

굵은 것이 신규다. 열 아홉이 늘고 넷이 빠져 19열에서 25열이 된다.
DD 전체는 74열에서 80열이 된다.

### 축률 두 열은 자리만 옮긴다. 이름을 바꾸지 마라

`shrinkageLength`, `shrinkageWidth` 는 **열 id 와 저장 자리(`actual.*`)를 그대로 둔다.**
배열에서 위치를 Finish 뒤로 옮기고 `sub` 만 `"실측"` 에서 `"Finish"` 로 바꾼다.

이름을 바꾸면 네 곳이 조용히 깨진다. `EMPTY_DASH_COLUMN_IDS`(빈 칸을 `-` 로 보이는 R462),
`TECH_PATHS`, `dd-export.ts` 의 `Actual 축률(L)%`, 그리고 **이미 저장된 모든 값**이다.
저장 자리를 옮기면 데이터 이관이 생긴다. 하지 마라. 화면에서 Finish 묶음으로 보이면 된다.

### 삭제

| 열 id | 저장 자리 |
|---|---|
| `washWidth`, `washWeight` | `stageData.wash` |
| `finishBrush`, `finishChemical` | `finish` (`DevTechnical.finish`) |

**열 정의, 타입 필드, 엑셀 내보내기, 엑셀 파서에서 전부 뺀다.**

`DevTechnical.finish` 는 통째로 없앤다. `RequestStyle.finish`(자유 글자 가공 칸)와
**이름만 같고 다른 값이다.** `schema.ts` 285~295행 주석이 그 말을 하고 있다.
`RequestStyle.finish` 는 건드리지 마라.

**이미 저장된 값을 지우는 일괄 수정은 이번 범위가 아니다.** 타입과 화면에서만 뺀다.
남은 키는 아무도 안 읽는다. 값 정리는 백업을 받은 뒤 따로 한다(아래 미결 참조).

## GD 원본 컬럼 (2026-12-04 실측, 8,836행 기준)

머리말이 두 줄이다. 첫 줄이 묶음, 둘째 줄이 항목이다. 아래는 0부터 센 열 번호다.

| 열 | 묶음 / 항목 | 채워진 비율 | 보기 |
|---|---|---|---|
| 16 | Fabric / Width | | Greige 폭 |
| 17 | Fabric / g/㎡ | | Greige 중량 |
| 35 | Dry Condition / Width | 97.4% | `55.00` |
| 36 | Dry Condition / g/㎡ | 97.4% | `374.50` |
| 38 | Dry Condition / S.L | 40.7% | `-6.10` |
| 39 | Dry Condition / S.W | 40.1% | `2.30` |
| 40 | Tenter Condition / Width | | |
| 41 | Tenter Condition / g/㎡ | | |
| 43 | Tenter Condition / Temp | 90.5% | `140.00` |
| 44 | Tenter Condition / Speed | 90.5% | `30.00` |
| 45 | Tenter Condition / Over Feed | 89.8% | `30.00` |
| 48 | Finish Condition / Width | 92.6% | `61.00` |
| 49 | Finish Condition / g/㎡ | 92.6% | `357.50` |
| 51 | Finish Condition / S.L | | |
| 52 | Finish Condition / S.W | | |
| 54 | Remark(Keeping) | 96.1% | 여러 줄 글자 |

**열 번호를 그대로 박지 마라.** `normalize.mjs` 는 이미 머리말 글자로 자리를 찾는다
(`"Dry Condition/Width"` 꼴). 그 방식을 그대로 쓴다. 위 번호는 대조용이다.

Dry 와 Tenter 와 Finish 는 묶음 이름이 각각 달라서 `g/㎡` 가 겹치지 않는다.
다만 **`Fabric` 묶음은 두 번 나온다**(5번 단독 글자 칸, 16~17번 Width/g/㎡).
Greige 매핑은 지금 코드가 이미 옳게 찾고 있다. 건드리지 마라.

## GD Remark 는 글자다. `actual` 에 넣지 마라

`normalize.mjs` 가 만드는 `actual` 객체는 **전부 숫자다.** 편직 Inch·Gauge·Needles·Loop 도
숫자로 들어가 있다(`knitInch: 36`, `knitGauge: 11.68`). `upload.mjs` 의 검증이
`typeof value !== "number"` 를 오류로 치므로 글자를 넣으면 업로드가 통째로 막힌다.

`gdRemark` 는 `buyer`, `styleNo` 처럼 **문서 최상위 필드**로 넣는다.

- 빈 글자면 **키 자체를 만들지 마라.** Firestore 가 값 없는 키를 거부한다(R340).
- `&quot;` 같은 HTML 기호를 `"` 로 되돌려라. 원본에 섞여 있다. `&amp;`, `&lt;`, `&gt;`, `&#39;` 도 같이 본다.
- **줄바꿈을 지우지 마라.** 여러 줄인 것이 정상이다.
- 한글은 멀쩡하다(2026-12-04 전수 확인, 깨진 행 0건). 인코딩을 손보지 마라.

## 파일별 조치

| 파일 | 조치 |
|---|---|
| `src/data/schema.ts` | `stageData` 에 `dry`, `finish` 추가. `tenter` 에 `temp`·`speed`·`overFeed` 추가. `wash` 삭제. `DevTechnical.finish` 삭제. `gdRemark?: string` 추가 |
| `src/routes/DevelopmentMasterSheet.tsx` | DATA 묶음 열 정의를 위 표대로. `TECH_PATHS` 에 새 열 경로 추가, 없앤 열 제거 |
| `src/data/gd-fabric.ts` | `GD_FILL_FIELDS` 교체(아래) |
| `src/data/dd-export.ts` | DATA 띠와 열 목록을 화면과 같게 |
| `src/data/xlsx-parsers.ts` | `washWidth`·`washWeight`·`finishBrush`·`finishChemical` 제거 |
| `tools/gd-mes/normalize.mjs` | 매핑 교체(아래) |
| `tools/gd-mes/upload.mjs` | `ACTUAL_FIELDS` 교체, `gdRemark` 를 최상위 선택 글자 필드로 검증 |
| `docs/codex/R465-gd-fabric-data-upload.md` | 매핑 표를 지금 것으로 고친다 |
| `release-notes.json` | 맨 앞에 R468 항목 |

### GD_FILL_FIELDS (14건에서 22건으로)

`actualWidth`, `actualWeight` **두 줄을 뺀다.** 나머지는 두고 여덟 줄을 더한다.

| columnId | actualField | label | kind |
|---|---|---|---|
| `dryWidth` | `dryWidth` | Dry 폭 | number |
| `dryWeight` | `dryWeight` | Dry 중량 | number |
| `dryShrinkageLength` | `dryShrinkageLength` | Dry 축률 L% | number |
| `dryShrinkageWidth` | `dryShrinkageWidth` | Dry 축률 W% | number |
| `tenterTemp` | `tenterTemp` | Tenter Temp | number |
| `tenterSpeed` | `tenterSpeed` | Tenter Speed | number |
| `tenterOverFeed` | `tenterOverFeed` | Tenter Over Feed | number |
| `finishWidth` | `finishWidth` | Finish 폭 | number |
| `finishWeight` | `finishWeight` | Finish 중량 | number |

`gdRemark` 는 `actual` 밖이라 이 표와 **구조가 다르다.** `GdFillField` 에
`source: "actual" | "root"` 를 더해 가른다. 기본값을 주지 마라. 빠뜨린 자리가 드러나야 한다.

### normalize.mjs 매핑

`width` 와 `weight` 두 줄을 빼고 아홉 줄을 더한다.

```
dryWidth            Dry Condition/Width
dryWeight           Dry Condition/g/㎡
dryShrinkageLength  Dry Condition/S.L
dryShrinkageWidth   Dry Condition/S.W
tenterTemp          Tenter Condition/Temp
tenterSpeed         Tenter Condition/Speed
tenterOverFeed      Tenter Condition/Over Feed
finishWidth         Finish Condition/Width
finishWeight        Finish Condition/g/㎡
```

`shrinkageLength` 와 `shrinkageWidth` 의 출처(`Finish Condition/S.L`, `S.W`)는 **그대로다.**

**`numericValue` 의 0 처리를 건드리지 마라.** GD 는 아직 안 잰 칸에 `0.00` 을 적는다.
그래서 0 을 값 없음으로 본다. Temp·Speed·Over Feed 도 같은 규칙을 그대로 받는다.

**필드별 병합도 그대로다.** 같은 키가 여러 행으로 올 때 필드마다 값이 있는 가장 늦은 행을
고르는 그 로직이다. 늦은 행 하나를 통째로 고르는 식으로 되돌리지 마라.
2026-12-03 실측에서 그렇게 하면 58개 중복 키에서 104칸을 잃었다.

`gdRemark` 는 숫자가 아니라 **값이 있는 가장 늦은 행의 글자**를 쓴다.

## 화면 쪽 함정

- **`DEFAULT_HIDDEN` 은 `GROUP_COLUMNS` 에서 저절로 만들어진다**(498행). 손댈 것이 없다.
- Temp·Speed·Over Feed 는 **숫자 열이다**(`number: true`, `align: "right"`). 값이 `140.00` 꼴이다.
- `gdRemark` 는 **자유 글자 열이다.** `options`·`number`·`date` 를 주지 마라.
  그래야 `isMultilineColumn` 이 참이 되어 줄바꿈이 든 값을 받는다.
  **`MULTILINE_BLOCKED_IDS` 에 넣지 마라.** 넣으면 여러 줄 값이 조용히 안 들어간다.
  너비는 240 으로 넉넉히 준다.
- DATA 묶음은 `editorLayout: "data"` 라 74열 수정 모달이 전용 배치를 쓴다(4576행 `EditorGroup`).
  열이 19개에서 25개로 늘어도 깨지지 않는지 그 배치를 확인해라.
- `COMPUTED_COLUMN_IDS` 에는 `actualBalance` 만 있다. 새 열을 넣지 마라. 사람이 고칠 수 있어야 한다.
- `GD_ONLY_COLUMN_IDS` 에 넣지 마라. 그건 FDS·YDS 전용이고 국내 건 잠금 규칙이다.

## 하지 말 것

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 git reset 이나 git checkout 으로 되돌리지 마라.
- **저장된 레코드 값을 바꾸는 일괄 수정을 만들지 마라.** 타입과 화면에서 빼는 것까지다.
- `RequestStyle.finish` 를 건드리지 마라. 이름만 같은 다른 값이다.
- `tools/rdda/` 를 건드리지 마라. 다른 작업(R467)이 방금 만든 폴더다.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 사람 이름, 개인 메일을
  코드·문서·`release-notes.json` 에 넣지 마라. GD 원본 값을 예시로 베껴 적지 마라.
- `tools/gd-mes/out/` 아래 파일을 지우지 마라. `hangertag.json` 은 4.3MB 다. 열지 마라.
- `npm run build` 는 모든 수정을 마친 뒤 한 번만 돌려라.
- 외부 자격증명이 필요한 명령(`upload.mjs --upload`, `firebase deploy`)을 돌리지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 검증 결과, 판단이 필요한 지점만. 바꾼 코드를 다시 붙이지 마라.

## 검증

- `npm run build` 가 통과한다(`tsc --noEmit` 포함).
- `node tools/gd-mes/normalize.mjs` 가 돌고, 아래가 나온다.
  - 파일 12개, 8,835행, 고유 키 8,773개, 병합 62건, 건너뜀 0건 (**R465 때와 같아야 한다**)
  - 새 필드가 실제로 들어갔는지: `dryWidth` 가 든 문서가 8,500건 이상,
    `tenterTemp` 가 든 문서가 7,800건 이상, `gdRemark` 가 든 문서가 8,300건 이상
  - `actual` 에 `width` 와 `weight` 키가 **한 건도 없다**
- `node tools/gd-mes/upload.mjs` (`--upload` 없이)가 검증 오류 0건으로 끝난다.
- `git status --short` 에 명세에 적은 파일만 올라온다.
