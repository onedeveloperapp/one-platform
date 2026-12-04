import { describe, expect, it } from "vitest";

import type { BillReminder, BillReminderStep, BillStatus } from "@/lib/finance/bills";
import { reminderDays, reminderLine, stepStates } from "@/lib/finance/reminders";

const bill = (
  reminder: Partial<BillReminder> | undefined,
  more: Partial<{ status: string; dueOn: string; caseId: string | null; direction: "receive" | "pay" }> = {},
) => ({
  direction: more.direction ?? ("receive" as const),
  status: (more.status ?? "open") as BillStatus,
  dueOn: more.dueOn ?? "2026-12-10",
  caseId: more.caseId === undefined ? "c1" : more.caseId,
  reminder:
    reminder === undefined
      ? undefined
      : { personId: null, personName: null, payLink: null, offReason: null, steps: [], ...reminder },
});

const step = (
  s: BillReminderStep["step"],
  status: BillReminderStep["status"],
  at: string,
  reason: string | null = null,
) => ({
  step: s,
  status,
  reason,
  at,
});

describe("the days of a bill's reminders (0321)", () => {
  it("are three days before, the due day and seven days after, across a month", () => {
    expect(reminderDays("2026-12-10")).toEqual({ before: "2026-12-07", due: "2026-12-10", after: "2026-12-17" });
    expect(reminderDays("2026-03-02")).toEqual({ before: "2026-02-27", due: "2026-03-02", after: "2026-03-09" });
  });
});

describe("each step of a bill (0321)", () => {
  it("says what is to come, and the seventh day only after a reminder went", () => {
    expect(stepStates(bill({}), "2026-12-01")).toEqual({
      before: { kind: "coming", day: "2026-12-07" },
      due: { kind: "coming", day: "2026-12-10" },
      after: { kind: "none" },
    });
    const sent = stepStates(bill({ steps: [step("before", "sent", "2026-12-07T12:00:00Z")] }), "2026-12-08");
    expect(sent.before).toEqual({ kind: "sent", at: "2026-12-07T12:00:00Z" });
    expect(sent.after).toEqual({ kind: "coming", day: "2026-12-17" });
  });

  it("keeps what went or did not, and owes nothing of a closed bill, one not to be reminded, or a day past", () => {
    const kept = stepStates(
      bill({
        steps: [
          step("before", "skipped", "2026-12-07T12:00:00Z", "no_phone"),
          step("after", "told", "2026-12-17T12:00:00Z"),
        ],
      }),
      "2026-12-18",
    );
    expect(kept.before).toEqual({ kind: "skipped", reason: "no_phone", at: "2026-12-07T12:00:00Z" });
    expect(kept.due).toEqual({ kind: "none" });
    expect(kept.after).toEqual({ kind: "told", at: "2026-12-17T12:00:00Z" });
    expect(stepStates(bill({}, { status: "paid" }), "2026-12-01").before).toEqual({ kind: "none" });
    expect(stepStates(bill({ offReason: "Acordo por telefone" }), "2026-12-01").due).toEqual({ kind: "none" });
  });
});

describe("the one line of a bill to receive (0321)", () => {
  it("says nothing of a bill to pay, nor while the firm's reminder is off", () => {
    expect(reminderLine(bill({}, { direction: "pay" }), "2026-12-01", true)).toBeNull();
    expect(reminderLine(bill({}), "2026-12-01", false)).toBeNull();
  });

  it("says why a bill is not reminded: a person said so, or it has no client", () => {
    expect(reminderLine(bill({ offReason: "Acordo por telefone" }), "2026-12-01", true)).toEqual({
      kind: "off",
      reason: "Acordo por telefone",
    });
    expect(reminderLine(bill(undefined, { caseId: null }), "2026-12-01", true)).toEqual({ kind: "no_client" });
    expect(reminderLine(bill({ personId: "p1" }, { caseId: null }), "2026-12-01", true)).toEqual({
      kind: "first",
      day: "2026-12-07",
    });
  });

  it("follows the ladder: the first to come, the last sent with the next, the end, and the payment", () => {
    expect(reminderLine(bill({}), "2026-12-01", true)).toEqual({ kind: "first", day: "2026-12-07" });
    const sent = bill({ steps: [step("before", "sent", "2026-12-07T12:00:00Z")] });
    expect(reminderLine(sent, "2026-12-08", true)).toEqual({
      kind: "sent",
      at: "2026-12-07T12:00:00Z",
      next: "due",
      nextDay: "2026-12-10",
    });
    const both = bill({
      steps: [step("before", "sent", "2026-12-07T12:00:00Z"), step("due", "sent", "2026-12-10T12:00:00Z")],
    });
    expect(reminderLine(both, "2026-12-11", true)).toEqual({
      kind: "sent",
      at: "2026-12-10T12:00:00Z",
      next: "after",
      nextDay: "2026-12-17",
    });
    const ended = bill({ steps: [...both.reminder!.steps, step("after", "told", "2026-12-17T12:00:00Z")] });
    expect(reminderLine(ended, "2026-12-18", true)).toEqual({ kind: "ended", at: "2026-12-17T12:00:00Z" });
    expect(reminderLine({ ...both, status: "paid" }, "2026-12-12", true)).toEqual({ kind: "stopped_by_payment" });
    expect(reminderLine(bill({}, { status: "paid" }), "2026-12-12", true)).toBeNull();
  });

  it("says the last reminder that did not go, with why", () => {
    const skipped = bill({ steps: [step("before", "skipped", "2026-12-07T12:00:00Z", "opted_out")] });
    expect(reminderLine(skipped, "2026-12-08", true)).toEqual({ kind: "skipped", reason: "opted_out" });
  });
});
