import "server-only";

import type { Sweep } from "@/lib/jobs/schedule";
import { dateLabel, moneyLabel } from "@/lib/messages/format";
import { notifyLocalized } from "@/lib/notifications";
import { deliverOutbox } from "@/lib/whatsapp/send";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The firm's reminders of payment (migration 0321, item K of M7): for each firm that turned the reminder on, the
 * database reserves what each open bill to receive owes today (`reserve_bill_reminders`: three days before and on the
 * due day, to the client in the firm's name with the firm's own way to pay; the seventh day after, nothing to the
 * client), and the outbox of 0019 sends the messages. Who decides for the firm is told on the bell of a bill whose
 * reminders ended unpaid, once (the bill's own key), and reads it on the home's line of the books. ONE never creates
 * the charge, nor receives the money: the payment read in the statement closes the bill and the ladder. Counts only.
 */

type Told = { bill_id: string; counterparty: string | null; cents: number; due_on: string };

const PER_FIRM = 50;
const SEND_BUDGET_MS = 120_000;

export async function sweepBillReminders(
  service: SupabaseClient,
): Promise<{ firms: number; queued: number; told: number; skipped: number; sent: number; failedFirms: number }> {
  const { data, error } = await service.rpc("bill_reminder_firms");
  if (error) throw new Error(`bill_reminder_firms failed: ${error.code ?? "unknown"}`);
  const firms = Array.isArray(data) ? (data as string[]) : [];
  let queued = 0;
  let told = 0;
  let skipped = 0;
  let failedFirms = 0;
  for (const org of firms) {
    const { data: answer, error: refused } = await service.rpc("reserve_bill_reminders", {
      target_org: org,
      target_limit: PER_FIRM,
    });
    if (refused || !answer) {
      failedFirms += 1;
      continue;
    }
    const round = answer as { messages?: string[]; told?: Told[]; skipped?: number };
    queued += round.messages?.length ?? 0;
    skipped += round.skipped ?? 0;
    const ended = round.told ?? [];
    told += ended.length;
    if (ended.length > 0) {
      const { data: deciders } = await service.rpc("bill_reminder_deciders", { target_org: org });
      const people = Array.isArray(deciders) ? (deciders as string[]) : [];
      for (const bill of ended) {
        await notifyLocalized(
          people,
          (copy, locale) =>
            copy.billRemindersEnded(
              bill.counterparty ?? "",
              moneyLabel(bill.cents, "BRL", locale),
              dateLabel(`${bill.due_on}T12:00:00Z`, locale, "America/Sao_Paulo"),
            ),
          { type: "finance", href: "/financeiro/contas?ver=cobrar", sourceKey: `bill-reminders-ended:${bill.bill_id}` },
        ).catch(() => null);
      }
    }
  }
  if (queued === 0) return { firms: firms.length, queued, told, skipped, sent: 0, failedFirms };
  const delivered = await deliverOutbox(service, { limit: queued, budgetMs: SEND_BUDGET_MS });
  return { firms: firms.length, queued, told, skipped, sent: delivered.sent, failedFirms };
}

export const billReminderSweeps: Sweep[] = [
  {
    key: "bill-reminders",
    when: { every: 30 },
    run: async (service) => sweepBillReminders(service),
  },
];
