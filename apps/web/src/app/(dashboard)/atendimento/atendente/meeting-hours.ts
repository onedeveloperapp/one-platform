/**
 * A lawyer's hours for meetings (migration 0341), as the Atendente page reads and edits them: the days of the week in
 * the order people read them, a span of a day said the way people say it ("das 14h às 18h"), a week said in one line
 * ("seg, qua e sex, das 14h às 18h"), and the week an editor starts from (the firm's office hours, or 8h to 18h).
 */

export type Span = { weekday: number; from: string; to: string };

/** Monday first, Sunday last, as the panel lists them (0 is Sunday in the database, as `extract(dow)`). */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

/** The days the panel offers: Monday to Saturday, as the canvas the owner agreed with. */
export const PANEL_DAYS = [1, 2, 3, 4, 5, 6] as const;

/** The most spans a day takes, as `set_meeting_hours` checks. */
export const MOST_SPANS_A_DAY = 4;

const rank = (weekday: number) => WEEK_ORDER.indexOf(weekday as (typeof WEEK_ORDER)[number]);

/** "14:00" as "14h", "14:30" as "14h30". */
export function clockWords(value: string): string {
  const [hours, minutes] = value.split(":");
  const hour = String(Number(hours));
  return minutes && minutes !== "00" ? `${hour}h${minutes}` : `${hour}h`;
}

/** The words a summary is made of, given by the screen's catalog. */
export type HoursWords = {
  /** "seg", "ter" ... by weekday. */
  day: (weekday: number) => string;
  /** "seg a sex": the first and the last of a run. */
  through: (first: string, last: string) => string;
  /** "seg, qua e sex": the items joined. */
  list: (items: string[]) => string;
  /** "das 14h às 18h". */
  span: (from: string, to: string) => string;
};

/** The spans of each day, sorted, as one key per distinct set of spans. */
function byDay(spans: readonly Span[]): Map<number, Span[]> {
  const days = new Map<number, Span[]>();
  for (const span of spans) days.set(span.weekday, [...(days.get(span.weekday) ?? []), span]);
  for (const [day, list] of days)
    days.set(
      day,
      [...list].sort((left, right) => left.from.localeCompare(right.from)),
    );
  return days;
}

/** Days in a row (three or more) said as "seg a sex"; the others one by one. */
function daysWords(days: number[], words: HoursWords): string {
  const sorted = [...days].sort((left, right) => rank(left) - rank(right));
  const parts: string[] = [];
  let start = 0;
  while (start < sorted.length) {
    let end = start;
    while (end + 1 < sorted.length && rank(sorted[end + 1]) === rank(sorted[end]) + 1) end += 1;
    if (end - start >= 2) {
      parts.push(words.through(words.day(sorted[start]), words.day(sorted[end])));
    } else {
      for (let index = start; index <= end; index += 1) parts.push(words.day(sorted[index]));
    }
    start = end + 1;
  }
  return words.list(parts);
}

/**
 * The week in one line: the days that keep the same spans together, each group with its spans
 * ("seg a sex, das 9h às 12h" · "seg, das 8h às 12h e das 14h às 18h · ter a sex, das 8h às 18h"). Empty with no span.
 */
export function hoursSummary(spans: readonly Span[], words: HoursWords): string {
  const days = byDay(spans);
  const groups = new Map<string, { days: number[]; spans: Span[] }>();
  for (const day of WEEK_ORDER) {
    const list = days.get(day);
    if (!list || list.length === 0) continue;
    const key = list.map((span) => `${span.from}-${span.to}`).join(",");
    const group = groups.get(key) ?? { days: [], spans: list };
    group.days.push(day);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(
      (group) =>
        `${daysWords(group.days, words)}, ${words.list(group.spans.map((span) => words.span(clockWords(span.from), clockWords(span.to))))}`,
    )
    .join(" · ");
}

/** A day of the editor: its spans, in the order typed. */
export type DayEdit = { weekday: number; spans: { from: string; to: string }[] };

/**
 * The week the editor opens on: the lawyer's own hours when they have any (Sunday too, when the hours have it, so
 * saving never drops it); else the firm's office hours, Monday to Friday and Saturday when the office opens then; else
 * 8h to 18h, Monday to Friday.
 */
export function editorWeek(
  spans: readonly Span[],
  office: { from: string; to: string; saturdays: boolean } | null,
): DayEdit[] {
  const days = byDay(spans);
  if (spans.length > 0) {
    return [...PANEL_DAYS, ...(days.has(0) ? [0] : [])].map((weekday) => ({
      weekday,
      spans: (days.get(weekday) ?? []).map((span) => ({ from: span.from, to: span.to })),
    }));
  }
  const from = office?.from ?? "08:00";
  const to = office?.to ?? "18:00";
  return PANEL_DAYS.map((weekday) => ({
    weekday,
    spans: weekday <= 5 || (weekday === 6 && office?.saturdays === true) ? [{ from, to }] : [],
  }));
}

/** What the editor sends: every span of the week, as `set_meeting_hours` takes it (`dia`, `de`, `ate`). */
export function spansToSave(week: readonly DayEdit[]): { dia: number; de: string; ate: string }[] {
  return week.flatMap((day) => day.spans.map((span) => ({ dia: day.weekday, de: span.from, ate: span.to })));
}

/** "14:30" as minutes of the day; NaN for anything else. */
const minutesOf = (value: string): number => {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : Number.NaN;
};

/** Minutes of the day as "14:30". */
const clockOf = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** The last minute a span may end, as a time field takes it. */
const DAY_END = 23 * 60 + 59;

/**
 * The span "Mais um horário" adds to a day: from the end of the day's latest span, two hours or what is left of the
 * day; null when what is left holds no meeting (`meetingMinutes`), and the button waits disabled.
 */
export function nextSpan(
  spans: readonly { from: string; to: string }[],
  meetingMinutes: number,
): { from: string; to: string } | null {
  const ends = spans.map((span) => minutesOf(span.to)).filter((value) => Number.isFinite(value));
  const start = ends.length > 0 ? Math.max(...ends) : 8 * 60;
  if (DAY_END - start < Math.max(meetingMinutes, 1)) return null;
  return { from: clockOf(start), to: clockOf(Math.min(start + Math.max(120, meetingMinutes), DAY_END)) };
}

/**
 * What is wrong in a day as typed, before it goes to the database (which checks it again): a span that ends before
 * it starts, two that overlap, one shorter than a meeting (`span_too_short` of 0341). Null when the day is right.
 */
export function dayProblem(day: DayEdit, meetingMinutes = 0): "order" | "overlap" | "short" | null {
  const sorted = [...day.spans].sort((left, right) => left.from.localeCompare(right.from));
  for (const span of sorted) if (!span.from || !span.to || span.from >= span.to) return "order";
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index].from < sorted[index - 1].to) return "overlap";
  }
  for (const span of sorted) if (minutesOf(span.to) - minutesOf(span.from) < meetingMinutes) return "short";
  return null;
}
