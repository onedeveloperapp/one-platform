import { DOCUMENT_KIND_KEY, type DocumentKind } from "@/lib/cases/cases";
import type { ContactMeetings } from "@/lib/conversations/meetings";
import type { WaitingReply } from "@/lib/conversations/reply";
import type { FirmFunction, OrgRole } from "@/lib/firm/roles";
import type { PageScope } from "@/lib/modules/offer";
import type { TaskCard, TaskColumn } from "@/lib/tasks/tasks";
import type { InboxCounts, InboxSort, InboxView } from "@/lib/whatsapp/inbox-list";

/**
 * The firm's conversations as the screens read them (migration 0019): types
 * and the pure rules of the screen. The reads are in the page, under the
 * person's own session; every write is a function of the database, reached
 * through `lib/whatsapp/actions.ts`.
 */

export type WhatsAppState = "active" | "disconnected" | "none";

export type ConversationSummary = {
  id: string;
  numberId: string;
  /** The person's number, digits only. */
  contact: string;
  /** The name the firm's phone has for the person, else the one WhatsApp shows, else the number. */
  name: string;
  phoneLabel: string;
  preview: string | null;
  /**
   * The last message is a reminder of the firm's bills (0321) and the reader does not read the books: its words (an
   * amount, the firm's Pix) are not shown, only that it went.
   */
  previewReminder?: boolean;
  lastDirection: "in" | "out" | null;
  /**
   * The person wrote last, through the platform, and nobody of the firm answered. A last word that
   * came with the history of the number, from before it was connected, waits for nobody.
   */
  waiting: boolean;
  /** When the last message was, already written on the reader's clock. */
  lastLabel: string | null;
  unread: number;
  /** Free text may be sent: the person wrote within the service window. */
  windowOpen: boolean;
  /** When the window closes, written on the reader's clock. Null when it is closed. */
  windowClosesLabel: string | null;
  /** When the window closes, as a time; null when it is closed. */
  windowClosesAt: string | null;
  optedOut: boolean;
  /** The number this conversation is on is connected. */
  numberActive: boolean;
  /** The number is a simulated one: the screen offers to play the person's side. */
  simulated: boolean;
  /** The number is the firm's test chat (0047): the person's side is played on its page. */
  test: boolean;
  /** Who answers it (0048): ONE, or a person of the firm who took it over or whom ONE called. */
  agent: "one" | "person";
  /** Why ONE called a person, while the conversation waits for one. */
  calledReason: string | null;
  /** An answer of ONE waits for a person's "Enviar" in it. */
  replyWaiting: boolean;
  /** Who of the firm holds it (0327): who took it from ONE or was passed it; null while ONE answers it. */
  holderId: string | null;
  holderName: string | null;
  /** Since when the client waits for an answer (0326), and whose the answer is; null when nobody waits. */
  waitSince: string | null;
  waitSide: "one" | "team" | null;
  /** The wait is a long one (the setting's hours, two). */
  longWait: boolean;
  /** The area of the firm the conversation is of. */
  areaName: string | null;
  /** The client came from an ad (0207). */
  fromAd: boolean;
  /** A meeting of the client with a lawyer was held and nobody decided how the case goes on by the end of the day
   * after it (0352): why the conversation waits for the team. */
  meetingOwed: boolean;
  /** Who wrote the last message: the client, the firm's phone, ONE, or a person of the firm (named). */
  lastBy: "client" | "phone" | "one" | "person" | null;
  lastByName: string | null;
};

/** What `firm_inbox_rows` (0327) says of a row beyond the conversation's own columns. */
export type InboxRowExtra = Pick<
  ConversationSummary,
  | "holderId"
  | "holderName"
  | "waitSince"
  | "waitSide"
  | "longWait"
  | "areaName"
  | "fromAd"
  | "meetingOwed"
  | "lastBy"
  | "lastByName"
>;

export const NO_ROW_EXTRA: InboxRowExtra = {
  holderId: null,
  holderName: null,
  waitSince: null,
  waitSide: null,
  longWait: false,
  areaName: null,
  fromAd: false,
  meetingOwed: false,
  lastBy: null,
  lastByName: null,
};

const LAST_BY = ["client", "phone", "one", "person"] as const;

/** Each row's extra of `firm_inbox_rows`, by the conversation's id; what is not one is left out. */
export function inboxRowExtras(data: unknown): Map<string, InboxRowExtra> {
  const extras = new Map<string, InboxRowExtra>();
  for (const item of Array.isArray(data) ? data : []) {
    const row = (item ?? {}) as Record<string, unknown>;
    if (typeof row.id !== "string") continue;
    const text = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value : null);
    extras.set(row.id, {
      holderId: row.agent === "person" ? text(row.assigned_to) : null,
      holderName: row.agent === "person" ? text(row.assigned_name) : null,
      waitSince: text(row.wait_since),
      waitSide: row.wait_side === "one" || row.wait_side === "team" ? row.wait_side : null,
      longWait: row.long_wait === true,
      areaName: text(row.area_name),
      fromAd: row.from_ad === true,
      meetingOwed: row.meeting_owed === true,
      lastBy: (LAST_BY as readonly unknown[]).includes(row.last_by) ? (row.last_by as InboxRowExtra["lastBy"]) : null,
      lastByName: text(row.last_by_name),
    });
  }
  return extras;
}

/**
 * The status of a row of the list, as its chip says it (the canvas): ONE called a person or a person wrote and waits
 * ("Espera uma pessoa"), a long wait ("Esperando há 2 h"), a meeting with a lawyer nobody decided ("Reunião sem
 * decisão", 0352), held by a colleague ("Com Paulo Sena"), or ONE's.
 */
export type RowStatus =
  | { kind: "waits-person" }
  | { kind: "long-wait"; hours: number }
  | { kind: "meeting" }
  | { kind: "with"; name: string }
  | { kind: "mine" }
  | { kind: "one" }
  | { kind: "none" };

export function rowStatus(row: ConversationSummary, me: string, now: number): RowStatus {
  if (row.waitSince && row.longWait) {
    const hours = Math.max(1, Math.floor((now - Date.parse(row.waitSince)) / 3_600_000));
    return { kind: "long-wait", hours };
  }
  if (row.calledReason || row.replyWaiting || (row.waitSide === "team" && row.waitSince))
    return { kind: "waits-person" };
  if (row.meetingOwed) return { kind: "meeting" };
  if (row.agent === "person" && row.holderId === me) return { kind: "mine" };
  if (row.agent === "person" && row.holderName) return { kind: "with", name: row.holderName };
  if (row.agent === "one") return { kind: "one" };
  return { kind: "none" };
}

/** How long a client waited for an answer, in words' parts: seconds under a minute, minutes under an hour, hours. */
export function waitParts(seconds: number): { unit: "s" | "min" | "h"; value: number } {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < 60) return { unit: "s", value: whole };
  if (whole < 3600) return { unit: "min", value: Math.round(whole / 60) };
  return { unit: "h", value: Math.round(whole / 3600) };
}

/** A note of the team in a conversation (0327): never sent to the client. */
export type ThreadNote = {
  id: string;
  at: string;
  momentLabel: string;
  authorName: string | null;
  body: string;
};

/** A text left to go later (0328): still to go, or one that could not go, with why. */
export type ScheduledItem = {
  id: string;
  body: string;
  sendAt: string;
  sendLabel: string;
  status: "scheduled" | "not_sent";
  outcome: "window_closed" | "number_disconnected" | "opted_out" | "author_left" | null;
  authorName: string | null;
  /** The person looking left it, or decides for the firm: they may take it back. */
  mayCancel: boolean;
  /** When it settled, for a text that could not go: where it sits among the messages. */
  at: string;
};

/** The contact's card (0327, `conversation_contact`), as the third column shows it. */
export type ContactCard = {
  person: { id: string; name: string; city: string | null; uf: string | null } | null;
  state: string | null;
  funnel: string | null;
  area: string | null;
  channel: { provider: string | null; phone: string | null; name: string | null } | null;
  origin: { kind: string | null; ad: string | null; referredBy: string | null };
  case: {
    id: string;
    seq: number;
    status: string | null;
    incident: string | null;
    module: string | null;
    area: string | null;
  } | null;
  cases: number;
  lawyer: { id: string; name: string } | null;
  /** The contact's cards on the Funil (0336), one per area, read beside the card. */
  funnelCards?: FunnelCardLine[];
  /** The colleague of another area ONE referred the contact to (0340), read beside the card. */
  referral?: { colleague: string; oab: string; at: string; atLabel: string } | null;
};

/** A contact's card on the Funil of an area (`conversation_funnel`, 0336): the open one, or the latest closed. */
export type FunnelCardLine = {
  areaId: string;
  area: string;
  stage: string;
  outcome: "won" | "lost" | null;
  valueCents: number | null;
};

export function funnelCardsOf(raw: unknown): FunnelCardLine[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    if (typeof row.area_id !== "string" || typeof row.area !== "string" || typeof row.stage !== "string") return [];
    return [
      {
        areaId: row.area_id,
        area: row.area,
        stage: row.stage,
        outcome: row.outcome === "won" || row.outcome === "lost" ? row.outcome : null,
        valueCents: typeof row.value_cents === "number" ? row.value_cents : null,
      },
    ];
  });
}

/** The contact's card as the database answers it; null when it is not one. */
export function contactCardOf(raw: unknown): ContactCard | null {
  const value = (raw ?? null) as Record<string, unknown> | null;
  if (!value || value.ok !== true) return null;
  const text = (item: unknown) => (typeof item === "string" && item.trim() !== "" ? item : null);
  const object = (item: unknown) => (item && typeof item === "object" ? (item as Record<string, unknown>) : null);
  const person = object(value.person);
  const channel = object(value.channel);
  const origin = object(value.origin) ?? {};
  const found = object(value.case);
  const area = object(value.area);
  const lawyer = object(value.lawyer);
  return {
    person:
      person && typeof person.id === "string" && text(person.name)
        ? { id: person.id, name: String(person.name), city: text(person.city), uf: text(person.uf) }
        : null,
    state: text(value.state),
    funnel: text(value.funnel),
    area: area ? text(area.name) : null,
    channel: channel
      ? { provider: text(channel.provider), phone: text(channel.phone), name: text(channel.name) }
      : null,
    origin: { kind: text(origin.kind), ad: text(origin.ad), referredBy: text(origin.referred_by) },
    case:
      found && typeof found.id === "string" && typeof found.seq === "number"
        ? {
            id: found.id,
            seq: found.seq,
            status: text(found.status),
            incident: text(found.incident),
            module: text(found.module),
            area: text(found.area),
          }
        : null,
    cases: typeof value.cases === "number" ? value.cases : 0,
    lawyer:
      lawyer && typeof lawyer.id === "string" && text(lawyer.name)
        ? { id: lawyer.id, name: String(lawyer.name) }
        : null,
  };
}

/** A person of the firm, as the screen offers them: to pass a conversation to, to mention, to filter by. */
export type TeamPerson = {
  id: string;
  name: string;
  firmFunction: FirmFunction | null;
  /** How many conversations they hold now. */
  holding: number;
};

/** A quick reply of the firm (0327): called by its word after a slash. */
export type QuickReply = { id: string; shortcut: string; body: string };

/** A room of the team the person is in (0329), with how many messages of others wait for them there. */
export type TeamRoom = { id: string; name: string; unread: number };

/** A message in a room of the team (0329). */
export type RoomMessage = {
  id: string;
  at: string;
  momentLabel: string;
  authorName: string | null;
  mine: boolean;
  body: string;
};

/** The room open beside the list. */
export type RoomThread = {
  id: string;
  name: string;
  messages: RoomMessage[];
  olderHidden: boolean;
  /** Its people, but the person looking: who a message may call. */
  people: { id: string; name: string }[];
};

/** The words of the quick replies' and the mentions' search: what was typed after the slash or the at. */
export function tokenBeforeCaret(text: string, caret: number, mark: "/" | "@"): string | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf(mark);
  if (at < 0) return null;
  // The mark starts the text or follows a space, and nothing typed after it is a space.
  if (at > 0 && !/\s/.test(before.charAt(at - 1))) return null;
  const typed = before.slice(at + 1);
  if (/\s/.test(typed) || typed.length > 40) return null;
  return typed;
}

/** The text with the token before the caret (and its mark) replaced: what choosing a quick reply or a person does. */
export function replaceToken(
  text: string,
  caret: number,
  mark: "/" | "@",
  replacement: string,
): { text: string; caret: number } {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf(mark);
  if (at < 0) return { text, caret };
  const next = `${text.slice(0, at)}${replacement}${text.slice(caret)}`;
  return { text: next, caret: at + replacement.length };
}

export type MessageStatus = "received" | "queued" | "sending" | "sent" | "delivered" | "read" | "failed";

export type ThreadMessage = {
  id: string;
  direction: "in" | "out";
  /** `cloud`: through the platform. `app`: typed on the firm's phone. `history`: from before the number was connected. */
  origin: "cloud" | "app" | "history";
  kind: string;
  body: string | null;
  status: MessageStatus;
  errorCode: string | null;
  momentLabel: string;
  /** Who of the firm wrote it here, or approved ONE's answer. Null for what came in, for the phone and for somebody who left. */
  authorName: string | null;
  /** When it was, for the order of the conversation. */
  at: string;
  /** ONE wrote it: its own words (a link, a notice, the first word on a flight) or a model's answer. */
  byOne: boolean;
  /** A model's answer: a run of the task that answers the passenger. */
  aiRun: boolean;
  templateName: string | null;
  media: { state: "none" | "pending" | "stored" | "failed"; fileId: string | null; filename: string | null };
  /** How long the client waited for this answer, in seconds (0326: the wait it ended); null when it ended none. */
  answeredIn: number | null;
  /** A reminder of the firm's bills (0321) to a reader who does not read the books: its body is not sent to the screen. */
  reminder?: boolean;
};

/** What ONE did in a conversation, or who took it over, as the thread tells it (`wa_conversation_events`). */
export type ThreadEvent = {
  id: string;
  kind: string;
  at: string;
  momentLabel: string;
  caseId: string | null;
  seq: number | null;
  reason: string | null;
  actorName: string | null;
  fromPhone: boolean;
  /** The kind of paper ONE joined to the case, for `document_joined`. */
  paper: string | null;
  /** The way a new contact went, for `routed` (0257); its area is the `reason`. */
  way?: string | null;
  /** Who received the conversation, for `passed` (0327), and the note left for them. */
  toName?: string | null;
  note?: string | null;
  /** A meeting's moment and its lawyer, for `meeting_booked` and `meeting_changed` (0350). */
  when?: string | null;
  lawyer?: string | null;
  /** The case stayed paused until the meeting set, for `meeting_booked`. */
  paused?: boolean;
};

/**
 * The ways of a new contact the thread tells: a person called or a conversation set aside tell themselves, and so
 * does a vacancy's selection, by the conversation set aside with its reason (0334); the question of which, here, and
 * the referral to a colleague (0340), whose name the conversation set aside says.
 */
export const TOLD_WAYS = ["greet", "ask", "decline", "closed", "vacancy_ask", "referred"] as const;

/**
 * The words of each event of a conversation, with what they name; `paperKey` is the name of a paper ONE
 * joined to the case, said as `paper`.
 */
export function eventWords(event: ThreadEvent): {
  key: string;
  values: Record<string, string | number>;
  paperKey?: string;
} {
  switch (event.kind) {
    case "case_opened":
      return { key: "inbox-event-case-opened", values: { seq: event.seq ?? 0 } };
    case "document_joined":
      return {
        key: "inbox-event-document-joined",
        values: { seq: event.seq ?? 0 },
        paperKey: DOCUMENT_KIND_KEY[(event.paper ?? "other") as DocumentKind] ?? DOCUMENT_KIND_KEY.other,
      };
    case "statement_joined":
      return { key: "inbox-event-statement-joined", values: { seq: event.seq ?? 0 } };
    case "link_sent":
      return { key: "inbox-event-link-sent", values: {} };
    case "person_called":
      return { key: "inbox-event-person-called", values: { reason: event.reason ?? "" } };
    case "taken_over":
      return event.fromPhone
        ? { key: "inbox-event-taken-over-phone", values: {} }
        : event.actorName
          ? { key: "inbox-event-taken-over", values: { name: event.actorName } }
          : { key: "inbox-event-taken-over-unnamed", values: {} };
    case "passed":
      // Who passed it may have left the firm: the thread then says only to whom it went.
      return event.toName
        ? event.actorName
          ? {
              key: event.note ? "inbox-event-passed-note" : "inbox-event-passed",
              values: { name: event.actorName, to: event.toName, note: event.note ?? "" },
            }
          : {
              key: event.note ? "inbox-event-passed-to-note" : "inbox-event-passed-to",
              values: { to: event.toName, note: event.note ?? "" },
            }
        : { key: "inbox-event-passed-unnamed", values: {} };
    case "returned_to_one":
      return event.actorName
        ? { key: "inbox-event-returned", values: { name: event.actorName } }
        : { key: "inbox-event-returned-unnamed", values: {} };
    case "declined":
      return { key: "inbox-event-declined", values: {} };
    case "not_qualified":
      return { key: "inbox-event-not-qualified", values: {} };
    case "stopped":
      return { key: "inbox-event-stopped", values: {} };
    case "lead_followup":
      return { key: "inbox-event-lead-followup", values: {} };
    case "routed":
      return event.way === "greet"
        ? { key: "inbox-event-routed-greet", values: {} }
        : event.way === "decline"
          ? { key: "inbox-event-routed-decline", values: { area: event.reason ?? "" } }
          : event.way === "closed"
            ? { key: "inbox-event-routed-closed", values: {} }
            : event.way === "vacancy_ask"
              ? { key: "inbox-event-routed-vacancy-ask", values: {} }
              : event.way === "referred"
                ? { key: "inbox-event-routed-referred", values: { area: event.reason ?? "" } }
                : event.reason
                  ? { key: "inbox-event-routed-ask-area", values: { area: event.reason } }
                  : { key: "inbox-event-routed-ask", values: {} };
    case "set_aside":
      return { key: "inbox-event-set-aside", values: { reason: event.reason ?? "" } };
    case "case_paused":
      return { key: "inbox-event-case-paused", values: { seq: event.seq ?? 0 } };
    case "pause_ended":
      return event.way === "desfeita"
        ? event.actorName
          ? { key: "inbox-event-pause-undone", values: { seq: event.seq ?? 0, name: event.actorName } }
          : { key: "inbox-event-pause-undone-unnamed", values: { seq: event.seq ?? 0 } }
        : event.way === "encerrar"
          ? { key: "inbox-event-pause-closed", values: { seq: event.seq ?? 0 } }
          : { key: "inbox-event-pause-ended", values: { seq: event.seq ?? 0 } };
    case "meeting_booked": {
      const values = { lawyer: event.lawyer ?? "", when: event.when ?? "", seq: event.seq ?? 0 };
      if (event.actorName)
        return { key: "inbox-event-meeting-booked-by", values: { ...values, name: event.actorName } };
      if (event.way === "moved") return { key: "inbox-event-meeting-moved", values };
      return event.paused && event.seq
        ? { key: "inbox-event-meeting-booked-paused", values }
        : { key: "inbox-event-meeting-booked", values };
    }
    case "meeting_changed": {
      const values = { when: event.when ?? "", name: event.actorName ?? "" };
      // Who decided may have left the firm: the line then says what was decided only.
      const named = (key: string) => ({ key: event.actorName ? key : `${key}-unnamed`, values });
      switch (event.way) {
        case "cancelled_by_client":
          return event.when
            ? { key: "inbox-event-meeting-cancelled", values }
            : { key: "inbox-event-meeting-ask-cancelled", values: {} };
        case "seguir":
          return named("inbox-event-meeting-go-on");
        case "remarcar":
          return named("inbox-event-meeting-again");
        case "faltou":
          return named("inbox-event-meeting-missed");
        case "encerrar":
          return named("inbox-event-meeting-closed");
        default:
          return { key: "inbox-event-other", values: {} };
      }
    }
    case "came_from_ad":
      return event.reason
        ? { key: "inbox-event-came-from-ad", values: { headline: event.reason } }
        : { key: "inbox-event-came-from-ad-plain", values: {} };
    default:
      return { key: "inbox-event-other", values: {} };
  }
}

export type TemplateOption = {
  id: string;
  name: string;
  body: string;
  headerText: string | null;
  footerText: string | null;
  paramCount: number;
};

export type InboxData = {
  firm: { id: string; name: string };
  me: { id: string; name: string; role: OrgRole; firmFunction: FirmFunction };
  whatsapp: WhatsAppState;
  /** The conversations of the view the page was asked for (`?ver=`), in its order (`?ordem=`), at most `CONVERSATIONS_SHOWN`. */
  conversations: ConversationSummary[];
  /** How many conversations the view holds, beyond the ones shown. */
  total: number;
  /** How many each view holds, over every conversation of the firm (or of the module). */
  counts: InboxCounts;
  view: InboxView;
  sort: InboxSort;
  /** The list narrowed to who holds a conversation and to an area (`?pessoa=`, `?area=`); null when not. */
  filters: { person: string | null; area: string | null };
  selected: {
    conversation: ConversationSummary;
    messages: ThreadMessage[];
    olderHidden: boolean;
    /** The cases of the person with this number, the latest first. */
    cases: { id: string; seq: number }[];
    /** What ONE did and what changed hands, told between the messages (0048). */
    events: ThreadEvent[];
    /** The answer of ONE that waits for a person's "Enviar" here, and whether this person's function decides it. */
    waitingReply: { reply: WaitingReply; mayDecide: boolean } | null;
    /** The team's notes in it (0327), in order. */
    notes: ThreadNote[];
    /** What waits to go later in it, and what could not go (0328). */
    scheduled: ScheduledItem[];
    /** The contact's card; null when it could not be read (the column says so). */
    contact: ContactCard | null;
    /** The open tasks of the conversation and the board's columns (0320); null when they could not be read. */
    tasks: { open: TaskCard[]; columns: TaskColumn[] } | null;
    /** The meetings with a lawyer and the cases paused until one (0350); null when they could not be read. */
    meetings: ContactMeetings | null;
  } | null;
  /** The approved templates of the selected conversation's account. */
  templates: TemplateOption[];
  /** A support visit reads the conversations and writes nothing. */
  supportVisit: boolean;
  /** The simulated number of the firm, when the simulator is on: the screen can start a conversation on it. */
  simulatorNumberId: string | null;
  /**
   * The firm's panel of attendance (0223): whether this person can enter it from here, and why the last try to
   * enter did not, when it came back here (`?painel=`).
   */
  panel: { available: boolean; error: string | null };
  /** The modules of the firm, and the one the inbox is under (0078): its conversations, by its cases' clients. */
  scope: PageScope;
  /** How many hours make a long wait (the setting): the view and its chip say it. */
  longWaitHours: number;
  /** The people of the firm: who a conversation is passed to, who a note calls, who the list is narrowed to. */
  team: TeamPerson[];
  /** The firm's areas, for the list narrowed to one. */
  areas: { id: string; name: string }[];
  quickReplies: QuickReply[];
  /** The rooms of the team the person is in (0329), and whether they manage the firm's rooms; null when unread. */
  rooms: { list: TeamRoom[]; manages: boolean } | null;
  /** The room open beside the list (`?sala=`). */
  room: RoomThread | null;
  /** The mark of what the screen shows (`firm_inbox_pulse`); null when it could not be read: the screen is not followed. */
  pulse: string | null;
  /** The browser's notices: the key the browser encrypts for (VAPID); null where they are not set up. */
  push: { publicKey: string | null };
};

/**
 * What the screen renders from. `no-firm` is the platform operator, who works
 * in no firm; `unavailable` is a clone without Supabase; `error` is a read
 * that failed. None of them is ever shown as an empty list.
 */
export type InboxState =
  | ({ kind: "ready" } & InboxData)
  | { kind: "no-firm" }
  | { kind: "unavailable" }
  | { kind: "error" };

/** How many conversations the list loads, most recent first. */
export const CONVERSATIONS_SHOWN = 60;

/** How many messages of a conversation the thread loads, the most recent ones. */
export const MESSAGES_SHOWN = 80;

/** A number as people write it: `+55 (62) 99999-0001` for a Brazilian one, `+<digits>` for any other. */
export function phoneLabel(digits: string): string {
  const clean = digits.replace(/\D/g, "");
  const brazil = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(clean);
  if (brazil) return `+55 (${brazil[1]}) ${brazil[2]}-${brazil[3]}`;
  return clean ? `+${clean}` : "";
}

/** The letters a person's round shows: the first of their first and last names; none for a number. */
export function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => /^\p{L}/u.test(word));
  if (words.length === 0) return "";
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : "";
  return `${first}${last}`.toLocaleUpperCase("pt-BR");
}

/** The name a conversation shows under: the firm's own name for the person first. */
export const contactName = (input: { savedName: string | null; contactName: string | null; contact: string }): string =>
  input.savedName?.trim() || input.contactName?.trim() || phoneLabel(input.contact);

/**
 * True when a conversation waits for the firm: its last message is the person's and it is the one
 * that arrived through the platform (the same rule `firm_today` counts by, migration 0020).
 */
export function isWaiting(input: {
  lastDirection: string | null;
  lastInboundAt: string | null;
  lastMessageAt: string | null;
}): boolean {
  if (input.lastDirection !== "in" || !input.lastInboundAt || !input.lastMessageAt) return false;
  return Date.parse(input.lastInboundAt) >= Date.parse(input.lastMessageAt);
}

/** Who may record that a person agreed to be written to again: who manages the firm or works its cases. */
export const mayRemoveOptOut = (role: OrgRole, firmFunction: FirmFunction): boolean =>
  role === "owner" || role === "admin" || firmFunction === "socio" || firmFunction === "advogado";

/**
 * What the composer offers in a conversation, decided from its state in the
 * same order the database decides (`reserve_wa_send`), so the screen never
 * offers what would be refused:
 *
 *   read_only     a support visit;
 *   disconnected  the number is no longer connected;
 *   text          the window is open: free text;
 *   opted_out     the window is closed and the person asked to stop;
 *   template      the window is closed: only an approved template.
 */
export type ComposerMode = "read_only" | "disconnected" | "text" | "opted_out" | "template";

export function composerMode(input: {
  supportVisit: boolean;
  numberActive: boolean;
  windowOpen: boolean;
  optedOut: boolean;
}): ComposerMode {
  if (input.supportVisit) return "read_only";
  if (!input.numberActive) return "disconnected";
  if (input.windowOpen) return "text";
  return input.optedOut ? "opted_out" : "template";
}

/** The words of each kind of message that has no text of its own (`product` namespace). */
const KIND_KEYS: Record<string, string> = {
  image: "inbox-kind-image",
  document: "inbox-kind-document",
  audio: "inbox-kind-audio",
  video: "inbox-kind-video",
  sticker: "inbox-kind-sticker",
  location: "inbox-kind-location",
  contacts: "inbox-kind-contacts",
  reaction: "inbox-kind-reaction",
  interactive: "inbox-kind-interactive",
  button: "inbox-kind-interactive",
  template: "inbox-kind-template",
  system: "inbox-kind-system",
};

export const kindKey = (kind: string): string => KIND_KEYS[kind] ?? "inbox-kind-unsupported";

/** What became of a message the firm sent, as a word (`product` namespace). */
const STATUS_KEYS: Record<MessageStatus, string> = {
  received: "inbox-status-received",
  queued: "inbox-status-queued",
  sending: "inbox-status-sending",
  sent: "inbox-status-sent",
  delivered: "inbox-status-delivered",
  read: "inbox-status-read",
  failed: "inbox-status-failed",
};

export const statusKey = (status: MessageStatus): string => STATUS_KEYS[status];

/**
 * Why a message did not go out, in words (`product` namespace). The codes are
 * the ones recorded on the message: a name when the reason has one, the
 * vendor's own code otherwise, which the screen shows as it is for whoever
 * supports the firm.
 */
const FAILURE_KEYS: Record<string, string> = {
  window_closed: "inbox-failure-window-closed",
  invalid_recipient: "inbox-failure-invalid-recipient",
  token_invalid: "inbox-failure-token-invalid",
  vault_not_configured: "inbox-failure-token-invalid",
  rate_limited: "inbox-failure-rate-limited",
  unavailable: "inbox-failure-unavailable",
  unconfirmed: "inbox-failure-unconfirmed",
  not_attempted: "inbox-failure-not-attempted",
  number_disconnected: "inbox-failure-number-disconnected",
  simulator_off: "inbox-failure-simulator-off",
  file_unavailable: "inbox-failure-file",
  file_not_found: "inbox-failure-file",
};

export const failureKey = (code: string | null): string => FAILURE_KEYS[code ?? ""] ?? "inbox-failure-other";

/** True when the failure has no words of its own, so the code is shown beside the generic sentence. */
export const failureHasNoWords = (code: string | null): boolean => !(code && code in FAILURE_KEYS);

/** The message key of each answer the sending functions give (`product` namespace). */
const SEND_ERROR_KEYS: Record<string, string> = {
  not_allowed_in_support_session: "inbox-error-support-session",
  not_found: "inbox-error-not-found",
  number_disconnected: "inbox-error-number-disconnected",
  empty: "inbox-error-empty",
  too_long: "inbox-error-too-long",
  window_closed: "inbox-error-window-closed",
  template_not_found: "inbox-error-template",
  template_not_approved: "inbox-error-template",
  template_params_mismatch: "inbox-error-template-values",
  opted_out: "inbox-error-opted-out",
  note_required: "inbox-error-note-required",
  not_authorized: "inbox-error-not-authorized",
  backend_not_configured: "inbox-error-backend",
  file_not_found: "inbox-error-file",
  type_not_allowed: "inbox-error-file-type",
  too_large: "inbox-error-file-size",
  not_uploaded: "inbox-error-file-upload",
  too_soon: "inbox-error-too-soon",
  too_far: "inbox-error-too-far",
  too_many: "inbox-error-too-many-later",
};

export const sendErrorKey = (code: string): string => SEND_ERROR_KEYS[code] ?? "inbox-error-failed";
