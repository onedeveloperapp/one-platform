import "server-only";

import type { Sweep } from "@/lib/jobs/schedule";
import { deliverOutbox } from "@/lib/whatsapp/send";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The reminder of a meeting with a lawyer, the day before (0350, M7's round 4, item F): the database reserves the
 * meetings whose moment came (`reserve_meeting_reminders`: the setting's hours before it, at least an hour ahead,
 * never one set within those hours, within the notices' hours of the day) and queues each one's message, in the
 * conversation while its 24 hours are open, else by the firm's approved template; the outbox of 0019 sends them. A
 * reminder that could not go is kept as not sent, with why. Counts only.
 */

const PER_ROUND = 50;
const SEND_BUDGET_MS = 60_000;

export async function sweepMeetingReminders(
  service: SupabaseClient,
): Promise<{ queued: number; skipped: number; sent: number }> {
  const { data, error } = await service.rpc("reserve_meeting_reminders", { target_limit: PER_ROUND });
  if (error) throw new Error(`reserve_meeting_reminders failed: ${error.code ?? "unknown"}`);
  const round = (data ?? {}) as { messages?: unknown; skipped?: unknown };
  const messages = Array.isArray(round.messages) ? round.messages.filter((id) => typeof id === "string") : [];
  const skipped = typeof round.skipped === "number" ? round.skipped : 0;
  if (messages.length === 0) return { queued: 0, skipped, sent: 0 };
  const delivered = await deliverOutbox(service, { limit: messages.length, budgetMs: SEND_BUDGET_MS });
  return { queued: messages.length, skipped, sent: delivered.sent };
}

export const meetingReminderSweeps: Sweep[] = [
  {
    key: "meeting-reminders",
    when: { every: 15 },
    run: async (service) => sweepMeetingReminders(service),
  },
];
