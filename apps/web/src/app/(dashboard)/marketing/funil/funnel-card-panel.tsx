"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Alert, Box, Button, CircularProgress, Typography } from "@mui/material";

import FactGrid, { type Fact } from "@/components/product/fact-grid";
import { CurrencyField } from "@/components/product/fields";
import QuickActions from "@/components/product/quick-actions";
import SectionTitle from "@/components/product/section-title";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import StatusChip from "@/components/product/status-chip";
import { useUnsavedGuard } from "@/components/product/unsaved-guard";
import TaskPanel, { type TaskPerson } from "@/components/tasks/task-panel";
import NiChartFunnel from "@/icons/nexture/ni-chart-funnel";
import NiMessage from "@/icons/nexture/ni-message";
import NiPlus from "@/icons/nexture/ni-plus";
import { answerFunnelSuggestion, readFunnelCard, setFunnelValue, undoFunnelMove } from "@/lib/funnel/actions";
import {
  type Funnel,
  type FunnelCard,
  type FunnelCardDetail,
  type FunnelEvent,
  originKey,
  peopleMove,
  problemKey,
  reais,
} from "@/lib/funnel/funnel";
import type { TaskColumn } from "@/lib/tasks/tasks";

const dayOf = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone }).format(
    new Date(iso),
  );
const momentOf = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));

/**
 * One card of the Funil in a panel at the side (the canvas's "o cartão aberto no painel lateral"): its facts (the area,
 * what it is about, where it came from, who attends it, its value), what ONE suggests, the tasks of this opportunity
 * (the firm's board of tasks, with the Funil as their origin), and what happened to it, newest first, each move ONE
 * read with the words that show it and, on the last, the way back. The value of an area's card is the person's; the
 * module's is ONE's, from the forecast of like cases and the firm's terms.
 */
export default function FunnelCardPanel({
  cardId,
  editValue,
  funnel,
  team,
  taskColumns,
  me,
  timeZone,
  onClose,
  onLose,
  onChanged,
}: {
  cardId: string;
  editValue: boolean;
  funnel: Funnel;
  team: TaskPerson[];
  taskColumns: TaskColumn[];
  me: string;
  timeZone: string;
  onClose: () => void;
  onLose: (card: FunnelCard) => void;
  onChanged: (said?: string) => void;
}) {
  const t = useTranslations("product");
  const [detail, setDetail] = useState<FunnelCardDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(editValue);
  const [value, setValue] = useState("");
  const [taskOpen, setTaskOpen] = useState(false);
  const card = funnel.cards.find((item) => item.id === cardId) ?? null;
  const movable = peopleMove(funnel);
  const guard = useUnsavedGuard(editing ? value : "", onClose, { busy, active: editing });

  useEffect(() => {
    let alive = true;
    setFailed(false);
    readFunnelCard(cardId)
      .then((read) => {
        if (!alive) return;
        if (!read) setFailed(true);
        setDetail(read);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [cardId, round]);

  const reread = (said?: string) => {
    setRound((current) => current + 1);
    onChanged(said);
  };

  const failedWords = (code: string) =>
    code === "one_values"
      ? t("funil-failed-one-values")
      : code === "nothing_to_undo"
        ? t("funil-failed-nothing-to-undo")
        : code === "invalid_data"
          ? t("funil-failed-value")
          : t("funil-failed");

  const saveValue = async () => {
    if (busy || !detail) return;
    const trimmed = value.trim();
    const cents = trimmed === "" ? null : Math.round(Number(trimmed) * 100);
    if (cents !== null && (!Number.isFinite(cents) || cents < 0)) {
      setProblem(t("funil-failed-value"));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const result = await setFunnelValue(detail.id, cents);
      if (!result.ok) {
        setProblem(failedWords(result.code));
        return;
      }
      setEditing(false);
      reread(cents === null ? t("funil-value-removed") : t("funil-value-saved", { value: reais(cents) }));
    } finally {
      setBusy(false);
    }
  };

  const act = async (run: () => ReturnType<typeof undoFunnelMove>, said: string) => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await run();
      if (!result.ok) {
        setProblem(failedWords(result.code));
        return;
      }
      reread(said);
    } finally {
      setBusy(false);
    }
  };

  const subject = (): string | null => {
    if (!detail) return null;
    if (detail.kind !== "module") return detail.subject.kind;
    const problem = detail.subject.problem;
    if (!problem) return null;
    const key = problemKey(problem);
    return [
      problem === "delay" && detail.subject.delayHours
        ? t("funil-subject-delay", { hours: detail.subject.delayHours })
        : t.has(key)
          ? t(key)
          : t("case-incident-other"),
      detail.subject.airline,
      detail.subject.from && detail.subject.to
        ? t("funil-subject-route", { from: detail.subject.from, to: detail.subject.to })
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  const stateChip = () => {
    if (!detail) return null;
    if (detail.outcome === "won") return <StatusChip label={t("funil-column-won")} tone="positive" />;
    if (detail.outcome === "lost") return <StatusChip label={t("funil-column-lost")} tone="neutral" />;
    return <StatusChip label={detail.stage} tone={card?.oneNow ? "primary" : "info"} />;
  };

  const valueFact = (): Fact => {
    const isModule = detail?.kind === "module";
    const words =
      detail?.valueCents != null
        ? detail.valueOf === "claim"
          ? t("funil-value-claim", { value: reais(detail.valueCents) })
          : reais(detail.valueCents)
        : t("funil-no-value");
    return {
      key: "value",
      label: t("funil-fact-value"),
      value: (
        <Box className="flex flex-wrap items-center gap-2">
          <span>{words}</span>
          {!isModule && movable && detail?.outcome !== "won" && !editing ? (
            <Button
              size="small"
              variant="text"
              onClick={() => {
                setValue(detail?.valueCents != null ? String(detail.valueCents / 100) : "");
                setEditing(true);
              }}
            >
              {detail?.valueCents != null ? t("funil-value-change") : t("funil-value-add")}
            </Button>
          ) : null}
        </Box>
      ),
      hint: isModule ? t("funil-value-module-hint") : undefined,
    };
  };

  const eventWords = (event: FunnelEvent): string => {
    const who = event.byOne ? t("funil-event-one") : (event.who ?? t("funil-event-someone"));
    switch (event.kind) {
      case "opened":
        return t("funil-event-opened", { who });
      case "moved":
        return event.data.by === "stage_removed"
          ? t("funil-event-moved-stage-removed", { from: event.from ?? "", to: event.to ?? "" })
          : t("funil-event-moved", { who, from: event.from ?? "", to: event.to ?? "" });
      case "won":
        return detail?.caseSeq != null ? t("funil-event-won", { seq: detail.caseSeq }) : t("funil-event-won-no-seq");
      case "lost":
        return t("funil-event-lost", { who, reason: String(event.data.reason ?? "") });
      case "reopened":
        return t("funil-event-reopened", { who, to: event.to ?? "" });
      case "value":
        return typeof event.data.cents === "number"
          ? t("funil-event-value", { who, value: reais(event.data.cents) })
          : t("funil-event-value-removed", { who });
      case "undone":
        return t("funil-event-undone", { who, to: event.to ?? "" });
      case "suggested":
        return t("funil-event-suggested", { to: event.to ?? "" });
      case "dismissed":
        return t("funil-event-dismissed", { who });
      default:
        return "";
    }
  };

  const undoable = card?.lastMove?.undoable && movable;
  const lastMoveId = detail?.events.find((event) => ["moved", "reopened", "undone"].includes(event.kind))?.id ?? null;
  const facts: Fact[] = detail
    ? [
        { key: "area", label: t("funil-fact-area"), value: detail.area },
        {
          key: "subject",
          label: detail.kind === "module" ? t("funil-fact-problem") : t("funil-fact-kind"),
          value: subject() ?? undefined,
          owed: subject() ? undefined : (
            <StatusChip
              label={detail.kind === "module" ? t("funil-card-no-problem") : t("funil-card-no-subject")}
              tone="neutral"
            />
          ),
        },
        {
          key: "origin",
          label: t("funil-fact-origin"),
          value: detail.originDetail
            ? t("funil-fact-origin-detail", { origin: t(originKey(detail.origin)), detail: detail.originDetail })
            : t(originKey(detail.origin)),
        },
        {
          key: "since",
          label: t("funil-fact-since"),
          value: detail.createdAt ? dayOf(detail.createdAt, timeZone) : "",
        },
        {
          key: "with",
          label: t("funil-fact-with"),
          value: detail.with ?? (card?.oneNow ? t("funil-fact-with-one") : undefined),
        },
        valueFact(),
        ...(detail.lostReason ? [{ key: "lost", label: t("funil-fact-lost"), value: detail.lostReason }] : []),
      ]
    : [];

  return (
    <>
      <SidePanel
        open
        onClose={guard.close}
        closeLabel={t("funil-close")}
        title={detail?.name || card?.name || t("funil-card-unnamed")}
        icon={<NiChartFunnel size="medium" />}
        tone="primary"
        busy={busy}
        actions={
          detail ? (
            <Box className="flex w-full flex-wrap items-center justify-between gap-2">
              <Box className="flex flex-wrap gap-2">
                {detail.conversationId ? (
                  <Button
                    component={Link}
                    href={`/atendimento?c=${detail.conversationId}`}
                    variant="outlined"
                    size="small"
                    startIcon={<NiMessage size="small" />}
                  >
                    {t("funil-open-conversation")}
                  </Button>
                ) : null}
                {detail.caseId ? (
                  <Button component={Link} href={`/casos/${detail.caseId}`} variant="outlined" size="small">
                    {detail.caseSeq != null
                      ? t("funil-open-case", { seq: detail.caseSeq })
                      : t("funil-open-case-plain")}
                  </Button>
                ) : null}
              </Box>
              {movable && card && detail.outcome === null ? (
                <QuickActions
                  label={t("funil-card-more")}
                  actions={[{ key: "lose", label: t("funil-lose-action"), onClick: () => onLose(card) }]}
                />
              ) : null}
            </Box>
          ) : undefined
        }
      >
        {failed ? (
          <Alert
            severity="error"
            className="neutral bg-background-paper/60!"
            action={
              <Button color="inherit" size="small" onClick={() => setRound((current) => current + 1)}>
                {t("team-retry")}
              </Button>
            }
          >
            {t("funil-card-load-error")}
          </Alert>
        ) : !detail ? (
          <Box className="flex justify-center py-8">
            <CircularProgress size={28} aria-label={t("funil-card-loading")} />
          </Box>
        ) : (
          <Box className="flex flex-col gap-5">
            <Box>{stateChip()}</Box>
            {detail.suggested && movable ? (
              <StateLine
                tone="attention"
                action={
                  <Box className="flex flex-wrap gap-1">
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () => answerFunnelSuggestion(detail.id, true),
                          t("funil-moved", { name: detail.name, stage: detail.suggested?.stage ?? "" }),
                        )
                      }
                    >
                      {t("funil-suggestion-accept")}
                    </Button>
                    <Button
                      size="small"
                      variant="text"
                      color="grey"
                      disabled={busy}
                      onClick={() =>
                        void act(() => answerFunnelSuggestion(detail.id, false), t("funil-suggestion-dismissed"))
                      }
                    >
                      {t("funil-suggestion-dismiss")}
                    </Button>
                  </Box>
                }
              >
                {detail.suggested.excerpt
                  ? t("funil-suggested-line", { stage: detail.suggested.stage, excerpt: detail.suggested.excerpt })
                  : t("funil-suggested-line-plain", { stage: detail.suggested.stage })}
              </StateLine>
            ) : null}

            <FactGrid facts={facts} />

            {editing ? (
              <Box className="flex flex-col gap-2">
                <CurrencyField
                  size="small"
                  id="funnel-card-value"
                  name="funnel-card-value"
                  label={t("funil-value-label")}
                  helperText={t("funil-value-help")}
                  currencySymbol="R$"
                  value={value}
                  disabled={busy}
                  onChange={(event) => setValue(event.target.value)}
                  autoFocus
                />
                <Box className="flex flex-wrap gap-2">
                  <Button variant="contained" size="small" disabled={busy} onClick={() => void saveValue()}>
                    {t("funil-value-save")}
                  </Button>
                  <Button variant="text" color="grey" size="small" disabled={busy} onClick={() => setEditing(false)}>
                    {t("funil-cancel")}
                  </Button>
                </Box>
              </Box>
            ) : null}

            {problem ? (
              <Alert severity="error" className="neutral bg-background-paper/60!">
                {problem}
              </Alert>
            ) : null}

            <Box className="flex flex-col gap-2">
              <SectionTitle
                id="funnel-card-tasks"
                title={t("funil-tasks-title")}
                description={t("funil-tasks-description")}
                variant="subtitle2"
                as="h3"
              />
              {detail.tasks.length === 0 ? (
                <Typography variant="body2" className="text-text-secondary">
                  {t("funil-tasks-none")}
                </Typography>
              ) : (
                <Box component="ul" className="m-0 flex list-none flex-col gap-2 p-0">
                  {detail.tasks.map((task) => (
                    <Box component="li" key={task.id} className="flex flex-col">
                      <Typography
                        variant="body2"
                        className={task.done ? "text-text-secondary line-through" : undefined}
                      >
                        {task.title}
                      </Typography>
                      <Typography variant="caption" className="text-text-secondary">
                        {[
                          task.owner ?? t("funil-task-nobody"),
                          task.dueOn
                            ? t("funil-task-due", { day: task.dueOn.split("-").reverse().slice(0, 2).join("/") })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Typography>
                    </Box>
                  ))}
                </Box>
              )}
              <Box>
                <Button
                  size="small"
                  variant="text"
                  className="-ml-2"
                  startIcon={<NiPlus size="small" />}
                  onClick={() => setTaskOpen(true)}
                >
                  {t("funil-task-add")}
                </Button>
              </Box>
            </Box>

            <Box className="flex flex-col gap-2">
              <SectionTitle
                id="funnel-card-history"
                title={t("funil-history-title")}
                description={t("funil-history-description")}
                variant="subtitle2"
                as="h3"
              />
              <Box component="ol" className="m-0 flex list-none flex-col gap-3 p-0">
                {detail.events.map((event) => (
                  <Box component="li" key={event.id} className="flex flex-col gap-0.5">
                    <Typography variant="body2">
                      {eventWords(event)}
                      <Typography component="span" variant="caption" className="text-text-secondary">
                        {" · "}
                        {momentOf(event.at, timeZone)}
                      </Typography>
                    </Typography>
                    {event.excerpt ? (
                      <Typography variant="body2" className="text-text-secondary">
                        {t("funil-event-excerpt", { excerpt: event.excerpt })}
                      </Typography>
                    ) : null}
                    {event.byOne && event.kind === "moved" && event.data.by === "reading" ? (
                      <Typography variant="caption" className="text-text-secondary">
                        {t("funil-event-may-err")}
                      </Typography>
                    ) : null}
                    {undoable && event.id === lastMoveId && event.kind === "moved" && event.from ? (
                      <Box>
                        <Button
                          size="small"
                          variant="text"
                          className="-ml-2"
                          disabled={busy}
                          onClick={() =>
                            void act(
                              () => undoFunnelMove(detail.id),
                              t("funil-undone", { name: detail.name, stage: event.from ?? "" }),
                            )
                          }
                        >
                          {t("funil-undo-to", { stage: event.from })}
                        </Button>
                      </Box>
                    ) : null}
                  </Box>
                ))}
              </Box>
            </Box>
          </Box>
        )}
      </SidePanel>
      {guard.dialog}
      {taskOpen && detail ? (
        <TaskPanel
          open
          taskId={null}
          create={{ origin: "opportunity", opportunityId: detail.id, label: detail.name }}
          people={team}
          columns={taskColumns}
          me={me}
          writable
          onClose={() => setTaskOpen(false)}
          onChanged={(said) => {
            setTaskOpen(false);
            reread(said);
          }}
        />
      ) : null}
    </>
  );
}
