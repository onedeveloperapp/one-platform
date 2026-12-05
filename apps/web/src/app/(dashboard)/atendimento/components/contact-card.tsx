"use client";

import { PersonRound } from "./conversation-list";
import MeetingSection from "./meeting-section";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { Alert, Box, Button, Card, CardContent, List, ListItem, ListItemButton, Typography } from "@mui/material";

import FactGrid, { type Fact } from "@/components/product/fact-grid";
import InfoHint from "@/components/product/info-hint";
import StatusChip from "@/components/product/status-chip";
import NiListCheck from "@/icons/nexture/ni-list-check";
import NiPlus from "@/icons/nexture/ni-plus";
import { caseLabel, firstNameOf, ORIGIN_KEY as CASE_ORIGIN_KEY, STATUS_KEY } from "@/lib/cases/cases";
import type { ContactMeetings } from "@/lib/conversations/meetings";
import { reais } from "@/lib/funnel/funnel";
import { caseKindLabelKey } from "@/lib/modules/registry";
import { CLIENT_STATE_KEY, CLIENT_STATE_TONE, FUNNEL_POINT_KEY, isClientState } from "@/lib/people/people";
import { type TaskCard, taskDue } from "@/lib/tasks/tasks";
import type { ContactCard, ConversationSummary } from "@/lib/whatsapp/conversations";
import { formatDayBr } from "@flyee/rules/person";

/** Today on the reader's clock, as the database writes a day. */
const todayHere = () => new Date().toLocaleDateString("en-CA");

/** A closed card on the Funil says how it ended; the stage it stood in stays on the board. */
const FUNNEL_OUTCOME_KEY: Record<"won" | "lost", string> = {
  won: "inbox-contact-funnel-won",
  lost: "inbox-contact-funnel-lost",
};

/**
 * "Ficha do contato" (the canvas the owner approved on 2026-12-03): who the person of the conversation is to the firm,
 * read by ONE from its cases and conversations (`conversation_contact`, 0327), and the open tasks of the conversation
 * (0320), each one click from its panel, with "Criar tarefa". The panel is the screen's, shared with the thread's head.
 */
export default function ContactColumn({
  conversation,
  contact,
  tasks,
  writable,
  onTask,
  meetings,
  lawyers,
  onChanged,
}: {
  conversation: ConversationSummary;
  /** Null when it could not be read: the card says so. */
  contact: ContactCard | null;
  /** The conversation's open tasks; null when they could not be read. */
  tasks: TaskCard[] | null;
  writable: boolean;
  /** Opens a task's panel, or a new task's (null). */
  onTask: (taskId: string | null) => void;
  /** The meetings with a lawyer and the cases paused until one (0350); null when they could not be read. */
  meetings: ContactMeetings | null;
  /** The lawyers and partners of the firm, who a person may set a meeting with. */
  lawyers: { id: string; name: string }[];
  onChanged: () => void;
}) {
  const t = useTranslations("product");

  const facts: Fact[] = [];
  if (contact) {
    const found = contact.case;
    const kindKey = found ? caseKindLabelKey(found.incident) : null;
    facts.push(
      {
        key: "state",
        label: t("inbox-contact-state"),
        value:
          contact.state && isClientState(contact.state) ? (
            <StatusChip label={t(CLIENT_STATE_KEY[contact.state])} tone={CLIENT_STATE_TONE[contact.state]} />
          ) : undefined,
      },
      { key: "area", label: t("inbox-contact-area"), value: contact.area ?? found?.area ?? undefined },
      {
        key: "channel",
        label: t("inbox-contact-channel"),
        value: contact.channel
          ? contact.channel.provider === "simulator"
            ? t("inbox-contact-channel-simulator")
            : t("inbox-contact-channel-firm")
          : undefined,
      },
      {
        key: "origin",
        label: t("inbox-contact-origin"),
        value: contact.origin.ad
          ? t("inbox-contact-origin-ad", { headline: contact.origin.ad })
          : contact.origin.kind && contact.origin.kind in CASE_ORIGIN_KEY
            ? contact.origin.referredBy
              ? t("inbox-contact-origin-referred", { name: contact.origin.referredBy })
              : t(CASE_ORIGIN_KEY[contact.origin.kind as keyof typeof CASE_ORIGIN_KEY])
            : undefined,
        wide: Boolean(contact.origin.ad),
      },
      {
        key: "city",
        label: t("inbox-contact-city"),
        value: contact.person?.city
          ? contact.person.uf
            ? `${contact.person.city}, ${contact.person.uf}`
            : contact.person.city
          : undefined,
      },
      {
        key: "funnel",
        label: t("inbox-contact-funnel"),
        wide: Boolean(contact.funnelCards?.length),
        // The contact's cards on the Funil (0336), one line per area; with none, where ONE's funnel of clients has them.
        value: contact.funnelCards?.length ? (
          <Box component="span" className="flex flex-col gap-0.5">
            {contact.funnelCards.map((line) => (
              <Box component="span" key={line.areaId} className="flex flex-wrap items-baseline gap-x-2">
                <span>
                  {[
                    contact.funnelCards!.length > 1 ? line.area : null,
                    line.outcome ? t(FUNNEL_OUTCOME_KEY[line.outcome]) : line.stage,
                    line.valueCents !== null ? reais(line.valueCents) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <Link
                  href={`/marketing/funil?area=${line.areaId}`}
                  className="text-text-primary text-sm font-semibold underline underline-offset-2"
                >
                  {t("inbox-contact-funnel-card")}
                </Link>
              </Box>
            ))}
          </Box>
        ) : contact.funnel && contact.funnel in FUNNEL_POINT_KEY ? (
          t(FUNNEL_POINT_KEY[contact.funnel as keyof typeof FUNNEL_POINT_KEY])
        ) : undefined,
      },
      {
        key: "case",
        label: t("inbox-contact-case"),
        wide: true,
        value: found ? (
          <Box component="span" className="flex flex-col">
            <Link href={`/casos/${found.id}`} className="text-text-primary font-semibold underline underline-offset-2">
              {t("inbox-contact-case-link", { label: caseLabel(found.seq) })}
            </Link>
            {kindKey || found.status ? (
              <Typography variant="body2" component="span" className="text-text-secondary">
                {[
                  kindKey ? t(kindKey) : null,
                  found.status && found.status in STATUS_KEY
                    ? t(STATUS_KEY[found.status as keyof typeof STATUS_KEY])
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Typography>
            ) : null}
            {contact.cases > 1 ? (
              <Typography variant="body2" component="span" className="text-text-secondary">
                {t("inbox-contact-cases", { count: contact.cases })}
              </Typography>
            ) : null}
          </Box>
        ) : undefined,
      },
      { key: "lawyer", label: t("inbox-contact-lawyer"), value: contact.lawyer?.name ?? undefined },
      {
        key: "referral",
        label: t("inbox-contact-referral"),
        wide: true,
        value: contact.referral ? (
          <Box component="span" className="flex flex-col">
            <span>{`${contact.referral.colleague} · ${contact.referral.oab}`}</span>
            <Typography variant="body2" component="span" className="text-text-secondary">
              {t("inbox-contact-referral-when", { when: contact.referral.atLabel })}
            </Typography>
            <Link
              href="/atendimento/atendente?aba=areas"
              className="text-text-primary font-semibold underline underline-offset-2"
            >
              {t("inbox-contact-referral-colleagues")}
            </Link>
          </Box>
        ) : undefined,
      },
    );
  }

  const today = todayHere();
  const dueWords = (task: TaskCard): string | null => {
    const due = taskDue(task, today);
    if (!due) return null;
    if (due.kind === "late") return t("task-late", { count: due.days });
    if (due.kind === "today") return t("task-today");
    if (due.kind === "tomorrow") return t("task-tomorrow");
    return t("case-tasks-until", { day: formatDayBr(due.day) ?? due.day });
  };

  return (
    <Card component="section" aria-labelledby="inbox-contact">
      <CardContent className="flex flex-col gap-4">
        <Box className="flex items-center gap-1">
          <Typography id="inbox-contact" variant="h6" component="h2" className="mb-0">
            {t("inbox-contact-title")}
          </Typography>
          <InfoHint label={t("inbox-contact-hint")} />
        </Box>

        <Box className="flex items-center gap-3">
          <PersonRound id={conversation.id} name={contact?.person?.name ?? conversation.name} />
          <Box className="flex min-w-0 flex-col">
            <Typography variant="subtitle2" component="p" className="mb-0 truncate">
              {contact?.person?.name ?? conversation.name}
            </Typography>
            <Typography variant="body2" className="text-text-secondary">
              {conversation.phoneLabel}
            </Typography>
          </Box>
        </Box>

        {contact === null ? (
          <Alert severity="error" className="neutral bg-background-paper/60!">
            {t("inbox-contact-error")}
          </Alert>
        ) : (
          <>
            {!contact.person ? (
              <Typography variant="body2" className="text-text-secondary">
                {t("inbox-contact-nobody")}
              </Typography>
            ) : null}
            <FactGrid facts={facts} pairs />
          </>
        )}

        {/* A meeting with a lawyer and the case paused until it (0350): what is owed first, each with its one act. */}
        <MeetingSection
          meetings={meetings}
          client={firstNameOf(contact?.person?.name ?? conversation.name) || conversation.name}
          lawyers={lawyers}
          writable={writable}
          onChanged={onChanged}
        />

        {/* The conversation's open tasks (0320): each opens its panel; a new one comes from the conversation. */}
        <Box
          component="section"
          aria-labelledby="inbox-contact-tasks"
          className="border-grey-100 flex flex-col gap-2 border-t pt-3"
        >
          <Box className="flex items-center justify-between gap-2">
            <Typography id="inbox-contact-tasks" variant="subtitle2" component="h3" className="mb-0">
              {t("inbox-tasks-title")}
            </Typography>
            {writable && tasks ? (
              <Button variant="text" size="small" startIcon={<NiPlus size="small" />} onClick={() => onTask(null)}>
                {t("inbox-task-new")}
              </Button>
            ) : null}
          </Box>
          {tasks === null ? (
            <Typography variant="body2" className="text-text-secondary">
              {t("inbox-tasks-error")}
            </Typography>
          ) : tasks.length === 0 ? (
            <Typography variant="body2" className="text-text-secondary">
              {t("inbox-tasks-empty")}
            </Typography>
          ) : (
            <List disablePadding className="-mx-1.5 flex flex-col gap-0.5">
              {tasks.map((task) => {
                const when = dueWords(task);
                const who = task.byOne ? t("task-history-one") : (task.ownerName ?? t("task-nobody"));
                return (
                  <ListItem key={task.id} disablePadding>
                    <ListItemButton
                      onClick={() => onTask(task.id)}
                      className="flex items-start gap-2 rounded-xl px-2 py-1.5"
                    >
                      <NiListCheck size="small" className="text-text-secondary mt-0.5 flex-none" />
                      <Box className="flex min-w-0 flex-col">
                        <Typography
                          variant="body2"
                          component="span"
                          className="text-text-primary truncate font-semibold"
                        >
                          {task.title}
                        </Typography>
                        <Typography variant="caption" component="span" className="text-text-secondary">
                          {[who, when].filter(Boolean).join(" · ")}
                        </Typography>
                      </Box>
                    </ListItemButton>
                  </ListItem>
                );
              })}
            </List>
          )}
        </Box>
      </CardContent>
    </Card>
  );
}
