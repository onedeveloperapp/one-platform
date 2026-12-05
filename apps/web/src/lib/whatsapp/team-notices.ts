import "server-only";

import { type BellCopy, bellCopyFor, type BellText } from "@/lib/messages/bell-copy";
import { notifyLocalized } from "@/lib/notifications";
import { pushToUsers } from "@/lib/push/send";
import { contactName } from "@/lib/whatsapp/conversations";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * What the attendance tells the firm's people (M7 of the plan, round 1): on the bell, and in the browser of each
 * device where the person allowed it (0328), in the same words, opening the same place. A notice that matters only
 * while it is new (a client's new message to who holds the conversation) goes to the browser alone. Never throws: by
 * the time one is told, what it tells is already in the database.
 */
export async function tellTeam(
  userIds: readonly (string | null | undefined)[],
  write: (copy: BellCopy) => BellText,
  options: { href: string; tag: string; bell: boolean },
): Promise<void> {
  const people = [...new Set(userIds.filter((id): id is string => typeof id === "string" && id !== ""))];
  if (people.length === 0) return;
  if (options.bell) {
    await notifyLocalized(people, (copy) => write(copy), { type: "team", href: options.href }).catch(() => undefined);
  }
  // ONE writes in Portuguese only: the browser's notice says the bell's words in it.
  await pushToUsers(people, { ...write(bellCopyFor("pt-BR")), href: options.href, tag: options.tag }).catch(
    () => undefined,
  );
}

/** Where a conversation opens, and the tag its notices share: a newer one replaces the older on the device. */
export const conversationNotice = (conversationId: string) => ({
  href: `/atendimento?c=${conversationId}`,
  tag: `conversa-${conversationId}`,
});

/** Where a room of the team opens, and its tag. */
export const roomNotice = (roomId: string) => ({ href: `/atendimento?sala=${roomId}`, tag: `sala-${roomId}` });

/** The name a conversation shows under, read by whoever may read it (the person's session, or the backend). */
export async function conversationContactName(client: SupabaseClient, conversationId: string): Promise<string | null> {
  const { data, error } = await client
    .from("wa_conversations")
    .select("contact_wa_id, contact_name, saved_name")
    .eq("id", conversationId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as { contact_wa_id: string; contact_name: string | null; saved_name: string | null };
  return contactName({ savedName: row.saved_name, contactName: row.contact_name, contact: row.contact_wa_id });
}

/**
 * Who attends a firm's conversations, as the backend reads them: its people of the attendance function, and, in a
 * firm with nobody in it, who manages the firm and its partners.
 */
async function attendants(service: SupabaseClient, orgId: string): Promise<string[]> {
  const { data, error } = await service.from("memberships").select("user_id, role, firm_function").eq("org_id", orgId);
  if (error || !data) return [];
  const members = data as { user_id: string; role: string; firm_function: string | null }[];
  const attending = members.filter((member) => member.firm_function === "atendimento");
  const chosen =
    attending.length > 0
      ? attending
      : members.filter(
          (member) => member.role === "owner" || member.role === "admin" || member.firm_function === "socio",
        );
  return chosen.map((member) => member.user_id);
}

/**
 * ONE called a person of the firm to a conversation it could not go on with alone (0048): who attends is told, on the
 * bell and in their browser, and whoever else the call names (the lawyer of the client's case, 0343). Never throws.
 */
export async function tellPersonCalled(
  service: SupabaseClient,
  conversationId: string,
  reason: string,
  also: readonly string[] = [],
): Promise<void> {
  try {
    const { data } = await service.from("wa_conversations").select("org_id").eq("id", conversationId).maybeSingle();
    const orgId = (data as { org_id?: string } | null)?.org_id;
    if (!orgId) return;
    const [people, contact] = await Promise.all([
      attendants(service, orgId),
      conversationContactName(service, conversationId),
    ]);
    await tellTeam([...people, ...also], (copy) => copy.personCalled(contact ?? "", reason), {
      ...conversationNotice(conversationId),
      bell: true,
    });
  } catch {
    // A notice: the conversation already waits in the firm's list.
  }
}

/**
 * ONE booked a meeting with a lawyer at the client's choice, or the client called it off (0350): the lawyer is told on
 * the bell and in their browser, opening the conversation. Never throws.
 */
export async function tellMeetingLawyer(
  service: SupabaseClient,
  conversationId: string,
  lawyerId: string | null,
  what: "booked" | "cancelled",
  when: string,
  pausedSeq: number | null,
  /** Who of the firm set the time, when a person did. */
  by: string | null = null,
): Promise<void> {
  if (!lawyerId) return;
  try {
    const contact = (await conversationContactName(service, conversationId)) ?? "";
    const write = (copy: BellCopy) =>
      what === "booked" ? copy.meetingBooked(contact, when, pausedSeq, by) : copy.meetingCancelled(contact, when);
    await tellTeam([lawyerId], write, {
      ...conversationNotice(conversationId),
      bell: true,
    });
  } catch {
    // A notice: the meeting is already kept, and holds the lawyer's time.
  }
}

/**
 * A client wrote in a conversation a person of the firm holds (0327): that person is told in their browser, where
 * they allowed it, with the client's name and the start of the message. Never throws.
 */
export async function tellHolder(service: SupabaseClient, conversationId: string, text: string | null): Promise<void> {
  try {
    const { data } = await service
      .from("wa_conversations")
      .select("agent, assigned_to, contact_wa_id, contact_name, saved_name")
      .eq("id", conversationId)
      .maybeSingle();
    const row = data as {
      agent: string;
      assigned_to: string | null;
      contact_wa_id: string;
      contact_name: string | null;
      saved_name: string | null;
    } | null;
    if (!row || row.agent !== "person" || !row.assigned_to) return;
    const contact = contactName({
      savedName: row.saved_name,
      contactName: row.contact_name,
      contact: row.contact_wa_id,
    });
    await tellTeam([row.assigned_to], (copy) => copy.conversationMessage(contact, text?.trim() ? text : null), {
      ...conversationNotice(conversationId),
      bell: false,
    });
  } catch {
    // A notice: the message is in the conversation.
  }
}

/** The name the person acting goes by in a notice to colleagues: their display name, else the start of their e-mail. */
export const actorName = (context: { profile: { displayName: string }; email: string }): string =>
  context.profile.displayName.trim() || context.email.split("@")[0] || context.email;
