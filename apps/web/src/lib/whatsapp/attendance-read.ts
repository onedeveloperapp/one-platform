import "server-only";

import { momentLabel } from "@/lib/ai/approvals";
import { isFirmFunction } from "@/lib/firm/roles";
import {
  type ContactCard,
  contactCardOf,
  funnelCardsOf,
  type QuickReply,
  type RoomThread,
  type ScheduledItem,
  type TeamPerson,
  type TeamRoom,
  type ThreadNote,
} from "@/lib/whatsapp/conversations";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * What ONE's attendance screen reads beside the list and the thread (M7 of the plan, item A, round 1; migrations 0326
 * to 0329), under the person's own session: the team, the areas, the quick replies, the rooms, a room's messages, and
 * a conversation's notes, texts left for later, answer times and contact card. Every read answers null when it failed,
 * never an empty list.
 */

type TeamRow = { user_id: string; display_name: string | null; email: string | null; firm_function: string | null };

/** The name a person of the firm goes by: the name of their profile, else the start of their e-mail. */
export const personName = (row: { display_name: string | null; email: string | null }): string =>
  row.display_name?.trim() || row.email?.split("@")[0] || "";

/** How many conversations the list reads to count who holds how many: well past what a firm holds at once. */
const HELD_READ = 5000;

/** The people of the firm, by name, with how many conversations each holds now. */
export async function readTeam(
  supabase: SupabaseClient,
  orgId: string,
): Promise<{ people: TeamPerson[]; names: Map<string, string> } | null> {
  const [team, held] = await Promise.all([
    supabase.rpc("firm_team", { target_org: orgId }),
    supabase
      .from("wa_conversations")
      .select("assigned_to")
      .eq("org_id", orgId)
      .eq("agent", "person")
      .not("assigned_to", "is", null)
      .limit(HELD_READ),
  ]);
  if (team.error || held.error) return null;
  const holding = new Map<string, number>();
  for (const row of (held.data ?? []) as { assigned_to: string | null }[]) {
    if (row.assigned_to) holding.set(row.assigned_to, (holding.get(row.assigned_to) ?? 0) + 1);
  }
  const rows = (team.data ?? []) as TeamRow[];
  const people = rows
    .map((row) => ({
      id: row.user_id,
      name: personName(row),
      firmFunction: isFirmFunction(row.firm_function) ? row.firm_function : null,
      holding: holding.get(row.user_id) ?? 0,
    }))
    .filter((person) => person.name !== "")
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  return { people, names: new Map(people.map((person) => [person.id, person.name])) };
}

/** The firm's areas in use, by name. */
export async function readAreas(
  supabase: SupabaseClient,
  orgId: string,
): Promise<{ id: string; name: string }[] | null> {
  const { data, error } = await supabase
    .from("firm_areas")
    .select("id, name")
    .eq("org_id", orgId)
    .is("removed_at", null)
    .order("name");
  if (error) return null;
  return ((data ?? []) as { id: string; name: string }[]).map((row) => ({ id: row.id, name: row.name }));
}

/** The firm's quick replies in use, by their word. */
export async function readQuickReplies(supabase: SupabaseClient, orgId: string): Promise<QuickReply[] | null> {
  const { data, error } = await supabase
    .from("wa_quick_replies")
    .select("id, shortcut, body")
    .eq("org_id", orgId)
    .is("archived_at", null)
    .order("shortcut");
  if (error) return null;
  return (data ?? []) as QuickReply[];
}

/** The rooms of the team the person is in (0329), with what waits for them in each. */
export async function readRooms(
  supabase: SupabaseClient,
  orgId: string,
): Promise<{ list: TeamRoom[]; manages: boolean } | null> {
  const { data, error } = await supabase.rpc("firm_team_rooms", { target_org: orgId });
  if (error || !data || typeof data !== "object") return null;
  const answer = data as { manages?: unknown; rooms?: unknown };
  const list = (Array.isArray(answer.rooms) ? answer.rooms : []).flatMap((item) => {
    const room = (item ?? {}) as Record<string, unknown>;
    return typeof room.id === "string" && typeof room.name === "string"
      ? [{ id: room.id, name: room.name, unread: typeof room.unread === "number" ? room.unread : 0 }]
      : [];
  });
  return { list, manages: answer.manages === true };
}

/** How many messages of a room the screen shows, the latest ones. */
export const ROOM_MESSAGES_SHOWN = 80;

/** A room of the team with its latest messages, for one of its people; null when it is not theirs or not read. */
export async function readRoom(
  supabase: SupabaseClient,
  orgId: string,
  roomId: string,
  me: string,
  names: Map<string, string>,
  timeZone: string | null,
): Promise<RoomThread | null> {
  const [room, members, written] = await Promise.all([
    supabase.from("chatwoot_rooms").select("id, name, archived_at").eq("org_id", orgId).eq("id", roomId).maybeSingle(),
    supabase.from("chatwoot_room_members").select("user_id").eq("org_id", orgId).eq("room_id", roomId),
    supabase
      .from("team_room_messages")
      .select("id, author_id, body, created_at")
      .eq("org_id", orgId)
      .eq("room_id", roomId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(ROOM_MESSAGES_SHOWN + 1),
  ]);
  if (room.error || members.error || written.error || !room.data) return null;
  const people = ((members.data ?? []) as { user_id: string }[]).map((row) => row.user_id);
  // A room is read by its people only (0329): who manages the rooms sees one, and writes in none they are not in.
  const row = room.data as { id: string; name: string; archived_at: string | null };
  if (row.archived_at || !people.includes(me)) return null;
  const rows = (written.data ?? []) as { id: string; author_id: string | null; body: string; created_at: string }[];
  return {
    id: row.id,
    name: row.name,
    olderHidden: rows.length > ROOM_MESSAGES_SHOWN,
    messages: rows
      .slice(0, ROOM_MESSAGES_SHOWN)
      .reverse()
      .map((message) => ({
        id: message.id,
        at: message.created_at,
        momentLabel: momentLabel(message.created_at, timeZone),
        authorName: (message.author_id && names.get(message.author_id)) || null,
        mine: message.author_id === me,
        body: message.body,
      })),
    people: people
      .filter((id) => id !== me && names.has(id))
      .map((id) => ({ id, name: names.get(id) as string }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
  };
}

/** How many notes and texts left for later the thread reads, the latest ones. */
const NOTES_READ = 80;

/** What the thread of a conversation reads beside its messages: its notes, its texts for later, its answer times. */
export type ThreadExtras = {
  notes: ThreadNote[];
  scheduled: ScheduledItem[];
  /** How long the client waited for each answer, in seconds, by the answer's message. */
  answeredIn: Map<string, number>;
  contact: ContactCard | null;
};

export async function readThreadExtras(
  supabase: SupabaseClient,
  input: {
    orgId: string;
    conversationId: string;
    messageIds: readonly string[];
    me: string;
    /** Who decides for the firm takes back a text anybody left; anybody else, their own. */
    decidesForFirm: boolean;
    names: Map<string, string>;
    timeZone: string | null;
  },
): Promise<ThreadExtras | null> {
  const [notes, later, waits, contact, referred, funnel] = await Promise.all([
    supabase
      .from("wa_conversation_notes")
      .select("id, author_id, body, created_at")
      .eq("org_id", input.orgId)
      .eq("conversation_id", input.conversationId)
      .order("created_at", { ascending: false })
      .limit(NOTES_READ),
    supabase
      .from("wa_scheduled_messages")
      .select("id, author_id, body, send_at, status, outcome_code, settled_at")
      .eq("org_id", input.orgId)
      .eq("conversation_id", input.conversationId)
      .in("status", ["scheduled", "not_sent"])
      .order("send_at", { ascending: false })
      .limit(NOTES_READ),
    input.messageIds.length > 0
      ? supabase
          .from("wa_waits")
          .select("reply_message_id, started_at, ended_at")
          .eq("org_id", input.orgId)
          .eq("conversation_id", input.conversationId)
          .eq("outcome", "answered")
          .in("reply_message_id", [...input.messageIds])
      : Promise.resolve({ data: [], error: null }),
    supabase.rpc("conversation_contact", { target_conversation: input.conversationId }),
    // The colleague ONE referred the contact to (0340), the latest: who, by which registration, when.
    supabase
      .from("firm_referrals")
      .select("colleague_name, colleague_oab, created_at")
      .eq("org_id", input.orgId)
      .eq("conversation_id", input.conversationId)
      .order("created_at", { ascending: false })
      .limit(1),
    // Where the contact stands on the Funil of each area with a card of theirs (0336).
    supabase.rpc("conversation_funnel", { target_conversation: input.conversationId }),
  ]);
  if (notes.error || later.error || waits.error) return null;

  const answeredIn = new Map<string, number>();
  for (const row of (waits.data ?? []) as {
    reply_message_id: string | null;
    started_at: string;
    ended_at: string | null;
  }[]) {
    if (!row.reply_message_id || !row.ended_at) continue;
    const seconds = (Date.parse(row.ended_at) - Date.parse(row.started_at)) / 1000;
    if (Number.isFinite(seconds) && seconds >= 0) answeredIn.set(row.reply_message_id, seconds);
  }

  return {
    notes: ((notes.data ?? []) as { id: string; author_id: string | null; body: string; created_at: string }[])
      .reverse()
      .map((row) => ({
        id: row.id,
        at: row.created_at,
        momentLabel: momentLabel(row.created_at, input.timeZone),
        authorName: (row.author_id && input.names.get(row.author_id)) || null,
        body: row.body,
      })),
    scheduled: (
      (later.data ?? []) as {
        id: string;
        author_id: string | null;
        body: string;
        send_at: string;
        status: string;
        outcome_code: string | null;
        settled_at: string | null;
      }[]
    )
      .reverse()
      .map((row) => {
        const notSent = row.status === "not_sent";
        const outcome =
          row.outcome_code === "window_closed" ||
          row.outcome_code === "number_disconnected" ||
          row.outcome_code === "opted_out" ||
          row.outcome_code === "author_left"
            ? row.outcome_code
            : null;
        return {
          id: row.id,
          body: row.body,
          sendAt: row.send_at,
          sendLabel: momentLabel(row.send_at, input.timeZone),
          status: notSent ? ("not_sent" as const) : ("scheduled" as const),
          outcome: notSent ? outcome : null,
          authorName: (row.author_id && input.names.get(row.author_id)) || null,
          mayCancel: !notSent && (row.author_id === input.me || input.decidesForFirm),
          at: notSent ? (row.settled_at ?? row.send_at) : row.send_at,
        };
      }),
    answeredIn,
    // A card that could not be read leaves its column saying so; the thread stays.
    contact: withFunnel(
      contact.error ? null : withReferral(contactCardOf(contact.data), referred, input.timeZone),
      funnel,
    ),
  };
}

/** The card with the contact's cards on the Funil, one per area; read with an error, the card keeps its own line. */
function withFunnel(card: ContactCard | null, read: { data: unknown; error: unknown }): ContactCard | null {
  if (!card || read.error) return card;
  return { ...card, funnelCards: funnelCardsOf(read.data) };
}

/** The card with the colleague ONE referred the contact to; a referral that could not be read is left out. */
function withReferral(
  card: ContactCard | null,
  read: { data: unknown; error: unknown },
  timeZone: string | null,
): ContactCard | null {
  if (!card || read.error) return card;
  const row = ((read.data ?? []) as { colleague_name: string; colleague_oab: string; created_at: string }[])[0];
  return row
    ? {
        ...card,
        referral: {
          colleague: row.colleague_name,
          oab: row.colleague_oab,
          at: row.created_at,
          atLabel: momentLabel(row.created_at, timeZone),
        },
      }
    : card;
}

/** The mark of what the attendance screen shows (`firm_inbox_pulse`, 0327 and 0329), read with what it shows. */
export async function readPulse(
  supabase: SupabaseClient,
  orgId: string,
  conversationId: string | null,
): Promise<string | null> {
  const { data, error } = await supabase.rpc("firm_inbox_pulse", {
    target_org: orgId,
    target_conversation: conversationId,
  });
  return error || typeof data !== "string" ? null : data;
}
