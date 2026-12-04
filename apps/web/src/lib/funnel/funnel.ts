import { ORIGIN_KEY } from "@/lib/people/people";

/**
 * The Funil (migration 0336, M7's item E, the canvas "ONE · Funil, antes e depois" the operator agreed on 2026-12-04),
 * as pure rules: the reading of `firm_funnel` and `funnel_card_detail`, the board's columns, what each card says, the
 * origins' rates and the reading of the AI task that places a card at one of the firm's own stages.
 */

export const FUNNEL_TASK = "atendimento.funil";

export type FunnelAreaKind = "module" | "script" | "firm";
export type FunnelOutcome = "won" | "lost";
export type AutonomyMode = "auto" | "sampled" | "approval";

export type FunnelStage = {
  id: string;
  /** ONE's own stage (the module's or the script's); null for the firm's. */
  key: string | null;
  name: string;
  /** The firm's stage: when a card enters it. */
  rule: string | null;
};

export type FunnelSubject = {
  problem: string | null;
  airline: string | null;
  from: string | null;
  to: string | null;
  delayHours: number | null;
  /** The kind of case of an area's script. */
  kind: string | null;
};

export type FunnelMove = {
  byOne: boolean;
  who: string | null;
  /** How ONE moved it: by its record, by reading the conversation, or a suggestion a person took. */
  by: string | null;
  fromStageId: string | null;
  excerpt: string | null;
  at: string;
  undoable: boolean;
};

export type FunnelCard = {
  id: string;
  name: string;
  stageId: string;
  outcome: FunnelOutcome | null;
  subject: FunnelSubject;
  origin: string;
  originDetail: string | null;
  valueCents: number | null;
  valueBy: "one" | "person" | null;
  valueOf: "fees" | "claim" | null;
  lostReason: string | null;
  stageAt: string;
  closedAt: string | null;
  createdAt: string;
  conversationId: string | null;
  caseId: string | null;
  caseSeq: number | null;
  /** ONE attends the conversation now. */
  oneNow: boolean;
  /** Who of the firm has the conversation. */
  with: string | null;
  lastAt: string | null;
  lastDirection: "in" | "out" | null;
  suggested: { stageId: string; excerpt: string | null; at: string } | null;
  lastMove: FunnelMove | null;
};

export type FunnelNumbers = {
  open: number;
  openWithValue: number;
  openValueCents: number;
  leads: number;
  won: number;
  lost: number;
  alone: number;
};

export type FunnelOrigin = { origin: string; leads: number; qualified: number; cases: number };

export type Funnel = {
  month: string;
  areas: { id: string; name: string; module: boolean }[];
  area: { id: string; name: string; kind: FunnelAreaKind; proposed: boolean } | null;
  stages: FunnelStage[];
  cards: FunnelCard[];
  numbers: FunnelNumbers;
  origins: FunnelOrigin[];
  reasons: string[];
  firmReasons: { id: string; name: string }[];
  mode: AutonomyMode;
  may: { stages: boolean; move: boolean };
};

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
const cents = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(record) : []);

function subjectOf(raw: unknown): FunnelSubject {
  const row = record(raw);
  const delay = Number(row.atraso_horas);
  return {
    problem: text(row.problema),
    airline: text(row.companhia),
    from: text(row.origem),
    to: text(row.destino),
    delayHours: Number.isFinite(delay) && delay > 0 ? delay : null,
    kind: text(row.tipo),
  };
}

function moveOf(raw: unknown): FunnelMove | null {
  const row = record(raw);
  const at = text(row.at);
  if (!at) return null;
  return {
    byOne: row.by_one === true,
    who: text(row.who),
    by: text(row.by),
    fromStageId: text(row.from_stage_id),
    excerpt: text(row.excerpt),
    at,
    undoable: row.undoable === true,
  };
}

function cardOf(row: Record<string, unknown>): FunnelCard | null {
  const id = text(row.id);
  const stageId = text(row.stage_id);
  if (!id || !stageId) return null;
  const suggested = record(row.suggested);
  const suggestedStage = text(suggested.stage_id);
  const outcome = row.outcome === "won" || row.outcome === "lost" ? row.outcome : null;
  return {
    id,
    name: text(row.name) ?? "",
    stageId,
    outcome,
    subject: subjectOf(row.subject),
    origin: text(row.origin) ?? "other",
    originDetail: text(row.origin_detail),
    valueCents: cents(row.value_cents),
    valueBy: row.value_by === "one" || row.value_by === "person" ? row.value_by : null,
    valueOf: row.value_of === "fees" || row.value_of === "claim" ? row.value_of : null,
    lostReason: text(row.lost_reason),
    stageAt: text(row.stage_at) ?? "",
    closedAt: text(row.closed_at),
    createdAt: text(row.created_at) ?? "",
    conversationId: text(row.conversation_id),
    caseId: text(row.case_id),
    caseSeq: typeof row.case_seq === "number" ? row.case_seq : null,
    oneNow: row.one_now === true,
    with: text(row.with),
    lastAt: text(row.last_at),
    lastDirection: row.last_direction === "in" || row.last_direction === "out" ? row.last_direction : null,
    suggested: suggestedStage
      ? { stageId: suggestedStage, excerpt: text(suggested.excerpt), at: text(suggested.at) ?? "" }
      : null,
    lastMove: moveOf(row.last_move),
  };
}

/** The answer of `firm_funnel`, read; null when it is not one. */
export function funnelOf(raw: unknown): Funnel | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const month = text(row.month);
  if (!month || !Array.isArray(row.stages) || !Array.isArray(row.cards)) return null;
  const area = record(row.area);
  const areaId = text(area.id);
  const kind = area.kind === "module" || area.kind === "script" || area.kind === "firm" ? area.kind : null;
  const numbers = record(row.numbers);
  const may = record(row.may);
  const mode = row.mode === "auto" || row.mode === "sampled" || row.mode === "approval" ? row.mode : "auto";
  return {
    month,
    areas: list(row.areas).flatMap((item) => {
      const id = text(item.id);
      const name = text(item.name);
      return id && name ? [{ id, name, module: item.module === true }] : [];
    }),
    area: areaId && kind ? { id: areaId, name: text(area.name) ?? "", kind, proposed: area.proposed === true } : null,
    stages: list(row.stages).flatMap((item) => {
      const id = text(item.id);
      const name = text(item.name);
      return id && name ? [{ id, key: text(item.key), name, rule: text(item.rule) }] : [];
    }),
    cards: list(row.cards).flatMap((item) => {
      const card = cardOf(item);
      return card ? [card] : [];
    }),
    numbers: {
      open: count(numbers.open),
      openWithValue: count(numbers.open_with_value),
      openValueCents: count(numbers.open_value_cents),
      leads: count(numbers.leads),
      won: count(numbers.won),
      lost: count(numbers.lost),
      alone: count(numbers.alone),
    },
    origins: list(row.origins).flatMap((item) => {
      const origin = text(item.origin);
      return origin
        ? [{ origin, leads: count(item.leads), qualified: count(item.qualified), cases: count(item.cases) }]
        : [];
    }),
    reasons: Array.isArray(row.reasons) ? row.reasons.filter((item): item is string => typeof item === "string") : [],
    firmReasons: list(row.firm_reasons).flatMap((item) => {
      const id = text(item.id);
      const name = text(item.name);
      return id && name ? [{ id, name }] : [];
    }),
    mode,
    may: { stages: may.stages === true, move: may.move === true },
  };
}

export type FunnelEvent = {
  id: number;
  kind: string;
  at: string;
  byOne: boolean;
  who: string | null;
  from: string | null;
  to: string | null;
  excerpt: string | null;
  data: Record<string, unknown>;
};

export type FunnelTask = { id: string; title: string; dueOn: string | null; done: boolean; owner: string | null };

export type FunnelCardDetail = {
  id: string;
  name: string;
  area: string;
  areaId: string;
  kind: FunnelAreaKind;
  stage: string;
  stageId: string;
  outcome: FunnelOutcome | null;
  lostReason: string | null;
  subject: FunnelSubject;
  origin: string;
  originDetail: string | null;
  valueCents: number | null;
  valueBy: "one" | "person" | null;
  valueOf: "fees" | "claim" | null;
  createdAt: string;
  conversationId: string | null;
  personId: string | null;
  caseId: string | null;
  caseSeq: number | null;
  with: string | null;
  suggested: { stageId: string; stage: string; excerpt: string | null; at: string } | null;
  events: FunnelEvent[];
  tasks: FunnelTask[];
};

/** The answer of `funnel_card_detail`, read; null when it is not one. */
export function cardDetailOf(raw: unknown): FunnelCardDetail | null {
  const row = record(raw);
  const id = text(row.id);
  const kind = row.kind === "module" || row.kind === "script" || row.kind === "firm" ? row.kind : null;
  if (!id || !kind) return null;
  const suggested = record(row.suggested);
  const suggestedStage = text(suggested.stage_id);
  return {
    id,
    name: text(row.name) ?? "",
    area: text(row.area) ?? "",
    areaId: text(row.area_id) ?? "",
    kind,
    stage: text(row.stage) ?? "",
    stageId: text(row.stage_id) ?? "",
    outcome: row.outcome === "won" || row.outcome === "lost" ? row.outcome : null,
    lostReason: text(row.lost_reason),
    subject: subjectOf(row.subject),
    origin: text(row.origin) ?? "other",
    originDetail: text(row.origin_detail),
    valueCents: cents(row.value_cents),
    valueBy: row.value_by === "one" || row.value_by === "person" ? row.value_by : null,
    valueOf: row.value_of === "fees" || row.value_of === "claim" ? row.value_of : null,
    createdAt: text(row.created_at) ?? "",
    conversationId: text(row.conversation_id),
    personId: text(row.person_id),
    caseId: text(row.case_id),
    caseSeq: typeof row.case_seq === "number" ? row.case_seq : null,
    with: text(row.with),
    suggested: suggestedStage
      ? {
          stageId: suggestedStage,
          stage: text(suggested.stage) ?? "",
          excerpt: text(suggested.excerpt),
          at: text(suggested.at) ?? "",
        }
      : null,
    events: list(row.events).flatMap((item) => {
      const kindOf = text(item.kind);
      const at = text(item.at);
      return kindOf && at
        ? [
            {
              id: typeof item.id === "number" ? item.id : 0,
              kind: kindOf,
              at,
              byOne: item.by_one === true,
              who: text(item.who),
              from: text(item.from),
              to: text(item.to),
              excerpt: text(item.excerpt),
              data: record(item.data),
            },
          ]
        : [];
    }),
    tasks: list(row.tasks).flatMap((item) => {
      const taskId = text(item.id);
      const title = text(item.title);
      return taskId && title
        ? [{ id: taskId, title, dueOn: text(item.due_on), done: item.done === true, owner: text(item.owner) }]
        : [];
    }),
  };
}

/** The columns past the area's stages: the case opened and the card lost, fixed on every board. */
export const WON_COLUMN = "won";
export const LOST_COLUMN = "lost";

/** The column a card stands in. */
export function columnOf(card: Pick<FunnelCard, "outcome" | "stageId">): string {
  if (card.outcome === "won") return WON_COLUMN;
  if (card.outcome === "lost") return LOST_COLUMN;
  return card.stageId;
}

/** Whether a person moves the cards of this board: never in the module, whose stages ONE alone moves. */
export const peopleMove = (funnel: Pick<Funnel, "area" | "may">): boolean =>
  funnel.area !== null && funnel.area.kind !== "module" && funnel.may.move;

/** What the cards of a column add up to, in cents; null when none has a value (the lost never add up). */
export function columnSum(cards: readonly Pick<FunnelCard, "valueCents">[], column: string): number | null {
  if (column === LOST_COLUMN) return null;
  const valued = cards.filter((card) => card.valueCents !== null);
  return valued.length > 0 ? valued.reduce((sum, card) => sum + (card.valueCents ?? 0), 0) : null;
}

/** Reais with no cents, as the board says them ("R$ 1.150"). */
export const reais = (valueCents: number): string =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(
    valueCents / 100,
  );

/** The word of an origin in the catalog (the same as Pessoas'). */
export const originKey = (origin: string): string => ORIGIN_KEY[origin] ?? "people-origin-other";

/** Below this many leads an origin's rate says nothing (the canvas: "poucos para dizer"). */
export const ORIGIN_RATE_MIN = 5;

/** From lead to case, in whole percent; null with fewer than five leads. */
export function originRate(origin: Pick<FunnelOrigin, "leads" | "cases">): number | null {
  if (origin.leads < ORIGIN_RATE_MIN) return null;
  return Math.round((origin.cases / origin.leads) * 100);
}

/** The origins' total row. */
export function originsTotal(origins: readonly FunnelOrigin[]): FunnelOrigin {
  return origins.reduce(
    (total, origin) => ({
      origin: "total",
      leads: total.leads + origin.leads,
      qualified: total.qualified + origin.qualified,
      cases: total.cases + origin.cases,
    }),
    { origin: "total", leads: 0, qualified: 0, cases: 0 },
  );
}

/** The word of a problem a passenger told (the cases' words, and the change of a flight, which no case has). */
export function problemKey(problem: string): string {
  if (problem === "change") return "funil-problem-change";
  return `case-incident-${problem.replace(/_/g, "-")}`;
}

/**
 * What a card says under its name, as the catalog's key and its values: what it is about (the problem, the airline
 * and the route of a passenger's; the kind of case of an area's), or that the person did not say it yet.
 */
export type Line = { key: string; values?: Record<string, string | number> };

export function subjectLine(subject: FunnelSubject, kind: FunnelAreaKind): Line | null {
  if (kind === "module") {
    if (!subject.problem) return { key: "funil-card-no-problem" };
    return null;
  }
  return subject.kind ? null : { key: "funil-card-no-subject" };
}

/**
 * Where the card stands now, in one line: the case it became, why it was lost, a move ONE read with its words, who
 * moved it last, who has the conversation, or whose turn the conversation is.
 */
export function standingLine(card: FunnelCard, stages: readonly FunnelStage[]): Line | null {
  if (card.outcome === "won") {
    return card.caseSeq !== null
      ? { key: "funil-card-case", values: { seq: card.caseSeq } }
      : { key: "funil-card-case-no-seq" };
  }
  if (card.outcome === "lost")
    return card.lostReason ? { key: "funil-card-lost", values: { reason: card.lostReason } } : null;
  if (card.suggested) {
    const stage = stages.find((item) => item.id === card.suggested?.stageId);
    if (stage) return { key: "funil-card-suggested", values: { stage: stage.name } };
  }
  if (card.lastMove?.byOne && card.lastMove.by === "reading" && card.lastMove.excerpt) {
    return { key: "funil-card-read", values: { excerpt: card.lastMove.excerpt } };
  }
  if (card.lastMove && !card.lastMove.byOne && card.lastMove.who) {
    return { key: "funil-card-moved-by", values: { who: card.lastMove.who, at: card.lastMove.at } };
  }
  if (card.with) return { key: "funil-card-with", values: { who: card.with } };
  if (card.lastDirection === "out" && card.lastAt) return { key: "funil-card-waiting", values: { at: card.lastAt } };
  if (card.lastDirection === "in" && card.lastAt) {
    return { key: card.oneNow ? "funil-card-wrote-one" : "funil-card-wrote", values: { at: card.lastAt } };
  }
  return null;
}

/**
 * The reading of the AI task `atendimento.funil`: the key of a stage it was offered (`e1`, `e2`, … in the order given)
 * and the excerpt that shows it. Anything else (an unknown key, a stage with no excerpt, a malformed answer) is a
 * reading of nothing: ONE never moves a card on words it cannot show.
 */
export function readFunnelOutput(
  raw: unknown,
  candidates: readonly { id: string }[],
): { stageId: string; excerpt: string } | null {
  const row = record(raw);
  const key = text(row.etapa);
  const excerpt = text(row.trecho);
  if (!key || !excerpt) return null;
  const match = /^e(\d{1,2})$/.exec(key);
  if (!match) return null;
  const stage = candidates[Number(match[1]) - 1];
  return stage ? { stageId: stage.id, excerpt: excerpt.slice(0, 200) } : null;
}

/** The key the AI task reads a candidate stage by. */
export const candidateKey = (index: number): string => `e${index + 1}`;

/** The month of the address (`?mes=2026-12`), or null for the current one. */
export function monthOf(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return null;
  return `${value}-01`;
}

/** How long ago a moment was, as the board says it: "agora", "há 12 min", "há 2 h", "ontem", "02/12". */
export function whenOf(iso: string | null, now: Date, timeZone = "America/Sao_Paulo"): Line | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const minutes = Math.max(0, Math.floor((now.getTime() - at.getTime()) / 60_000));
  if (minutes < 1) return { key: "funil-when-now" };
  if (minutes < 60) return { key: "funil-when-minutes", values: { n: minutes } };
  const day = (moment: Date) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(moment);
  if (day(at) === day(now)) return { key: "funil-when-hours", values: { n: Math.floor(minutes / 60) } };
  if (day(at) === day(new Date(now.getTime() - 86_400_000))) return { key: "funil-when-yesterday" };
  return {
    key: "funil-when-day",
    values: { day: new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone }).format(at) },
  };
}

/** The months a person may look back at, newest first, as the address writes them ("2026-12"). */
export function recentMonths(now: Date, count = 12, timeZone = "America/Sao_Paulo"): string[] {
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  return Array.from({ length: count }, (_, index) => {
    const total = year * 12 + (month - 1) - index;
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
  });
}
