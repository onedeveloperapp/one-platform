import { readCount } from "@/lib/deadlines/deadlines";
import { HEARING_KINDS, type HearingKind } from "@/lib/hearings/hearings";
import { isPublicationCategory, type PublicationCategory } from "@/lib/publications/publications";
import { internalDeadline, nationalHoliday } from "@flyee/rules/deadlines";

/**
 * The agenda of a firm and of each person in it (migration 0132), as pure rules: the fatal deadlines with the internal
 * one the firm works to (`internalDeadline`, some of the court's business days before), the hearings in their own
 * zone, the sessions of judgment of an appeal with the limit to register for oral argument (0219), who answers for
 * each, the grids of a day, a week and a month, and what the e-mail of the morning says.
 *
 * What an e-mail or a calendar link says of an item is the act's name, or "Prazo", and the case's number: never a
 * typed title, which may hold the client's name.
 */

export type AgendaDeadline = {
  id: string;
  act: string | null;
  actName: string | null;
  /** The typed title: shown on the firm's own screens only, never in an e-mail or a calendar link. */
  title: string;
  status: "proposed" | "confirmed";
  /** The fatal day: the day the firm works with. */
  dueOn: string;
  /** The internal day, some business days before; null when the firm switched it off or it cannot be told. */
  internalOn: string | null;
  caseId: string | null;
  caseSeq: number | null;
  isTest: boolean;
  cnj: string;
  court: string;
  changedAt: string | null;
  people: string[];
};

export type AgendaHearing = {
  id: string;
  kind: HearingKind;
  mode: string;
  status: string;
  startsAt: string;
  timeZone: string;
  caseId: string | null;
  caseSeq: number | null;
  isTest: boolean;
  cnj: string;
  court: string;
  attendee: string | null;
  changedAt: string | null;
  people: string[];
};

/** A session of judgment of an appeal (0219): no hearing of the client's, and the limit to register to argue. */
export type AgendaSession = {
  id: string;
  kind: "virtual" | "presencial";
  startsOn: string;
  /** "HH:MM" in Brasília, when the pauta says it. */
  startsAt: string | null;
  /** The last day to register for oral argument, once counted, and until which hour of it. */
  limitOn: string | null;
  limitHour: string | null;
  /** The firm's word: it registered, or it will not argue; null while nobody said. */
  oralChoice: "registered" | "declined" | null;
  caseId: string | null;
  caseSeq: number | null;
  isTest: boolean;
  cnj: string;
  court: string;
  changedAt: string | null;
  people: string[];
};

/** A task with a day of a person of the firm (0320), never ONE's own: an item of the whole day. */
export type AgendaTask = {
  id: string;
  title: string;
  /** The day it is due. */
  startsOn: string;
  done: boolean;
  caseId: string | null;
  caseSeq: number | null;
  isTest: boolean;
  changedAt: string | null;
  /** Its owner. */
  people: string[];
};

/**
 * A publication on the day the DJEN made it available (0333): what a person said it is (null while nobody triaged it)
 * and whether the awareness of ONE's triage is still owed. Never what the AI said in shadow, nor the text.
 */
export type AgendaPublication = {
  id: string;
  availableOn: string;
  court: string;
  cnj: string;
  /** What the DJEN calls the communication ("Intimação"), and what the court published under it ("Sentença"). */
  kind: string;
  documentType: string | null;
  category: PublicationCategory | null;
  ackOwed: boolean;
  caseId: string | null;
  caseSeq: number | null;
  isTest: boolean;
};

/**
 * A meeting with a lawyer (0350, on the agenda by 0352): set, or held and decided; never one cancelled. Its people are
 * the lawyer while of the firm; its contact is the client as the firm saved them.
 */
export type AgendaMeeting = {
  id: string;
  status: "scheduled" | "done";
  /** How the case went on, once decided. */
  outcome: "seguir" | "remarcar" | "faltou" | "encerrar" | null;
  startsAt: string;
  endsAt: string;
  mode: "call" | "video" | "office";
  timeZone: string;
  contact: string;
  /** The case waits paused until it. */
  blocks: boolean;
  byOne: boolean;
  conversationId: string | null;
  caseId: string | null;
  caseSeq: number | null;
  isTest: boolean;
  changedAt: string | null;
  people: string[];
};

/** A day of a court's forensic calendar with no deadline (0034, read by 0333): closed, or with the terms suspended. */
export type CourtDay = {
  court: string;
  day: string;
  kind: "closed" | "suspended";
  label: string;
  /** Whom it applies to; empty for every one. */
  proceedingKinds: string[];
  systems: string[];
  comarcas: string[];
};

/** Where a lawsuit of the firm still open runs (0333): what decides whether a court's day touches the firm. */
export type CourtPlace = { court: string; kind: string | null; system: string | null; comarca: string | null };

export type AgendaItems = {
  deadlines: AgendaDeadline[];
  hearings: AgendaHearing[];
  sessions: AgendaSession[];
  durationMinutes: number;
  /** The calendars only the screen draws (0320, 0333, 0352); the morning's e-mail and the calendar link never do. */
  tasks?: AgendaTask[];
  publications?: AgendaPublication[];
  courtDays?: CourtDay[];
  courtPlaces?: CourtPlace[];
  meetings?: AgendaMeeting[];
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: unknown): value is string => typeof value === "string" && DAY.test(value);
/** An hour the database writes as a time ("14:00:00"), as "14:00"; null otherwise. */
const hourOf = (value: unknown): string | null =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value) ? value.slice(0, 5) : null;
const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    : [];

/** The firm's internal days (0132), and the days of each act it set apart (0167). */
export type InternalDays = { days: number; byAct: Record<string, number> };

const dayCount = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 15 ? value : null;

/** The firm's internal days as the database writes them, an act's days kept only when they are days. */
export function internalDaysFrom(days: unknown, byAct: unknown): InternalDays {
  const acts =
    typeof byAct === "object" && byAct !== null && !Array.isArray(byAct) ? (byAct as Record<string, unknown>) : {};
  return {
    days: dayCount(days) ?? 0,
    byAct: Object.fromEntries(
      Object.entries(acts).flatMap(([act, value]) =>
        dayCount(value) === null ? [] : [[act, dayCount(value) as number]],
      ),
    ),
  };
}

/** How many days before its fatal day a deadline of an act has its internal one: the act's, else the firm's. */
export function internalDaysFor(rule: InternalDays | number, act: string | null | undefined): number {
  if (typeof rule === "number") return rule;
  return act && act in rule.byAct ? rule.byAct[act] : rule.days;
}

/** The internal day of a deadline: from its fatal day back over the days its count saw, never before its first. */
export function internalDayOf(
  dueOn: string,
  explanation: unknown,
  startsOn: string | null,
  days: number,
): string | null {
  if (days <= 0) return null;
  const count = readCount(explanation);
  const first = count?.startsOn ?? (isDay(startsOn) ? startsOn : null);
  if (!first) return null;
  return internalDeadline({ dueOn, startsOn: first, skipped: count?.skipped ?? [] }, days);
}

/** The items the database answered (`agenda_items`), each deadline with its internal day by the firm's days. */
export function readAgendaItems(raw: unknown, internalDays: InternalDays | number): AgendaItems {
  const answer = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const deadlines = list(answer.deadlines).flatMap((row): AgendaDeadline[] => {
    const id = text(row.id);
    const dueOn = isDay(row.due_on) ? row.due_on : null;
    if (!id || !dueOn || (row.status !== "proposed" && row.status !== "confirmed")) return [];
    return [
      {
        id,
        act: text(row.act),
        actName: text(row.act_name),
        title: text(row.title) ?? "",
        status: row.status,
        dueOn,
        internalOn: internalDayOf(
          dueOn,
          row.explanation,
          text(row.starts_on),
          internalDaysFor(internalDays, text(row.act)),
        ),
        caseId: text(row.case_id),
        caseSeq: typeof row.case_seq === "number" ? row.case_seq : null,
        isTest: row.is_test === true,
        cnj: text(row.cnj) ?? "",
        court: text(row.court) ?? "",
        changedAt: text(row.changed_at),
        people: ids(row.people),
      },
    ];
  });
  const hearings = list(answer.hearings).flatMap((row): AgendaHearing[] => {
    const id = text(row.id);
    const startsAt = text(row.starts_at);
    const kind = (HEARING_KINDS as readonly unknown[]).includes(row.kind) ? (row.kind as HearingKind) : "outra";
    if (!id || !startsAt || Number.isNaN(Date.parse(startsAt))) return [];
    return [
      {
        id,
        kind,
        mode: text(row.mode) ?? "presencial",
        status: text(row.status) ?? "scheduled",
        startsAt,
        timeZone: text(row.time_zone) ?? "America/Sao_Paulo",
        caseId: text(row.case_id),
        caseSeq: typeof row.case_seq === "number" ? row.case_seq : null,
        isTest: row.is_test === true,
        cnj: text(row.cnj) ?? "",
        court: text(row.court) ?? "",
        attendee: text(row.attendee_user_id),
        changedAt: text(row.changed_at),
        people: ids(row.people),
      },
    ];
  });
  const sessions = list(answer.sessions).flatMap((row): AgendaSession[] => {
    const id = text(row.id);
    const startsOn = isDay(row.starts_on) ? row.starts_on : null;
    if (!id || !startsOn || (row.kind !== "virtual" && row.kind !== "presencial")) return [];
    return [
      {
        id,
        kind: row.kind,
        startsOn,
        startsAt: hourOf(row.starts_at),
        limitOn: isDay(row.limit_on) ? row.limit_on : null,
        limitHour: hourOf(row.limit_hour),
        oralChoice: row.oral_choice === "registered" || row.oral_choice === "declined" ? row.oral_choice : null,
        caseId: text(row.case_id),
        caseSeq: typeof row.case_seq === "number" ? row.case_seq : null,
        isTest: row.is_test === true,
        cnj: text(row.cnj) ?? "",
        court: text(row.court) ?? "",
        changedAt: text(row.changed_at),
        people: ids(row.people),
      },
    ];
  });
  const duration = typeof answer.duration_minutes === "number" ? answer.duration_minutes : 60;
  return {
    deadlines,
    hearings,
    sessions,
    durationMinutes: Math.max(Math.round(duration), 1),
    tasks: readTasks(answer.tasks),
    publications: readPublications(answer.publications),
    courtDays: readCourtDays(answer.court_days),
    courtPlaces: readCourtPlaces(answer.court_places),
    meetings: readMeetings(answer.meetings),
  };
}

const MEETING_MODES = ["call", "video", "office"] as const;
const MEETING_OUTCOMES = ["seguir", "remarcar", "faltou", "encerrar"] as const;
const moment = (value: unknown): string | null =>
  typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;

function readMeetings(raw: unknown): AgendaMeeting[] {
  return list(raw).flatMap((row): AgendaMeeting[] => {
    const id = text(row.id);
    const startsAt = moment(row.starts_at);
    if (!id || !startsAt || (row.status !== "scheduled" && row.status !== "done")) return [];
    const mode = (MEETING_MODES as readonly unknown[]).includes(row.mode)
      ? (row.mode as AgendaMeeting["mode"])
      : "call";
    const outcome = (MEETING_OUTCOMES as readonly unknown[]).includes(row.outcome)
      ? (row.outcome as NonNullable<AgendaMeeting["outcome"]>)
      : null;
    return [
      {
        id,
        status: row.status,
        outcome,
        startsAt,
        endsAt: moment(row.ends_at) ?? startsAt,
        mode,
        timeZone: text(row.time_zone) ?? "America/Sao_Paulo",
        contact: text(row.contact) ?? "",
        blocks: row.blocks === true,
        byOne: row.by_one === true,
        conversationId: text(row.conversation_id),
        caseId: text(row.case_id),
        caseSeq: seqOf(row.case_seq),
        isTest: row.is_test === true,
        changedAt: text(row.changed_at),
        people: ids(row.people),
      },
    ];
  });
}

const seqOf = (value: unknown): number | null => (typeof value === "number" ? value : null);
const words = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item !== "") : [];

function readTasks(raw: unknown): AgendaTask[] {
  return list(raw).flatMap((row): AgendaTask[] => {
    const id = text(row.id);
    const title = text(row.title);
    if (!id || !title || !isDay(row.starts_on)) return [];
    return [
      {
        id,
        title,
        startsOn: row.starts_on,
        done: row.done === true,
        caseId: text(row.case_id),
        caseSeq: seqOf(row.case_seq),
        isTest: row.is_test === true,
        changedAt: text(row.changed_at),
        people: ids(row.people),
      },
    ];
  });
}

function readPublications(raw: unknown): AgendaPublication[] {
  return list(raw).flatMap((row): AgendaPublication[] => {
    const id = text(row.id);
    if (!id || !isDay(row.available_on)) return [];
    return [
      {
        id,
        availableOn: row.available_on,
        court: text(row.court) ?? "",
        cnj: text(row.cnj) ?? "",
        kind: text(row.kind) ?? "",
        documentType: text(row.document_type),
        category: isPublicationCategory(row.category) ? row.category : null,
        ackOwed: row.ack_owed === true,
        caseId: text(row.case_id),
        caseSeq: seqOf(row.case_seq),
        isTest: row.is_test === true,
      },
    ];
  });
}

function readCourtDays(raw: unknown): CourtDay[] {
  return list(raw).flatMap((row): CourtDay[] => {
    const court = text(row.court);
    const label = text(row.label);
    if (!court || !label || !isDay(row.day) || (row.kind !== "closed" && row.kind !== "suspended")) return [];
    return [
      {
        court,
        day: row.day,
        kind: row.kind,
        label,
        proceedingKinds: words(row.proceeding_kinds),
        systems: words(row.systems),
        comarcas: words(row.comarcas),
      },
    ];
  });
}

function readCourtPlaces(raw: unknown): CourtPlace[] {
  return list(raw).flatMap((row): CourtPlace[] => {
    const court = text(row.court);
    if (!court) return [];
    return [{ court, kind: text(row.kind), system: text(row.system), comarca: text(row.comarca) }];
  });
}

// ---------- Days ----------

const toNumber = (day: string): number =>
  Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 86_400_000;
const toDay = (number: number): string => new Date(number * 86_400_000).toISOString().slice(0, 10);

export const addDays = (day: string, days: number): string => toDay(toNumber(day) + days);
/** 0 is Sunday. */
export const weekdayNumber = (day: string): number => new Date(toNumber(day) * 86_400_000).getUTCDay();
export const isBusinessDay = (day: string): boolean => {
  const weekday = weekdayNumber(day);
  return weekday !== 0 && weekday !== 6 && nationalHoliday(day) === null;
};

/** The Monday of a day's week. */
export const weekStart = (day: string): string => addDays(day, -((weekdayNumber(day) + 6) % 7));

/** The days of a week, Monday first. */
export const weekDays = (day: string): string[] =>
  Array.from({ length: 7 }, (_, index) => addDays(weekStart(day), index));

/** The grid of a month: six weeks from the Monday on or before its first day. */
export function monthGrid(day: string): string[] {
  const first = `${day.slice(0, 7)}-01`;
  return Array.from({ length: 42 }, (_, index) => addDays(weekStart(first), index));
}

export const AGENDA_MODES = ["lista", "dia", "semana", "mes"] as const;
export type AgendaMode = (typeof AGENDA_MODES)[number];
export const isAgendaMode = (value: unknown): value is AgendaMode =>
  (AGENDA_MODES as readonly unknown[]).includes(value);

/** The days a mode shows around a day: one, a week, or the six weeks of a month's grid. */
export function rangeOf(mode: Exclude<AgendaMode, "lista">, day: string): { from: string; to: string } {
  if (mode === "dia") return { from: day, to: day };
  if (mode === "semana") return { from: weekStart(day), to: addDays(weekStart(day), 6) };
  const grid = monthGrid(day);
  return { from: grid[0]!, to: grid[grid.length - 1]! };
}

/** The day a mode moves to, back or forward. */
export function stepOf(mode: Exclude<AgendaMode, "lista">, day: string, direction: 1 | -1): string {
  if (mode === "dia") return addDays(day, direction);
  if (mode === "semana") return addDays(day, 7 * direction);
  const year = +day.slice(0, 4);
  const month = +day.slice(5, 7) - 1 + direction;
  const moved = new Date(Date.UTC(year, month, 1));
  return moved.toISOString().slice(0, 10);
}

/** A moment's day and hour in a zone ("2026-11-12", "14:30"). */
export function localOf(moment: string, timeZone: string): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(moment));
  const of = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return { day: `${of("year")}-${of("month")}-${of("day")}`, time: `${of("hour")}:${of("minute")}` };
}

// ---------- Entries ----------

export type AgendaEntry =
  | { kind: "fatal"; day: string; deadline: AgendaDeadline }
  | { kind: "internal"; day: string; deadline: AgendaDeadline }
  | { kind: "hearing"; day: string; time: string; hearing: AgendaHearing }
  | { kind: "oral"; day: string; time: string | null; session: AgendaSession }
  | { kind: "session"; day: string; time: string | null; session: AgendaSession };

const ORDER: Record<AgendaEntry["kind"], number> = { fatal: 0, oral: 1, hearing: 2, session: 3, internal: 4 };

/** The hour an entry is at, when it has one. */
export const entryTime = (entry: AgendaEntry): string | null =>
  entry.kind === "hearing" || entry.kind === "oral" || entry.kind === "session" ? entry.time : null;

/** Whose items an agenda shows: everybody's, or one person's (who answers for it). */
export type AgendaPerson = { kind: "all" } | { kind: "person"; id: string };

/**
 * The entries of the days from `from` to `to`, of one person or everybody: each deadline on its fatal day and on its
 * internal day, each hearing on its own day in its zone (a cancelled one too, said so), each session of judgment on
 * its day and, while the firm has not said whether it argues, on the last day to register (0219). The fatal ones
 * first in a day, then the limits to register, the hearings and the sessions by their hour, then the internal ones.
 */
export function agendaEntries(items: AgendaItems, person: AgendaPerson, from: string, to: string): AgendaEntry[] {
  const mine = (people: readonly string[]) => person.kind === "all" || people.includes(person.id);
  const within = (day: string) => day >= from && day <= to;
  const entries: AgendaEntry[] = [];
  for (const deadline of items.deadlines) {
    if (!mine(deadline.people)) continue;
    if (within(deadline.dueOn)) entries.push({ kind: "fatal", day: deadline.dueOn, deadline });
    if (deadline.internalOn && deadline.internalOn !== deadline.dueOn && within(deadline.internalOn)) {
      entries.push({ kind: "internal", day: deadline.internalOn, deadline });
    }
  }
  for (const hearing of items.hearings) {
    if (!mine(hearing.people)) continue;
    const local = localOf(hearing.startsAt, hearing.timeZone);
    if (within(local.day)) entries.push({ kind: "hearing", day: local.day, time: local.time, hearing });
  }
  for (const session of items.sessions ?? []) {
    if (!mine(session.people)) continue;
    if (within(session.startsOn)) {
      entries.push({ kind: "session", day: session.startsOn, time: session.startsAt, session });
    }
    if (session.limitOn && session.oralChoice === null && within(session.limitOn)) {
      entries.push({ kind: "oral", day: session.limitOn, time: session.limitHour, session });
    }
  }
  return entries.sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      ORDER[a.kind] - ORDER[b.kind] ||
      (entryTime(a) ?? "").localeCompare(entryTime(b) ?? "") ||
      entryId(a).localeCompare(entryId(b)),
  );
}

export const entryId = (entry: AgendaEntry): string =>
  entry.kind === "hearing"
    ? `hearing:${entry.hearing.id}`
    : entry.kind === "oral" || entry.kind === "session"
      ? `${entry.kind}:${entry.session.id}`
      : `${entry.kind}:${entry.deadline.id}`;

/** The case and the lawsuit of an entry, whatever its kind. */
export function entryCase(entry: AgendaEntry): {
  caseId: string | null;
  caseSeq: number | null;
  isTest: boolean;
  cnj: string;
} {
  const item =
    entry.kind === "hearing"
      ? entry.hearing
      : entry.kind === "oral" || entry.kind === "session"
        ? entry.session
        : entry.deadline;
  return { caseId: item.caseId, caseSeq: item.caseSeq, isTest: item.isTest, cnj: item.cnj };
}

/** The entries of each day, for a grid. */
export function entriesByDay(entries: readonly AgendaEntry[]): Map<string, AgendaEntry[]> {
  const days = new Map<string, AgendaEntry[]>();
  for (const entry of entries) {
    const day = days.get(entry.day) ?? [];
    day.push(entry);
    days.set(entry.day, day);
  }
  return days;
}

/** A hearing that is not to be held: cancelled. */
export const hearingCancelled = (hearing: AgendaHearing): boolean => hearing.status === "cancelled";

// ---------- What an e-mail or a calendar link says ----------

const HEARING_WORDS: Record<HearingKind, string> = {
  conciliacao: "Audiência de conciliação",
  instrucao: "Audiência de instrução e julgamento",
  una: "Audiência una",
  outra: "Audiência",
};

/** The case as an outsider reads it: its number, never a client's name. */
export const caseWords = (caseSeq: number | null): string | null => (caseSeq !== null ? `Caso ${caseSeq}` : null);

/** What an item is called outside ONE's own screens: the act's name, or "Prazo"; the hearing's kind; the session's. */
export function outsideName(entry: AgendaEntry): string {
  if (entry.kind === "hearing") return HEARING_WORDS[entry.hearing.kind];
  if (entry.kind === "session") {
    return entry.session.kind === "virtual" ? "Sessão virtual de julgamento" : "Sessão de julgamento";
  }
  if (entry.kind === "oral") return "Inscrição para sustentação oral";
  const act = entry.deadline.actName ?? "Prazo";
  return entry.kind === "fatal" ? `Prazo fatal: ${act}` : `Prazo interno: ${act}`;
}

/** The zone of a hearing in words, when it is not Brasília's. */
export function zoneWords(timeZone: string): string | null {
  if (timeZone === "America/Sao_Paulo") return null;
  const city = timeZone.split("/").pop()?.replace(/_/g, " ") ?? timeZone;
  return `horário de ${city}`;
}

// ---------- The e-mail of the morning ----------

export type DigestLine = {
  /** fatal, internal, hearing, oral or session. */
  kind: AgendaEntry["kind"];
  name: string;
  caseWords: string | null;
  cnj: string;
  day: string;
  /** The hour of a hearing, a session or a limit to register, and a hearing's zone when not Brasília's. */
  time: string | null;
  zone: string | null;
  cancelled: boolean;
  /** Changed since the e-mail before (in the last day). */
  changed: boolean;
  caseId: string | null;
};

export type Digest = { today: DigestLine[]; next: DigestLine[] };

/**
 * What a person's e-mail of a day says: the fatal and the internal deadlines and the hearings of the day, and those of
 * the next 48 hours with what changed since the e-mail before. Of the whole firm for who reads it whole, else of what
 * the person answers for; the test cases out. Empty when there is nothing: then no e-mail goes.
 */
export function digestFor(
  items: AgendaItems,
  person: { userId: string; wholeFirm: boolean },
  today: string,
  now: Date,
): Digest {
  const who: AgendaPerson = person.wholeFirm ? { kind: "all" } : { kind: "person", id: person.userId };
  const since = now.getTime() - 24 * 60 * 60 * 1000;
  const real: AgendaItems = {
    ...items,
    deadlines: items.deadlines.filter((deadline) => !deadline.isTest),
    hearings: items.hearings.filter((hearing) => !hearing.isTest),
    sessions: (items.sessions ?? []).filter((session) => !session.isTest),
  };
  const lineOf = (entry: AgendaEntry): DigestLine => {
    const changedAt =
      entry.kind === "hearing"
        ? entry.hearing.changedAt
        : entry.kind === "oral" || entry.kind === "session"
          ? entry.session.changedAt
          : entry.deadline.changedAt;
    const changed = changedAt !== null && Date.parse(changedAt) >= since;
    if (entry.kind === "oral" || entry.kind === "session") {
      return {
        kind: entry.kind,
        name: outsideName(entry),
        caseWords: caseWords(entry.session.caseSeq),
        cnj: entry.session.cnj,
        day: entry.day,
        time: entry.time,
        zone: null,
        cancelled: false,
        changed,
        caseId: entry.session.caseId,
      };
    }
    if (entry.kind === "hearing") {
      return {
        kind: "hearing",
        name: outsideName(entry),
        caseWords: caseWords(entry.hearing.caseSeq),
        cnj: entry.hearing.cnj,
        day: entry.day,
        time: entry.time,
        zone: zoneWords(entry.hearing.timeZone),
        cancelled: hearingCancelled(entry.hearing),
        changed,
        caseId: entry.hearing.caseId,
      };
    }
    return {
      kind: entry.kind,
      name: outsideName(entry),
      caseWords: caseWords(entry.deadline.caseSeq),
      cnj: entry.deadline.cnj,
      day: entry.day,
      time: null,
      zone: null,
      cancelled: false,
      changed,
      caseId: entry.deadline.caseId,
    };
  };
  const todays = agendaEntries(real, who, today, today)
    // A hearing cancelled is said today only when it changed since the e-mail before: else it is no news.
    .filter((entry) => entry.kind !== "hearing" || !hearingCancelled(entry.hearing) || lineOf(entry).changed)
    .map(lineOf);
  const next = agendaEntries(real, who, addDays(today, 1), addDays(today, 2))
    .filter((entry) => entry.kind !== "hearing" || !hearingCancelled(entry.hearing) || lineOf(entry).changed)
    .map(lineOf);
  return { today: todays, next };
}

export const digestEmpty = (digest: Digest): boolean => digest.today.length === 0 && digest.next.length === 0;

/** Whether the e-mail of the morning goes on a day: a business day, from seven o'clock of Brasília to noon. */
export function digestHour(now: Date): { day: string; due: boolean } {
  const local = localOf(now.toISOString(), "America/Sao_Paulo");
  const hour = Number.parseInt(local.time.slice(0, 2), 10);
  return { day: local.day, due: isBusinessDay(local.day) && hour >= 7 && hour < 12 };
}
