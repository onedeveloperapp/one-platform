import { createClient } from "@flyee/auth/client";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The mark of everything the attendance screen shows (`firm_inbox_pulse`, migrations 0327 and 0329): the list, the open
 * conversation with its events, the notes, the texts left for later and the person's rooms. Asked by the browser
 * straight to the database under the person's own session, never through the app's host. Null when it could not be
 * read: the screen keeps what it has.
 */
export async function readInboxPulse(firmId: string, conversationId: string | null): Promise<string | null> {
  if (typeof firmId !== "string" || !UUID.test(firmId)) return null;
  const { data, error } = await createClient().rpc("firm_inbox_pulse", {
    target_org: firmId,
    target_conversation: conversationId && UUID.test(conversationId) ? conversationId : null,
  });
  return error || typeof data !== "string" ? null : data;
}
