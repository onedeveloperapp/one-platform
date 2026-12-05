import InboxView from "./components/inbox-view";
import { cookies } from "next/headers";

import { mayDecide, momentLabel } from "@/lib/ai/approvals";
import { phonesOfWaId } from "@/lib/cases/cases";
import { chatwootProvider } from "@/lib/chatwoot/provider";
import { contactMeetingsOf } from "@/lib/conversations/meetings";
import { type WaitingReply, waitingReplyOf } from "@/lib/conversations/reply";
import { isFirmFunction } from "@/lib/firm/roles";
import { getMemberContext } from "@/lib/member/context";
import { pageScopeOf } from "@/lib/modules/offer";
import { pushPublicKey } from "@/lib/push/send";
import { readTaskCards, readTaskColumns } from "@/lib/tasks/tasks";
import {
  readAreas,
  readPulse,
  readQuickReplies,
  readRoom,
  readRooms,
  readTeam,
  readThreadExtras,
} from "@/lib/whatsapp/attendance-read";
import { isSimulatorOn } from "@/lib/whatsapp/config";
import {
  type ConversationSummary,
  type InboxData,
  type InboxState,
  MESSAGES_SHOWN,
  type MessageStatus,
  type TemplateOption,
  type ThreadEvent,
  type ThreadMessage,
  TOLD_WAYS,
} from "@/lib/whatsapp/conversations";
import { idOfParam, isInboxView, sortOfParam } from "@/lib/whatsapp/inbox-list";
import {
  CONVERSATION_COLUMNS,
  type ConversationRow,
  hiddenReminders,
  readInboxBase,
  readInboxRows,
  readRowExtras,
  summarize,
} from "@/lib/whatsapp/inbox-read";
import { actorName } from "@/lib/whatsapp/team-notices";
import { IMPERSONATION_MARKER_COOKIE } from "@flyee/auth";

type MessageRow = {
  id: string;
  direction: string;
  origin: string;
  kind: string;
  body: string | null;
  status: string;
  error_code: string | null;
  template_name: string | null;
  media_status: string;
  media_file_id: string | null;
  media_filename: string | null;
  sent_by: string | null;
  ai_run_id: string | null;
  by_one: boolean;
  created_at: string;
  wa_timestamp: string | null;
};

type EventRow = {
  id: string;
  kind: string;
  data: Record<string, unknown> | null;
  actor_id: string | null;
  created_at: string;
};

type TemplateRow = {
  id: string;
  name: string;
  body: string;
  header_text: string | null;
  footer_text: string | null;
  param_count: number;
};

const STATUSES: readonly MessageStatus[] = ["received", "queued", "sending", "sent", "delivered", "read", "failed"];

/**
 * /atendimento: ONE's own attendance screen (M7 of the plan, item A, round 1; the canvas the owner approved on
 * 2026-12-03). Everything is read under the person's own session: row-level security shows the conversations of
 * their firm only, and the rooms they are in. What may be sent is the database's to decide (`reserve_wa_send`,
 * 0019); the page only tells the screen what it will answer, so the composer never offers what would be refused.
 *
 * The mark of what the screen shows (`firm_inbox_pulse`) is read before what it shows, so a change in between makes
 * the open screen read itself again, never go unseen.
 */
async function loadInbox(params: {
  c: string | undefined;
  sala: string | undefined;
  modulo: string | undefined;
  ver: string | undefined;
  ordem: string | undefined;
  pessoa: string | undefined;
  area: string | undefined;
  painel: string | undefined;
}): Promise<InboxState> {
  const context = await getMemberContext();
  if (!context) return { kind: "unavailable" };
  if (!context.firm) return { kind: "no-firm" };

  const firm = context.firm;
  const { supabase } = context;
  // `?modulo=` keeps the inbox to the conversations of one module (0078): the ones whose contact is somebody of a
  // case of it. A conversation of nobody's case yet is in the firm's inbox only.
  const scope = pageScopeOf(context.catalog, context.modules, params.modulo);
  const module = scope.current?.key ?? null;
  // The view, the order and the filters are in the address (`?ver=`, `?ordem=`, `?pessoa=`, `?area=`), so a link of
  // the home opens the view it counts and a conversation opened from a view keeps it. A search is never there.
  const view = isInboxView(params.ver) ? params.ver : "todas";
  const sort = sortOfParam(params.ordem);
  const person = idOfParam(params.pessoa);
  const area = idOfParam(params.area);
  const selectedId = idOfParam(params.c);
  // A room opens beside the list in place of a conversation.
  const roomId = selectedId ? null : idOfParam(params.sala);
  const timeZone = context.profile.timezone;

  const pulse = await readPulse(supabase, firm.id, selectedId).catch(() => null);
  const [base, found, team, areas, quickReplies, rooms, decides, cookieStore] = await Promise.all([
    readInboxBase(supabase, firm.id, timeZone),
    readInboxRows(supabase, firm.id, { view, sort, search: "", module, person, area }),
    readTeam(supabase, firm.id),
    readAreas(supabase, firm.id),
    readQuickReplies(supabase, firm.id),
    readRooms(supabase, firm.id),
    supabase.rpc("decides_for_firm", { target_org: firm.id }),
    cookies(),
  ]);
  if (!base || !found || !team || !areas || !quickReplies) return { kind: "error" };
  const { numberOf, waitingOf, numbers: numberRows } = base;
  const names = team.names;

  const list = found.rows.map((row) => summarize(base, row, found.extras.get(row.id)));

  let selected: InboxData["selected"] = null;
  let templates: TemplateOption[] = [];

  let chosen: ConversationSummary | null = null;
  if (selectedId) {
    chosen = list.find((conversation) => conversation.id === selectedId) ?? null;
    if (!chosen) {
      // Older than what the list shows, or out of its view: read on its own. One of another firm is not found.
      const [{ data: row, error }, extras] = await Promise.all([
        supabase
          .from("wa_conversations")
          .select(CONVERSATION_COLUMNS)
          .eq("id", selectedId)
          .eq("org_id", firm.id)
          .maybeSingle(),
        readRowExtras(supabase, firm.id, [selectedId]),
      ]);
      if (error || !extras) return { kind: "error" };
      chosen = row ? summarize(base, row as ConversationRow, extras.get(selectedId)) : null;
    }
  }

  if (chosen) {
    const account = numberOf.get(chosen.numberId)?.waba_id ?? "";
    const [thread, approved, people, happened, openTasks, meetingsRead, taskColumns] = await Promise.all([
      supabase
        .from("wa_messages")
        .select(
          "id, direction, origin, kind, body, status, error_code, template_name, media_status, media_file_id, media_filename, sent_by, ai_run_id, by_one, created_at, wa_timestamp",
        )
        .eq("conversation_id", chosen.id)
        .eq("org_id", firm.id)
        .order("created_at", { ascending: false })
        .limit(MESSAGES_SHOWN + 1),
      supabase
        .from("wa_templates")
        .select("id, name, body, header_text, footer_text, param_count")
        .eq("org_id", firm.id)
        .eq("waba_id", account)
        .eq("status", "approved")
        .order("name"),
      // The person of the firm with this number, and their cases.
      supabase
        .from("people")
        .select("id, case_parties(cases(id, seq, updated_at))")
        .eq("org_id", firm.id)
        .in("phone", phonesOfWaId(chosen.contact)),
      // What ONE did here and who took it over or passed it (0048, 0327).
      supabase
        .from("wa_conversation_events")
        .select("id, kind, data, actor_id, created_at")
        .eq("conversation_id", chosen.id)
        .eq("org_id", firm.id)
        .order("created_at", { ascending: false })
        .limit(MESSAGES_SHOWN),
      // The open tasks of the conversation and the board's columns (0320): the card's tasks, and where a new one goes.
      supabase.rpc("open_tasks_of", { target_org: firm.id, target_owner: null, target_conversation: chosen.id }),
      // The meetings with a lawyer and the cases paused until one (0350).
      supabase.rpc("firm_conversation_meetings", { target_org: firm.id, target_conversation: chosen.id }),
      supabase
        .from("task_columns")
        .select("id, name, stage, position")
        .eq("org_id", firm.id)
        .is("archived_at", null)
        .order("position"),
    ]);
    if (thread.error || approved.error || people.error || happened.error) return { kind: "error" };

    type CaseRef = { id: string; seq: number; updated_at: string };
    const casesFound = new Map<string, CaseRef>();
    for (const item of (people.data ?? []) as { case_parties: { cases: CaseRef | CaseRef[] | null }[] }[]) {
      for (const party of item.case_parties ?? []) {
        for (const ref of Array.isArray(party.cases) ? party.cases : party.cases ? [party.cases] : [])
          casesFound.set(ref.id, ref);
      }
    }
    const personCases = [...casesFound.values()]
      .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
      .map((item) => ({ id: item.id, seq: item.seq }));

    const rows = (thread.data ?? []) as MessageRow[];
    const olderHidden = rows.length > MESSAGES_SHOWN;
    const shownRows = rows.slice(0, MESSAGES_SHOWN).reverse();
    const [extras, reminders] = await Promise.all([
      readThreadExtras(supabase, {
        orgId: firm.id,
        conversationId: chosen.id,
        messageIds: shownRows.filter((row) => row.direction === "out").map((row) => row.id),
        me: context.userId,
        decidesForFirm: decides.data === true,
        names,
        timeZone,
      }),
      // A reminder of the firm's bills (0321) says an amount and the firm's Pix: only who reads the books reads it.
      hiddenReminders(
        supabase,
        firm.id,
        shownRows.filter((row) => row.direction === "out" && row.kind === "template").map((row) => row.id),
      ),
    ]);
    if (!extras) return { kind: "error" };

    const messages: ThreadMessage[] = shownRows.map((row) => ({
      id: row.id,
      direction: row.direction === "out" ? "out" : "in",
      origin: row.origin === "app" || row.origin === "history" ? row.origin : "cloud",
      kind: row.kind,
      body: reminders.has(row.id) ? null : row.body,
      reminder: reminders.has(row.id),
      status: (STATUSES as readonly string[]).includes(row.status) ? (row.status as MessageStatus) : "received",
      errorCode: row.error_code,
      momentLabel: momentLabel(row.wa_timestamp ?? row.created_at, timeZone),
      authorName: (row.sent_by && names.get(row.sent_by)) || null,
      at: row.created_at,
      byOne: row.by_one === true,
      aiRun: Boolean(row.ai_run_id),
      templateName: row.template_name,
      media: {
        state:
          row.media_status === "stored"
            ? "stored"
            : row.media_status === "failed"
              ? "failed"
              : row.media_status === "pending" || row.media_status === "fetching"
                ? "pending"
                : "none",
        fileId: row.media_file_id,
        filename: row.media_filename,
      },
      answeredIn: extras.answeredIn.get(row.id) ?? null,
    }));
    const firstMessage = messages[0]?.at ?? null;
    const events: ThreadEvent[] = ((happened.data ?? []) as EventRow[])
      // Only what happened while the messages shown were written: nothing older than the first of them.
      .filter((row) => !olderHidden || !firstMessage || row.created_at >= firstMessage)
      // A new contact's way (0257) is told only where no other event of the thread tells it.
      .filter((row) => row.kind !== "routed" || (TOLD_WAYS as readonly string[]).includes(String(row.data?.way ?? "")))
      .reverse()
      .map((row) => ({
        id: row.id,
        kind: row.kind,
        at: row.created_at,
        momentLabel: momentLabel(row.created_at, timeZone),
        caseId: typeof row.data?.case_id === "string" ? row.data.case_id : null,
        seq:
          typeof row.data?.seq === "number"
            ? row.data.seq
            : typeof row.data?.case_seq === "number"
              ? row.data.case_seq
              : null,
        reason:
          typeof row.data?.reason === "string"
            ? row.data.reason
            : typeof row.data?.area === "string"
              ? row.data.area
              : null,
        // A meeting's change says what it was, a pause's end how (0350).
        way:
          typeof row.data?.way === "string"
            ? row.data.way
            : typeof row.data?.what === "string"
              ? row.data.what
              : typeof row.data?.how === "string"
                ? row.data.how
                : row.data?.moved === true
                  ? "moved"
                  : null,
        actorName: (row.actor_id && names.get(row.actor_id)) || null,
        fromPhone: row.data?.from_phone === true,
        paper: typeof row.data?.kind === "string" ? row.data.kind : null,
        toName: typeof row.data?.to === "string" ? (names.get(row.data.to) ?? null) : null,
        note: typeof row.data?.note === "string" ? row.data.note : null,
        when: typeof row.data?.starts_at === "string" ? momentLabel(row.data.starts_at, timeZone) : null,
        lawyer:
          typeof row.data?.lawyer === "string"
            ? row.data.lawyer
            : typeof row.data?.lawyer_id === "string"
              ? (names.get(row.data.lawyer_id) ?? null)
              : null,
        paused: row.data?.paused === true,
      }));
    let waitingReply: { reply: WaitingReply; mayDecide: boolean } | null = null;
    const waiting = waitingOf.get(chosen.id);
    if (waiting) {
      const run = Array.isArray(waiting.ai_runs) ? (waiting.ai_runs[0] ?? null) : waiting.ai_runs;
      waitingReply = {
        reply: waitingReplyOf(waiting.id, run?.output, momentLabel(waiting.created_at, timeZone)),
        mayDecide: mayDecide(firm.firmFunction, (waiting.approver_functions ?? []).filter(isFirmFunction)),
      };
    }
    templates = ((approved.data ?? []) as TemplateRow[]).map((row) => ({
      id: row.id,
      name: row.name,
      body: row.body,
      headerText: row.header_text,
      footerText: row.footer_text,
      paramCount: row.param_count,
    }));
    selected = {
      conversation: chosen,
      messages,
      olderHidden,
      cases: personCases,
      events,
      waitingReply,
      notes: extras.notes,
      scheduled: extras.scheduled,
      contact: extras.contact,
      // Tasks that could not be read leave the card saying so, never the page.
      tasks:
        openTasks.error || taskColumns.error || !Array.isArray(openTasks.data)
          ? null
          : { open: readTaskCards(openTasks.data), columns: readTaskColumns(taskColumns.data) },
      meetings: meetingsRead.error ? null : contactMeetingsOf(meetingsRead.data),
    };
  }

  const room = roomId ? await readRoom(supabase, firm.id, roomId, context.userId, names, timeZone) : null;

  const active = numberRows.filter((row) => row.status === "active");
  const simulatorOn = isSimulatorOn();
  const supportVisit = cookieStore.has(IMPERSONATION_MARKER_COOKIE);

  return {
    kind: "ready",
    firm: { id: firm.id, name: firm.name },
    me: { id: context.userId, name: actorName(context), role: firm.role, firmFunction: firm.firmFunction },
    whatsapp: active.length > 0 ? "active" : numberRows.length > 0 ? "disconnected" : "none",
    conversations: list,
    total: found.total,
    counts: found.counts,
    view,
    sort,
    filters: { person, area },
    longWaitHours: found.longWaitHours,
    selected,
    templates,
    supportVisit,
    simulatorNumberId: simulatorOn ? (active.find((row) => row.provider === "simulator")?.id ?? null) : null,
    scope,
    panel: {
      available: chatwootProvider() !== null && !supportVisit,
      error: params.painel && /^[a-z0-9_]{1,40}$/.test(params.painel) ? params.painel : null,
    },
    team: team.people,
    areas,
    quickReplies,
    rooms,
    room,
    pulse,
    push: { publicKey: supportVisit ? null : pushPublicKey() },
  };
}

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);
  return (
    <InboxView
      state={await loadInbox({
        c: one(query.c),
        sala: one(query.sala),
        modulo: one(query.modulo),
        ver: one(query.ver),
        ordem: one(query.ordem),
        pessoa: one(query.pessoa),
        area: one(query.area),
        painel: one(query.painel),
      })}
    />
  );
}
