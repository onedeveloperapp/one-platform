import { type CalendarDayRow, calendarOf, type CalendarYearRow } from "@/lib/deadlines/deadlines";
import { popTaskDay, readPopOffset } from "@flyee/rules/tasks";

/**
 * The firm's tasks and its procedures (migration 0320, item I of M7), as the screens read them: a task's card, the
 * board's columns, a POP and its steps, and the days a POP's tasks fall on, counted by the rule
 * (`@flyee/rules/tasks`) over the court's calendar. Pure: nothing here reads or writes.
 */

export const TASK_STAGES = ["todo", "doing", "review", "done"] as const;
export type TaskStage = (typeof TASK_STAGES)[number];
export const isTaskStage = (value: unknown): value is TaskStage => (TASK_STAGES as readonly unknown[]).includes(value);

export const TASK_ORIGINS = ["case", "conversation", "opportunity", "internal"] as const;
export type TaskOrigin = (typeof TASK_ORIGINS)[number];

export const TASK_VIEWS = ["all", "mine", "late", "week", "one"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];
export const isTaskView = (value: unknown): value is TaskView => (TASK_VIEWS as readonly unknown[]).includes(value);

export const POP_TRIGGERS = ["deadline", "case_opened", "admission", "exit", "manual"] as const;
export type PopTrigger = (typeof POP_TRIGGERS)[number];
export const isPopTrigger = (value: unknown): value is PopTrigger =>
  (POP_TRIGGERS as readonly unknown[]).includes(value);

export const POP_WHO = ["responsible", "case_lawyer", "function", "person", "applier", "one"] as const;
export type PopWho = (typeof POP_WHO)[number];

export const FIRM_FUNCTIONS = ["socio", "advogado", "controladoria", "atendimento"] as const;
export type FirmFunction = (typeof FIRM_FUNCTIONS)[number];

export type TaskColumn = { id: string; name: string; stage: TaskStage; position: number };

export type TaskCard = {
  id: string;
  title: string;
  columnId: string;
  position: number;
  ownerId: string | null;
  ownerName: string | null;
  byOne: boolean;
  dueOn: string | null;
  origin: TaskOrigin;
  caseId: string | null;
  caseSeq: number | null;
  caseLabel: string | null;
  isTest: boolean;
  conversationId: string | null;
  conversationLabel: string | null;
  opportunityLabel: string | null;
  popName: string | null;
  stepPosition: number | null;
  steps: number | null;
  offsetCode: string | null;
  waitsFor: string | null;
  waitsOpen: boolean;
  deadlineId: string | null;
  checklistTotal: number;
  checklistDone: number;
  comments: number;
  doneAt: string | null;
  oneSince: string | null;
};

export type PopStep = {
  title: string;
  offset: string;
  who: PopWho;
  function?: FirmFunction | null;
  user?: string | null;
  one_work?: "piece" | null;
  checklist?: string[];
  after?: number | null;
};

export type Pop = {
  id: string;
  name: string;
  trigger: PopTrigger;
  acts: string[];
  steps: PopStep[];
  archivedAt: string | null;
  archiveReason: string | null;
  runs: number;
  cases: number;
};

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** A task's card as the database answers it (`task_card`), or null when it is none. */
export function readTaskCard(row: unknown): TaskCard | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const id = text(r.id);
  const title = text(r.title);
  const columnId = text(r.column_id);
  if (!id || !title || !columnId) return null;
  const origin = (TASK_ORIGINS as readonly unknown[]).includes(r.origin) ? (r.origin as TaskOrigin) : "internal";
  return {
    id,
    title,
    columnId,
    position: number(r.position) ?? 0,
    ownerId: text(r.owner_id),
    ownerName: text(r.owner_name),
    byOne: r.by_one === true,
    dueOn: text(r.due_on),
    origin,
    caseId: text(r.case_id),
    caseSeq: number(r.case_seq),
    caseLabel: text(r.case_label),
    isTest: r.is_test === true,
    conversationId: text(r.conversation_id),
    conversationLabel: text(r.conversation_label),
    opportunityLabel: text(r.opportunity_label),
    popName: text(r.pop_name),
    stepPosition: number(r.step_position),
    steps: number(r.steps),
    offsetCode: text(r.offset_code),
    waitsFor: text(r.waits_for),
    waitsOpen: r.waits_open === true,
    deadlineId: text(r.deadline_id),
    checklistTotal: number(r.checklist_total) ?? 0,
    checklistDone: number(r.checklist_done) ?? 0,
    comments: number(r.comments) ?? 0,
    doneAt: text(r.done_at),
    oneSince: text(r.one_since),
  };
}

export const readTaskCards = (rows: unknown): TaskCard[] =>
  Array.isArray(rows) ? rows.map(readTaskCard).filter((card): card is TaskCard => card !== null) : [];

export function readTaskColumns(rows: unknown): TaskColumn[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row): TaskColumn[] => {
    const r = (row ?? {}) as Record<string, unknown>;
    const id = text(r.id);
    const name = text(r.name);
    return id && name && isTaskStage(r.stage) ? [{ id, name, stage: r.stage, position: number(r.position) ?? 0 }] : [];
  });
}

function readStep(value: unknown): PopStep | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  const title = text(r.title);
  const offset = text(r.offset);
  if (!title || !offset || !(POP_WHO as readonly unknown[]).includes(r.who)) return null;
  return {
    title,
    offset,
    who: r.who as PopWho,
    function: (FIRM_FUNCTIONS as readonly unknown[]).includes(r.function) ? (r.function as FirmFunction) : null,
    user: text(r.user),
    one_work: r.one_work === "piece" ? "piece" : null,
    checklist: Array.isArray(r.checklist) ? r.checklist.filter((item): item is string => typeof item === "string") : [],
    after: number(r.after),
  };
}

export const readPopSteps = (rows: unknown): PopStep[] =>
  Array.isArray(rows) ? rows.map(readStep).filter((step): step is PopStep => step !== null) : [];

export function readPop(row: unknown): Pop | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const id = text(r.id);
  const name = text(r.name);
  if (!id || !name || !isPopTrigger(r.trigger)) return null;
  return {
    id,
    name,
    trigger: r.trigger,
    acts: Array.isArray(r.acts) ? r.acts.filter((act): act is string => typeof act === "string") : [],
    steps: readPopSteps(r.steps),
    archivedAt: text(r.archived_at),
    archiveReason: text(r.archive_reason),
    runs: number(r.runs) ?? 0,
    cases: number(r.cases) ?? 0,
  };
}

/** Whole days from one day to another ('YYYY-MM-DD'), counted on the calendar. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86_400_000) : 0;
}

/** Where a task's day stands for a person: late by some days, today, tomorrow, within the week, later, or none. */
export type TaskDue =
  | { kind: "late"; days: number }
  | { kind: "today" }
  | { kind: "tomorrow" }
  | { kind: "soon"; day: string }
  | { kind: "later"; day: string }
  | null;

export function taskDue(card: Pick<TaskCard, "dueOn" | "doneAt" | "byOne">, today: string): TaskDue {
  if (!card.dueOn || card.doneAt) return null;
  const days = daysBetween(today, card.dueOn);
  // ONE's own task is never late for a person: it moves with ONE's work.
  if (days < 0) return card.byOne ? { kind: "later", day: card.dueOn } : { kind: "late", days: -days };
  if (days === 0) return { kind: "today" };
  if (days === 1) return { kind: "tomorrow" };
  return days <= 6 ? { kind: "soon", day: card.dueOn } : { kind: "later", day: card.dueOn };
}

/** The place and the calendar a POP's days are counted on, as the database answers them. */
export type PopPlace = {
  place: { proceeding_kind: string | null; system: string | null; comarca: string | null } | null;
  years?: CalendarYearRow[] | null;
  days_off?: CalendarDayRow[] | null;
};

export type PopDay = {
  day: string | null;
  passed: { day: string; label: string }[];
  afterEnd: boolean;
  moved: boolean;
};

/**
 * The day of each step of a POP for an event (`tarefa-v1`): D+N from its first day, D-N back from its last, working
 * days over the court's calendar at the lawsuit's place (an internal event has no place: weekends and national
 * holidays only), never before `notBefore`. A step whose code cannot be read has no day.
 */
export function popDays(
  steps: readonly PopStep[],
  event: { startsOn: string; endsOn: string; notBefore?: string | null },
  where: PopPlace | null,
): PopDay[] {
  const calendar = calendarOf(where?.years ?? [], where?.days_off ?? []);
  const place = {
    proceedingKind: where?.place?.proceeding_kind ?? null,
    system: where?.place?.system ?? null,
    comarca: where?.place?.comarca ?? null,
  };
  return steps.map((step) => {
    const offset = readPopOffset(step.offset);
    if (!offset) return { day: null, passed: [], afterEnd: false, moved: false };
    const outcome = popTaskDay(event, offset, calendar, place);
    return outcome.ok
      ? {
          day: outcome.result.day,
          passed: outcome.result.passed,
          afterEnd: outcome.result.afterEnd,
          moved: outcome.result.moved,
        }
      : { day: null, passed: [], afterEnd: false, moved: false };
  });
}

/** Names that a comment's text writes with @, matched to the firm's people by their whole name. */
export function mentionsIn(body: string, people: readonly { id: string; name: string }[]): string[] {
  const lower = body.toLocaleLowerCase("pt-BR");
  return people
    .filter((person) => person.name.trim().length > 1 && lower.includes(`@${person.name.toLocaleLowerCase("pt-BR")}`))
    .map((person) => person.id);
}
