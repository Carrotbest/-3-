export const TEAM_EVENT_TYPES = ["meeting", "external", "trip", "leave", "todo", "fixed"] as const
export type TeamEventType = (typeof TEAM_EVENT_TYPES)[number]

/** 화면 문구의 기준 하나뿐이다. HOME 팀 일정과 CALENDAR가 같은 말을 써야 한다. */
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

export const isTeamEventType = (type: string): type is TeamEventType =>
  (TEAM_EVENT_TYPES as readonly string[]).includes(type)

/**
 * 달력에 붙는 중요 표시. **유형이 정한다. 별도 플래그가 아니다**(2026-12-03 박향근 요구, R461).
 * 여기 없는 유형은 별이 없다. 별 색은 `TEAM_EVENT_META` 의 `color` 와 맞춘다.
 */
export const TEAM_EVENT_STAR: Partial<Record<TeamEventType, { className: string; label: string }>> = {
  todo: { className: "text-[hsl(38_92%_50%)]", label: "할일" },
  fixed: { className: "text-[hsl(0_74%_48%)]", label: "고정 일정" },
}

export type RepeatRule = "weekly" | "biweekly" | "monthly"

export const REPEAT_LABELS: Record<RepeatRule, string> = {
  weekly: "매주",
  biweekly: "격주",
  monthly: "매월",
}

const pad2 = (value: number): string => String(value).padStart(2, "0")
const keyOf = (date: Date): string => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`

function parseKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return keyOf(date) === key ? date : null
}

const shiftDays = (date: Date, days: number): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

/** 다음 반복 시점. 매월은 같은 일자를 쓰고, 그 달에 없는 일자면 건너뛴다. */
function nextOccurrence(date: Date, rule: RepeatRule, dayOfMonth: number): Date {
  if (rule === "weekly") return shiftDays(date, 7)
  if (rule === "biweekly") return shiftDays(date, 14)
  const next = new Date(date.getFullYear(), date.getMonth() + 1, 1)
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
  return new Date(next.getFullYear(), next.getMonth(), Math.min(dayOfMonth, lastDay))
}

interface RepeatableEvent {
  date: string
  endDate?: string
  repeat?: RepeatRule
  repeatUntil?: string
}

/**
 * 반복 일정을 화면에 보이는 기간(from~to) 안의 실제 날짜로 펼친다.
 *
 * 저장소에는 원본 1건만 둔다. 사본을 만들면 하나 고칠 때마다 전부 손봐야 한다.
 * 첫 회차는 원본 객체를 그대로 돌려주므로 수정·삭제가 원본을 가리킨다.
 * 두 번째 회차부터는 `origin` 에 원본을 달아 둔다. 호출부는 그것으로 원본을 찾는다.
 */
export function expandRepeats<T extends RepeatableEvent>(
  events: readonly T[],
  from: string,
  to: string,
): Array<T & { origin?: T }> {
  const out: Array<T & { origin?: T }> = []
  events.forEach((event) => {
    const start = event.repeat ? parseKey(event.date) : null
    if (!event.repeat || !start) {
      out.push(event)
      return
    }
    const end = event.endDate ? parseKey(event.endDate) : null
    const spanDays = end && end > start ? Math.round((end.getTime() - start.getTime()) / 86400000) : 0
    const limit = event.repeatUntil && event.repeatUntil >= event.date ? event.repeatUntil : to
    const dayOfMonth = start.getDate()
    let cursor = start
    // 무한 루프 방지. 매주 기준 약 8년이면 화면에 보이는 어떤 기간도 덮는다.
    for (let guard = 0; guard < 420; guard += 1) {
      const key = keyOf(cursor)
      if (key > limit || key > to) break
      const endKey = spanDays > 0 ? keyOf(shiftDays(cursor, spanDays)) : undefined
      if ((endKey ?? key) >= from) {
        out.push(key === event.date ? event : { ...event, date: key, endDate: endKey, origin: event })
      }
      cursor = nextOccurrence(cursor, event.repeat, dayOfMonth)
    }
  })
  return out
}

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
