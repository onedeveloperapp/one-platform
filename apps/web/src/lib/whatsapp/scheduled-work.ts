import "server-only";

import { queueChatwootMirror } from "@/lib/chatwoot/mirror";
import type { SweepReport } from "@/lib/jobs/schedule";
import { deliverOutbox } from "@/lib/whatsapp/send";
import { conversationContactName, conversationNotice, tellTeam } from "@/lib/whatsapp/team-notices";
import type { SupabaseClient } from "@supabase/supabase-js";

/** What the database answers of each text whose hour came (`send_due_wa_messages`, 0328). */
type Settled = {
  id: string;
  org_id: string;
  conversation_id: string;
  author_id?: string;
  message_id?: string;
  code: string;
};

const NOT_SENT = ["window_closed", "number_disconnected", "opted_out"] as const;
type NotSent = (typeof NOT_SENT)[number];
const isNotSent = (code: string): code is NotSent => (NOT_SENT as readonly string[]).includes(code);

/**
 * "Enviar depois" (0328): each text whose hour came is written to the outbox as its author's message, in the same
 * transaction that settles it, and sent right away through the same outbox as a message sent now; what could not go
 * is told to its author, on the bell and in their browser, with why. A text whose author left the firm is told to
 * nobody. Answers counts only.
 */
export async function sendDueScheduled(service: SupabaseClient): Promise<SweepReport> {
  const { data, error } = await service.rpc("send_due_wa_messages", { target_limit: 20 });
  if (error) throw new Error(`send_due_wa_messages failed: ${error.message}`);
  const rows = (Array.isArray(data) ? data : []) as Settled[];
  let sent = 0;
  let notSent = 0;
  for (const row of rows) {
    if (row.code === "sent" && row.message_id) {
      sent += 1;
      // What this pass does not send (a failure on the way), the outbox's sweep sends.
      await deliverOutbox(service, { messageId: row.message_id }).catch(() => undefined);
      queueChatwootMirror(row.conversation_id);
      continue;
    }
    notSent += 1;
    if (!row.author_id || !isNotSent(row.code)) continue;
    const code = row.code;
    const contact = (await conversationContactName(service, row.conversation_id)) ?? "";
    await tellTeam([row.author_id], (copy) => copy.scheduledNotSent(contact, code), {
      ...conversationNotice(row.conversation_id),
      bell: true,
    });
  }
  return { claimed: rows.length, sent, not_sent: notSent };
}
