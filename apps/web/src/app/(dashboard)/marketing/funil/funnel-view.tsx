"use client";

import FunnelCardPanel from "./funnel-card-panel";
import FunnelStagesPanel from "./funnel-stages-panel";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useSnackbar } from "notistack";
import { useCallback, useMemo, useRef, useState } from "react";

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogActions,
  DialogContent,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";

import Board, { type BoardCard, type BoardColumn, type BoardMove } from "@/components/product/board";
import CardTitle from "@/components/product/card-title";
import ChoiceChips from "@/components/product/choice-chips";
import DialogHeader from "@/components/product/dialog-header";
import EmptyState from "@/components/product/empty-state";
import NumberCard from "@/components/product/number-card";
import PageHeader from "@/components/product/page-header";
import StatusChip from "@/components/product/status-chip";
import { useUnsavedGuard } from "@/components/product/unsaved-guard";
import { useLiveRead } from "@/components/product/use-live-read";
import type { TaskPerson } from "@/components/tasks/task-panel";
import IllustrationAnalytics from "@/icons/illustrations/illustration-analytics";
import IllustrationConfigure from "@/icons/illustrations/illustration-configure";
import IllustrationSupport from "@/icons/illustrations/illustration-support";
import NiChartFunnel from "@/icons/nexture/ni-chart-funnel";
import NiMessage from "@/icons/nexture/ni-message";
import NiMoney from "@/icons/nexture/ni-money";
import NiRobot from "@/icons/nexture/ni-robot";
import NiUsers from "@/icons/nexture/ni-users";
import {
  answerFunnelSuggestion,
  type FunnelResult,
  loseFunnelCard,
  moveFunnelCard,
  undoFunnelMove,
} from "@/lib/funnel/actions";
import {
  columnOf,
  columnSum,
  type Funnel,
  type FunnelCard,
  type Line,
  LOST_COLUMN,
  originKey,
  originRate,
  originsTotal,
  peopleMove,
  problemKey,
  reais,
  recentMonths,
  standingLine,
  subjectLine,
  whenOf,
  WON_COLUMN,
} from "@/lib/funnel/funnel";
import { readFunnelPulse } from "@/lib/funnel/pulse-read";
import type { TaskColumn } from "@/lib/tasks/tasks";

export type FunnelState =
  | {
      kind: "ready";
      firmId: string;
      me: string;
      timeZone: string | null;
      pulse: string | null;
      funnel: Funnel;
      team: TaskPerson[];
      taskColumns: TaskColumn[];
    }
  | { kind: "no-firm" }
  | { kind: "unavailable" }
  | { kind: "error" };

/** How many cards a column draws before "e mais N". */
const COLUMN_SHOWN = 3;

/** The words of a person's failed act on the board. */
const FAILED_KEY: Record<string, string> = {
  one_moves: "funil-failed-one-moves",
  case_opened: "funil-failed-case-opened",
  not_found: "funil-failed-not-found",
  nothing_to_undo: "funil-failed-nothing-to-undo",
  nothing_to_answer: "funil-failed-nothing-to-answer",
  not_allowed: "funil-failed-not-allowed",
};

/**
 * The Funil (migration 0336, M7's item E, the canvas "ONE · Funil, antes e depois" the operator agreed on
 * 2026-12-04): one board per area, its columns the area's stages and the two every board has (the case opened, the
 * card lost). Each person who writes to the firm about an area is a card ONE opened and moves by what it records and
 * reads in the conversation; a person drags a card of an area (never of the module, which ONE alone moves), marks it
 * lost with a reason, takes back a move ONE read, answers ONE's suggestion and gives a card's value. Above the board,
 * what is open and its value, the month's leads and what ONE attended alone; below it, what each origin became. The
 * page follows the database while it is open (`funnel_pulse`).
 */
export default function FunnelView({ state }: { state: FunnelState }) {
  const t = useTranslations("product");
  const router = useRouter();
  const crumbs = [
    { label: t("settings-home"), href: "/inicio" },
    { label: t("funil-crumb-marketing") },
    { label: t("funil-title") },
  ];
  if (state.kind !== "ready") {
    return (
      <Box className="flex flex-col gap-5">
        <PageHeader title={t("funil-title")} crumbs={crumbs} />
        <Alert
          severity={state.kind === "error" ? "error" : "info"}
          className="neutral bg-background-paper/60!"
          action={
            state.kind === "error" ? (
              <Button color="inherit" size="small" onClick={() => router.refresh()}>
                {t("team-retry")}
              </Button>
            ) : undefined
          }
        >
          {state.kind === "error"
            ? t("funil-load-error")
            : state.kind === "no-firm"
              ? t("cases-no-firm-title")
              : t("settings-unavailable")}
        </Alert>
      </Box>
    );
  }
  return <FunnelReady state={state} crumbs={crumbs} />;
}

type Ready = Extract<FunnelState, { kind: "ready" }>;

function FunnelReady({ state, crumbs }: { state: Ready; crumbs: { label: string; href?: string }[] }) {
  const t = useTranslations("product");
  const router = useRouter();
  const { enqueueSnackbar } = useSnackbar();
  const { funnel } = state;
  const area = funnel.area;
  const isModule = area?.kind === "module";
  const movable = peopleMove(funnel);
  const now = useMemo(() => new Date(), []);
  const zone = state.timeZone ?? "America/Sao_Paulo";
  const month = funnel.month.slice(0, 7);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [opened, setOpened] = useState<{ id: string; editValue: boolean } | null>(null);
  const [stagesOpen, setStagesOpen] = useState(false);
  const [losing, setLosing] = useState<{ card: FunnelCard } | null>(null);
  const [busy, setBusy] = useState(false);
  const losingAnswer = useRef<((kept: boolean) => void) | null>(null);

  const live = useLiveRead({
    stamp: state.pulse,
    read: useCallback(() => readFunnelPulse(state.firmId, area?.id ?? null), [state.firmId, area?.id]),
    busy: false,
    onChange: useCallback(() => router.refresh(), [router]),
  });

  const say = useCallback(
    (line: Line | null): string | null => {
      if (!line) return null;
      const values = { ...(line.values ?? {}) };
      if (typeof values.at === "string") {
        const when = whenOf(values.at, now, zone);
        values.at = when ? t(when.key, when.values) : "";
      }
      return t(line.key, values);
    },
    [now, t, zone],
  );

  const address = (next: { area?: string | null; mes?: string | null }) => {
    const params = new URLSearchParams();
    const areaId = next.area === undefined ? (area?.id ?? null) : next.area;
    const mes = next.mes === undefined ? month : next.mes;
    if (areaId) params.set("area", areaId);
    if (mes && mes !== recentMonths(now, 1, zone)[0]) params.set("mes", mes);
    const query = params.toString();
    return query ? `/marketing/funil?${query}` : "/marketing/funil";
  };

  const acted = (result: FunnelResult, said: string) => {
    if (result.ok) {
      live.acted();
      enqueueSnackbar(said, { variant: "success" });
      router.refresh();
      return true;
    }
    enqueueSnackbar(t(FAILED_KEY[result.code] ?? "funil-failed"), { variant: "error" });
    return false;
  };

  const stageName = (stageId: string) => funnel.stages.find((stage) => stage.id === stageId)?.name ?? "";

  const columns: BoardColumn[] = useMemo(() => {
    const byColumn = new Map<string, FunnelCard[]>();
    for (const card of funnel.cards) {
      const column = columnOf(card);
      byColumn.set(column, [...(byColumn.get(column) ?? []), card]);
    }
    const sumOf = (column: string) => {
      const cents = columnSum(byColumn.get(column) ?? [], column);
      return cents === null ? null : reais(cents);
    };
    const more = (column: string) => {
      const total = byColumn.get(column)?.length ?? 0;
      if (total <= COLUMN_SHOWN) return null;
      const open = expanded.has(column);
      return (
        <Button
          variant="text"
          size="small"
          className="-ml-2"
          onClick={() =>
            setExpanded((current) => {
              const next = new Set(current);
              if (open) next.delete(column);
              else next.add(column);
              return next;
            })
          }
        >
          {open ? t("funil-column-less") : t("funil-column-more", { count: total - COLUMN_SHOWN })}
        </Button>
      );
    };
    return [
      ...funnel.stages.map((stage) => ({
        id: stage.id,
        name: stage.name,
        count: byColumn.get(stage.id)?.length ?? 0,
        sum: sumOf(stage.id),
        footer: more(stage.id),
      })),
      {
        id: WON_COLUMN,
        name: t("funil-column-won"),
        tone: "won" as const,
        count: byColumn.get(WON_COLUMN)?.length ?? 0,
        sum: sumOf(WON_COLUMN),
        accepts: false,
        footer: (
          <Box className="flex flex-col items-start">
            {more(WON_COLUMN)}
            {(byColumn.get(WON_COLUMN)?.length ?? 0) > 0 ? (
              <Button
                component={Link}
                href={isModule ? "/casos?modulo=passageiro" : "/casos"}
                variant="text"
                size="small"
                className="-ml-2"
              >
                {t("funil-column-won-cases")}
              </Button>
            ) : null}
          </Box>
        ),
      },
      {
        id: LOST_COLUMN,
        name: t("funil-column-lost"),
        tone: "lost" as const,
        count: byColumn.get(LOST_COLUMN)?.length ?? 0,
        footer: more(LOST_COLUMN),
      },
    ];
  }, [expanded, funnel.cards, funnel.stages, isModule, t]);

  const cards: BoardCard[] = useMemo(() => {
    const seen = new Map<string, number>();
    return funnel.cards.flatMap((card) => {
      const column = columnOf(card);
      const index = seen.get(column) ?? 0;
      seen.set(column, index + 1);
      if (index >= COLUMN_SHOWN && !expanded.has(column)) return [];
      return [
        {
          id: card.id,
          columnId: column,
          label: card.name,
          movable: movable && card.outcome !== "won",
          tint: card.oneNow && card.outcome === null ? ("one" as const) : null,
        },
      ];
    });
  }, [expanded, funnel.cards, movable]);

  const byId = useMemo(() => new Map(funnel.cards.map((card) => [card.id, card])), [funnel.cards]);

  const onMove = async (move: BoardMove): Promise<boolean> => {
    const card = byId.get(move.cardId);
    if (!card) return false;
    if (columnOf(card) === move.columnId) return true;
    if (move.columnId === LOST_COLUMN) {
      return new Promise<boolean>((resolve) => {
        losingAnswer.current = resolve;
        setLosing({ card });
      });
    }
    setBusy(true);
    try {
      const result = await moveFunnelCard(card.id, move.columnId);
      return acted(result, t("funil-moved", { name: card.name, stage: stageName(move.columnId) }));
    } finally {
      setBusy(false);
    }
  };

  const undo = async (card: FunnelCard) => {
    setBusy(true);
    try {
      const back = card.lastMove?.fromStageId ? stageName(card.lastMove.fromStageId) : "";
      acted(await undoFunnelMove(card.id), t("funil-undone", { name: card.name, stage: back }));
    } finally {
      setBusy(false);
    }
  };

  const answer = async (card: FunnelCard, accept: boolean) => {
    setBusy(true);
    try {
      const stage = card.suggested ? stageName(card.suggested.stageId) : "";
      acted(
        await answerFunnelSuggestion(card.id, accept),
        accept ? t("funil-moved", { name: card.name, stage }) : t("funil-suggestion-dismissed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const subjectWords = (card: FunnelCard): string => {
    if (!area) return "";
    const missing = subjectLine(card.subject, area.kind);
    if (missing) return t(missing.key);
    if (area.kind !== "module") return card.subject.kind ?? "";
    const subject = card.subject;
    const problem = subject.problem ?? "";
    const key = problemKey(problem);
    const parts = [
      problem === "delay" && subject.delayHours
        ? t("funil-subject-delay", { hours: subject.delayHours })
        : t.has(key)
          ? t(key)
          : t("case-incident-other"),
      subject.airline,
      subject.from && subject.to ? t("funil-subject-route", { from: subject.from, to: subject.to }) : null,
    ];
    return parts.filter(Boolean).join(" · ");
  };

  const renderCard = (boardCard: BoardCard) => {
    const card = byId.get(boardCard.id);
    if (!card) return null;
    const standing = say(standingLine(card, funnel.stages));
    const firstStage = funnel.stages[0]?.id;
    const askValue =
      movable && card.outcome === null && card.valueCents === null && card.stageId !== firstStage && !isModule;
    return (
      <Box className="flex flex-col gap-1.5">
        <Box
          component="button"
          type="button"
          onClick={() => setOpened({ id: card.id, editValue: false })}
          className="flex w-full cursor-pointer flex-col gap-1 border-0 bg-transparent p-0 text-left"
        >
          <Box className="flex items-start justify-between gap-2">
            <Typography variant="subtitle2" component="span" className="min-w-0">
              {card.name || t("funil-card-unnamed")}
            </Typography>
            {card.valueCents !== null ? (
              <Typography variant="caption" component="span" className="text-text-primary shrink-0 font-medium">
                {reais(card.valueCents)}
              </Typography>
            ) : isModule && card.outcome === null ? (
              <Typography variant="caption" component="span" className="text-text-secondary shrink-0">
                {t("funil-no-value")}
              </Typography>
            ) : null}
          </Box>
          {card.outcome !== "won" ? (
            <Typography variant="caption" component="span" className="text-text-secondary">
              {subjectWords(card)}
            </Typography>
          ) : null}
          <Box className="flex flex-wrap gap-1">
            <StatusChip label={t(originKey(card.origin))} tone="neutral" />
          </Box>
          {standing ? (
            <Typography
              variant="caption"
              component="span"
              className={card.suggested ? "text-accent-3" : "text-text-secondary"}
            >
              {standing}
            </Typography>
          ) : null}
        </Box>
        {card.suggested && movable ? (
          <Box className="flex flex-wrap gap-1">
            <Button size="small" variant="outlined" disabled={busy} onClick={() => void answer(card, true)}>
              {t("funil-suggestion-accept")}
            </Button>
            <Button size="small" variant="text" color="grey" disabled={busy} onClick={() => void answer(card, false)}>
              {t("funil-suggestion-dismiss")}
            </Button>
          </Box>
        ) : card.lastMove?.undoable && movable ? (
          <Box>
            <Button size="small" variant="text" className="-ml-2" disabled={busy} onClick={() => void undo(card)}>
              {t("funil-undo")}
            </Button>
          </Box>
        ) : askValue ? (
          <Box>
            <Button
              size="small"
              variant="text"
              className="-ml-2"
              onClick={() => setOpened({ id: card.id, editValue: true })}
            >
              {t("funil-value-add")}
            </Button>
          </Box>
        ) : null}
      </Box>
    );
  };

  const numbers = funnel.numbers;
  // A funnel with nothing yet (no card, no lead of the month, no origin) says so once, in the board's empty state:
  // three cards of zero and the origins' own empty state beside it said the same thing three times.
  const nothing = funnel.cards.length === 0 && numbers.leads === 0 && funnel.origins.length === 0;
  const total = originsTotal(funnel.origins);
  const totalRate = originRate(total);
  const months = recentMonths(now, 12, zone);
  const monthName = (value: string) =>
    new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${value}-01T12:00:00Z`),
    );

  return (
    <Box className="flex flex-col gap-5">
      <PageHeader
        title={t("funil-title")}
        crumbs={crumbs}
        description={t("funil-description")}
        action={
          area ? (
            <Button variant="outlined" size="small" onClick={() => setStagesOpen(true)}>
              {t("funil-stages-open")}
            </Button>
          ) : undefined
        }
      />

      {area === null ? (
        <Card>
          <CardContent>
            <EmptyState
              icon={<NiChartFunnel size="large" />}
              illustration={<IllustrationConfigure />}
              title={t("funil-empty-areas-title")}
              description={t("funil-empty-areas-body")}
              action={{ label: t("funil-empty-areas-action"), href: "/settings/modulos" }}
              framed={false}
            />
          </CardContent>
        </Card>
      ) : (
        <>
          <Box className="flex flex-wrap items-center justify-between gap-3">
            <Box component="nav" aria-label={t("funil-areas-label")} className="flex flex-wrap items-center gap-2">
              {funnel.areas.map((item) => (
                <Button
                  key={item.id}
                  component={Link}
                  href={address({ area: item.id })}
                  size="small"
                  variant={item.id === area.id ? "contained" : "outlined"}
                  color={item.id === area.id ? "primary" : "grey"}
                  aria-current={item.id === area.id ? "page" : undefined}
                >
                  {item.name}
                </Button>
              ))}
            </Box>
            <TextField
              select
              size="small"
              label={t("funil-month-label")}
              value={months.includes(month) ? month : months[0]}
              onChange={(event) => router.push(address({ mes: event.target.value }))}
              className="min-w-48"
            >
              {months.map((value) => (
                <MenuItem key={value} value={value}>
                  {monthName(value)}
                </MenuItem>
              ))}
            </TextField>
          </Box>

          {nothing ? null : (
            <Box className="grid gap-4 sm:grid-cols-3">
              <NumberCard
                icon={<NiMoney size="medium" />}
                tone="primary"
                label={t("funil-number-open")}
                value={numbers.openWithValue > 0 ? reais(numbers.openValueCents) : t("funil-no-value-number")}
                ratio={
                  numbers.open > 0
                    ? {
                        part: numbers.openWithValue,
                        whole: numbers.open,
                        text: isModule
                          ? t("funil-number-open-module", { count: numbers.open })
                          : t("funil-number-open-area", { part: numbers.openWithValue, whole: numbers.open }),
                        label: t("funil-number-open-share", { part: numbers.openWithValue, whole: numbers.open }),
                      }
                    : null
                }
              />
              <NumberCard
                icon={<NiUsers size="medium" />}
                tone="accent-1"
                label={t("funil-number-leads")}
                value={String(numbers.leads)}
                ratio={
                  numbers.leads > 0
                    ? {
                        part: numbers.won,
                        whole: numbers.leads,
                        text: t("funil-number-leads-detail", { won: numbers.won, lost: numbers.lost }),
                        label: t("funil-number-leads-share", { part: numbers.won, whole: numbers.leads }),
                      }
                    : null
                }
              />
              <NumberCard
                icon={<NiRobot size="medium" />}
                tone="accent-2"
                label={t("funil-number-alone")}
                value={
                  numbers.leads > 0
                    ? t("funil-number-alone-value", { part: numbers.alone, whole: numbers.leads })
                    : String(numbers.alone)
                }
                ratio={
                  numbers.leads > 0
                    ? {
                        part: numbers.alone,
                        whole: numbers.leads,
                        text: t("funil-number-alone-detail"),
                        label: t("funil-number-alone-share", { part: numbers.alone, whole: numbers.leads }),
                      }
                    : null
                }
              />
            </Box>
          )}

          <Box className="flex flex-col gap-2">
            {funnel.cards.length > 0 ? (
              <Typography variant="body2" className="text-text-secondary">
                {isModule
                  ? t("funil-board-module")
                  : funnel.mode === "auto"
                    ? t("funil-board-auto")
                    : t("funil-board-approval")}
              </Typography>
            ) : null}
            {funnel.cards.length === 0 ? (
              <Card>
                <CardContent>
                  <EmptyState
                    icon={<NiChartFunnel size="large" />}
                    illustration={<IllustrationSupport />}
                    title={t("funil-empty-title", { area: area.name })}
                    description={t("funil-empty-body")}
                    layout="row"
                    framed={false}
                  />
                </CardContent>
              </Card>
            ) : (
              <Board
                label={t("funil-board-label", { area: area.name })}
                columns={columns}
                cards={cards}
                renderCard={renderCard}
                mode={movable ? "drag" : "one"}
                disabled={busy}
                onMove={movable ? onMove : undefined}
                cardActions={(boardCard) => {
                  const card = byId.get(boardCard.id);
                  if (!card) return [];
                  return [
                    {
                      key: "open",
                      label: t("funil-card-open"),
                      onClick: () => setOpened({ id: card.id, editValue: false }),
                    },
                    ...(movable && card.outcome === null
                      ? [{ key: "lose", label: t("funil-lose-action"), onClick: () => setLosing({ card }) }]
                      : []),
                    ...(card.conversationId
                      ? [
                          {
                            key: "conversation",
                            label: t("funil-open-conversation"),
                            icon: <NiMessage size="small" />,
                            onClick: () => router.push(`/atendimento?c=${card.conversationId}`),
                          },
                        ]
                      : []),
                  ];
                }}
              />
            )}
          </Box>

          {nothing ? null : (
            <Card>
              <CardContent className="flex flex-col gap-3">
                <CardTitle
                  id="funnel-origins"
                  icon={<NiChartFunnel size="medium" />}
                  title={t("funil-origins-title")}
                  description={t("funil-origins-description")}
                  detail={monthName(month)}
                />
                {funnel.origins.length === 0 ? (
                  <EmptyState
                    icon={<NiChartFunnel size="large" />}
                    illustration={<IllustrationAnalytics />}
                    title={t("funil-origins-empty", { month: monthName(month) })}
                    description={t("funil-origins-empty-body")}
                    layout="row"
                    framed={false}
                    titleAs="h3"
                  />
                ) : (
                  <Box className="overflow-x-auto">
                    <Table size="small" aria-labelledby="funnel-origins">
                      <TableHead>
                        <TableRow>
                          <TableCell>{t("funil-origins-origin")}</TableCell>
                          <TableCell align="right">{t("funil-origins-leads")}</TableCell>
                          <TableCell align="right">{t("funil-origins-qualified")}</TableCell>
                          <TableCell align="right">{t("funil-origins-cases")}</TableCell>
                          <TableCell align="right">{t("funil-origins-rate")}</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {funnel.origins.map((origin) => {
                          const rate = originRate(origin);
                          return (
                            <TableRow key={origin.origin}>
                              <TableCell>{t(originKey(origin.origin))}</TableCell>
                              <TableCell align="right">{origin.leads}</TableCell>
                              <TableCell align="right">{origin.qualified}</TableCell>
                              <TableCell align="right">{origin.cases}</TableCell>
                              <TableCell align="right" className={rate === null ? "text-text-secondary" : undefined}>
                                {rate === null ? t("funil-origins-few") : t("funil-origins-percent", { rate })}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                        <TableRow>
                          <TableCell className="font-medium">{t("funil-origins-total")}</TableCell>
                          <TableCell align="right" className="font-medium">
                            {total.leads}
                          </TableCell>
                          <TableCell align="right" className="font-medium">
                            {total.qualified}
                          </TableCell>
                          <TableCell align="right" className="font-medium">
                            {total.cases}
                          </TableCell>
                          <TableCell align="right" className="font-medium">
                            {totalRate === null
                              ? t("funil-origins-few")
                              : t("funil-origins-percent", { rate: totalRate })}
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </Box>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}

      {opened ? (
        <FunnelCardPanel
          key={opened.id}
          cardId={opened.id}
          editValue={opened.editValue}
          funnel={funnel}
          team={state.team}
          taskColumns={state.taskColumns}
          me={state.me}
          timeZone={zone}
          onClose={() => setOpened(null)}
          onLose={(card) => {
            setOpened(null);
            setLosing({ card });
          }}
          onChanged={(said) => {
            live.acted();
            if (said) enqueueSnackbar(said, { variant: "success" });
            router.refresh();
          }}
        />
      ) : null}

      {stagesOpen && area ? (
        <FunnelStagesPanel
          funnel={funnel}
          onClose={() => setStagesOpen(false)}
          onSaved={(said) => {
            setStagesOpen(false);
            live.acted();
            enqueueSnackbar(said, { variant: "success" });
            router.refresh();
          }}
        />
      ) : null}

      {losing ? (
        <LoseDialog
          card={losing.card}
          funnel={funnel}
          onDone={(kept) => {
            setLosing(null);
            losingAnswer.current?.(kept);
            losingAnswer.current = null;
            if (kept) {
              live.acted();
              router.refresh();
            }
          }}
        />
      ) : null}
    </Box>
  );
}

/**
 * Why a card was lost: one of the platform's reasons or the firm's own, kept on the card and counted in the origins.
 * Closed through the guard, so a reason chosen is never lost to an Escape.
 */
function LoseDialog({ card, funnel, onDone }: { card: FunnelCard; funnel: Funnel; onDone: (kept: boolean) => void }) {
  const t = useTranslations("product");
  const { enqueueSnackbar } = useSnackbar();
  const [choice, setChoice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const guard = useUnsavedGuard(choice, () => onDone(false), { busy });
  const options = [
    ...funnel.reasons.map((reason) => ({ value: `p:${reason}`, label: reason })),
    ...funnel.firmReasons.map((reason) => ({ value: `f:${reason.id}`, label: reason.name })),
  ];
  const submit = async () => {
    if (!choice || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const reason = choice.startsWith("f:") ? { id: choice.slice(2) } : { name: choice.slice(2) };
      const result = await loseFunnelCard(card.id, reason);
      if (result.ok) {
        enqueueSnackbar(t("funil-lost", { name: card.name }), { variant: "success" });
        onDone(true);
        return;
      }
      setProblem(t(FAILED_KEY[result.code] ?? "funil-failed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Dialog open onClose={guard.close} maxWidth="sm" fullWidth aria-labelledby="funnel-lose-dialog">
        <DialogHeader
          id="funnel-lose-dialog"
          title={t("funil-lose-title", { name: card.name || t("funil-card-unnamed") })}
          onClose={guard.close}
          closeLabel={t("funil-close")}
        />
        <DialogContent className="flex flex-col gap-3">
          <Typography variant="body2" className="text-text-secondary">
            {t("funil-lose-body")}
          </Typography>
          <ChoiceChips
            options={options}
            selected={choice ? [choice] : []}
            onToggle={(value) => setChoice(value)}
            single
            label={t("funil-lose-reasons")}
            disabled={busy}
          />
          {problem ? (
            <Alert severity="error" className="neutral bg-background-paper/60!">
              {problem}
            </Alert>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button variant="text" color="grey" onClick={guard.close} disabled={busy}>
            {t("funil-cancel")}
          </Button>
          <Button variant="contained" onClick={() => void submit()} disabled={!choice || busy}>
            {t("funil-lose-submit")}
          </Button>
        </DialogActions>
      </Dialog>
      {guard.dialog}
    </>
  );
}
