import type { BillReminderStep, FinanceBill } from "@/lib/finance/bills";

/**
 * Where a bill's reminders of payment stand (migration 0321), said one way on its line of the list and in its panel.
 * The database decides what is due (`bill_reminder_step`) and keeps what went; this only reads it back: three days
 * before and on the due day to the client, seven days after to the firm. Pure.
 */

export const REMINDER_STEPS = ["before", "due", "after"] as const;

/** The words of why a reminder did not go, by the reason the database kept (`reserve_bill_reminders`, 0321). */
const SKIP_KEY: Record<string, string> = {
  no_client: "bill-reminder-skip-no_client",
  no_phone: "bill-reminder-skip-no_phone",
  opted_out: "bill-reminder-skip-opted_out",
  stopped: "bill-reminder-skip-stopped",
  no_way_to_pay: "bill-reminder-skip-no_way_to_pay",
  no_template: "bill-reminder-skip-no_template",
  no_official_number: "bill-reminder-skip-no_official_number",
  invalid_values: "bill-reminder-skip-invalid_values",
  failed: "bill-reminder-skip-failed",
};

/** The catalog key that says why a reminder did not go; a reason it does not know reads as a failure to send. */
export function skipReasonKey(reason: string): string {
  return SKIP_KEY[reason] ?? "bill-reminder-skip-failed";
}
export type ReminderStepKey = (typeof REMINDER_STEPS)[number];

/** The day each step falls on, for a bill due on a day. */
export function reminderDays(dueOn: string): Record<ReminderStepKey, string> {
  const at = (days: number) => {
    const day = new Date(`${dueOn}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + days);
    return day.toISOString().slice(0, 10);
  };
  return { before: at(-3), due: dueOn, after: at(7) };
}

/** How a step of a bill stands: done (sent, or the firm told), skipped with why, to come on its day, or not owed. */
export type StepState =
  | { kind: "sent"; at: string }
  | { kind: "told"; at: string }
  | { kind: "skipped"; reason: string; at: string }
  | { kind: "coming"; day: string }
  | { kind: "none" };

/** The line a bill to receive says of its reminders: one, in the order a person reads what matters. */
export type ReminderLine =
  | { kind: "off"; reason: string }
  | { kind: "no_client" }
  | { kind: "stopped_by_payment" }
  | { kind: "ended"; at: string }
  | { kind: "skipped"; reason: string }
  | { kind: "sent"; at: string; next: ReminderStepKey | null; nextDay: string | null }
  | { kind: "first"; day: string }
  | null;

const stepOf = (steps: readonly BillReminderStep[], step: ReminderStepKey) => steps.find((item) => item.step === step);

export function stepStates(
  bill: Pick<FinanceBill, "status" | "dueOn" | "reminder">,
  today: string,
): Record<ReminderStepKey, StepState> {
  const days = reminderDays(bill.dueOn);
  const steps = bill.reminder?.steps ?? [];
  const open = bill.status === "open" && !bill.reminder?.offReason;
  const state = (step: ReminderStepKey): StepState => {
    const kept = stepOf(steps, step);
    if (kept?.status === "sent") return { kind: "sent", at: kept.at };
    if (kept?.status === "told") return { kind: "told", at: kept.at };
    if (kept?.status === "skipped") return { kind: "skipped", reason: kept.reason ?? "failed", at: kept.at };
    // A step to come only while the bill is open and its day is today or ahead; the seventh day only after a reminder.
    if (!open || days[step] < today) return { kind: "none" };
    if (step === "after" && !steps.some((item) => item.status === "sent")) return { kind: "none" };
    return { kind: "coming", day: days[step] };
  };
  return { before: state("before"), due: state("due"), after: state("after") };
}

/**
 * The one line of a bill to receive, or none (a bill to pay, or a firm whose reminder is off): not to be reminded,
 * with no client, stopped by its payment, ended, the last one that did not go, the last one sent with the next, or
 * when the first goes.
 */
export function reminderLine(
  bill: Pick<FinanceBill, "direction" | "status" | "dueOn" | "caseId" | "reminder">,
  today: string,
  remindersOn: boolean,
): ReminderLine {
  if (bill.direction !== "receive" || !remindersOn) return null;
  const steps = bill.reminder?.steps ?? [];
  const sent = steps.filter((step) => step.status === "sent");
  if (bill.status !== "open") return sent.length > 0 ? { kind: "stopped_by_payment" } : null;
  if (bill.reminder?.offReason) return { kind: "off", reason: bill.reminder.offReason };
  if (!bill.caseId && !bill.reminder?.personId) return { kind: "no_client" };
  const told = stepOf(steps, "after");
  if (told) return { kind: "ended", at: told.at };
  const last = [...steps].sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  if (last?.status === "skipped") return { kind: "skipped", reason: last.reason ?? "failed" };
  const states = stepStates(bill, today);
  const next = REMINDER_STEPS.find((step) => states[step].kind === "coming") ?? null;
  const nextState = next ? states[next] : null;
  if (sent.length > 0) {
    return {
      kind: "sent",
      at: sent[sent.length - 1]?.at ?? "",
      next,
      nextDay: nextState?.kind === "coming" ? nextState.day : null,
    };
  }
  return nextState?.kind === "coming" ? { kind: "first", day: nextState.day } : null;
}
