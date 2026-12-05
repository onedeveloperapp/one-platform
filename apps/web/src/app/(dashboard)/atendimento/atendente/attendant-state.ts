import "server-only";

import { cookies } from "next/headers";

import type { AutonomyDecisionView } from "@/components/firm/decision-card";
import { momentLabel, type SecondFactorState } from "@/lib/ai/approvals";
import { type AreaScriptsState, readAreaScripts } from "@/lib/areas/script-actions";
import { type AutonomyDecision, firmAutonomyOf } from "@/lib/firm/autonomy";
import { type FirmMessages, readFirmMessages } from "@/lib/firm/message-actions";
import { type PersonalityState, readFirmPersonality } from "@/lib/firm/personality-actions";
import { getMemberContext } from "@/lib/member/context";
import { IMPERSONATION_MARKER_COOKIE } from "@flyee/auth";
import { formatPhoneBr } from "@flyee/fields";
import { formatOab, type OabState } from "@flyee/rules/oab";

/**
 * What the Atendente page shows (M7's round 3, item B, migrations 0340 to 0344), read under the person's own session:
 * who the attendant is, the areas it attends and the colleagues it refers, the words it says in a conversation, what
 * it decides alone, each lawyer's hours for meetings, and, for who manages it, the cases its test phone may play.
 * Each part that cannot be read is said so in its tab, never as empty.
 */

/** The three decisions of the conversation, as "O que o ONE decide" has them. */
export const ATTENDANT_DECISIONS: readonly AutonomyDecision[] = [
  "reply_client",
  "open_case_from_chat",
  "send_client_link",
];

export type AttendantColleague = {
  id: string;
  name: string;
  oab: string;
  oabUf: string;
  oabNumber: string;
  city: string;
  phone: string | null;
  email: string | null;
  areas: string[];
  referrals: number;
};

export type AttendantReferral = {
  id: string;
  at: string;
  contact: string;
  area: string;
  colleague: string;
  byState: boolean;
};

export type MeetingSpanView = { weekday: number; from: string; to: string };

/** How a lawyer meets a client (0350): a call on the firm's WhatsApp, their video room, or the firm's office. */
export type MeetingMode = "call" | "video" | "office";

export type AttendantLawyer = {
  userId: string;
  name: string;
  partner: boolean;
  minutes: number;
  gap: number;
  spans: MeetingSpanView[];
  mode: MeetingMode;
  /** The address of their video room, for a video meeting. */
  room: string | null;
};

export type AttendantState =
  | {
      kind: "ready";
      firm: string;
      me: string;
      /** A partner, or who manages the firm: names the attendant, registers colleagues, sets anybody's hours. */
      manages: boolean;
      /** Decides for the firm what a partner decides (0078): the words of the conversation and ONE's decisions. */
      decides: boolean;
      supportVisit: boolean;
      secondFactor: SecondFactorState;
      name: string | null;
      number: string | null;
      modules: { key: string; name: string }[];
      personality: PersonalityState | null;
      areaScripts: AreaScriptsState | null;
      colleagues: AttendantColleague[] | null;
      /** The areas the firm does not attend, which ONE refers; null when they could not be read. */
      referable: { key: string; name: string }[] | null;
      areaNames: Record<string, string>;
      referrals: AttendantReferral[] | null;
      messages: FirmMessages["messages"] | null;
      messagesEditable: boolean;
      decisions: AutonomyDecisionView[] | null;
      lawyers: AttendantLawyer[] | null;
      office: { from: string; to: string; saturdays: boolean } | null;
      /** Whether the firm's office has its address in ONE: a meeting at the office tells the client where to go. */
      officeAddress: boolean;
      testCases: { id: string; seq: number; client: string }[];
    }
  | { kind: "no-firm" }
  | { kind: "unavailable" };

const clock = (value: unknown): string => (typeof value === "string" ? value.slice(0, 5) : "");

/** A number as WhatsApp keeps it (`5562...`), as people read it. */
function phoneOf(value: string | null | undefined): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return null;
  return formatPhoneBr(digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits);
}

export async function loadAttendant(): Promise<AttendantState> {
  const context = await getMemberContext();
  if (!context) return { kind: "unavailable" };
  if (!context.firm) return { kind: "no-firm" };
  const db = context.supabase;
  const org = context.firm.id;
  const [
    manages,
    decides,
    cookieStore,
    assurance,
    named,
    numbers,
    personality,
    areaScripts,
    colleagues,
    colleagueAreas,
    referable,
    lawAreas,
    referrals,
    referralCounts,
    messages,
    autonomy,
    team,
    settings,
    hours,
    operation,
    address,
  ] = await Promise.all([
    db.rpc("manages_attendant", { target_org: org }),
    db.rpc("decides_for_firm", { target_org: org }),
    cookies(),
    db.auth.mfa.getAuthenticatorAssuranceLevel(),
    db.from("firm_attendants").select("name").eq("org_id", org).maybeSingle(),
    db.from("wa_numbers").select("display_phone_number").eq("org_id", org).eq("status", "active").limit(1),
    readFirmPersonality().catch(() => null),
    readAreaScripts().catch(() => null),
    db
      .from("firm_colleagues")
      .select("id, name, oab_uf, oab_number, city, phone, email")
      .eq("org_id", org)
      .is("removed_at", null)
      .order("position")
      .order("created_at"),
    db.from("firm_colleague_areas").select("colleague_id, law_area").eq("org_id", org),
    db.rpc("firm_referable_areas", { target_org: org }),
    db.from("law_areas").select("key, name"),
    db
      .from("firm_referrals")
      .select("id, created_at, law_area, colleague_id, colleague_name, chosen_by, conversation_id")
      .eq("org_id", org)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(5),
    db.rpc("firm_colleague_referrals", { target_org: org }),
    readFirmMessages().catch(() => null),
    db.rpc("firm_autonomy", { target_org: org }),
    db.rpc("firm_team", { target_org: org }),
    db
      .from("meeting_settings")
      .select("user_id, meeting_minutes, gap_minutes, meeting_mode, video_link")
      .eq("org_id", org),
    db.from("meeting_hours").select("user_id, weekday, starts_at, ends_at").eq("org_id", org).order("starts_at"),
    db.from("firm_operations").select("hours_from, hours_to, saturdays").eq("org_id", org).maybeSingle(),
    db.from("organizations").select("office_street, office_city").eq("id", org).maybeSingle(),
  ]);

  const supportVisit = cookieStore.has(IMPERSONATION_MARKER_COOKIE);
  const secondFactor: SecondFactorState =
    assurance.data?.currentLevel === "aal2" ? "ok" : assurance.data?.nextLevel === "aal2" ? "challenge" : "missing";
  const managesIt = !manages.error && manages.data === true;
  const areaNames: Record<string, string> = Object.fromEntries(
    ((lawAreas.data ?? []) as { key: string; name: string }[]).map((area) => [area.key, area.name]),
  );

  // Colleagues, each with its areas and how many times ONE referred them, counted whole in the database (0343).
  const referralRows = (referrals.error ? [] : (referrals.data ?? [])) as {
    id: string;
    created_at: string;
    law_area: string;
    colleague_id: string;
    colleague_name: string;
    chosen_by: string;
    conversation_id: string | null;
  }[];
  const counted = new Map(
    ((referralCounts.data ?? []) as { colleague_id: string; referrals: number | string }[]).map((row) => [
      row.colleague_id,
      Number(row.referrals) || 0,
    ]),
  );
  const areasOf = new Map<string, string[]>();
  for (const row of (colleagueAreas.data ?? []) as { colleague_id: string; law_area: string }[]) {
    areasOf.set(row.colleague_id, [...(areasOf.get(row.colleague_id) ?? []), row.law_area]);
  }
  const colleagueList: AttendantColleague[] | null =
    colleagues.error || colleagueAreas.error || referralCounts.error
      ? null
      : (
          (colleagues.data ?? []) as {
            id: string;
            name: string;
            oab_uf: string;
            oab_number: string;
            city: string;
            phone: string | null;
            email: string | null;
          }[]
        ).map((row) => ({
          id: row.id,
          name: row.name,
          oab: formatOab({ uf: row.oab_uf as OabState, number: row.oab_number }),
          oabUf: row.oab_uf,
          oabNumber: row.oab_number,
          city: row.city,
          phone: row.phone,
          email: row.email,
          areas: areasOf.get(row.id) ?? [],
          referrals: counted.get(row.id) ?? 0,
        }));

  // The last referrals, with who was referred by the name of their conversation.
  const latest = referralRows;
  const conversationIds = latest.map((row) => row.conversation_id).filter((id): id is string => Boolean(id));
  const contacts = conversationIds.length
    ? await db.from("wa_conversations").select("id, contact_name, saved_name").in("id", conversationIds)
    : { data: [], error: null };
  const contactName = new Map(
    ((contacts.data ?? []) as { id: string; contact_name: string | null; saved_name: string | null }[]).map((row) => [
      row.id,
      row.saved_name?.trim() || row.contact_name?.trim() || "",
    ]),
  );

  // The lawyers of the firm, each with their hours.
  const teamRows = (team.error ? null : (team.data ?? [])) as
    | { user_id: string; display_name: string | null; email: string | null; firm_function: string | null }[]
    | null;
  const settingRows = (settings.data ?? []) as {
    user_id: string;
    meeting_minutes: number;
    gap_minutes: number;
    meeting_mode: string | null;
    video_link: string | null;
  }[];
  const hourRows = (hours.data ?? []) as { user_id: string; weekday: number; starts_at: string; ends_at: string }[];
  const lawyers: AttendantLawyer[] | null =
    teamRows === null || settings.error || hours.error
      ? null
      : teamRows
          .filter((person) => person.firm_function === "socio" || person.firm_function === "advogado")
          .map((person) => {
            const own = settingRows.find((row) => row.user_id === person.user_id);
            const mode: MeetingMode =
              own?.meeting_mode === "video" ? "video" : own?.meeting_mode === "office" ? "office" : "call";
            return {
              userId: person.user_id,
              name: person.display_name?.trim() || person.email?.split("@")[0] || "",
              partner: person.firm_function === "socio",
              minutes: own?.meeting_minutes ?? 30,
              gap: own?.gap_minutes ?? 0,
              mode,
              room: own?.video_link ?? null,
              spans: hourRows
                .filter((row) => row.user_id === person.user_id)
                .map((row) => ({ weekday: row.weekday, from: clock(row.starts_at), to: clock(row.ends_at) }))
                .sort((left, right) => left.weekday - right.weekday || left.from.localeCompare(right.from)),
            };
          })
          .sort((left, right) => Number(right.partner) - Number(left.partner) || left.name.localeCompare(right.name));

  const names = new Map((teamRows ?? []).map((person) => [person.user_id, person.display_name?.trim() || ""]));
  const decisions = autonomy.error ? null : firmAutonomyOf(autonomy.data);

  // The cases the test phone may play a client of: only for who manages the attendant, outside a support visit.
  const testCases =
    managesIt && !supportVisit
      ? await db.rpc("attendant_test_cases", { target_org: org }).then(({ data, error }) =>
          error
            ? []
            : ((data ?? []) as { case_id: string; seq: number; client: string | null }[]).map((row) => ({
                id: row.case_id,
                seq: row.seq,
                client: row.client ?? "",
              })),
        )
      : [];

  const office = operation.data as { hours_from: string | null; hours_to: string | null; saturdays: boolean } | null;
  const catalogNames = new Map((context.catalog ?? []).map((entry) => [entry.key, entry.name]));

  return {
    kind: "ready",
    firm: context.firm.name,
    me: context.userId,
    manages: managesIt,
    decides: !decides.error && decides.data === true,
    supportVisit,
    secondFactor,
    name: (named.data as { name: string | null } | null)?.name ?? null,
    number: phoneOf(((numbers.data ?? []) as { display_phone_number: string | null }[])[0]?.display_phone_number),
    modules: context.modules.map((key) => ({ key, name: catalogNames.get(key) ?? key })),
    personality,
    areaScripts,
    colleagues: colleagueList,
    referable: referable.error ? null : ((referable.data ?? []) as { key: string; name: string }[]),
    areaNames,
    referrals: referrals.error
      ? null
      : latest.map((row) => ({
          id: row.id,
          at: momentLabel(row.created_at, context.profile.timezone),
          contact: (row.conversation_id && contactName.get(row.conversation_id)) || "",
          area: areaNames[row.law_area] ?? row.law_area,
          colleague: row.colleague_name,
          byState: row.chosen_by === "state",
        })),
    messages: messages && messages.ok ? messages.data.messages : null,
    messagesEditable: !decides.error && decides.data === true && !supportVisit,
    decisions: decisions
      ? decisions
          .filter((decision) => ATTENDANT_DECISIONS.includes(decision.key))
          .map((decision) => ({
            ...decision,
            changedByName: decision.changedBy ? names.get(decision.changedBy) || null : null,
            changedLabel: decision.changedAt ? momentLabel(decision.changedAt, context.profile.timezone) : null,
          }))
      : null,
    lawyers,
    office:
      office?.hours_from && office.hours_to
        ? { from: clock(office.hours_from), to: clock(office.hours_to), saturdays: office.saturdays === true }
        : null,
    officeAddress: Boolean(
      (address.data as { office_street: string | null; office_city: string | null } | null)?.office_street &&
        (address.data as { office_city: string | null } | null)?.office_city,
    ),
    testCases,
  };
}
