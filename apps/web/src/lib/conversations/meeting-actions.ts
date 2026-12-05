"use server";

import { revalidatePath } from "next/cache";

import { firstNameOf } from "@/lib/cases/cases";
import {
  bookedMessage,
  goOnMessage,
  meetingOf,
  type MeetingTime,
  meetingTimesOf,
  type MeetingView,
  momentWords,
  offerMessage,
} from "@/lib/conversations/meetings";
import { soon } from "@/lib/jobs/soon";
import { getMemberContext } from "@/lib/member/context";
import { deliverOutbox } from "@/lib/whatsapp/send";
import { isSupportVisit } from "@/lib/whatsapp/session";
import { actorName, conversationContactName, tellMeetingLawyer } from "@/lib/whatsapp/team-notices";
import { createServiceClient } from "@flyee/auth/service";

/**
 * What a person of the firm does of a meeting with a client (0350, M7's round 4, item F): after it, how the case goes
 * on (Seguir, Remarcar, Encerrar, or that the client did not come); before it, other times; the time a person agreed
 * on with the client; and a case's pause undone. Each write is a function of the database under the person's own
 * session, which records it. ONE then writes to the client what came of it, inside the conversation's 24 hours, and
 * the answer says so (`told`): outside them, new times go to a person, who writes by a template.
 */

/**
 * What came of an act on a meeting for the client: ONE wrote it in the conversation (`sent`); the conversation's 24
 * hours were closed, and a person writes by a template (`closed`); no lawyer had a free time, and a person agrees on
 * one (`person`); or nothing was owed them (`none`).
 */
export type MeetingTold = "sent" | "closed" | "person" | "none";

export type MeetingResult = { ok: true; code: string; told: MeetingTold } | { ok: false; code: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const CODES = ["not_allowed_in_support_session", "not_authorized", "not authenticated", "case_not_found"] as const;

function refused(message: string): string {
  const code = CODES.find((known) => message.includes(known));
  return code === "not authenticated" ? "not_authorized" : (code ?? "failed");
}

function refresh() {
  revalidatePath("/atendimento");
  revalidatePath("/inicio");
  revalidatePath("/agenda");
  revalidatePath("/casos", "layout");
}

type Call = { ok: true; data: Record<string, unknown> } | { ok: false; code: string };

/** A function of the database, under the person's session; never in a support visit. */
async function call(name: string, args: (orgId: string) => Record<string, unknown>): Promise<Call & { who?: string }> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed_in_support_session" };
  const { data, error } = await context.supabase.rpc(name, args(context.firm.id));
  if (error) return { ok: false, code: refused(error.message) };
  const answer = (data ?? {}) as Record<string, unknown>;
  if (answer.ok !== true) return { ok: false, code: typeof answer.code === "string" ? answer.code : "failed" };
  refresh();
  return { ok: true, data: answer, who: actorName(context) };
}

/** ONE writes to the client of a meeting, inside the conversation's 24 hours; the message goes after the answer. */
async function tellClient(meetingId: string, body: string): Promise<"sent" | "closed" | "failed"> {
  const service = createServiceClient();
  const { data, error } = await service.rpc("one_tell_meeting", { target_meeting: meetingId, target_body: body });
  const answer = (data ?? {}) as { ok?: boolean; code?: string; message_id?: unknown };
  if (error || answer.ok !== true) return answer.code === "window_closed" ? "closed" : "failed";
  const messageId = answer.message_id;
  if (typeof messageId === "string") {
    const deliver = async () => {
      await deliverOutbox(service, { messageId }).catch(() => undefined);
    };
    if (!soon("meeting-tell-client", deliver)) await deliver();
  }
  return "sent";
}

/** The client's first name, as ONE greets them. */
async function firstNameIn(conversationId: unknown): Promise<string | null> {
  if (typeof conversationId !== "string") return null;
  const name = await conversationContactName(createServiceClient(), conversationId).catch(() => null);
  return name ? firstNameOf(name) || null : null;
}

/**
 * New free times written to the client; outside the conversation's 24 hours, or with none free, the ask goes to a
 * person, who agrees on the time and sets it on the contact's card.
 */
async function offerToClient(
  next: MeetingView | null,
  why: "firm_again" | "missed" | "firm_move",
  conversationId: unknown,
  movedFrom: string | null = null,
): Promise<MeetingTold> {
  if (!next) return "none";
  if (next.status !== "offered" || next.offered.length === 0) return "person";
  const told = await tellClient(
    next.id,
    offerMessage(next, why, { firstName: await firstNameIn(conversationId), movedFrom }),
  );
  if (told === "sent") return "sent";
  await createServiceClient()
    .rpc("meeting_ask_to_person", { target_meeting: next.id })
    .then(() => undefined);
  return told === "closed" ? "closed" : "person";
}

const OUTCOMES = ["seguir", "remarcar", "encerrar", "faltou"] as const;
export type MeetingDecision = (typeof OUTCOMES)[number];

/** After the meeting, how the case goes on; "encerrar" closes the case with the reason given. */
export async function decideMeeting(
  meetingId: string,
  outcome: MeetingDecision,
  reason: string | null = null,
): Promise<MeetingResult> {
  if (!UUID.test(String(meetingId))) return { ok: false, code: "not_found" };
  if (!OUTCOMES.includes(outcome)) return { ok: false, code: "invalid_outcome" };
  const words = typeof reason === "string" ? reason.replace(/\s+/g, " ").trim().slice(0, 1000) : "";
  const answer = await call("decide_client_meeting", (orgId) => ({
    target_org: orgId,
    target_meeting: meetingId,
    target_outcome: outcome,
    target_reason: words || null,
  }));
  if (!answer.ok) return answer;
  const { data } = answer;
  if (outcome === "remarcar" || outcome === "faltou") {
    const told = await offerToClient(
      meetingOf(data.next),
      outcome === "faltou" ? "missed" : "firm_again",
      data.conversation_id,
    );
    return { ok: true, code: "decided", told };
  }
  if (outcome === "seguir") {
    const meeting = meetingOf(data.meeting);
    if (!meeting?.caseId) return { ok: true, code: "decided", told: "none" };
    const told = await tellClient(meeting.id, goOnMessage(await firstNameIn(data.conversation_id), meeting.lawyer));
    return { ok: true, code: "decided", told: told === "sent" ? "sent" : "none" };
  }
  return { ok: true, code: "decided", told: "none" };
}

/** A meeting still ahead offered at other times: the one set stands until the client chooses. */
export async function rescheduleMeeting(meetingId: string): Promise<MeetingResult> {
  if (!UUID.test(String(meetingId))) return { ok: false, code: "not_found" };
  const answer = await call("reschedule_client_meeting", (orgId) => ({
    target_org: orgId,
    target_meeting: meetingId,
  }));
  if (!answer.ok) return answer;
  const { data } = answer;
  const told = await offerToClient(
    meetingOf(data.next),
    "firm_move",
    data.conversation_id,
    meetingOf(data.meeting)?.startsAt ?? null,
  );
  return { ok: true, code: "offered", told };
}

/** The time a person agreed on with the client, with a lawyer of the firm: confirmed to the client, told to the lawyer. */
export async function bookMeeting(meetingId: string, lawyerId: string, startsAt: string): Promise<MeetingResult> {
  if (!UUID.test(String(meetingId))) return { ok: false, code: "not_found" };
  if (!UUID.test(String(lawyerId))) return { ok: false, code: "not_lawyer" };
  if (Number.isNaN(Date.parse(String(startsAt)))) return { ok: false, code: "invalid_time" };
  const answer = await call("book_client_meeting", (orgId) => ({
    target_org: orgId,
    target_meeting: meetingId,
    target_lawyer: lawyerId,
    target_starts_at: new Date(startsAt).toISOString(),
  }));
  if (!answer.ok) return answer;
  const meeting = meetingOf(answer.data.meeting);
  if (!meeting?.startsAt) return { ok: true, code: "booked", told: "none" };
  const told = await tellClient(meeting.id, bookedMessage(meeting));
  const context = await getMemberContext();
  if (context && meeting.lawyerId !== context.userId && typeof answer.data.conversation_id === "string") {
    await tellMeetingLawyer(
      createServiceClient(),
      answer.data.conversation_id,
      meeting.lawyerId,
      "booked",
      momentWords(meeting.startsAt),
      meeting.paused ? meeting.caseSeq : null,
      answer.who ?? null,
    );
  }
  return { ok: true, code: "booked", told: told === "sent" ? "sent" : "closed" };
}

/** The case goes on before the meeting, or ONE read the client wrong: the meeting stands, no longer stopping it. */
export async function undoCasePause(caseId: string): Promise<MeetingResult> {
  if (!UUID.test(String(caseId))) return { ok: false, code: "case_not_found" };
  const answer = await call("undo_case_pause", (orgId) => ({ target_org: orgId, target_case: caseId }));
  if (!answer.ok) return answer;
  return { ok: true, code: typeof answer.data.code === "string" ? answer.data.code : "undone", told: "none" };
}

/** A lawyer's free times ahead, for the panel where a person sets one; none when the read failed. */
export async function lawyerFreeTimes(lawyerId: string): Promise<MeetingTime[] | null> {
  if (!UUID.test(String(lawyerId))) return null;
  const context = await getMemberContext();
  if (!context?.firm) return null;
  const { data, error } = await context.supabase.rpc("lawyer_free_times", {
    target_org: context.firm.id,
    target_lawyer: lawyerId,
    target_count: 12,
  });
  const answer = (data ?? {}) as { ok?: boolean; times?: unknown };
  if (error || answer.ok !== true) return null;
  return meetingTimesOf(answer.times);
}
