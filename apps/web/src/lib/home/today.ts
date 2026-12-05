import type { ChronologyDay } from "@/lib/cases/chronology";
import type { ConversationCalled } from "@/lib/firm/pending";
import { type PublicationAck, readPublicationAcks } from "@/lib/firm/publication-acks";
import { kindLabelKey } from "@/lib/one-work/work";
import { ORIGIN_KEY } from "@/lib/people/people";

/**
 * The Hoje on the home (M7, item C; the canvas the owner approved on 2026-12-04): the numbers of a period beside the
 * same span before, who waits for the team, the week's cards, what ONE did one act at a time, what waits in Equipe and
 * the window of "Resumir a noite". Pure: the database counts (migration 0332), this reads and says.
 */

/** Words of the `product` namespace with their values. */
export type Said = { key: string; values?: Record<string, string | number> };

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const whole = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
};
const wholeOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;

// ---------- The period ----------

/** The periods of the numbers, in the address (`?periodo=`): seven days unless the person chose another. */
export const HOME_PERIODS = ["hoje", "7-dias", "30-dias"] as const;
export type HomePeriod = (typeof HOME_PERIODS)[number];
export const DEFAULT_PERIOD: HomePeriod = "7-dias";

export const homePeriodOf = (value: unknown): HomePeriod =>
  (HOME_PERIODS as readonly unknown[]).includes(value) ? (value as HomePeriod) : DEFAULT_PERIOD;

/** Brasília keeps three hours behind UTC all year since 2019. */
const BRASILIA_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;

/** The start of the day in Brasília that holds the moment. */
export function brasiliaMidnight(now: Date): Date {
  const local = now.getTime() - BRASILIA_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS + BRASILIA_MS);
}

/**
 * The span the numbers count, and how far back the span compared with lies: today from midnight against yesterday up
 * to the same hour, seven days against the seven before, thirty against the thirty before. Never a few days against a
 * whole month.
 */
export function periodWindow(period: HomePeriod, now: Date): { from: Date; to: Date; backDays: number } {
  if (period === "hoje") return { from: brasiliaMidnight(now), to: now, backDays: 1 };
  const days = period === "30-dias" ? 30 : 7;
  return { from: new Date(now.getTime() - days * DAY_MS), to: now, backDays: days };
}

// ---------- The numbers ----------

export type SpanCount = { now: number; before: number };
export type SpanSeconds = { now: number | null; before: number | null };
export type ChannelCount = { key: string; label: string; count: number };

export type HomeNumbers = {
  /** Conversations with an answer, ONE's or the team's: one conversation answered ten times is one. */
  conversations: SpanCount;
  /** The median seconds ONE took to answer; null with no answer in the span. */
  oneSeconds: SpanSeconds;
  /** The median seconds the team took to answer, the firm's, never a person's. */
  teamSeconds: SpanSeconds;
  /** The conversations that wait for a person of the firm now. */
  teamWaiting: number;
  /**
   * The meetings with a lawyer booked in the span (0346), never one called off; null when the database does not say
   * them, and then never drawn as zero.
   */
  meetings: SpanCount | null;
  /** The people the firm came to know who got in touch, by the channel they came by, the largest first. */
  leads: SpanCount & { channels: ChannelCount[] };
};

/** The words of a channel: the origins as Pessoas names them, and who only talked to the firm. */
export const channelLabelKey = (key: string): string =>
  key === "none" ? "home-channel-conversation" : (ORIGIN_KEY[key] ?? ORIGIN_KEY.other);

export function homeNumbersOf(raw: unknown): HomeNumbers | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const answer = raw as Record<string, unknown>;
  const span = (value: unknown): SpanCount => ({ now: whole(record(value).now), before: whole(record(value).before) });
  const seconds = (value: unknown): SpanSeconds => ({
    now: wholeOrNull(record(value).now),
    before: wholeOrNull(record(value).before),
  });
  const leads = record(answer.leads);
  return {
    conversations: span(answer.conversations),
    oneSeconds: seconds(answer.one_seconds),
    teamSeconds: seconds(answer.team_seconds),
    teamWaiting: whole(answer.team_waiting),
    meetings: answer.meetings && typeof answer.meetings === "object" ? span(answer.meetings) : null,
    leads: {
      ...span(leads),
      channels: Object.entries(record(leads.channels))
        .map(([key, count]) => ({ key, label: channelLabelKey(key), count: whole(count) }))
        .filter((channel) => channel.count > 0)
        .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)),
    },
  };
}

/** A span of time as people read it: "38 s", "22 min", "1 h 05 min". */
export function durationSaid(seconds: number): Said {
  const value = Math.max(Math.round(seconds), 0);
  if (value < 60) return { key: "home-duration-seconds", values: { count: value } };
  const minutes = Math.round(value / 60);
  if (minutes < 60) return { key: "home-duration-minutes", values: { count: minutes } };
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0
    ? { key: "home-duration-hours", values: { hours } }
    : { key: "home-duration-hours-minutes", values: { hours, minutes: String(rest).padStart(2, "0") } };
}

/**
 * How a time to answer moved, in its own unit ("-4 s", "+6 min"): faster is the move hoped for. Null when either span
 * had no answer, or nothing moved.
 */
export function durationMove(span: SpanSeconds): { sign: "+" | "-"; amount: Said; hoped: boolean } | null {
  if (span.now === null || span.before === null) return null;
  const difference = span.now - span.before;
  const amount = durationSaid(Math.abs(difference));
  // A change that rounds to nothing in the unit said is no move.
  if (Object.values(amount.values ?? {}).every((part) => Number(part) === 0)) return null;
  return { sign: difference > 0 ? "+" : "-", amount, hoped: difference < 0 };
}

// ---------- Who waits for the team ----------

/**
 * The conversations that wait for a person of the firm now (0332, by the attendance screen's "Esperando você"; a
 * meeting held and not decided too, 0352): the lines of the center, and how many.
 */
export function teamWaitsOf(raw: unknown): { items: ConversationCalled[]; total: number } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const answer = raw as Record<string, unknown>;
  if (!Array.isArray(answer.items)) return null;
  return {
    items: answer.items.flatMap((item) => {
      const row = record(item);
      const conversationId = text(row.conversation_id);
      if (!conversationId) return [];
      return [
        {
          conversationId,
          contact: text(row.contact) ?? "",
          reason: text(row.reason) ?? "",
          since: text(row.since),
          late: row.late === true,
          approval: row.approval === true,
          meetingId: text(row.meeting_id),
          caseId: text(row.case_id),
          caseSeq: typeof row.case_seq === "number" ? row.case_seq : null,
        },
      ];
    }),
    total: whole(answer.total),
  };
}

// ---------- The week's cards ----------

export type WeekDeadline = {
  deadlineId: string;
  title: string;
  caseId: string | null;
  seq: number | null;
  test: boolean;
  day: string;
};

export type HomeWeek = {
  deadlines: { total: number; first: WeekDeadline[] };
  /**
   * What ONE read in the last seven days, how many wait for a lawyer's awareness, how many of those wait for the person
   * who reads (the rule of the center: the controladoria all, a lawyer theirs, a partner theirs and the unaddressed),
   * and the first of them, to name them.
   */
  publications: { read: number; owed: number; owedMine: number; items: PublicationAck[] };
};

export function homeWeekOf(raw: unknown): HomeWeek | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const answer = raw as Record<string, unknown>;
  const deadlines = record(answer.deadlines);
  const publications = record(answer.publications);
  const owed = whole(publications.owed);
  return {
    deadlines: {
      total: whole(deadlines.total),
      first: (Array.isArray(deadlines.first) ? deadlines.first : []).flatMap((item) => {
        const row = record(item);
        const deadlineId = text(row.deadline_id);
        const title = text(row.title);
        const day = text(row.day);
        return deadlineId && title && day
          ? [
              {
                deadlineId,
                title,
                caseId: text(row.case_id),
                seq: typeof row.seq === "number" ? row.seq : null,
                test: row.test === true,
                day,
              },
            ]
          : [];
      }),
    },
    publications: {
      read: whole(publications.read),
      owed,
      owedMine: Math.min(whole(publications.owed_mine), owed),
      // The items have the shape of the awareness owed (0104): read by its own reader, so whose they are is one rule.
      items: readPublicationAcks({ items: publications.items ?? [], total: owed, late: 0 })?.items ?? [],
    },
  };
}

/** "Sex 04", a day of the week's card. */
export function weekDayLabel(day: string): { weekday: number; date: string } {
  const at = new Date(`${day}T12:00:00Z`);
  return { weekday: at.getUTCDay(), date: day.slice(8, 10) };
}

// ---------- What ONE did ----------

export type OneAct = { kind: string; at: string; caseId: string | null; seq: number | null; test: boolean };

export type OneTimeline = {
  /** The latest acts, the latest first (at most forty). */
  items: OneAct[];
  /** Every act of the span. */
  total: number;
  /** Every act of the span by its kind, however many the items show. */
  kinds: Record<string, number>;
};

export function oneTimelineOf(raw: unknown): OneTimeline | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const answer = raw as Record<string, unknown>;
  if (!Array.isArray(answer.items)) return null;
  return {
    items: answer.items.flatMap((item) => {
      const row = record(item);
      const kind = text(row.kind);
      const at = text(row.at);
      return kind && at && !Number.isNaN(Date.parse(at))
        ? [
            {
              kind,
              at,
              caseId: text(row.case_id),
              seq: typeof row.seq === "number" ? row.seq : null,
              test: row.test === true,
            },
          ]
        : [];
    }),
    total: whole(answer.total),
    kinds: Object.fromEntries(
      Object.entries(record(answer.kinds))
        .map(([kind, count]) => [kind, whole(count)] as const)
        .filter(([, count]) => count > 0),
    ),
  };
}

/** One line of the timeline: one act, or the same kind done again and again on end, with the latest moment. */
export type TimelineLine = { kind: string; at: string; count: number; seq: number | null; test: boolean };

/**
 * The acts as lines, the latest first: the same kind of work done one after another is one line with how many times
 * (ONE answering nine conversations in a row is one line, never nine), and its case only when it is one act.
 */
export function timelineLines(acts: readonly OneAct[], shown: number): TimelineLine[] {
  const lines: TimelineLine[] = [];
  for (const act of acts) {
    const last = lines[lines.length - 1];
    if (last && last.kind === act.kind && brasiliaDay(last.at) === brasiliaDay(act.at)) {
      last.count += 1;
      if (last.seq !== act.seq) last.seq = null;
      last.test = last.test && act.test;
      continue;
    }
    if (lines.length === shown) break;
    lines.push({ kind: act.kind, at: act.at, count: 1, seq: act.seq, test: act.test });
  }
  return lines;
}

const brasiliaDay = (at: string): string => new Date(Date.parse(at) - BRASILIA_MS).toISOString().slice(0, 10);

/** The moment of a line in Brasília: "08:02". */
export const brasiliaTime = (at: string): string => new Date(Date.parse(at) - BRASILIA_MS).toISOString().slice(11, 16);

/**
 * The words of each line: what kind of work (`kind`, the key of its name on "Trabalho do ONE", said into `{kind}`), how
 * many times or of which case.
 */
export function lineSaid(line: TimelineLine): Said & { kind: string } {
  const kind = kindLabelKey(line.kind);
  if (line.count > 1) return { key: "home-one-line-many", values: { count: line.count }, kind };
  if (line.seq !== null) return { key: "home-one-line-case", values: { seq: line.seq }, kind };
  return { key: "home-one-line", kind };
}

/**
 * The lines in days for the timeline (`ChronologyTimeline`): today and yesterday by name, the rest by their date, each
 * line with its moment.
 */
export function timelineDays(
  lines: readonly TimelineLine[],
  now: Date,
  say: (line: TimelineLine) => string,
  dayWords: { today: string; yesterday: string },
): ChronologyDay[] {
  const today = brasiliaDay(now.toISOString());
  const yesterday = brasiliaDay(new Date(now.getTime() - DAY_MS).toISOString());
  const days: ChronologyDay[] = [];
  for (const line of lines) {
    const day = brasiliaDay(line.at);
    const label =
      day === today ? dayWords.today : day === yesterday ? dayWords.yesterday : day.split("-").reverse().join("/");
    const event = { time: brasiliaTime(line.at), marked: true, text: say(line), record: false };
    const current = days[days.length - 1];
    if (current && current.day === label) current.events.push(event);
    else days.push({ day: label, events: [event] });
  }
  return days;
}

// ---------- The night ----------

/** The hour a working day ends, for the summary of the night. */
const NIGHT_HOUR = 19;

/**
 * Where "the night" of the summary starts: 19:00 in Brasília of the last working day (Monday to Friday) before the
 * moment. On a Monday morning, the Friday's; at 21:00 of a Tuesday, that Tuesday's.
 */
export function nightStart(now: Date): Date {
  const midnight = brasiliaMidnight(now).getTime();
  for (let back = 0; back < 8; back += 1) {
    const day = midnight - back * DAY_MS;
    const weekday = new Date(day - BRASILIA_MS + 12 * 3_600_000).getUTCDay();
    const start = day + NIGHT_HOUR * 3_600_000;
    if (weekday !== 0 && weekday !== 6 && start <= now.getTime()) return new Date(start);
  }
  return new Date(now.getTime() - DAY_MS);
}

/** What the summary is written around, every number the system's (task `inicio.resumo_noite`, 0332). */
export type NightFacts = {
  from: string;
  to: string;
  conversations: number;
  oneSeconds: number | null;
  teamWaiting: number;
  called: { name: string | null; reason: string | null }[];
  work: { what: string; times: number }[];
  leads: number;
  channels: { channel: string; count: number }[];
  /** Publications ONE read in the DJEN in the night. */
  publicationsRead: number;
  /** Publications that wait for this person's awareness now. */
  publicationsOwed: number;
  waiting: number;
  late: number;
};

/** The input of the task, in the words the instructions use. */
export function nightInput(facts: NightFacts): Record<string, unknown> {
  return {
    janela: { de: facts.from, ate: facts.to },
    conversas_atendidas: facts.conversations,
    mediana_resposta_one_segundos: facts.oneSeconds,
    esperam_a_equipe_agora: facts.teamWaiting,
    pediram_uma_pessoa: facts.called.map((item) => ({ nome: item.name, motivo: item.reason })),
    trabalho_do_one: facts.work.map((item) => ({ o_que: item.what, vezes: item.times })),
    leads_novos: facts.leads,
    leads_por_canal: facts.channels.map((item) => ({ canal: item.channel, quantos: item.count })),
    publicacoes_lidas: facts.publicationsRead,
    publicacoes_pedem_sua_ciencia_agora: facts.publicationsOwed,
    esperam_voce: facts.waiting,
    atrasadas: facts.late,
  };
}

/** The paragraphs ONE wrote: at most four, each trimmed and cut at a sane length; an answer with none is no summary. */
export function nightParagraphs(output: unknown): string[] {
  const list = record(output).paragrafos;
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item !== "")
    .slice(0, 4)
    .map((item) => (item.length > 600 ? `${item.slice(0, 597)}...` : item));
}
