"use server";

import { revalidatePath } from "next/cache";

import { todayInBrasilia } from "@/lib/deadlines/deadlines";
import { getMemberContext } from "@/lib/member/context";
import { notifyLocalized } from "@/lib/notifications";
import { applyCaseOpeningOf } from "@/lib/tasks/pops-work";
import { type PopProposal, proposalsFor } from "@/lib/tasks/proposals";
import { isPopTrigger, popDays, type PopPlace, type PopStep, type PopTrigger, readPopSteps } from "@/lib/tasks/tasks";
import { isSupportVisit } from "@/lib/whatsapp/session";
import { createServiceClient } from "@flyee/auth/service";

/**
 * What a person of the firm does with its tasks and its POPs (migration 0320). Every rule is the database's: the firm,
 * who may write what, ONE's own task never moved by hand, the audit. A POP's days are counted here, in the backend,
 * by the rule (`@flyee/rules/tasks`), and handed to the database with the POP.
 */

export type TaskResult = { ok: true; code: string; id?: string } | { ok: false; code: string; field?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function firm() {
  const context = await getMemberContext();
  return context?.firm ? context : null;
}

/** A database answer as this file's result: `{ok, code, ...}`, or the failure a support visit or anything else is. */
function answerOf(data: unknown, error: { message: string } | null): TaskResult {
  if (error) {
    return { ok: false, code: error.message.includes("support_session") ? "not_allowed_in_support_session" : "failed" };
  }
  const answer = (data ?? {}) as { ok?: boolean; code?: string; id?: string; field?: string };
  if (answer.ok !== true) return { ok: false, code: answer.code ?? "failed", field: answer.field };
  return { ok: true, code: answer.code ?? "saved", id: answer.id };
}

const refresh = (caseId?: string | null) => {
  revalidatePath("/tarefas");
  if (caseId && UUID.test(caseId)) revalidatePath(`/casos/${caseId}`);
};

export type TaskInput = {
  taskId?: string | null;
  title?: string;
  notes?: string | null;
  ownerId?: string | null;
  dueOn?: string | null;
  columnId?: string;
  origin?: "case" | "conversation" | "opportunity" | "internal";
  caseId?: string | null;
  conversationId?: string | null;
  opportunityId?: string | null;
  opportunityLabel?: string | null;
  checklist?: string[];
};

/** Writes a task: a new one with where it came from, or a change of the fields given. */
export async function saveTask(input: TaskInput): Promise<TaskResult> {
  const context = await firm();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if (input.taskId && !UUID.test(input.taskId)) return { ok: false, code: "not_found" };
  const fields: Record<string, unknown> = {};
  if (input.title !== undefined) fields.title = String(input.title).slice(0, 400);
  if (input.notes !== undefined) fields.notes = input.notes === null ? null : String(input.notes).slice(0, 5000);
  if (input.ownerId !== undefined) {
    if (input.ownerId !== null && !UUID.test(input.ownerId))
      return { ok: false, code: "invalid_data", field: "owner_id" };
    fields.owner_id = input.ownerId;
  }
  if (input.dueOn !== undefined) {
    if (input.dueOn !== null && !DAY.test(input.dueOn)) return { ok: false, code: "invalid_data", field: "due_on" };
    fields.due_on = input.dueOn;
  }
  if (input.columnId !== undefined) {
    if (!UUID.test(input.columnId)) return { ok: false, code: "invalid_data", field: "column_id" };
    fields.column_id = input.columnId;
  }
  if (!input.taskId) {
    fields.origin = input.origin ?? "internal";
    if (input.caseId) fields.case_id = input.caseId;
    if (input.conversationId) fields.conversation_id = input.conversationId;
    if (input.opportunityId) fields.opportunity_id = input.opportunityId;
    if (input.opportunityLabel) fields.opportunity_label = String(input.opportunityLabel).slice(0, 200);
    if (Array.isArray(input.checklist)) {
      fields.checklist = input.checklist.map((item) => String(item).slice(0, 300)).slice(0, 30);
    }
  }
  const { data, error } = await context.supabase.rpc("save_task", {
    target_org: context.firm.id,
    target_task: input.taskId ?? null,
    target_fields: fields,
  });
  const result = answerOf(data, error);
  if (result.ok) refresh(input.caseId);
  return result;
}

/** Moves a task to a column, before another task of it or at its end. */
export async function moveTask(input: {
  taskId: string;
  columnId: string;
  beforeId?: string | null;
}): Promise<TaskResult> {
  const context = await firm();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if (!UUID.test(input.taskId) || !UUID.test(input.columnId)) return { ok: false, code: "not_found" };
  if (input.beforeId && !UUID.test(input.beforeId)) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("move_task", {
    target_task: input.taskId,
    target_column: input.columnId,
    target_before: input.beforeId ?? null,
  });
  const result = answerOf(data, error);
  if (result.ok) refresh();
  return result;
}

/** Marks a task done, or open again. */
export async function markTaskDone(input: {
  taskId: string;
  done: boolean;
  caseId?: string | null;
}): Promise<TaskResult> {
  const context = await firm();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if (!UUID.test(input.taskId)) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("mark_task_done", {
    target_task: input.taskId,
    target_done: input.done === true,
  });
  const result = answerOf(data, error);
  if (result.ok) refresh(input.caseId);
  return result;
}

/** Takes a task away: who created it, who it is of, or who decides for the firm. */
export async function deleteTask(input: { taskId: string; caseId?: string | null }): Promise<TaskResult> {
  const context = await firm();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if (!UUID.test(input.taskId)) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("delete_task", { target_task: input.taskId });
  const result = answerOf(data, error);
  if (result.ok) refresh(input.caseId);
  return result;
}

/** Adds, ticks, renames or takes away an item of a task's checklist. */
export async function saveChecklistItem(input: {
  taskId: string;
  itemId?: string | null;
  text?: string | null;
  done?: boolean | null;
  remove?: boolean;
}): Promise<TaskResult> {
  const context = await firm();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if (!UUID.test(input.taskId) || (input.itemId && !UUID.test(input.itemId))) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("save_task_checklist_item", {
    target_task: input.taskId,
    target_item: input.itemId ?? null,
    target_text: input.text === undefined ? null : input.text === null ? null : String(input.text).slice(0, 300),
    target_done: input.done ?? null,
    target_remove: input.remove === true,
  });
  return answerOf(data, error);
}

/**
 * Comments a task, naming colleagues: each colleague the database says is of the firm is told by the bell, with the
 * task's name and a way to it.
 */
export async function addTaskComment(input: { taskId: string; body: string; mentions: string[] }): Promise<TaskResult> {
  const context = await firm();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if (!UUID.test(input.taskId)) return { ok: false, code: "not_found" };
  const mentions = (input.mentions ?? []).filter((id) => UUID.test(id)).slice(0, 20);
  const { data, error } = await context.supabase.rpc("add_task_comment", {
    target_task: input.taskId,
    target_body: String(input.body ?? "").slice(0, 2500),
    target_mentions: mentions,
  });
  const result = answerOf(data, error);
  if (!result.ok) return result;
  const answer = (data ?? {}) as { mentions?: string[]; title?: string; id?: string };
  const named = (answer.mentions ?? []).filter((id) => UUID.test(id));
  if (named.length > 0) {
    const who = context.profile.displayName || context.email.split("@")[0] || "";
    await notifyLocalized(named, (copy) => copy.taskMention(who, answer.title ?? ""), {
      type: "team",
      href: `/tarefas?tarefa=${input.taskId}`,
      sourceKey: `task-comment:${answer.id ?? input.taskId}`,
    }).catch(() => null);
  }
  return result;
}

/** Who decides for the firm writes the board's columns. */
export async function saveTaskColumns(input: {
  columns: { id?: string | null; name: string; stage: string }[];
}): Promise<TaskResult> {
  const context = await firm();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  const columns = (input.columns ?? []).slice(0, 10).map((column) => ({
    id: column.id && UUID.test(column.id) ? column.id : null,
    name: String(column.name ?? "").slice(0, 80),
    stage: String(column.stage ?? ""),
  }));
  const { data, error } = await context.supabase.rpc("save_task_columns", {
    target_org: context.firm.id,
    target_columns: columns,
  });
  const result = answerOf(data, error);
  if (result.ok) refresh();
  return result;
}

/** Writes a POP: a new one, or a change, which never changes the tasks it already made. */
export async function savePop(input: {
  popId?: string | null;
  name: string;
  trigger: PopTrigger;
  acts: string[];
  steps: PopStep[];
}): Promise<TaskResult> {
  const context = await firm();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if (input.popId && !UUID.test(input.popId)) return { ok: false, code: "not_found" };
  if (!isPopTrigger(input.trigger)) return { ok: false, code: "invalid_data", field: "trigger" };
  const steps = readPopSteps(input.steps)
    .slice(0, 30)
    .map((step) => ({
      title: step.title.slice(0, 200),
      offset: step.offset,
      who: step.who,
      ...(step.who === "function" ? { function: step.function } : {}),
      ...(step.who === "person" ? { user: step.user } : {}),
      ...(step.who === "one" ? { one_work: "piece" } : {}),
      checklist: (step.checklist ?? [])
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 20),
      ...(step.after ? { after: step.after } : {}),
    }));
  const { data, error } = await context.supabase.rpc("save_pop", {
    target_org: context.firm.id,
    target_pop: input.popId ?? null,
    target_name: String(input.name ?? "").slice(0, 120),
    target_trigger: input.trigger,
    target_acts: (input.acts ?? []).map(String).slice(0, 20),
    target_steps: steps,
  });
  const result = answerOf(data, error);
  if (result.ok) revalidatePath("/tarefas/pops");
  return result;
}

/** Takes a POP out of use: archived with its reason when a run used it, deleted otherwise. */
export async function archivePop(input: { popId: string; reason: string | null }): Promise<TaskResult> {
  const context = await firm();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if (!UUID.test(input.popId)) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("archive_pop", {
    target_pop: input.popId,
    target_reason: input.reason ? String(input.reason).slice(0, 400) : null,
  });
  const result = answerOf(data, error);
  if (result.ok) revalidatePath("/tarefas/pops");
  return result;
}

/**
 * Applies a POP: to a confirmed deadline, with ONE's proposal of it counted again here on the court's calendar; or to
 * a case by hand, its days from today on the case's own calendar; or to nothing (an internal routine).
 */
/**
 * The client's onboarding ONE owes a case, asked for by the case's screen when its card of tasks is empty: the POP of
 * a case opened the clock would apply on its next round (every ten minutes), applied now. Nothing is decided here: the
 * case must be the firm's, read under the person's own session; a support visit asks for nothing; the database
 * applies a case's POP once, whoever asks twice.
 */
export async function askCaseOnboarding(caseId: string): Promise<{ applied: boolean }> {
  const context = await firm();
  if (!context?.firm || typeof caseId !== "string" || !UUID.test(caseId)) return { applied: false };
  if (await isSupportVisit()) return { applied: false };
  const { data, error } = await context.supabase
    .from("cases")
    .select("id")
    .eq("id", caseId)
    .eq("org_id", context.firm.id)
    .maybeSingle();
  if (error || !data) return { applied: false };
  const outcome = await applyCaseOpeningOf(createServiceClient(), caseId);
  if (outcome === "applied") refresh(caseId);
  return { applied: outcome === "applied" };
}

export async function applyPop(input: {
  popId: string;
  deadlineId?: string | null;
  caseId?: string | null;
}): Promise<TaskResult> {
  const context = await firm();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if (!UUID.test(input.popId)) return { ok: false, code: "not_found" };
  if ((input.deadlineId && !UUID.test(input.deadlineId)) || (input.caseId && !UUID.test(input.caseId))) {
    return { ok: false, code: "not_found" };
  }
  const today = todayInBrasilia();
  let days: (string | null)[];
  let startsOn = today;
  let endsOn = today;
  if (input.deadlineId) {
    const proposals = await proposalsFor(context.supabase, context.firm.id, [input.deadlineId], today);
    const proposal: PopProposal | undefined = proposals.find((item) => item.deadlineId === input.deadlineId);
    if (!proposal || proposal.pop.id !== input.popId) return { ok: false, code: "proposal_gone" };
    days = proposal.days.map((day) => day.day);
    startsOn = proposal.startsOn;
    endsOn = proposal.endsOn;
  } else {
    const { data: pops, error: popError } = await context.supabase
      .from("pops")
      .select("steps")
      .eq("id", input.popId)
      .eq("org_id", context.firm.id)
      .maybeSingle();
    if (popError || !pops) return { ok: false, code: "pop_not_found" };
    let where: PopPlace | null = null;
    if (input.caseId) {
      const { data: place } = await context.supabase.rpc("case_pop_place", {
        target_case: input.caseId,
        target_year: Number(today.slice(0, 4)),
      });
      where = (place ?? null) as PopPlace | null;
    }
    days = popDays(
      readPopSteps((pops as { steps?: unknown }).steps),
      { startsOn: today, endsOn: today, notBefore: today },
      where,
    ).map((day) => day.day);
  }
  const { data, error } = await context.supabase.rpc("apply_pop", {
    target_org: context.firm.id,
    target_pop: input.popId,
    target_case: input.deadlineId ? null : (input.caseId ?? null),
    target_deadline: input.deadlineId ?? null,
    target_days: days,
    target_starts_on: startsOn,
    target_ends_on: endsOn,
  });
  const result = answerOf(data, error);
  if (result.ok) {
    refresh(input.caseId);
    revalidatePath("/prazos");
  }
  return result;
}

/** Says a confirmed deadline takes no POP. */
export async function declineDeadlinePop(input: { deadlineId: string; caseId?: string | null }): Promise<TaskResult> {
  const context = await firm();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if (!UUID.test(input.deadlineId)) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("decline_deadline_pop", { target_deadline: input.deadlineId });
  const result = answerOf(data, error);
  if (result.ok) {
    refresh(input.caseId);
    revalidatePath("/prazos");
  }
  return result;
}

/** One task whole, for its panel: null when it is not the firm's or could not be read. */
export async function readTaskDetail(taskId: string): Promise<Record<string, unknown> | null> {
  const context = await firm();
  if (!context?.firm || !UUID.test(taskId)) return null;
  const { data, error } = await context.supabase.rpc("task_detail", { target_task: taskId });
  if (error || !data || typeof data !== "object") return null;
  return data as Record<string, unknown>;
}

/** The firm's tasks done, the latest first, a page after the last row seen; null when they could not be read. */
export async function readTasksDone(input: {
  view: string;
  ownerId: string | null;
  after: { at: string; id: string } | null;
}): Promise<unknown[] | null> {
  const context = await firm();
  if (!context?.firm) return null;
  if (input.ownerId && !UUID.test(input.ownerId)) return null;
  if (input.after && (!UUID.test(input.after.id) || Number.isNaN(Date.parse(input.after.at)))) return null;
  const { data, error } = await context.supabase.rpc("firm_tasks_done", {
    target_org: context.firm.id,
    target_view: ["mine", "one"].includes(input.view) ? input.view : "all",
    target_owner: input.ownerId,
    target_after_at: input.after?.at ?? null,
    target_after_id: input.after?.id ?? null,
    target_limit: 50,
  });
  if (error || !data) return null;
  const rows = (data as { rows?: unknown }).rows;
  return Array.isArray(rows) ? rows : null;
}
