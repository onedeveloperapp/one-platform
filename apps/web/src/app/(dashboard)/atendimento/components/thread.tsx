"use client";

import Composer from "./composer";
import { PersonRound } from "./conversation-list";
import OptOutDialog from "./optout-dialog";
import PassPanel from "./pass-panel";
import { MentionText } from "./token-menu";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Alert, Box, Button, Card, CardContent, Typography } from "@mui/material";

import WaitingReplyForm, { type ReplyOutcome } from "@/components/conversations/waiting-reply";
import MessageBubble from "@/components/product/message-bubble";
import QuickActions, { type QuickAction } from "@/components/product/quick-actions";
import StatusChip from "@/components/product/status-chip";
import NiArrowHistory from "@/icons/nexture/ni-arrow-history";
import NiArrowLeft from "@/icons/nexture/ni-arrow-left";
import NiArrowLeftRight from "@/icons/nexture/ni-arrow-left-right";
import NiBriefcase from "@/icons/nexture/ni-briefcase";
import NiClock from "@/icons/nexture/ni-clock";
import NiFolderPlus from "@/icons/nexture/ni-folder-plus";
import NiListCheck from "@/icons/nexture/ni-list-check";
import NiLock from "@/icons/nexture/ni-lock";
import NiMessageCheck from "@/icons/nexture/ni-message-check";
import NiMessageCross from "@/icons/nexture/ni-message-cross";
import NiSendUpRight from "@/icons/nexture/ni-send-up-right";
import NiUserCheck from "@/icons/nexture/ni-user-check";
import { caseLabel, firstNameOf } from "@/lib/cases/cases";
import { undoCasePause } from "@/lib/conversations/meeting-actions";
import { notSentKey, type ReplyBlock, replyBlock } from "@/lib/conversations/reply";
import { scopedHref } from "@/lib/modules/offer";
import { markConversationRead, openMedia, setConversationAgent } from "@/lib/whatsapp/actions";
import { cancelScheduledMessage, takeConversation } from "@/lib/whatsapp/attendance-actions";
import {
  composerMode,
  eventWords,
  failureHasNoWords,
  failureKey,
  type InboxState,
  kindKey,
  mayRemoveOptOut,
  type ScheduledItem,
  statusKey,
  type ThreadEvent,
  type ThreadMessage,
  type ThreadNote,
  waitParts,
} from "@/lib/whatsapp/conversations";

type Ready = Extract<InboxState, { kind: "ready" }>;
type Selected = NonNullable<Ready["selected"]>;

/** Why a text left for later did not go, in words (0328). */
const NOT_SENT_KEY: Record<NonNullable<ScheduledItem["outcome"]>, string> = {
  window_closed: "inbox-later-failed-window_closed",
  number_disconnected: "inbox-later-failed-number_disconnected",
  opted_out: "inbox-later-failed-opted_out",
  author_left: "inbox-later-failed-author_left",
};

type TimelineItem =
  | { type: "event"; at: string; event: ThreadEvent }
  | { type: "message"; at: string; message: ThreadMessage }
  | { type: "note"; at: string; note: ThreadNote }
  | { type: "unsent"; at: string; item: ScheduledItem };

/** What happened in the same moment as a message comes first: the case opened before the words that tell it. */
const ORDER: Record<TimelineItem["type"], number> = { event: 0, message: 1, unsent: 2, note: 3 };

/**
 * One conversation (the canvas the owner approved on 2026-12-03): who the person is and where the conversation stands
 * (the 24 hours, who answers it), what was said in order with what ONE did between the messages, how long each answer
 * took, the team's notes in their tint, the texts left for later, and the answer being written. Who answers changes
 * here: "Assumir" takes it from ONE or a colleague, "Passar para" gives it to a colleague with a note, "Devolver ao ONE"
 * gives it back.
 */
export default function Thread({
  ready,
  selected,
  manager,
  backHref,
  onChanged,
  onActed,
  onTask,
  onManageQuickReplies,
}: {
  ready: Ready;
  selected: Selected;
  manager: boolean;
  /** The way back to the list on a phone: the inbox under the place it was opened from. */
  backHref: string;
  onChanged: () => void;
  /** The person acted on this conversation: what follows is their own doing, not news to them. */
  onActed: (conversationId: string) => void;
  /** Opens a task's panel, or a new task's (null). */
  onTask: (taskId: string | null) => void;
  onManageQuickReplies: () => void;
}) {
  const t = useTranslations("product");
  const router = useRouter();
  const log = useRef<HTMLDivElement | null>(null);
  const { conversation, messages, events, notes, scheduled, cases, waitingReply } = selected;
  const me = ready.me;
  const supportVisit = ready.supportVisit;
  const module = ready.scope.current?.key ?? null;
  const [optOut, setOptOut] = useState<"record" | "remove" | null>(null);
  const [passing, setPassing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const [replyNote, setReplyNote] = useState<{ severity: "success" | "warning"; text: string } | null>(null);

  const acted = () => onActed(conversation.id);

  const replyDone = (outcome: ReplyOutcome) => {
    setReplyNote(
      outcome.kind === "sent"
        ? { severity: "success", text: t("reply-sent") }
        : outcome.kind === "discarded"
          ? { severity: "success", text: t("reply-discarded") }
          : { severity: "warning", text: t(notSentKey(outcome.code)) },
    );
    onChanged();
  };
  const block: ReplyBlock = replyBlock(conversation);

  const take = async () => {
    setAgentBusy(true);
    setProblem(null);
    acted();
    const result = await takeConversation(conversation.id).catch(() => ({ ok: false, code: "failed" }));
    setAgentBusy(false);
    if (!result.ok) {
      setProblem(t("inbox-agent-error"));
      return;
    }
    setNotice(t("inbox-taken"));
    onChanged();
  };

  const giveBack = async () => {
    setAgentBusy(true);
    setProblem(null);
    acted();
    const result = await setConversationAgent(conversation.id, "one").catch(() => ({ ok: false, code: "failed" }));
    setAgentBusy(false);
    if (!result.ok) {
      setProblem(t("inbox-agent-error"));
      return;
    }
    setNotice(t("inbox-given-back"));
    onChanged();
  };

  const cancelLater = async (item: ScheduledItem) => {
    setProblem(null);
    const result = await cancelScheduledMessage(item.id).catch(() => ({ ok: false, code: "failed" }));
    if (!result.ok) {
      setProblem(t("inbox-later-cancel-error"));
      return;
    }
    setNotice(t("inbox-later-cancelled"));
    onChanged();
  };

  const timeline: TimelineItem[] = [
    ...messages.map((message) => ({ type: "message" as const, at: message.at, message })),
    ...events.map((event) => ({ type: "event" as const, at: event.at, event })),
    ...notes.map((note) => ({ type: "note" as const, at: note.at, note })),
    ...scheduled
      .filter((item) => item.status === "not_sent")
      .map((item) => ({ type: "unsent" as const, at: item.at, item })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : ORDER[a.type] - ORDER[b.type]));
  const waitingToGo = scheduled.filter((item) => item.status === "scheduled");

  // A meeting with a lawyer (0350): the client's messages ONE read an ask in are marked, and the latest line that
  // paused a case still paused offers to undo it.
  const asked = new Map((selected.meetings?.asked ?? []).map((ask) => [ask.messageId, ask.blocks]));
  const pausedNow = new Set((selected.meetings?.paused ?? []).map((pause) => pause.caseId));
  const undoAt = new Map<string, string>();
  for (const event of events) {
    if (
      event.caseId &&
      pausedNow.has(event.caseId) &&
      (event.kind === "case_paused" || (event.kind === "meeting_booked" && event.paused))
    )
      undoAt.set(event.caseId, event.id);
  }
  const undoEvents = new Set(undoAt.values());
  const undoPause = async (caseId: string, seq: number | null) => {
    setProblem(null);
    const answer = await undoCasePause(caseId).catch(() => null);
    if (!answer?.ok) {
      setProblem(t(answer?.code === "not_allowed_in_support_session" ? "meeting-error-support" : "meeting-error"));
      return;
    }
    setNotice(t("meeting-undone-notice", { seq: seq ?? 0 }));
    onChanged();
  };

  const lastKey =
    timeline.length > 0 ? `${timeline[timeline.length - 1].type}-${timeline[timeline.length - 1].at}` : null;
  // The newest of the conversation is what somebody came to read. Only the thread moves: the page stays where it is.
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [lastKey, waitingToGo.length]);

  // Opening the conversation is reading it. A support visit leaves it as it found it.
  const unread = conversation.unread;
  const conversationId = conversation.id;
  useEffect(() => {
    if (unread === 0 || supportVisit) return;
    void markConversationRead(conversationId).then((result) => {
      if (result.ok) onChanged();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, unread, supportVisit]);

  const mode = composerMode({
    supportVisit,
    numberActive: conversation.numberActive,
    windowOpen: conversation.windowOpen,
    optedOut: conversation.optedOut,
  });

  const open = async (fileId: string) => {
    setProblem(null);
    const link = await openMedia(fileId);
    if (!link.ok) {
      setProblem(t("inbox-media-open-error"));
      return;
    }
    // The link answers as a download, so the conversation stays where it is.
    window.location.assign(link.url);
  };

  const mine = conversation.agent === "person" && conversation.holderId === me.id;
  const teamNames = ready.team.map((person) => person.name);
  const latestCase = cases[0] ?? null;
  const contactCase = selected.contact?.case ?? null;

  // What the conversation keeps one click away: the person's cases, a case opened by hand (ONE opens one at the
  // person's yes: by hand is the exception), the person's request to stop, and the firm's panel while it is still on.
  const more: QuickAction[] = [
    ...cases.slice(0, 3).map((item) => ({
      key: `case-${item.id}`,
      label: t("inbox-case-open", { label: caseLabel(item.seq) }),
      icon: <NiBriefcase size="small" />,
      onClick: () => router.push(`/casos/${item.id}`),
    })),
    ...(supportVisit
      ? []
      : [
          {
            key: "new-case",
            label: t("inbox-case-new"),
            icon: <NiFolderPlus size="small" />,
            onClick: () => router.push(scopedHref("/casos", module, { conversa: conversation.id })),
          },
          ...(conversation.optedOut
            ? mayRemoveOptOut(me.role, me.firmFunction)
              ? [
                  {
                    key: "optout-remove",
                    label: t("inbox-optout-remove"),
                    icon: <NiMessageCheck size="small" />,
                    onClick: () => setOptOut("remove"),
                  },
                ]
              : []
            : [
                {
                  key: "optout-record",
                  label: t("inbox-optout-record"),
                  icon: <NiMessageCross size="small" />,
                  onClick: () => setOptOut("record"),
                },
              ]),
        ]),
    ...(ready.panel.available
      ? [
          {
            key: "panel",
            label: t("inbox-panel-open-conversation"),
            icon: <NiSendUpRight size="small" />,
            onClick: () => window.open(`/atendimento/painel?c=${conversation.id}`, "_blank", "noopener"),
          },
        ]
      : []),
  ];

  return (
    <Card component="section" aria-labelledby="inbox-thread">
      <CardContent className="flex flex-col gap-4">
        <Button
          href={backHref}
          LinkComponent={Link}
          variant="text"
          color="grey"
          size="small"
          startIcon={<NiArrowLeft size="medium" />}
          className="self-start lg:hidden"
        >
          {t("inbox-back")}
        </Button>

        <Box className="flex flex-wrap items-start gap-3">
          <PersonRound id={conversation.id} name={conversation.name} size="large" />
          <Box className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
            <Typography id="inbox-thread" variant="h6" component="h2" className="mb-0 break-words">
              {conversation.name}
            </Typography>
            <Typography variant="body2" className="text-text-secondary">
              {conversation.phoneLabel}
            </Typography>
            <Box className="flex flex-wrap items-center gap-1.5">
              {!conversation.numberActive ? (
                <StatusChip label={t("inbox-number-off")} tone="attention" />
              ) : conversation.windowOpen && conversation.windowClosesLabel ? (
                <StatusChip label={t("inbox-window-open", { when: conversation.windowClosesLabel })} tone="positive" />
              ) : (
                <StatusChip label={t("inbox-window-closed")} tone="neutral" />
              )}
              {conversation.agent === "one" ? (
                <StatusChip label={t("inbox-agent-one")} tone="primary" />
              ) : mine ? (
                <StatusChip label={t("inbox-chip-mine")} tone="primary" />
              ) : conversation.holderName ? (
                <StatusChip label={t("inbox-chip-with", { name: conversation.holderName })} tone="neutral" />
              ) : (
                <StatusChip label={t("inbox-agent-person")} tone="neutral" />
              )}
              {conversation.optedOut ? <StatusChip label={t("inbox-opted-out")} tone="attention" /> : null}
              {conversation.test ? <StatusChip label={t("inbox-test-chip")} tone="info" /> : null}
            </Box>
          </Box>
          {!supportVisit ? (
            <Box className="flex flex-wrap items-center gap-2">
              {conversation.agent === "one" || !mine ? (
                <Button
                  variant="outlined"
                  color="grey"
                  size="small"
                  startIcon={<NiUserCheck size="small" />}
                  disabled={agentBusy}
                  onClick={() => void take()}
                >
                  {t("inbox-take")}
                </Button>
              ) : null}
              {conversation.agent === "person" ? (
                <Button
                  variant="outlined"
                  color="grey"
                  size="small"
                  startIcon={<NiArrowHistory size="small" />}
                  disabled={agentBusy}
                  onClick={() => void giveBack()}
                >
                  {t("inbox-agent-give-back")}
                </Button>
              ) : null}
              <Button
                variant="outlined"
                color="grey"
                size="small"
                startIcon={<NiArrowLeftRight size="small" />}
                disabled={agentBusy}
                onClick={() => setPassing(true)}
              >
                {t("inbox-pass")}
              </Button>
              {selected.tasks ? (
                <Button
                  variant="outlined"
                  color="grey"
                  size="small"
                  startIcon={<NiListCheck size="small" />}
                  onClick={() => onTask(null)}
                >
                  {t("inbox-task-new")}
                </Button>
              ) : null}
              <QuickActions label={t("inbox-thread-more", { name: conversation.name })} actions={more} />
            </Box>
          ) : more.length > 0 ? (
            <QuickActions label={t("inbox-thread-more", { name: conversation.name })} actions={more} />
          ) : null}
        </Box>

        {conversation.calledReason ? (
          <Alert severity="warning" className="neutral bg-background-paper/60!">
            {t("inbox-called", { reason: conversation.calledReason })}
          </Alert>
        ) : null}
        {problem ? (
          <Alert severity="error" className="neutral bg-background-paper/60!" onClose={() => setProblem(null)}>
            {problem}
          </Alert>
        ) : null}
        {notice ? (
          <Alert
            severity="success"
            role="status"
            className="neutral bg-background-paper/60!"
            onClose={() => setNotice(null)}
          >
            {notice}
          </Alert>
        ) : null}

        <Box
          ref={log}
          className="border-grey-100 max-h-[60vh] min-h-48 overflow-y-auto border-y py-4"
          tabIndex={0}
          role="log"
          aria-label={t("inbox-thread-label", { name: conversation.name })}
        >
          {selected.olderHidden ? (
            <Typography variant="body2" className="text-text-secondary mb-4 text-center">
              {t("inbox-older-hidden")}
            </Typography>
          ) : null}
          <Box component="ul" className="m-0 flex list-none flex-col gap-3 p-0">
            {timeline.map((item) => {
              if (item.type === "event") {
                const event = item.event;
                return (
                  <EventLine
                    key={`event-${event.id}`}
                    event={event}
                    undo={
                      !supportVisit && event.caseId && undoEvents.has(event.id)
                        ? () => void undoPause(event.caseId as string, event.seq)
                        : undefined
                    }
                  />
                );
              }
              if (item.type === "note")
                return <NoteLine key={`note-${item.note.id}`} note={item.note} names={teamNames} />;
              if (item.type === "unsent") {
                return (
                  <Box component="li" key={`unsent-${item.item.id}`} className="flex justify-end">
                    <Box className="bg-grey-25 flex max-w-[85%] flex-col gap-1 rounded-2xl px-4 py-3 md:max-w-[70%]">
                      <Typography variant="caption" className="text-text-secondary font-semibold">
                        {t("inbox-later-unsent", { when: item.item.sendLabel })}
                      </Typography>
                      <Typography variant="body2" className="text-text-primary break-words whitespace-pre-wrap">
                        {item.item.body}
                      </Typography>
                      <Typography variant="caption" className="text-text-primary">
                        {item.item.outcome ? t(NOT_SENT_KEY[item.item.outcome]) : t("inbox-later-failed-other")}
                      </Typography>
                    </Box>
                  </Box>
                );
              }
              const message = item.message;
              const fromFirm = message.direction === "out";
              const failed = message.status === "failed";
              // Not sent, or nobody can tell: the two are never shown under the same word.
              const unconfirmed = failed && message.errorCode === "unconfirmed";
              const took = fromFirm && message.answeredIn !== null ? waitParts(message.answeredIn) : null;
              const tookWords = took ? t(`inbox-wait-${took.unit}`, { value: took.value }) : null;
              const byOne = message.aiRun || message.byOne;
              return (
                <MessageBubble
                  key={message.id}
                  side={message.direction}
                  sideLabel={fromFirm ? t("inbox-said-firm") : t("inbox-said-person", { name: conversation.name })}
                  note={
                    message.origin === "app"
                      ? t("inbox-note-app")
                      : message.origin === "history"
                        ? t("inbox-note-history")
                        : message.templateName
                          ? t("inbox-template-label", { name: message.templateName })
                          : undefined
                  }
                  meta={
                    <>
                      <span>{message.momentLabel}</span>
                      {!fromFirm ? <span>{t("inbox-by-client")}</span> : null}
                      {!fromFirm && asked.has(message.id) ? (
                        <span>{t(asked.get(message.id) ? "inbox-meeting-mark-blocks" : "inbox-meeting-mark")}</span>
                      ) : null}
                      {fromFirm && tookWords && byOne && !message.authorName ? (
                        <span>{t("inbox-answered-one", { time: tookWords })}</span>
                      ) : fromFirm && tookWords && !message.aiRun && message.authorName ? (
                        <span>
                          {t("inbox-answered-by", { name: firstNameOf(message.authorName), time: tookWords })}
                        </span>
                      ) : (
                        <>
                          {fromFirm && message.aiRun ? (
                            <span>
                              {message.authorName
                                ? t("inbox-by-one-approved", { name: message.authorName })
                                : t("inbox-by-one-ai")}
                            </span>
                          ) : fromFirm && message.byOne ? (
                            <span>{t("inbox-by-one")}</span>
                          ) : fromFirm && message.authorName ? (
                            <span>{t("inbox-by", { name: message.authorName })}</span>
                          ) : null}
                          {tookWords ? <span>{t("inbox-answered-in", { time: tookWords })}</span> : null}
                        </>
                      )}
                      {fromFirm ? (
                        <StatusChip
                          label={unconfirmed ? t("inbox-status-unconfirmed") : t(statusKey(message.status))}
                          tone={unconfirmed ? "attention" : failed ? "danger" : "neutral"}
                        />
                      ) : null}
                    </>
                  }
                >
                  {message.reminder ? (
                    <em>{t("inbox-reminder-sent")}</em>
                  ) : message.body ? (
                    message.body
                  ) : (
                    <em>{t(kindKey(message.kind))}</em>
                  )}
                  {message.media.state === "stored" && message.media.fileId ? (
                    <Box className="mt-2">
                      <Button
                        size="small"
                        variant="outlined"
                        color="grey"
                        onClick={() => void open(message.media.fileId as string)}
                      >
                        {message.media.filename
                          ? t("inbox-media-open-named", { name: message.media.filename })
                          : t("inbox-media-open")}
                      </Button>
                    </Box>
                  ) : null}
                  {message.media.state === "pending" ? (
                    <Typography variant="body2" className="text-text-secondary mt-1">
                      {t("inbox-media-pending")}
                    </Typography>
                  ) : null}
                  {message.media.state === "failed" ? (
                    <Typography variant="body2" className="text-text-secondary mt-1">
                      {t("inbox-media-failed")}
                    </Typography>
                  ) : null}
                  {failed ? (
                    <Typography variant="body2" className="text-text-primary mt-1">
                      {failureHasNoWords(message.errorCode)
                        ? t("inbox-failure-other", { code: message.errorCode ?? "" })
                        : t(failureKey(message.errorCode))}
                    </Typography>
                  ) : null}
                </MessageBubble>
              );
            })}
            {/* What waits to go later, after everything said: each with its hour, who left it, and "Cancelar". */}
            {waitingToGo.map((item) => (
              <Box component="li" key={`later-${item.id}`} className="flex justify-end">
                <Box className="border-grey-100 flex max-w-[85%] flex-col gap-1 rounded-2xl border border-dashed px-4 py-3 md:max-w-[70%]">
                  <Typography variant="caption" className="text-text-secondary flex items-center gap-1 font-semibold">
                    <NiClock size="small" />
                    {item.authorName
                      ? t("inbox-later-waits-by", { when: item.sendLabel, name: firstNameOf(item.authorName) })
                      : t("inbox-later-waits", { when: item.sendLabel })}
                  </Typography>
                  <Typography variant="body2" className="text-text-primary break-words whitespace-pre-wrap">
                    {item.body}
                  </Typography>
                  {item.mayCancel && !supportVisit ? (
                    <Button
                      size="small"
                      variant="text"
                      color="grey"
                      className="self-end"
                      onClick={() => void cancelLater(item)}
                    >
                      {t("inbox-later-cancel-item")}
                    </Button>
                  ) : null}
                </Box>
              </Box>
            ))}
          </Box>
        </Box>

        {replyNote ? (
          <Alert
            severity={replyNote.severity}
            role="status"
            className="neutral bg-background-paper/60!"
            onClose={() => setReplyNote(null)}
          >
            {replyNote.text}
          </Alert>
        ) : null}

        {waitingReply ? (
          <WaitingReplyForm
            key={waitingReply.reply.approvalId}
            waiting={waitingReply.reply}
            idPrefix={`thread-${conversation.id}`}
            block={block}
            decides={supportVisit ? t("reply-support") : waitingReply.mayDecide ? null : t("reply-not-yours")}
            onDone={replyDone}
          />
        ) : null}

        <Composer
          key={conversation.id}
          mode={mode}
          conversation={conversation}
          templates={ready.templates}
          firmName={ready.firm.name}
          manager={manager}
          me={me.id}
          team={ready.team}
          quickReplies={ready.quickReplies}
          onSent={onChanged}
          onActed={acted}
          onManageQuickReplies={onManageQuickReplies}
        />
      </CardContent>

      {optOut ? (
        <OptOutDialog
          key={optOut}
          direction={optOut}
          conversation={conversation}
          onClose={() => setOptOut(null)}
          onDone={(message) => {
            setOptOut(null);
            setNotice(message);
            onChanged();
          }}
        />
      ) : null}

      <PassPanel
        open={passing}
        conversation={conversation}
        team={ready.team}
        me={me.id}
        lawyer={selected.contact?.lawyer ?? null}
        caseSeq={contactCase?.seq ?? latestCase?.seq ?? null}
        onClose={() => setPassing(false)}
        onPassed={(name) => {
          setPassing(false);
          acted();
          setNotice(t("inbox-passed", { name }));
          onChanged();
        }}
      />
    </Card>
  );
}

/** What ONE did, or who changed who answers, centred between the messages. */
function EventLine({ event, undo }: { event: ThreadEvent; undo?: () => void }) {
  const t = useTranslations("product");
  const words = eventWords(event);
  const opensCase = event.caseId && ["case_opened", "document_joined", "statement_joined"].includes(event.kind);
  return (
    <Box component="li" className="flex justify-center px-4">
      <Typography variant="caption" component="p" className="text-text-secondary mb-0 text-center">
        {t(words.key, words.paperKey ? { ...words.values, paper: t(words.paperKey) } : words.values)}
        {opensCase ? (
          <>
            {" · "}
            <Link
              href={`/casos/${event.caseId}`}
              className="text-text-primary font-semibold underline underline-offset-2"
            >
              {t("inbox-event-open-case")}
            </Link>
          </>
        ) : null}
        {undo ? (
          <>
            {" · "}
            <Button
              variant="text"
              size="small"
              onClick={undo}
              className="text-text-primary min-w-0 p-0 align-baseline text-xs font-semibold underline underline-offset-2"
            >
              {t("inbox-event-undo-pause")}
            </Button>
          </>
        ) : null}
        {" · "}
        {event.momentLabel}
      </Typography>
    </Box>
  );
}

/** A note of the team, across the thread in its tint: never sent to the client. */
function NoteLine({ note, names }: { note: ThreadNote; names: readonly string[] }) {
  const t = useTranslations("product");
  return (
    <Box component="li" className="bg-accent-3-light/10 flex flex-col gap-1 rounded-2xl px-4 py-3">
      <Typography
        variant="caption"
        component="p"
        className="text-text-secondary mb-0 flex items-center gap-1 font-semibold"
      >
        <NiLock size="small" />
        {t("inbox-note-title")}
      </Typography>
      <Typography variant="body2" component="p" className="text-text-primary mb-0 break-words whitespace-pre-wrap">
        <MentionText body={note.body} names={names} />
      </Typography>
      <Typography variant="caption" component="p" className="text-text-secondary mb-0">
        {note.authorName ? `${note.momentLabel} · ${note.authorName}` : note.momentLabel}
      </Typography>
    </Box>
  );
}
