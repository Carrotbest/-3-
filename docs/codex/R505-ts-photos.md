# R505 — TROUBLE SHOOTING 항목에 사진 첨부

상태: **미착수**. 이 문서대로 구현한다.

## 목표

TS 항목의 **신규 등록 폼**과 **수정 창**에서 사진을 붙이고, 다시 열었을 때 볼 수 있게 한다.
한 건에 **최대 6장**(2026-12-15 박향근 확정).

## 이미 있는 길을 그대로 쓴다

- 업로드·축소·삭제는 전부 `src/data/request-image.ts`가 한다. **새 모듈을 만들지 마라.**
- Storage 경로는 `requests/{폴더키}/full.webp`, `requests/{폴더키}/thumb.webp` 하나뿐이다.
  `uploadRequestImage(폴더키, file)`에 넘기는 첫 인자가 그 폴더키다.
  FABRIC ANALYSIS가 이미 `analysis-{id}`, `analysis-{id}-r{key}`로 같은 자리를 쓰고 있다.
  **TS는 `ts-{photoKey}`를 쓴다.**
- **`storage.rules`를 고치지 마라.** 규칙이 `match /requests/{reqId}/{file}`이라
  `requests/ts-xxxx/full.webp`는 그대로 통과한다. 규칙은 수동 배포라, 고치면 배포 전까지
  업로드가 permission denied로 막힌다. 폴더를 `ts/...`로 새로 파면 바로 그 사고가 난다.
- **`profile` 옵션을 새로 만들지 마라.** 기본값(`"request"`)이 원본 1200px·썸네일 400px로
  줄인다. TS 사진은 화면에서 보는 용도라 그 크기면 충분하다. `"analysis"` 프로파일은
  의뢰서 인쇄에 원본이 그대로 나가는 화면용이라 TS에는 과하다.
- 다만 `maxSourceBytes`는 넘긴다. 기본값이 3MB라 **휴대폰 사진(4~6MB)이 줄이기 전에 거부된다.**
  `AnalysisDetailDialog.tsx:17`의 `MAX_ANALYSIS_IMAGE_SIZE = 20 * 1024 * 1024`와 같은 값을
  `TS.tsx`에 `MAX_TS_IMAGE_SIZE`로 두고 `validateRequestImage`와 `uploadRequestImage` 둘 다에 넘긴다.
  축소 뒤 3MB를 못 맞추면 `uploadRequestImage`가 알아서 문구를 던진다.

## 데이터

`src/data/sample.ts`의 `TsRecord`에 선택 필드 하나를 더한다.

```ts
/** 사진 첨부(R505). Storage 경로는 requests/ts-{key}/full.webp·thumb.webp 다. 없으면 키 자체가 없다. */
photos?: { key: string; imagePath: string; imageThumbPath: string }[]
```

`src/data/schema.ts:384`의 `resultImages`와 같은 모양이다. 거기를 보고 맞춰라.

- **`photos: undefined`를 저장 payload에 넣지 마라.** Firestore가 값 없는 키를 거부한다(R340).
  사진이 하나도 없으면 빈 배열(`[]`)을 쓰거나 키를 아예 빼라. 둘 다 안전하다.
  마지막 한 장을 지우는 자리에서 특히 조심해라.
- **이관 코드를 만들지 마라.** 옛 TS 행에는 이 키가 없고, 그것이 정상이다.
- `mergeTsRecords`(`src/store/useAppStore.ts:405`)는 **처음 보는 id만 뒤에 붙이므로** 엑셀을
  다시 올려도 사진이 사라지지 않는다. 손대지 마라.

## 저장 경로

**`saveTsRecords` 하나만 지난다.** TS는 과거에 실시간 공유 데이터 손실 이력이 있다.
새 저장 함수, 새 캐시 키, `setAppState` 직접 호출 어느 것도 만들지 마라.

## 권한

`currentUserCanEditKey("ts")`(`src/data/auth.ts:114`)로 가른다. `TS.tsx`에 아직
`@/data/auth` import가 없으니 더한다.

- 거짓이면 **사진 추가 버튼과 삭제 버튼을 숨기고** 끌어 놓기를 받지 않는다.
- 업로드·삭제 핸들러 **앞머리에서도** 한 번 더 막는다. 버튼만 숨기면 끌어 놓기로 뚫린다.
  읽기 권한자가 올리면 기록은 `pushCache`가 되돌리는데 **Storage 파일만 남는다.**
- 썸네일 보기는 막지 않는다.

## 고칠 파일

| 파일 | 조치 |
|---|---|
| `src/data/sample.ts` | `TsRecord`에 `photos?` 선택 필드 추가 |
| `src/routes/TS.tsx` | 사진 칸 컴포넌트 추가, 신규 폼·수정 창·보기 모드에 배선, 권한 가드, 행 삭제 시 Storage 정리 |

**그 둘만 고친다.** `request-image.ts`, `storage.rules`, `firestore.rules`,
`useAppStore.ts`, `audit.ts`, `ts-health.ts`, `xlsx-parsers.ts`는 건드리지 않는다.

## TS.tsx 구현

### 1. 사진 키와 상수

```ts
const MAX_TS_PHOTOS = 6
const MAX_TS_IMAGE_SIZE = 20 * 1024 * 1024
type TsPhoto = NonNullable<TsRecord["photos"]>[number]

/** Storage 폴더키. TS 번호는 병합 규칙상 겹칠 수 있어 id를 폴더로 쓰지 않는다. */
const newTsPhotoKey = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
```

`src/data/cost-sheets.ts:34`에 같은 꼴이 있다.

**`record.id`를 폴더키로 쓰지 마라.** `ts`는 병합 키이고 `LIST_MERGE_IDS`가
`번호|몇 번째`로 세기 때문에 **같은 TS 번호를 가진 행이 둘 있을 수 있다.** 그러면 두 행이
같은 Storage 폴더를 덮어쓴다.

### 2. 사진 칸 컴포넌트 (`TsPhotoField`)

`TS.tsx` 안에 둔다. 쓰는 자리가 셋이라 하나로 만든다.

props: `photos: readonly TsPhoto[]`, `editable: boolean`, `onChange: (next: TsPhoto[]) => void`,
`onNotice: (message: string) => void`.

- 썸네일을 가로로 늘어놓는다. 한 장은 `size-20`쯤, `object-cover`, 둥근 모서리.
- URL은 `requestImageUrl(photo.imageThumbPath)`로 받는다. `AnalysisDetailDialog.tsx:25`의
  `RemoteImage`와 같은 모양으로 `TS.tsx` 안에 작은 컴포넌트를 하나 둔다.
  (그 파일에서 import 하지 마라. 거기 것은 export 돼 있지 않다.)
- 썸네일을 누르면 원본(`imagePath`)을 새 탭에서 연다. `requestImageUrl`로 URL을 받아
  `window.open(url, "_blank", "noopener")`. 라이트박스 팝업을 새로 만들지 마라.
- `editable`일 때만:
  - 「사진 추가」 버튼 + 숨긴 `<input type="file" accept="image/jpeg,image/png,image/webp">`.
    `onChange` 뒤에 `event.target.value = ""`로 비운다. 안 비우면 같은 파일을 다시 못 고른다.
  - 썸네일에 호버하면 오른쪽 위에 작은 ✕ 삭제 버튼.
  - 끌어 놓기. `onDragOver`/`onDragEnter`에서 `event.dataTransfer.types.includes("Files")`일 때만
    `preventDefault()` + `stopPropagation()`, `onDrop`에서 `preventDefault()` + `stopPropagation()`.
    `FabricRequest.tsx:376~395`가 그 모양이다. **핸들러는 이 컴포넌트의 바깥 `<div>`에만 단다.
    `window`나 `document`에 `dragover`·`drop` 리스너를 달지 마라.** 엑셀 업로드 놓기 대상을 가로챈다.
  - 여러 장을 한 번에 놓으면 남은 자리만큼 차례로 올린다(`MAX_TS_PHOTOS`까지).
- 올리는 동안 `Loader2` 스피너(`lucide-react`)와 버튼 비활성.
- 6장이 차면 추가 버튼을 비활성하고 「사진은 6장까지 붙일 수 있습니다」를 `onNotice`로 알린다.

업로드 한 장:

```ts
const invalid = validateRequestImage(file, MAX_TS_IMAGE_SIZE)
if (invalid) { onNotice(invalid); return }
const key = newTsPhotoKey()
const paths = await uploadRequestImage(`ts-${key}`, file, { maxSourceBytes: MAX_TS_IMAGE_SIZE })
onChange([...photos, { key, ...paths }])
```

삭제 한 장:

```ts
if (!window.confirm("이 사진을 지울까요? 되돌릴 수 없습니다.")) return
onChange(photos.filter((item) => item.key !== key))
void deleteRequestImage(`ts-${key}`).catch(() => undefined)
```

- **`window.confirm`을 쓴다. 앵커 확인 팝업을 만들지 마라.** 수정 창이 Radix `Dialog`라
  그 위에 띄운 확인 팝업은 보이기만 하고 클릭이 안 닿는다(R499). `TS.tsx`의 행 삭제가
  이미 `window.confirm`을 쓴다.
- **Storage 삭제를 `await` 해서 기록 정리를 막지 마라.** 기록에서 먼저 떼고 파일은 뒤따라 지운다.

### 3. 신규 등록 폼

- `FormValues`(202행)에 `photos: TsPhoto[]` 추가, `initialForm()`(230행)에 `photos: []` 추가.
  `FormErrorKey`에는 넣지 마라.
- 「상태·기타」 fieldset 다음, 「등록」 버튼 앞에 fieldset을 하나 더 둔다.
  legend는 `사진 <span class="text-xs font-normal …">선택 · 최대 6장</span>` 꼴로 기존 fieldset과 맞춘다.
- `editable={canEditTs}`, `onChange={(next) => setField("photos", next)}`.
- `submit`(639행)에서 `newRow`에 `...(form.photos.length ? { photos: form.photos } : {})`로 넣는다.
  **`photos: form.photos.length ? form.photos : undefined`로 쓰지 마라**(R340).
- 안내 한 줄: 「사진은 고르는 즉시 올라갑니다. 등록하지 않고 나가면 쓰이지 않습니다.」

### 4. 수정 창 (`TsDetailDialog`, 323행)

props에 `onPhotosChange: (recordId: string, photos: TsPhoto[]) => void`를 더한다.

**편집 상태 초기화 effect(347행 근처)의 의존성을 `[record, startInEdit]`에서
`[record?.id, startInEdit]`로 바꾼다.** 사진을 하나 올릴 때마다 `selectedRow`가 새 객체로
갈리는데, 그대로 두면 그 effect가 돌아 **쓰던 draft를 되돌리고 편집 모드에서 튕겨 나온다.**
행을 바꿔 열 때는 id가 달라지므로 그대로 초기화된다. 창을 닫으면 `record`가 `null`이라
id가 `undefined`가 되고, 다시 열 때 또 돈다. 동작은 그대로다.

사진 변경 처리:

```ts
const changePhotos = (next: TsPhoto[]) => {
  setField("photos", next)
  onPhotosChange(record.id, next)
}
```

- **편집 모드**: 텍스트 영역 격자 다음, 「취소·저장」 버튼 앞에 `TsPhotoField`를
  `editable={canEdit}`으로 둔다. 아래에 「사진은 고르는 즉시 저장됩니다.」 한 줄.
- **보기 모드**: `상태·기타` `DetailSection` 다음, SharePoint 링크 버튼 앞에
  `editable={false}`로 둔다. 사진이 없으면 아무것도 그리지 않는다.
- `canEdit`은 `currentUserCanEditKey("ts")`로 이 컴포넌트 안에서 구한다.
- `handleSave`(357행)가 만드는 객체는 `...draft`로 시작하므로 `photos`가 저절로 따라간다.
  **거기에 `photos`를 또 적지 마라.**

### 5. `TS()` 본체

```ts
const savePhotos = (recordId: string, photos: TsPhoto[]) => {
  const next = useAppStore.getState().ts.map((row) => (row.id === recordId ? { ...row, photos } : row))
  saveTsRecords(next)
  setSelectedRow((current) => (current && current.id === recordId ? { ...current, photos } : current))
}
```

`saveRow`(608행) 바로 옆에 둔다. `<TsDetailDialog …>`(846행)에 `onPhotosChange={savePhotos}`를 넘긴다.

`deleteRow`(617행)에서 기록을 지운 뒤 사진 파일도 치운다. **`await` 하지 않는다.**

```ts
;(record.photos ?? []).forEach((photo) => { void deleteRequestImage(`ts-${photo.key}`).catch(() => undefined) })
```

`FabricRequest.tsx:1567`이 같은 모양이다.

### 6. 알림

`TsPhotoField`의 `onNotice`는 쓰는 자리마다 다르다.
신규 폼은 `setActionNotice({ tone: "error", message })`, 수정 창은 그 안의 `setError`를 쓴다.

## 하지 말 것

- `storage.rules`·`firestore.rules`를 고치지 마라. 수동 배포라 파일만 바뀌면 운영과 어긋난다.
- `request-image.ts`에 TS 전용 함수나 프로파일을 더하지 마라. 기존 API로 충분하다.
- `record.id`를 Storage 폴더키로 쓰지 마라(같은 번호 행이 겹친다).
- `window`·`document`에 drag 리스너를 달지 마라.
- 목록 표(`DataTable`)에 사진 열을 더하지 마라. 저장된 열 너비(`storageKey="ts-list-v4"`)가 어긋난다.
- 엑셀 내보내기(`exportTechnicalServices`, 257행)에 사진을 넣지 마라.
- `photos` 값에 `undefined`를 쓰지 마라.
- 기존 TS 데이터를 고치는 이관 코드를 만들지 마라.
- `DialogContent`에 `relative`·`absolute`·`static`을 넘기지 마라.

## 검증

- `npm run build` 통과(`tsc --noEmit` 포함). 그것 하나만 돌린다.
- `git status --short`가 `docs/codex/R505-ts-photos.md`, `src/data/sample.ts`,
  `src/routes/TS.tsx` 셋만 보여야 한다(`release-notes.json`과 `CLAUDE.md`는 클로드가 따로 고친다).
