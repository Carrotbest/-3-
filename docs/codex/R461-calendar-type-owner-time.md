# R461 CALENDAR — 유형 2종 추가, 담당 복수 선택, 30분 단위 시간

상태: 미착수. 파일 세 개를 고친다.

## 요구 (2026-12-03 박향근)

1. 유형에 **할일**과 **고정 일정**을 더하고, 달력에서 할일은 **노란 별**, 고정 일정은 **빨간 별**로 중요 표시를 단다.
2. 담당에 **팀전원**을 더하고 **여러 명을 고를 수 있게** 한다.
3. 시작·종료 시간을 **30분 단위**로, **휠 스크롤과 드롭다운** 둘 다로 고르게 한다. 24시간 표기이고 오전·오후를 쓰지 않는다.

## 조사 결과 (이미 확인했다. 다시 찾지 마라)

- 유형은 `src/data/calendar-events.ts` 의 `TEAM_EVENT_TYPES` 와 `TEAM_EVENT_META` 가 전부다. HOME 팀 일정(`src/components/dashboard/TeamSchedule.tsx` 171행, 270행)도 같은 상수를 돌려 쓰므로 여기에 더하면 양쪽 드롭다운에 함께 뜬다.
- **새 유형은 상수만 더해서는 달력에 안 보인다.** 월 뷰는 일정을 둘로 가른다. `trip`·`leave` 는 연속 바(391~392행), `meeting`·`external` 은 날짜 칸 카드(`meetingsByDate`, 200~206행)다. 두 목록 어디에도 안 들어간 유형은 **아무 데도 안 그려진다.** `meetingsByDate` 의 필터를 반드시 고쳐야 한다.
- 담당은 `CalendarEvent.owner?: string` 한 칸이다(`src/data/sample.ts` 366행대). 쓰는 곳은 폼 저장(319행), 상단 필터(199행), 월 뷰 바 라벨(428행), 날짜 칸 카드(491행), 오른쪽 목록(526행), HOME(`TeamSchedule.tsx` 243행)이다.
- 시간은 `<Input type="time">` 둘이다(561~562행). 브라우저 기본 시계라 30분 격자도 휠도 없다.

## 설계 판단 (그대로 따라라)

- **담당 복수는 `owner` 문자열 하나에 `/` 로 잇는다.** 배열로 바꾸지 마라. Firebase 에 이미 들어 있는 일정과 HOME 쪽이 문자열을 읽고 있다. DD MASTER 의 `developer` 복수 입력(R391)도 같은 약속이다.
- **`팀전원` 은 다른 이름과 같이 못 고른다.** 고르면 나머지가 지워지고, 사람 이름을 고르면 `팀전원` 이 지워진다.
- **중요 별은 유형이 정한다. 별도 체크박스를 만들지 마라.** 박향근 요구가 "유형에 할일·고정 일정을 더하고 각각 노란별·빨간별"이다.
- **고정 일정 색은 출장과 같은 붉은색을 쓴다.** 출장은 연속 바로만 그려지고 고정 일정은 날짜 칸 카드로만 그려져서 같은 화면에서 같은 모양으로 겹치지 않는다. 별 색과 칩 색을 맞추는 쪽이 읽기 쉽다.

---

## 1. `src/data/calendar-events.ts`

### 1-1. 유형 두 개 추가 (1행)

현재:

```ts
export const TEAM_EVENT_TYPES = ["meeting", "external", "trip", "leave"] as const
```

이렇게 바꿔라:

```ts
export const TEAM_EVENT_TYPES = ["meeting", "external", "trip", "leave", "todo", "fixed"] as const
```

### 1-2. `TEAM_EVENT_META` 에 `color` 를 더하고 두 유형을 넣는다 (5~12행)

현재:

```ts
export const TEAM_EVENT_META: Record<TeamEventType, { label: string; dot: string; chip: string }> = {
  meeting: { label: "미팅(내부)", dot: "bg-[var(--chart-2)]", chip: "border-[var(--chart-2)] text-[var(--chart-2)]" },
  external: { label: "미팅(외부)", dot: "bg-[var(--chart-1)]", chip: "border-[var(--chart-1)] text-[var(--chart-1)]" },
  // 출장은 붉은색, 휴가는 초록색이다. 달력의 연속 바 그라데이션과 같은 계열을 쓴다.
  trip: { label: "출장", dot: "bg-[hsl(0_74%_48%)]", chip: "border-[hsl(0_74%_48%)] text-[hsl(0_74%_44%)]" },
  leave: { label: "휴가", dot: "bg-[hsl(160_84%_33%)]", chip: "border-[hsl(160_84%_33%)] text-[hsl(160_84%_28%)]" },
}
```

이렇게 바꿔라:

```ts
export const TEAM_EVENT_META: Record<TeamEventType, { label: string; dot: string; chip: string; color: string }> = {
  meeting: { label: "미팅(내부)", dot: "bg-[var(--chart-2)]", chip: "border-[var(--chart-2)] text-[var(--chart-2)]", color: "var(--chart-2)" },
  external: { label: "미팅(외부)", dot: "bg-[var(--chart-1)]", chip: "border-[var(--chart-1)] text-[var(--chart-1)]", color: "var(--chart-1)" },
  // 출장은 붉은색, 휴가는 초록색이다. 달력의 연속 바 그라데이션과 같은 계열을 쓴다.
  trip: { label: "출장", dot: "bg-[hsl(0_74%_48%)]", chip: "border-[hsl(0_74%_48%)] text-[hsl(0_74%_44%)]", color: "hsl(0 74% 48%)" },
  leave: { label: "휴가", dot: "bg-[hsl(160_84%_33%)]", chip: "border-[hsl(160_84%_33%)] text-[hsl(160_84%_28%)]", color: "hsl(160 84% 33%)" },
  // 할일은 노랑, 고정 일정은 붉은색이다. 아래 TEAM_EVENT_STAR 의 별 색과 맞춘다.
  todo: { label: "할일", dot: "bg-[hsl(38_92%_50%)]", chip: "border-[hsl(38_92%_50%)] text-[hsl(38_92%_38%)]", color: "hsl(38 92% 50%)" },
  fixed: { label: "고정 일정", dot: "bg-[hsl(0_74%_48%)]", chip: "border-[hsl(0_74%_48%)] text-[hsl(0_74%_44%)]", color: "hsl(0 74% 48%)" },
}
```

`color` 는 인라인 `style` 에 넣을 원시 색 문자열이다. Tailwind 클래스 문자열(`dot`, `chip`)과 용도가 다르니 둘 다 둔다.

### 1-3. 중요 별 표 추가 (`isTeamEventType` 선언 바로 뒤)

```ts
/**
 * 달력에 붙는 중요 표시. **유형이 정한다. 별도 플래그가 아니다**(2026-12-03 박향근 요구, R461).
 * 여기 없는 유형은 별이 없다. 별 색은 `TEAM_EVENT_META` 의 `color` 와 맞춘다.
 */
export const TEAM_EVENT_STAR: Partial<Record<TeamEventType, { className: string; label: string }>> = {
  todo: { className: "text-[hsl(38_92%_50%)]", label: "할일" },
  fixed: { className: "text-[hsl(0_74%_48%)]", label: "고정 일정" },
}
```

### 1-4. 담당 복수 헬퍼 추가 (파일 끝에)

```ts
/** 담당 칸에 여러 명을 적을 때의 구분자. DD MASTER `developer`(R391)와 같은 약속이다. */
const OWNER_SEPARATOR = "/"

/** 사람 이름 대신 팀 전체를 가리키는 값. 다른 이름과 같이 못 쓴다. */
export const ALL_TEAM_OWNER = "팀전원"

/** `"박향근/김지현"` → `["박향근", "김지현"]`. 빈 값은 빈 배열이다. */
export function parseOwners(raw: string | undefined): string[] {
  return String(raw ?? "").split(OWNER_SEPARATOR).map((name) => name.trim()).filter(Boolean)
}

/** 저장 형태로 되돌린다. 빈 배열은 빈 문자열이다. */
export function formatOwners(names: readonly string[]): string {
  return names.join(OWNER_SEPARATOR)
}

/** 화면에 보여 줄 문구. 쉼표로 띄운다. */
export function ownersText(raw: string | undefined): string {
  return parseOwners(raw).join(", ")
}

/**
 * 담당자 필터용. `팀전원` 이 들어 있으면 누구로 걸러도 걸린다.
 * 팀 전체 일정이 개인 필터에서 사라지면 안 된다.
 */
export function ownerMatches(raw: string | undefined, name: string): boolean {
  const owners = parseOwners(raw)
  return owners.includes(ALL_TEAM_OWNER) || owners.includes(name)
}
```

---

## 2. `src/routes/Calendar.tsx`

### 2-1. import 보강

- 3행 lucide 묶음에 `Star` 를 더해라. 현재: `import { CalendarDays, ChevronLeft, ChevronRight, Plus, Repeat, Trash2, X } from "lucide-react"`
- 13행 `@/data/calendar-events` 묶음에 `ALL_TEAM_OWNER`, `TEAM_EVENT_STAR`, `formatOwners`, `ownerMatches`, `ownersText`, `parseOwners` 를 더해라.
- 1행 react 묶음에 `useEffect`, `useRef` 가 이미 있다. 더 넣지 마라.

### 2-2. 30분 단위 시간 선택 컴포넌트 추가

`const UNASSIGNED = "__unassigned__"`(24행) 아래에 상수를 더해라:

```ts
/** 시간 선택 격자. 00:00 부터 30분 간격 48칸, 24시간 표기다(R461). */
const TIME_SLOTS = Array.from({ length: 48 }, (_, index) => `${pad(Math.floor(index / 2))}:${index % 2 === 0 ? "00" : "30"}`)
const NO_TIME = "__no_time__"
```

`pad` 는 이 파일에 이미 있는 함수다. 새로 만들지 마라. `TIME_SLOTS` 는 `pad` 선언보다 **뒤에** 놓아라(선언 순서를 지켜라).

그리고 `formStateFor` 선언 위쪽, 다른 보조 함수들 사이에 컴포넌트를 더해라:

```tsx
/**
 * 30분 단위 시간 선택(R461, 2026-12-03 박향근 요구). 드롭다운으로 고르고 휠로 한 칸씩 넘긴다.
 * 24시간 표기이고 오전·오후를 쓰지 않는다.
 *
 * **휠은 직접 단 리스너로 받는다.** React 의 `onWheel` 은 passive 로 붙어서
 * `preventDefault` 가 안 먹고, 막지 않으면 값이 바뀌면서 폼까지 같이 스크롤된다.
 */
function TimeSelect({ id, value, onChange }: { id: string; value: string; onChange: (next: string) => void }) {
  // 저장된 값이 30분 격자에 없을 수 있다(옛 일정의 `14:20`). 그 값을 목록에 끼워 보여 준다.
  const slots = value && !TIME_SLOTS.includes(value) ? [...TIME_SLOTS, value].sort() : TIME_SLOTS
  const wrapRef = useRef<HTMLDivElement>(null)
  const stepRef = useRef<(delta: number) => void>(() => {})
  stepRef.current = (delta) => {
    const index = slots.indexOf(value)
    if (index < 0) { onChange(delta > 0 ? slots[0] : slots[slots.length - 1]); return }
    const next = index + delta
    if (next < 0 || next >= slots.length) return
    onChange(slots[next])
  }
  useEffect(() => {
    const node = wrapRef.current
    if (!node) return
    const onWheel = (wheel: WheelEvent) => { wheel.preventDefault(); stepRef.current(wheel.deltaY > 0 ? 1 : -1) }
    node.addEventListener("wheel", onWheel, { passive: false })
    return () => node.removeEventListener("wheel", onWheel)
  }, [])
  return (
    <div ref={wrapRef}>
      <Select value={value || NO_TIME} onValueChange={(next) => onChange(next === NO_TIME ? "" : next)}>
        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
        <SelectContent className="max-h-72">
          <SelectItem value={NO_TIME}>미지정</SelectItem>
          {slots.map((slot) => <SelectItem key={slot} value={slot}>{slot}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}
```

### 2-3. 담당 필터가 복수와 팀전원을 본다 (199행)

현재:

```tsx
  const filteredEvents = owner === ALL ? combined : combined.filter((event) => event.owner === owner)
```

이렇게 바꿔라:

```tsx
  const filteredEvents = owner === ALL ? combined : combined.filter((event) => ownerMatches(event.owner, owner))
```

### 2-4. 새 유형이 날짜 칸에 그려진다 (200~206행)

현재:

```tsx
  const meetingsByDate = useMemo(() => {
    const grouped = new Map<string, CombinedEvent[]>()
    filteredEvents.filter((event) => event.type === "meeting" || event.type === "external").forEach((event) => {
```

가운데 줄을 이렇게 바꿔라:

```tsx
    // 연속 바로 그리는 출장·휴가를 뺀 나머지가 날짜 칸 카드다. 유형을 더하면 여기도 같이 늘려야
    // 한다. 바에도 카드에도 안 들어간 유형은 달력 어디에도 안 그려진다(R461).
    filteredEvents.filter((event) => event.type !== "trip" && event.type !== "leave").forEach((event) => {
```

목록을 일일이 적지 않고 **바로 그리는 둘만 뺀다.** 앞으로 유형이 늘어도 조용히 사라지지 않는다.

### 2-5. 날짜 칸 카드가 유형 색을 쓰고 별을 단다 (487~490행)

현재 487~488행:

```tsx
                                  style={{ borderLeftColor: item.type === "external" ? "var(--chart-1)" : "var(--chart-2)" }}
                                  className={`group relative min-w-0 rounded-[calc(var(--radius)-2px)] border border-l-[3px] bg-[var(--card)] px-2 py-1.5 shadow-sm ${item.id ? `cursor-pointer ${hoverLift}` : ""} ${item.type === "external" ? "border-dashed border-[var(--chart-1)]" : "border-solid border-[var(--chart-2)]"}`}
```

이렇게 바꿔라:

```tsx
                                  style={{ borderColor: TEAM_EVENT_META[item.type].color, borderLeftColor: TEAM_EVENT_META[item.type].color }}
                                  className={`group relative min-w-0 rounded-[calc(var(--radius)-2px)] border border-l-[3px] bg-[var(--card)] px-2 py-1.5 shadow-sm ${item.id ? `cursor-pointer ${hoverLift}` : ""} ${item.type === "external" ? "border-dashed" : "border-solid"}`}
```

현재 490행 제목 줄에서 `{isNewEvent(item) ? ... : null}` **바로 앞에** 별을 끼워라. 490행 전체는 이렇게 된다:

```tsx
                                  <div className="truncate pr-5 text-xs font-semibold text-[var(--foreground)]">{TEAM_EVENT_STAR[item.type] ? <Star aria-label={`${TEAM_EVENT_STAR[item.type]!.label} 중요 표시`} className={`mr-1 inline size-3 align-[-1px] fill-current ${TEAM_EVENT_STAR[item.type]!.className}`} /> : null}{isNewEvent(item) ? <NewMark className="mr-1 bg-[color-mix(in_srgb,var(--primary)_16%,transparent)] align-[-2px] text-[var(--primary)]" /> : null}{item.time ? <span className="mr-1 tabular-nums text-[var(--muted-foreground)]">{item.time}</span> : null}{pendingDeleteId === item.id ? "삭제?" : item.title}{item.repeat ? <Repeat aria-label="반복 일정" className="ml-1 inline size-3 align-[-1px] text-[var(--muted-foreground)]" /> : null}</div>
```

`fill-current` 를 빼지 마라. 별이 윤곽선만 남아 작은 칸에서 안 보인다.

### 2-6. 날짜 칸 카드 담당 문구 (491행)

현재 491행 안의 `item.owner ? \`담당 ${item.owner}\` : ""` 를 `item.owner ? \`담당 ${ownersText(item.owner)}\` : ""` 로 바꿔라.

### 2-7. 연속 바 담당 문구 (428행)

현재 428행 안의 `${item.owner ? \` · ${item.owner}\` : ""}` 를 `${item.owner ? \` · ${ownersText(item.owner)}\` : ""}` 로 바꿔라.

### 2-8. 오른쪽 목록에 별과 담당 문구 (525~526행)

525행 `<span className="mt-2 flex flex-wrap items-center gap-2">` 안에서 `<Badge ...>` **바로 앞에** 별을 끼워라:

```tsx
{TEAM_EVENT_STAR[item.type] ? <Star aria-label={`${TEAM_EVENT_STAR[item.type]!.label} 중요 표시`} className={`size-4 fill-current ${TEAM_EVENT_STAR[item.type]!.className}`} /> : null}
```

526행 안의 `item.owner ? \`담당 ${item.owner}\` : ""` 를 `item.owner ? \`담당 ${ownersText(item.owner)}\` : ""` 로 바꿔라.

### 2-9. 담당 입력을 복수 선택으로 (566행)

현재 566행 전체:

```tsx
                <div className="grid gap-2"><Label htmlFor="calendar-event-owner">담당</Label><Select value={form.owner || UNASSIGNED} onValueChange={(value) => setForm((current) => ({ ...current, owner: value === UNASSIGNED ? "" : value }))}><SelectTrigger id="calendar-event-owner"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={UNASSIGNED}>미지정</SelectItem>{MEMBERS.map((member) => <SelectItem key={member.id} value={member.name}>{member.name}</SelectItem>)}</SelectContent></Select></div>
```

이렇게 바꿔라:

```tsx
                <div className="grid gap-2">
                  <Label>담당</Label>
                  {/* 여러 명을 고른다. `팀전원` 은 다른 이름과 같이 못 고른다(R461). */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[var(--radius)] border border-[var(--input)] px-3 py-2">
                    {[ALL_TEAM_OWNER, ...MEMBERS.map((member) => member.name)].map((name) => {
                      const picked = parseOwners(form.owner).includes(name)
                      return (
                        <label key={name} className="flex cursor-pointer items-center gap-1.5 text-sm text-[var(--foreground)]">
                          <input
                            type="checkbox"
                            checked={picked}
                            onChange={() => setForm((current) => {
                              const owners = parseOwners(current.owner)
                              if (name === ALL_TEAM_OWNER) return { ...current, owner: picked ? "" : ALL_TEAM_OWNER }
                              const kept = owners.filter((entry) => entry !== ALL_TEAM_OWNER && entry !== name)
                              return { ...current, owner: formatOwners(picked ? kept : [...kept, name]) }
                            })}
                            className="size-4 accent-[var(--primary)]"
                          />
                          {name}
                        </label>
                      )
                    })}
                  </div>
                  {form.owner ? null : <p className="text-xs text-[var(--muted-foreground)]">미지정</p>}
                </div>
```

`UNASSIGNED` 상수는 **지우지 마라.** 상단 담당자 필터가 아직 쓴다.

사람 이름을 고를 때 `kept` 에서 `ALL_TEAM_OWNER` 를 빼는 줄을 지우지 마라. 팀전원과 개인이 같이 저장되면 필터가 두 번 걸린다.

### 2-10. 시작·종료 시간 (561~562행)

현재:

```tsx
                <div className="grid gap-2"><Label htmlFor="calendar-event-time">시작시간</Label><Input id="calendar-event-time" type="time" value={form.time} onChange={(event) => setForm((current) => ({ ...current, time: event.target.value }))} /></div>
                <div className="grid gap-2"><Label htmlFor="calendar-event-end-time">종료시간</Label><Input id="calendar-event-end-time" type="time" value={form.endTime} onChange={(event) => setForm((current) => ({ ...current, endTime: event.target.value }))} /></div>
```

이렇게 바꿔라:

```tsx
                <div className="grid gap-2"><Label htmlFor="calendar-event-time">시작시간</Label><TimeSelect id="calendar-event-time" value={form.time} onChange={(next) => setForm((current) => ({ ...current, time: next }))} /></div>
                <div className="grid gap-2"><Label htmlFor="calendar-event-end-time">종료시간</Label><TimeSelect id="calendar-event-end-time" value={form.endTime} onChange={(next) => setForm((current) => ({ ...current, endTime: next }))} /></div>
```

`Input` import 는 남겨 둬라. 날짜 칸과 제목 칸이 아직 쓴다.

---

## 3. `src/components/dashboard/TeamSchedule.tsx`

243행의 `{item.owner ? <span ...>{item.owner}</span> : null}` 에서 표시만 `{ownersText(item.owner)}` 로 바꿔라. import 에 `ownersText` 를 더한다.

**이 파일에서 다른 것은 고치지 마라.** HOME 의 담당자 선택은 한 명 그대로 둔다. 유형 드롭다운(171행, 270행)은 `TEAM_EVENT_TYPES` 를 돌므로 저절로 늘어난다.

---

## 하지 말 것

- `CalendarEvent.owner` 를 배열(`owners: string[]`)로 바꾸지 마라. Firebase 에 든 기존 일정과 HOME 이 문자열을 읽는다.
- 중요 표시를 위해 `CalendarEvent` 에 새 필드(`important`, `star` 같은 것)를 더하지 마라. 유형이 정한다.
- `trip`·`leave` 의 연속 바 코드(391~430행)는 건드리지 마라. 새 유형은 바로 그리지 않는다.
- `assignLanes` 에 새 유형을 넣지 마라.
- `half`(반차) 분기는 `leave` 전용이다. 새 유형에 달지 마라.
- 시간 선택을 `<input type="time" step="1800">` 으로 때우지 마라. `step` 은 격자만 바꾸고 휠도 드롭다운도 안 준다.
- `expandRepeats` 와 반복 규칙은 손대지 마라.

---

## 검증

```
npm run build
git status --short
```

- 빌드가 `tsc --noEmit` 까지 통과해야 한다.
- `git status --short` 에 `M src/data/calendar-events.ts`, `M src/routes/Calendar.tsx`, `M src/components/dashboard/TeamSchedule.tsx` 셋만 새로 떠야 한다. 그 전부터 있던 변경(`CLAUDE.md`, `src/data/row-offsets.ts`, `docs/codex/R459-*.md`, R460 에서 고친 두 파일)은 그대로 두고 건드리지 마라.

## 제약

- 커밋하거나 푸시하지 마라. 워킹트리 변경까지만 한다.
- 사용자가 만든 기존 변경을 `git reset` 이나 `git checkout` 으로 되돌리지 마라.
- 이 저장소는 공개 저장소다. 실데이터, 단가, 협력사명, 개인 메일을 코드나 문서에 넣지 마라.
- 파일을 지우지 마라. 이 작업에 삭제는 없다.
- `npm run build` 는 모든 수정을 마친 뒤 한 번만 돌려라.
- `public/data` 아래 JSON 을 열지 마라. `archive.json` 은 2.5MB 다.
- `legacy/`, `legacy-vanilla/`, `backup/` 은 읽지 마라.
- 같은 오류를 두 번 고쳐 실패하면 멈추고 보고해라.
- 마지막 보고는 수정 파일, 검증 결과, 판단이 필요한 지점만 적어라. 바꾼 코드를 다시 붙이지 마라.
