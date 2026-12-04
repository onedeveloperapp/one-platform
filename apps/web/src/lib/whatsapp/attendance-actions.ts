"use server";

import { revalidatePath } from "next/cache";

import { runFirmTask } from "@/lib/ai/executor";
import { recordAudit } from "@/lib/audit";
import { queueChatwootMirror } from "@/lib/chatwoot/mirror";
import { soon } from "@/lib/jobs/soon";
import { getMemberContext } from "@/lib/member/context";
import { browserSubscriptionOf } from "@/lib/push/web-push";
import { isSupportVisit } from "@/lib/whatsapp/session";
import { SUGGEST_TASK, suggestContextOf, suggestInput, suggestionOf } from "@/lib/whatsapp/suggest";
import {
  actorName,
  conversationContactName,
  conversationNotice,
  roomNotice,
  tellTeam,
} from "@/lib/whatsapp/team-notices";

/**
 * What a person does on the attendance screen (M7 of the plan, round 1; migrations 0327 to 0329), as server actions:
 * take a conversation, pass it to a colleague, write an internal note, keep the firm's quick replies, leave a text to
 * go later, ask ONE for a suggested answer, take the browser's notices on this device, and write in a room of the
 * team. No rule is decided here: each write is a function of the database, under the person's own session, and the
 * action turns its answer into a code the screen has words for. Who a write calls (the colleague a conversation was
 * passed to, the people a note or a room's message mentions) is told after the answer, on the bell and in their
 * browser.
 */

export type AttendanceResult = { ok: boolean; code: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The codes the database answers, the longer first where one holds another. */
const KNOWN_CODES = [
  "not_allowed_in_support_session",
  "not_authorized",
  "not_found",
  "person_not_found",
  "too_many_mentions",
  "too_many",
  "too_long",
  "too_soon",
  "too_far",
  "empty",
  "invalid_shortcut",
  "invalid_body",
  "shortcut_taken",
  "number_disconnected",
  "not_scheduled",
  "archived",
  "invalid",
] as const;

const codeOf = (message: string | null | undefined): string =>
  KNOWN_CODES.find((code) => (message ?? "").includes(code)) ?? "failed";

type Answer = { ok: boolean; code: string; data: Record<string, unknown> };

/** A function's answer, or why it failed. */
function answerOf(data: unknown, error: { message: string } | null): Answer {
  if (error) return { ok: false, code: codeOf(error.message), data: {} };
  const answer = (data ?? {}) as Record<string, unknown>;
  const ok = answer.ok === true;
  return { ok, code: typeof answer.code === "string" ? answer.code : ok ? "done" : "failed", data: answer };
}

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && UUID.test(item)) : [];

/** A notice told after the person is answered, or at once where no answer is being given. */
async function later(label: string, work: () => Promise<void>): Promise<void> {
  if (!soon(label, work)) await work().catch(() => undefined);
}

function refresh() {
  revalidatePath("/atendimento");
  revalidatePath("/inicio");
}

// ---------- Who holds a conversation ----------

/** "Assumir": the conversation is the reader's, taken from ONE or from the colleague who held it (0327). */
export async function takeConversation(conversationId: string): Promise<AttendanceResult> {
  const context = await getMemberContext();
  if (!context?.firm || !UUID.test(String(conversationId))) return { ok: false, code: "not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed_in_support_session" };
  const { data, error } = await context.supabase.rpc("take_conversation", { target_conversation: conversationId });
  const answer = answerOf(data, error);
  if (answer.ok) {
    refresh();
    // The firm's panel shows who answers now (0223).
    queueChatwootMirror(conversationId);
  }
  return { ok: answer.ok, code: answer.code };
}

/** "Passar para": the conversation goes to a colleague, told on the bell and in their browser, with the note (0327). */
export async function passConversation(input: {
  conversationId: string;
  personId: string;
  note?: string | null;
}): Promise<AttendanceResult> {
  const context = await getMemberContext();
  const conversationId = String(input?.conversationId ?? "");
  const personId = String(input?.personId ?? "");
  if (!context?.firm || !UUID.test(conversationId)) return { ok: false, code: "not_found" };
  if (!UUID.test(personId)) return { ok: false, code: "person_not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed_in_support_session" };
  const note = typeof input.note === "string" ? input.note.replace(/\s+/g, " ").trim().slice(0, 500) : "";
  const { data, error } = await context.supabase.rpc("pass_conversation", {
    target_conversation: conversationId,
    target_person: personId,
    target_note: note || null,
  });
  const answer = answerOf(data, error);
  if (!answer.ok) return { ok: false, code: answer.code };
  refresh();
  queueChatwootMirror(conversationId);
  if (answer.code === "passed" && personId !== context.userId) {
    const who = actorName(context);
    const supabase = context.supabase;
    await later("conversation-passed-notice", async () => {
      const contact = (await conversationContactName(supabase, conversationId)) ?? "";
      await tellTeam([personId], (copy) => copy.conversationPassed(who, contact, note || null), {
        ...conversationNotice(conversationId),
        bell: true,
      });
    });
  }
  return { ok: true, code: answer.code };
}

// ---------- Internal notes ----------

/** A note of the team in a conversation, never sent to the client; who it calls is told (0327). */
export async function addConversationNote(input: {
  conversationId: string;
  body: string;
  mentions?: string[] | null;
}): Promise<AttendanceResult> {
  const context = await getMemberContext();
  const conversationId = String(input?.conversationId ?? "");
  if (!context?.firm || !UUID.test(conversationId)) return { ok: false, code: "not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed_in_support_session" };
  const { data, error } = await context.supabase.rpc("add_conversation_note", {
    target_conversation: conversationId,
    target_body: String(input?.body ?? ""),
    target_mentions: ids(input?.mentions).slice(0, 20),
  });
  const answer = answerOf(data, error);
  if (!answer.ok) return { ok: false, code: answer.code };
  refresh();
  const called = ids(answer.data.mentions);
  if (called.length > 0) {
    const who = actorName(context);
    const supabase = context.supabase;
    await later("conversation-note-notice", async () => {
      const contact = (await conversationContactName(supabase, conversationId)) ?? "";
      await tellTeam(called, (copy) => copy.conversationMention(who, contact), {
        ...conversationNotice(conversationId),
        bell: true,
      });
    });
  }
  return { ok: true, code: answer.code };
}

// ---------- Quick replies ----------

/** A quick reply of the firm, new or changed: its word after the slash and its text (0327). */
export async function saveQuickReply(input: {
  id?: string | null;
  shortcut: string;
  body: string;
}): Promise<AttendanceResult & { id?: string }> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed_in_support_session" };
  const id = typeof input?.id === "string" && UUID.test(input.id) ? input.id : null;
  const { data, error } = await context.supabase.rpc("save_quick_reply", {
    target_org: context.firm.id,
    target_id: id,
    target_shortcut: String(input?.shortcut ?? ""),
    target_body: String(input?.body ?? ""),
  });
  const answer = answerOf(data, error);
  if (!answer.ok) return { ok: false, code: answer.code };
  revalidatePath("/atendimento");
  return { ok: true, code: answer.code, id: typeof answer.data.id === "string" ? answer.data.id : undefined };
}

/** A quick reply taken out: its word is free again (0327). */
export async function archiveQuickReply(id: string): Promise<AttendanceResult> {
  const context = await getMemberContext();
  if (!context?.firm || !UUID.test(String(id))) return { ok: false, code: "not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed_in_support_session" };
  const { data, error } = await context.supabase.rpc("archive_quick_reply", {
    target_org: context.firm.id,
    target_id: id,
  });
  const answer = answerOf(data, error);
  if (answer.ok) revalidatePath("/atendimento");
  return { ok: answer.ok, code: answer.code };
}

// ---------- Sent later ----------

/**
 * "Enviar depois": a text left to go at a day and an hour (0328). It goes as the person's own message, under the same
 * rules as one sent now; scheduling is writing in the conversation, so it takes the conversation from ONE.
 */
export async function scheduleMessage(input: {
  conversationId: string;
  body: string;
  sendAt: string;
  /** What the rule of advertising flagged in the text and the person left to go all the same (`publicidade-v1`). */
  flagged?: string[] | null;
}): Promise<AttendanceResult & { windowClosesAt?: string | null }> {
  const context = await getMemberContext();
  const conversationId = String(input?.conversationId ?? "");
  if (!context?.firm || !UUID.test(conversationId)) return { ok: false, code: "not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed_in_support_session" };
  const at = Date.parse(String(input?.sendAt ?? ""));
  if (!Number.isFinite(at)) return { ok: false, code: "invalid" };
  const { data, error } = await context.supabase.rpc("schedule_wa_message", {
    target_conversation: conversationId,
    target_body: String(input?.body ?? ""),
    target_send_at: new Date(at).toISOString(),
  });
  const answer = answerOf(data, error);
  if (!answer.ok) return { ok: false, code: answer.code };
  const flagged = (input.flagged ?? []).filter((code) => /^[a-z_]{3,40}$/.test(code)).slice(0, 5);
  if (flagged.length > 0 && typeof answer.data.id === "string") {
    await recordAudit(context.supabase, "whatsapp.message_flagged_scheduled", {
      orgId: context.firm.id,
      entityType: "wa_scheduled_message",
      entityId: answer.data.id,
      metadata: { flagged },
    }).catch(() => undefined);
  }
  refresh();
  queueChatwootMirror(conversationId);
  return {
    ok: true,
    code: answer.code,
    windowClosesAt: typeof answer.data.window_closes_at === "string" ? answer.data.window_closes_at : null,
  };
}

/** A text left for later taken back before its hour, by who left it or who decides for the firm (0328). */
export async function cancelScheduledMessage(id: string): Promise<AttendanceResult> {
  const context = await getMemberContext();
  if (!context?.firm || !UUID.test(String(id))) return { ok: false, code: "not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed_in_support_session" };
  const { data, error } = await context.supabase.rpc("cancel_wa_scheduled_message", { target_id: id });
  const answer = answerOf(data, error);
  if (answer.ok) revalidatePath("/atendimento");
  return { ok: answer.ok, code: answer.code };
}

// ---------- ONE suggests the answer ----------

/**
 * "Sugerir": ONE writes the next answer of the conversation from its messages and the team's notes (0328), recorded
 * as a run of the person who asked. It sends nothing: the text goes to the composer, where the person reads it,
 * changes it and sends it under the rule of advertising as any message.
 */
export async function suggestReply(
  conversationId: string,
): Promise<{ ok: true; text: string } | { ok: false; code: string }> {
  const context = await getMemberContext();
  if (!context?.firm || !UUID.test(String(conversationId))) return { ok: false, code: "not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed_in_support_session" };
  const { data, error } = await context.supabase.rpc("conversation_suggest_context", {
    target_conversation: conversationId,
  });
  if (error) return { ok: false, code: codeOf(error.message) };
  const read = suggestContextOf(data);
  if (!read || read.orgId !== context.firm.id) return { ok: false, code: "not_found" };
  const run = await runFirmTask({
    orgId: context.firm.id,
    task: SUGGEST_TASK,
    input: suggestInput(read),
    requestedBy: context.userId,
    subject: { type: "wa_conversation", id: conversationId },
  });
  if (run.kind !== "finished") return { ok: false, code: "suggest_failed" };
  const text = suggestionOf(run.output);
  return text ? { ok: true, text } : { ok: false, code: "suggest_failed" };
}

// ---------- The browser's notices ----------

/** This device takes the browser's notices for the person (0328). */
export async function savePushDevice(subscription: unknown): Promise<AttendanceResult> {
  const context = await getMemberContext();
  if (!context) return { ok: false, code: "not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed_in_support_session" };
  const device = browserSubscriptionOf(subscription);
  if (!device) return { ok: false, code: "invalid" };
  const { data, error } = await context.supabase.rpc("save_push_subscription", {
    target_endpoint: device.endpoint,
    target_p256dh: device.p256dh,
    target_auth: device.auth,
  });
  const answer = answerOf(data, error);
  return { ok: answer.ok, code: answer.code };
}

/** This device takes no more of the person's notices (0328). */
export async function dropPushDevice(endpoint: string): Promise<AttendanceResult> {
  const context = await getMemberContext();
  if (!context || typeof endpoint !== "string" || endpoint.length > 1000) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("drop_push_subscription", { target_endpoint: endpoint });
  const answer = answerOf(data, error);
  return { ok: answer.ok, code: answer.code };
}

// ---------- The team's rooms ----------

/** A message in a room of the team; who it calls is told on the bell and in their browser (0329). */
export async function postRoomMessage(input: {
  roomId: string;
  body: string;
  mentions?: string[] | null;
}): Promise<AttendanceResult> {
  const context = await getMemberContext();
  const roomId = String(input?.roomId ?? "");
  if (!context?.firm || !UUID.test(roomId)) return { ok: false, code: "not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed_in_support_session" };
  const { data, error } = await context.supabase.rpc("post_room_message", {
    target_room: roomId,
    target_body: String(input?.body ?? ""),
    target_mentions: ids(input?.mentions).slice(0, 20),
  });
  const answer = answerOf(data, error);
  if (!answer.ok) return { ok: false, code: answer.code };
  revalidatePath("/atendimento");
  const called = ids(answer.data.mentions);
  if (called.length > 0) {
    const who = actorName(context);
    const supabase = context.supabase;
    await later("room-mention-notice", async () => {
      const { data: room } = await supabase.from("chatwoot_rooms").select("name").eq("id", roomId).maybeSingle();
      const name = typeof room?.name === "string" ? room.name : "";
      await tellTeam(called, (copy) => copy.roomMention(who, name), { ...roomNotice(roomId), bell: true });
    });
  }
  return { ok: true, code: answer.code };
}

/** Who opened a room read what is in it (0329). */
export async function markRoomRead(roomId: string): Promise<AttendanceResult> {
  const context = await getMemberContext();
  if (!context?.firm || !UUID.test(String(roomId))) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("mark_room_read", { target_room: roomId });
  const answer = answerOf(data, error);
  return { ok: answer.ok, code: answer.code };
}
