import {
  addDays,
  agendaEntries,
  type AgendaEntry,
  type AgendaItems,
  type AgendaMeeting,
  type AgendaMode,
  type AgendaPublication,
  type AgendaTask,
  type CourtDay,
  type CourtPlace,
  entryId,
  entryTime,
  isAgendaMode,
  localOf,
} from "@/lib/agenda/agenda";
import { comarcaKey, inYearEndSuspension, nationalHoliday } from "@flyee/rules/deadlines";

/**
 * The Agenda in calendars (M7, item G; the owner's "concordo" of 2026-12-04): each item of the agenda in the calendar
 * it belongs to, each calendar switched on and off, the people as calendars too, and the bands of the days with no
 * deadline. Pure: the screen hands in what the database answered and the day it is.
 *
 * A person switched off hides what is theirs (the hearings they go to, their tasks); what is the whole firm's (the
 * deadlines, the publications, the courts' days) stays. A calendar whose front is not built (the campaigns, the
 * interviews) is no calendar here: it has no source, and a calendar with no source is never drawn. The meetings with a
 * lawyer joined with their front (0352): each at its day and hour in Brasília, the lawyer's.
 */

export const AGENDA_CALENDARS = ["prazos", "audiencias", "reunioes", "publicacoes", "recesso", "tarefas"] as const;
export type AgendaCalendar = (typeof AGENDA_CALENDARS)[number];
export const isAgendaCalendar = (value: unknown): value is AgendaCalendar =>
  (AGENDA_CALENDARS as readonly unknown[]).includes(value);

/** What a publication asks of the firm, by what a person (or ONE) said it is. */
export type PublicationAsk = "triage" | "ack" | "deadline" | "hearing" | "none";

export function publicationAsks(publication: Pick<AgendaPublication, "category" | "ackOwed">): PublicationAsk {
  if (publication.category === null) return "triage";
  if (publication.ackOwed) return "ack";
  if (publication.category === "prazo") return "deadline";
  if (publication.category === "audiencia") return "hearing";
  return "none";
}

export type CalendarSource =
  | { kind: "entry"; entry: AgendaEntry }
  | { kind: "publication"; publication: AgendaPublication; asks: PublicationAsk }
  | { kind: "task"; task: AgendaTask }
  | { kind: "meeting"; meeting: AgendaMeeting; endTime: string };

/** One item of a calendar on one day. */
export type CalendarItem = {
  /** Unique on the screen: an entry's own id, a publication's or a task's. */
  id: string;
  calendar: Exclude<AgendaCalendar, "recesso">;
  day: string;
  /** "HH:MM" when the item has an hour (a hearing, a session, the limit to register); null for the whole day. */
  time: string | null;
  /** Whose it is; empty when it is the whole firm's (a deadline, a publication). */
  people: string[];
  /** A fatal deadline whose day passed and is still open: the one item drawn in the tone of risk. */
  overdue: boolean;
  source: CalendarSource;
};

/** The order of a day: the fatal deadline first, the limit to register, what has an hour by it, then the rest. */
const RANK: Record<string, number> = {
  fatal: 0,
  oral: 1,
  hearing: 2,
  session: 2,
  meeting: 2,
  publication: 3,
  task: 4,
  internal: 5,
};

const rankOf = (item: CalendarItem): number =>
  item.source.kind === "entry" ? RANK[item.source.entry.kind]! : RANK[item.source.kind]!;

/** The case of an item, whatever its calendar. */
export function itemCase(item: CalendarItem): { caseId: string | null; caseSeq: number | null; isTest: boolean } {
  const source = item.source;
  if (source.kind === "publication") {
    return {
      caseId: source.publication.caseId,
      caseSeq: source.publication.caseSeq,
      isTest: source.publication.isTest,
    };
  }
  if (source.kind === "task") {
    return { caseId: source.task.caseId, caseSeq: source.task.caseSeq, isTest: source.task.isTest };
  }
  if (source.kind === "meeting") {
    return { caseId: source.meeting.caseId, caseSeq: source.meeting.caseSeq, isTest: source.meeting.isTest };
  }
  const entry = source.entry;
  const of =
    entry.kind === "hearing"
      ? entry.hearing
      : entry.kind === "fatal" || entry.kind === "internal"
        ? entry.deadline
        : entry.session;
  return { caseId: of.caseId, caseSeq: of.caseSeq, isTest: of.isTest };
}

/**
 * Every item of the days from `from` to `to`, each in its calendar, in the order of its day: the deadlines (fatal and
 * internal) the whole firm's, the hearings and the sessions with who answers for them, the meetings with a lawyer at
 * their hour in Brasília, the publications on the day the DJEN made them available, and the tasks of a person with a
 * day.
 */
export function calendarItems(items: AgendaItems, from: string, to: string, today: string): CalendarItem[] {
  const within = (day: string) => day >= from && day <= to;
  const out: CalendarItem[] = [];
  for (const entry of agendaEntries(items, { kind: "all" }, from, to)) {
    if (entry.kind === "fatal" || entry.kind === "internal") {
      out.push({
        id: entryId(entry),
        calendar: "prazos",
        day: entry.day,
        time: null,
        people: [],
        overdue: entry.kind === "fatal" && entry.day < today,
        source: { kind: "entry", entry },
      });
      continue;
    }
    const people = entry.kind === "hearing" ? entry.hearing.people : entry.session.people;
    out.push({
      id: entryId(entry),
      calendar: "audiencias",
      day: entry.day,
      time: entryTime(entry),
      people,
      overdue: false,
      source: { kind: "entry", entry },
    });
  }
  for (const meeting of items.meetings ?? []) {
    const start = localOf(meeting.startsAt, meeting.timeZone);
    if (!within(start.day)) continue;
    const end = localOf(meeting.endsAt, meeting.timeZone);
    out.push({
      id: `meeting:${meeting.id}`,
      calendar: "reunioes",
      day: start.day,
      time: start.time,
      people: meeting.people,
      overdue: false,
      // A meeting that ends on another day says its end as the day's last minute.
      source: { kind: "meeting", meeting, endTime: end.day === start.day ? end.time : "23:59" },
    });
  }
  for (const publication of items.publications ?? []) {
    if (!within(publication.availableOn)) continue;
    out.push({
      id: `publication:${publication.id}`,
      calendar: "publicacoes",
      day: publication.availableOn,
      time: null,
      people: [],
      overdue: false,
      source: { kind: "publication", publication, asks: publicationAsks(publication) },
    });
  }
  for (const task of items.tasks ?? []) {
    if (!within(task.startsOn)) continue;
    out.push({
      id: `task:${task.id}`,
      calendar: "tarefas",
      day: task.startsOn,
      time: null,
      people: task.people,
      overdue: false,
      source: { kind: "task", task },
    });
  }
  return out.sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      rankOf(a) - rankOf(b) ||
      (a.time ?? "").localeCompare(b.time ?? "") ||
      a.id.localeCompare(b.id),
  );
}

/** What the screen shows: the calendars switched on, and of the people switched on (the whole firm's always). */
export function visibleItems(
  items: readonly CalendarItem[],
  calendarsOff: ReadonlySet<AgendaCalendar>,
  peopleOff: ReadonlySet<string>,
): CalendarItem[] {
  return items.filter(
    (item) =>
      !calendarsOff.has(item.calendar) &&
      (item.people.length === 0 || item.people.some((person) => !peopleOff.has(person))),
  );
}

/** The items of each day. */
export function itemsByDay(items: readonly CalendarItem[]): Map<string, CalendarItem[]> {
  const days = new Map<string, CalendarItem[]>();
  for (const item of items) {
    const day = days.get(item.day) ?? [];
    day.push(item);
    days.set(item.day, day);
  }
  return days;
}

// ---------- The days with no deadline ----------

/**
 * A run of days with no deadline:
 * - `suspension`: 20 December to 20 January, the code's (CPC, art. 220), in every court;
 * - `holiday`: a national holiday, in every court;
 * - `closed` / `suspended`: a court's own day, of the courts named.
 */
export type AgendaBand = {
  key: string;
  kind: "suspension" | "holiday" | "closed" | "suspended";
  from: string;
  to: string;
  /** What the law or the court's act calls it; empty for the suspension of the code. */
  label: string;
  /** The courts it is of; empty for every court. */
  courts: string[];
  /** The suspension's last day, past the days drawn too (20 January). */
  until: string | null;
};

/** Whether a court's day touches a lawsuit of the firm: its court, and the kind, the system and the comarca it names. */
export function courtDayTouches(day: CourtDay, places: readonly CourtPlace[]): boolean {
  return places.some(
    (place) =>
      place.court === day.court &&
      (day.proceedingKinds.length === 0 || (place.kind !== null && day.proceedingKinds.includes(place.kind))) &&
      (day.systems.length === 0 || (place.system !== null && day.systems.includes(place.system))) &&
      (day.comarcas.length === 0 ||
        (place.comarca !== null && day.comarcas.some((comarca) => comarcaKey(comarca) === comarcaKey(place.comarca)))),
  );
}

/** The last day of the suspension of the code a day falls in: 20 January of its year, or of the next. */
function suspensionEnd(day: string): string {
  const year = Number.parseInt(day.slice(0, 4), 10);
  return day.slice(5, 7) === "12" ? `${year + 1}-01-20` : `${year}-01-20`;
}

/** Days in a row of one band merged into one. */
function runs(days: readonly string[]): { from: string; to: string }[] {
  const sorted = [...new Set(days)].sort();
  const out: { from: string; to: string }[] = [];
  for (const day of sorted) {
    const last = out[out.length - 1];
    if (last && addDays(last.to, 1) === day) last.to = day;
    else out.push({ from: day, to: day });
  }
  return out;
}

/**
 * The bands of the days from `from` to `to`: the suspension of the code and the national holidays, the rule's own, and
 * the courts' closed and suspended days that touch a lawsuit of the firm, a day of the same name in several courts said
 * once with every court. A court's day that is a national holiday is said by the holiday.
 */
export function agendaBands(items: AgendaItems, from: string, to: string): AgendaBand[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  const bands: AgendaBand[] = [];

  for (const run of runs(days.filter(inYearEndSuspension))) {
    bands.push({
      key: `suspension:${run.from}`,
      kind: "suspension",
      from: run.from,
      to: run.to,
      label: "",
      courts: [],
      until: suspensionEnd(run.from),
    });
  }

  const holidays = new Map<string, string[]>();
  for (const day of days) {
    const name = nationalHoliday(day);
    if (name) holidays.set(name, [...(holidays.get(name) ?? []), day]);
  }
  for (const [name, list] of holidays) {
    for (const run of runs(list)) {
      bands.push({
        key: `holiday:${run.from}:${name}`,
        kind: "holiday",
        from: run.from,
        to: run.to,
        label: name,
        courts: [],
        until: null,
      });
    }
  }

  const places = items.courtPlaces ?? [];
  // Each day of a name and kind, with the courts it is of.
  const byDay = new Map<string, { kind: "closed" | "suspended"; label: string; day: string; courts: Set<string> }>();
  for (const courtDay of items.courtDays ?? []) {
    if (courtDay.day < from || courtDay.day > to) continue;
    if (nationalHoliday(courtDay.day) !== null) continue;
    if (!courtDayTouches(courtDay, places)) continue;
    const key = `${courtDay.kind}|${courtDay.label}|${courtDay.day}`;
    const at = byDay.get(key) ?? { kind: courtDay.kind, label: courtDay.label, day: courtDay.day, courts: new Set() };
    at.courts.add(courtDay.court);
    byDay.set(key, at);
  }
  // Days in a row of the same name, kind and courts make one band.
  const groups = new Map<string, { kind: "closed" | "suspended"; label: string; courts: string[]; days: string[] }>();
  for (const entry of byDay.values()) {
    const courts = [...entry.courts].sort();
    const key = `${entry.kind}|${entry.label}|${courts.join(",")}`;
    const group = groups.get(key) ?? { kind: entry.kind, label: entry.label, courts, days: [] };
    group.days.push(entry.day);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    for (const run of runs(group.days)) {
      bands.push({
        key: `${group.kind}:${run.from}:${group.courts.join(",")}:${group.label}`,
        kind: group.kind,
        from: run.from,
        to: run.to,
        label: group.label,
        courts: group.courts,
        until: null,
      });
    }
  }
  return bands.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.key.localeCompare(b.key));
}

/** The bands over one day. */
export const bandsOn = (bands: readonly AgendaBand[], day: string): AgendaBand[] =>
  bands.filter((band) => band.from <= day && band.to >= day);

// ---------- The week's hours ----------

/**
 * The hours a week or a day draws: from 7 to 20 o'clock, widened to the earliest and the latest item with an hour (a
 * meeting to the hour it ends in).
 */
export function hoursOf(items: readonly CalendarItem[]): { first: number; last: number } {
  let first = 7;
  let last = 20;
  for (const item of items) {
    if (!item.time) continue;
    const hour = Number.parseInt(item.time.slice(0, 2), 10);
    if (Number.isNaN(hour)) continue;
    first = Math.min(first, hour);
    last = Math.max(last, Math.min(hour + 1, 24));
    if (item.source.kind === "meeting") {
      const end = item.source.endTime;
      const endHour = Number.parseInt(end.slice(0, 2), 10) + (end.slice(3, 5) === "00" ? 0 : 1);
      if (!Number.isNaN(endHour)) last = Math.max(last, Math.min(endHour, 24));
    }
  }
  return { first, last };
}

/** Where an hour falls in a grid of `first` to `last` o'clock, from 0 to 1. */
export function hourShare(time: string, first: number, last: number): number {
  const hour = Number.parseInt(time.slice(0, 2), 10);
  const minute = Number.parseInt(time.slice(3, 5), 10);
  if (Number.isNaN(hour) || Number.isNaN(minute) || last <= first) return 0;
  const share = (hour + minute / 60 - first) / (last - first);
  return Math.min(Math.max(share, 0), 1);
}

const minutesOf = (time: string) => Number.parseInt(time.slice(0, 2), 10) * 60 + Number.parseInt(time.slice(3, 5), 10);

/**
 * How long an item with an hour stands in the grid, in minutes: a hearing the firm's duration, a session an hour, a
 * meeting from its start to its end (a quarter of an hour at least), the limit to register half an hour.
 */
export function itemMinutes(item: CalendarItem, hearingMinutes: number): number {
  if (item.source.kind === "meeting" && item.time) {
    return Math.max(minutesOf(item.source.endTime) - minutesOf(item.time), 15);
  }
  if (item.source.kind !== "entry") return 30;
  if (item.source.entry.kind === "hearing") return hearingMinutes;
  if (item.source.entry.kind === "session") return 60;
  return 30;
}

/**
 * Items of one day that meet in time stand side by side: each its lane, and each group of items that meet (one with
 * another, or through a third) as many lanes as it needs. An item that meets none takes the day's whole width: a
 * hearing at 14:00 beside a meeting at 14:30 once halved a meeting at 10:00 too.
 */
export function itemLanes(
  items: readonly CalendarItem[],
  hearingMinutes: number,
): Map<string, { lane: number; lanes: number }> {
  const placed = new Map<string, { lane: number; lanes: number }>();
  const sorted = items
    .filter((item) => item.time !== null)
    .sort((a, b) => minutesOf(a.time!) - minutesOf(b.time!) || a.id.localeCompare(b.id));
  let group: string[] = [];
  let ends: number[] = [];
  let groupEnd = -1;
  const close = () => {
    for (const id of group) placed.get(id)!.lanes = ends.length;
    group = [];
    ends = [];
    groupEnd = -1;
  };
  for (const item of sorted) {
    const start = minutesOf(item.time!);
    if (group.length > 0 && start >= groupEnd) close();
    const free = ends.findIndex((end) => end <= start);
    const lane = free === -1 ? ends.length : free;
    const end = start + itemMinutes(item, hearingMinutes);
    ends[lane] = end;
    groupEnd = Math.max(groupEnd, end);
    group.push(item.id);
    placed.set(item.id, { lane, lanes: 1 });
  }
  close();
  return placed;
}

// ---------- The address ----------

/** What the address keeps of the Agenda: the way it is seen, the day, the calendars and the people switched off. */
export type AgendaPlace = {
  mode: AgendaMode;
  day: string | null;
  calendarsOff: readonly AgendaCalendar[];
  peopleOff: readonly string[];
  module: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The calendars switched off, as the address says them (`?desligar=publicacoes,recesso`). */
export const readCalendarsOff = (value: string | null | undefined): AgendaCalendar[] =>
  [...new Set(String(value ?? "").split(","))].filter(isAgendaCalendar);

/** The people switched off, as the address says them (`?sem=<id>,<id>`): only ids, at most fifty. */
export const readPeopleOff = (value: string | null | undefined): string[] =>
  [...new Set(String(value ?? "").split(","))].filter((id) => UUID.test(id)).slice(0, 50);

/**
 * The way the Agenda is seen: the one the address says, else the list of the hearings, which every count of hearings
 * leads to ("/agenda" from the home, the case's card of hearings). The menu opens the month (`?modo=mes`).
 */
export function modeOf(modo: string | null | undefined): AgendaMode {
  return isAgendaMode(modo) ? modo : "lista";
}

/** A day the address says, when it is one. */
export const readDay = (value: string | null | undefined): string | null =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
    ? value
    : null;

/** The address of a place of the Agenda: the list and today say nothing, the rest is kept. */
export function agendaPlaceAddress(place: AgendaPlace, today: string): string {
  const query = new URLSearchParams();
  if (place.mode !== "lista") query.set("modo", place.mode);
  if (place.mode !== "lista" && place.day && place.day !== today) query.set("dia", place.day);
  if (place.mode !== "lista" && place.calendarsOff.length > 0) {
    query.set("desligar", AGENDA_CALENDARS.filter((calendar) => place.calendarsOff.includes(calendar)).join(","));
  }
  if (place.mode !== "lista" && place.peopleOff.length > 0) query.set("sem", [...place.peopleOff].sort().join(","));
  if (place.module) query.set("modulo", place.module);
  const text = query.toString();
  return text ? `/agenda?${text}` : "/agenda";
}
