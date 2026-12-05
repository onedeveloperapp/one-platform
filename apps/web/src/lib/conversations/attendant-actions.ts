"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { MOST_TEST_LINES, type TestAnswer, testLinesOf, testStateOf } from "@/lib/conversations/attendant-test";
import { simulateClient, simulateNewContact, testCaseOf } from "@/lib/conversations/attendant-test-work";
import { getMemberContext } from "@/lib/member/context";
import { IMPERSONATION_MARKER_COOKIE } from "@flyee/auth";
import { createServiceClient } from "@flyee/auth/service";

/**
 * The Atendente page's writes (migrations 0340, 0341, 0344): the attendant's name, the colleagues ONE refers, each
 * lawyer's hours for meetings, and the test phone. Every rule, the second factor and the record are the database's;
 * an action only passes what the person typed to the function that owns it.
 */

export type AttendantResult = { ok: true; id?: string } | { ok: false; code: string };

const CODES = [
  "not_allowed_in_support_session",
  "second_factor_required",
  "not_authorized",
  "not authenticated",
] as const;

function refused(message: unknown): string {
  const text = typeof message === "string" ? message : "";
  const code = CODES.find((known) => text.includes(known));
  return code === "not authenticated" ? "not_authorized" : (code ?? "failed");
}

const PATH = "/atendimento/atendente";

async function call(name: string, args: (orgId: string) => Record<string, unknown>): Promise<AttendantResult> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  const { data, error } = await context.supabase.rpc(name, args(context.firm.id));
  if (error) return { ok: false, code: refused(error.message) };
  const answer = (data ?? {}) as { ok?: boolean; code?: string; id?: string };
  if (answer.ok !== true) return { ok: false, code: typeof answer.code === "string" ? answer.code : "failed" };
  revalidatePath(PATH);
  return { ok: true, ...(typeof answer.id === "string" ? { id: answer.id } : {}) };
}

/** The attendant's name, or none (an empty name takes it away). */
export async function setAttendantName(name: string): Promise<AttendantResult> {
  return call("set_attendant_name", (orgId) => ({ target_org: orgId, target_name: String(name ?? "").slice(0, 60) }));
}

export type ColleagueInput = {
  name: string;
  oab: string;
  city: string;
  phone: string;
  email: string;
  areas: string[];
  aware: boolean;
};

/** A colleague registered (no id) or changed. */
export async function saveColleague(id: string | null, input: ColleagueInput): Promise<AttendantResult> {
  if (id !== null && !/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, code: "not_found" };
  const areas = Array.isArray(input.areas) ? input.areas.filter((area) => typeof area === "string").slice(0, 30) : [];
  return call("save_firm_colleague", (orgId) => ({
    target_org: orgId,
    target_colleague: id,
    target_data: {
      name: String(input.name ?? "").slice(0, 200),
      oab: String(input.oab ?? "").slice(0, 40),
      city: String(input.city ?? "").slice(0, 120),
      phone: String(input.phone ?? "").slice(0, 40),
      email: String(input.email ?? "").slice(0, 200),
      areas,
      aware: input.aware === true,
    },
  }));
}

/** A colleague no longer referred: the referrals made stay. */
export async function removeColleague(id: string): Promise<AttendantResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, code: "not_found" };
  return call("remove_firm_colleague", (orgId) => ({ target_org: orgId, target_colleague: id }));
}

/** A colleague one place up or down the list of an area (0343), as the page draws one list per area. */
export async function moveColleague(id: string, direction: "up" | "down", area: string): Promise<AttendantResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || (direction !== "up" && direction !== "down")) {
    return { ok: false, code: "not_found" };
  }
  if (typeof area !== "string" || !/^[a-z0-9_-]{1,60}$/.test(area)) return { ok: false, code: "not_found" };
  return call("move_firm_colleague", (orgId) => ({
    target_org: orgId,
    target_colleague: id,
    target_direction: direction,
    target_area: area,
  }));
}

export type MeetingSpan = { dia: number; de: string; ate: string };

/**
 * A lawyer's hours for meetings, all at once, and how they meet (0350: `forma` a call on the firm's WhatsApp, their
 * video room `sala`, or the firm's office): the lawyer's own, or anybody's for who manages the attendant.
 */
export async function setMeetingHours(
  member: string,
  input: {
    minutos: number;
    intervalo: number;
    horarios: MeetingSpan[];
    forma?: "ligacao" | "video" | "escritorio";
    sala?: string | null;
  },
): Promise<AttendantResult> {
  if (!/^[0-9a-f-]{36}$/i.test(member)) return { ok: false, code: "not_lawyer" };
  const spans = Array.isArray(input.horarios) ? input.horarios.slice(0, 40) : [];
  const forma =
    input.forma === "video" || input.forma === "escritorio" || input.forma === "ligacao" ? input.forma : null;
  const sala = typeof input.sala === "string" ? input.sala.trim().slice(0, 300) : "";
  return call("set_meeting_hours", (orgId) => ({
    target_org: orgId,
    target_member: member,
    target_data: {
      minutos: Number(input.minutos),
      intervalo: Number(input.intervalo),
      horarios: spans.map((span) => ({ dia: Number(span.dia), de: String(span.de), ate: String(span.ate) })),
      ...(forma ? { forma } : {}),
      ...(sala ? { sala } : {}),
    },
  }));
}

/**
 * The test phone: what the attendant would answer the person's last line, somebody new (`who` "new") or a client of a
 * case (its id). Only for who manages the attendant, with the second factor, never in a support visit, and within the
 * firm's runs of the hour (`attendant_test_gate`, 0343): it spends the firm's AI. Writes nothing but the AI's record.
 */
export async function testAttendant(input: {
  who: string;
  lines: unknown;
  state: unknown;
}): Promise<{ ok: true; answer: TestAnswer } | { ok: false; code: string }> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  if ((await cookies()).has(IMPERSONATION_MARKER_COOKIE)) return { ok: false, code: "not_allowed_in_support_session" };
  const lines = testLinesOf(input.lines);
  if (!lines) {
    const long = Array.isArray(input.lines) && input.lines.length > MOST_TEST_LINES;
    return { ok: false, code: long ? "too_long" : "invalid" };
  }
  const gate = await context.supabase.rpc("attendant_test_gate", { target_org: context.firm.id });
  if (gate.error) return { ok: false, code: refused(gate.error.message) };
  const open = (gate.data ?? {}) as { ok?: boolean; code?: string };
  if (open.ok !== true) return { ok: false, code: typeof open.code === "string" ? open.code : "failed" };
  const orgId = context.firm.id;
  const service = createServiceClient();
  const { data: named } = await service.from("firm_attendants").select("name").eq("org_id", orgId).maybeSingle();
  const attendant = typeof named?.name === "string" && named.name.trim() ? named.name.trim() : null;
  const firm = context.firm.name;

  if (input.who === "new") {
    const answer = await simulateNewContact(service, {
      orgId,
      firm,
      attendant,
      requestedBy: context.userId,
      lines,
      state: testStateOf(input.state),
    }).catch(() => null);
    return answer ? { ok: true, answer } : { ok: false, code: "failed" };
  }
  if (typeof input.who !== "string" || !/^[0-9a-f-]{36}$/i.test(input.who)) return { ok: false, code: "invalid" };
  // The case's facts under the person's own session: the database checks it is a case of their firm.
  const read = await context.supabase.rpc("attendant_test_case", { target_org: orgId, target_case: input.who });
  const testCase = read.error ? null : testCaseOf(read.data);
  if (!testCase) return { ok: false, code: "not_found" };
  const answer = await simulateClient(service, {
    orgId,
    firm,
    attendant,
    requestedBy: context.userId,
    lines,
    testCase,
  }).catch(() => null);
  return answer ? { ok: true, answer } : { ok: false, code: "failed" };
}
