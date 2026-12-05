"use client";

import NightSummaryBlock from "./night-summary";
import PortfolioCard from "./portfolio-card";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode, useCallback } from "react";

import { Alert, Box, Button, Card, CardContent, Typography } from "@mui/material";

import CasesProgressCard, { type CasesProgress } from "@/components/cases/cases-progress-card";
import AttentionList, { type AttentionGroup } from "@/components/product/attention-list";
import CardTitle from "@/components/product/card-title";
import ChoiceChips from "@/components/product/choice-chips";
import ChronologyTimeline from "@/components/product/chronology-timeline";
import EmptyState from "@/components/product/empty-state";
import HomeHero, { type HeroOrnament } from "@/components/product/home-hero";
import MetricBars from "@/components/product/metric-bars";
import ModulesQuickAccess from "@/components/product/modules-quick-access";
import NumberCard, { type NumberComparison } from "@/components/product/number-card";
import OnboardingChecklistCard from "@/components/product/onboarding-checklist-card";
import PageHeader from "@/components/product/page-header";
import SectionTitle from "@/components/product/section-title";
import StateLine from "@/components/product/state-line";
import StatusChip from "@/components/product/status-chip";
import type { TileTone } from "@/components/product/tile-tone";
import { useLiveRead } from "@/components/product/use-live-read";
import NiCalendar from "@/icons/nexture/ni-calendar";
import NiCalendarClock from "@/icons/nexture/ni-calendar-clock";
import NiChartFunnel from "@/icons/nexture/ni-chart-funnel";
import NiClock from "@/icons/nexture/ni-clock";
import NiDocumentFull from "@/icons/nexture/ni-document-full";
import NiEmail from "@/icons/nexture/ni-email";
import NiFlag from "@/icons/nexture/ni-flag";
import NiFolderCheck from "@/icons/nexture/ni-folder-check";
import NiInbox from "@/icons/nexture/ni-inbox";
import NiLink from "@/icons/nexture/ni-link";
import NiListCheck from "@/icons/nexture/ni-list-check";
import NiMessageCross from "@/icons/nexture/ni-message-cross";
import NiMessages from "@/icons/nexture/ni-messages";
import NiMicrophone from "@/icons/nexture/ni-microphone";
import NiMoney from "@/icons/nexture/ni-money";
import NiPaperclip from "@/icons/nexture/ni-paperclip";
import NiPen from "@/icons/nexture/ni-pen";
import NiRobot from "@/icons/nexture/ni-robot";
import NiScale from "@/icons/nexture/ni-scale";
import NiTimeline from "@/icons/nexture/ni-timeline";
import NiUser from "@/icons/nexture/ni-user";
import NiUserPlus from "@/icons/nexture/ni-user-plus";
import NiUsers from "@/icons/nexture/ni-users";
import NiWallet from "@/icons/nexture/ni-wallet";
import { readHomePulse } from "@/lib/cases/pulse-read";
import type { LateReceivable } from "@/lib/finance/attention";
import { pendingBadge, type PendingGroup, sayPending } from "@/lib/firm/pending";
import { ackAsks, type AckViewer } from "@/lib/firm/publication-acks";
import type { FirmToday } from "@/lib/firm/today";
import {
  DEFAULT_PERIOD,
  durationMove,
  durationSaid,
  HOME_PERIODS,
  type HomeNumbers,
  type HomePeriod,
  type HomeWeek,
  lineSaid,
  type OneTimeline,
  type Said,
  type SpanSeconds,
  timelineDays,
  timelineLines,
} from "@/lib/home/today";
import type { PortfolioLines } from "@/lib/import/djen-cases";
import type { ModuleOffer } from "@/lib/modules/offer";
import { compared, countText, deltaText } from "@/lib/numbers/compare";
import type { ActivationFacts } from "@/lib/onboarding";
import { durationOf, type OneWorkTotals, saysOneWork } from "@/lib/one-work/work";
import { CATEGORY_KEY, type PublicationCategory } from "@/lib/publications/publications";
import type { TaskCard } from "@/lib/tasks/tasks";
import { cn } from "@/lib/utils";
import type { FlowKey, OnboardingStateRow, OnboardingStep } from "@flyee/onboarding";
import { formatCents } from "@flyee/rules/finance";

/**
 * What the home renders from. `no-firm` is the platform operator, who works
 * in no firm (the gate sends them to the consoles before this is drawn);
 * `unavailable` is a clone without Supabase; `error` is a read that failed,
 * which is never shown as a day with nothing to do.
 */
export type HomeState =
  | {
      kind: "ready";
      firstName: string;
      firm: { id: string; name: string };
      manager: boolean;
      today: FirmToday;
      /** Every group of what only the person decides, as the center says it; null when unread. */
      attention: PendingGroup[] | null;
      /** The person says what a publication is: what the courts published is theirs to work on. */
      triagesPublications: boolean;
      /** The person works on deadlines: who signs, or runs them. */
      worksDeadlines: boolean;
      /** The firm's setup, for who manages it. Null for everybody else, and when it could not be read. */
      setup: {
        flowKey: FlowKey;
        state: OnboardingStateRow;
        facts: ActivationFacts;
        /** The setup of each module the firm contracted (0081), its title in words. */
        moduleSteps: OnboardingStep[];
      } | null;
      /**
       * No case ever reached the firm: ONE waits for the first, which a module brings and ONE opens. Said as ONE's,
       * never as a step the firm owes (the owner, 2026-11-03). False when the facts could not be read.
       */
      waitsFirstCase: boolean;
      /** A partner or a lawyer with no registration at the bar: ONE reads none of their publications. */
      ownRegistrationMissing: boolean;
      /** ONE's modules for the firm (0075, 0078); null when they could not be read. */
      modules: ModuleOffer | null;
      /**
       * Where the firm's cases are along their way, by the rule of the top of the case (0111), with the latest few in
       * progress; null when it could not be read.
       */
      progress: CasesProgress | null;
      /** What ONE did for the firm this month (0120, 0121), for its line; null when it could not be read. */
      oneWork: OneWorkTotals | null;
      /**
       * The firm's portfolio (0287): the step of bringing it while the firm said it used a system before, ONE's cases
       * from the DJEN and the CPF only the firm gives; null with nothing to say, or when it could not be read.
       */
      portfolio: PortfolioLines | null;
      /** The mark of what the home shows (0096, `firm_pulse`): what it follows while open; null when unreadable. */
      pulse: string | null;
      /** The moment the server read the home: every day and hour on it is said from this one. */
      now: string;
      /** The period of the numbers, from the address. */
      period: HomePeriod;
      /** The numbers of the period beside the same span before (0332); null when unread (the row hides). */
      numbers: HomeNumbers | null;
      /** The week's deadlines and the publications ONE read (0332); null when unread (their cards hide). */
      week: HomeWeek | null;
      /** What ONE did in the period, one act at a time (0332); null when unread. */
      timeline: OneTimeline | null;
      /** The person's tasks due today (0320); null when unread. */
      tasksToday: { total: number; items: TaskCard[] } | null;
      /** The receivables past their day, for who reads the books; null for anybody else, or with none. */
      lateReceivables: { count: number; cents: number; oldest: string | null; first: LateReceivable[] } | null;
      /** Who reads, for whose each publication's awareness is. */
      viewer: AckViewer;
    }
  | { kind: "no-firm" }
  | { kind: "unavailable" }
  | { kind: "error" };

type Ready = Extract<HomeState, { kind: "ready" }>;

/**
 * The icon of each kind of thing that waits for the person, by the key of its tag (`pending-tag-*`, and the waits of a
 * case, `advance-tag-*`): what a person tells a line of "Só você decide" by before reading it. A kind with none here
 * takes the exclamation of the list itself.
 */
const TAG_ICON: Record<string, ReactNode> = {
  "pending-tag-deadline": <NiClock size="medium" />,
  "pending-tag-hearing": <NiCalendar size="medium" />,
  "pending-tag-calendar": <NiCalendar size="medium" />,
  "pending-tag-conversation": <NiMessages size="medium" />,
  "pending-tag-meeting": <NiUsers size="medium" />,
  "pending-tag-message": <NiMessageCross size="medium" />,
  "pending-tag-approval": <NiListCheck size="medium" />,
  "pending-tag-publication": <NiInbox size="medium" />,
  "pending-tag-client": <NiUser size="medium" />,
  "pending-tag-civil": <NiScale size="medium" />,
  "pending-tag-documents": <NiPaperclip size="medium" />,
  "pending-tag-movement": <NiTimeline size="medium" />,
  "pending-tag-piece": <NiDocumentFull size="medium" />,
  "pending-tag-filing": <NiScale size="medium" />,
  "pending-tag-account": <NiMicrophone size="medium" />,
  "pending-tag-complaint": <NiFlag size="medium" />,
  "pending-tag-link": <NiLink size="medium" />,
  "pending-tag-signature": <NiPen size="medium" />,
  "pending-tag-cloud-signature": <NiPen size="medium" />,
  "pending-tag-case": <NiFolderCheck size="medium" />,
  "pending-tag-task": <NiListCheck size="medium" />,
  "pending-tag-finance": <NiWallet size="medium" />,
  "pending-tag-hiring": <NiUserPlus size="medium" />,
  "pending-tag-payroll": <NiMoney size="medium" />,
  "advance-tag-documents": <NiPaperclip size="medium" />,
  "advance-tag-paper": <NiPen size="medium" />,
  "advance-tag-signer": <NiPen size="medium" />,
  "advance-tag-model": <NiDocumentFull size="medium" />,
  "advance-tag-court": <NiScale size="medium" />,
  "advance-tag-system": <NiScale size="medium" />,
  "advance-tag-civil": <NiScale size="medium" />,
  "advance-tag-claimants": <NiUsers size="medium" />,
  "advance-tag-family": <NiUsers size="medium" />,
  "advance-tag-domicile": <NiUser size="medium" />,
  "advance-tag-client-confirmation": <NiUser size="medium" />,
  "advance-tag-account": <NiMicrophone size="medium" />,
  "advance-tag-case-incomplete": <NiFolderCheck size="medium" />,
};

/** The small icons on the arcs of the home's hero: the firm's work, each in its family's tint. */
const HERO_ORNAMENTS: HeroOrnament[] = [
  { key: "messages", icon: <NiMessages size="medium" />, tone: "secondary" },
  { key: "scale", icon: <NiScale size="medium" />, tone: "primary" },
  { key: "piece", icon: <NiDocumentFull size="medium" />, tone: "accent-1" },
  { key: "hearing", icon: <NiCalendar size="medium" />, tone: "accent-2" },
  { key: "email", icon: <NiEmail size="medium" />, tone: "accent-4" },
  { key: "one", icon: <NiRobot size="medium" />, tone: "primary" },
];

/** The words of each period on its chip, and of the span it is compared with. */
const PERIOD_WORDS: Record<HomePeriod, { chip: string; vs: string }> = {
  hoje: { chip: "home-period-today", vs: "home-vs-yesterday" },
  "7-dias": { chip: "home-period-7", vs: "home-vs-7" },
  "30-dias": { chip: "home-period-30", vs: "home-vs-30" },
};

/** How many lines of what ONE did the card shows; the rest is on "Trabalho do ONE". */
const TIMELINE_LINES = 8;

/** How many lines each card of the week names; its link opens the rest. */
const WEEK_LINES = 3;

/**
 * The firm's home, the Hoje (M7, item C; the canvas the owner approved on 2026-12-04). Somebody opens it at the start
 * of the day to know what happened, what needs them and to go there: success is nothing waiting. Under the greeting
 * (with "Resumir a noite"), the numbers of the period beside the same span before; then what only the person decides
 * in one list, the late first, beside what ONE did one act at a time; then the week's cards, each drawn to who works on
 * it; and the portfolio and the way of the cases at the end. A number whose source is not built yet (the
 * content of the week) is never drawn, nor said as zero.
 */
export default function HomeView({ state }: { state: HomeState }) {
  const t = useTranslations("product");
  const router = useRouter();

  const ready = state.kind === "ready" ? state : null;
  const firmId = ready?.firm.id ?? null;

  // The home follows the firm while it is open (the owner, 2026-11-05): what ONE did, what a client sent, what a
  // colleague decided, read again when the mark of what it shows changes, with no reload.
  const live = useLiveRead({
    stamp: ready?.pulse ?? null,
    read: useCallback(async () => {
      if (!firmId) return null;
      const answer = await readHomePulse(firmId);
      return answer.ok ? answer.pulse : null;
    }, [firmId]),
    busy: false,
    onChange: useCallback(() => router.refresh(), [router]),
  });

  const groups = ready?.attention ?? [];
  const attention: AttentionGroup[] = groups.map((group) => ({
    key: group.key,
    title: t(`pending-group-${group.key}`),
    tone: group.key === "late" ? "danger" : "attention",
    items: group.items.map((item) => ({
      id: item.id,
      href: item.href,
      tag: sayPending(t, item.tag),
      title: sayPending(t, item.label),
      detail: item.detail ? sayPending(t, item.detail) : undefined,
      count: item.count,
      countLabel: t("today-attention-count", { count: item.count }),
      icon: TAG_ICON[item.tag.key],
    })),
  }));
  const attentionTotal = groups.reduce((sum, group) => sum + group.total, 0);
  const lateTotal = groups.find((group) => group.key === "late")?.total ?? 0;
  // Nothing waits only when the list was read and holds nothing: never beside the error that says it could not be read.
  const nothingWaits = Boolean(ready?.attention) && attentionTotal === 0;
  const now = ready ? new Date(ready.now) : null;

  const oneLines = ready?.timeline ? timelineLines(ready.timeline.items, TIMELINE_LINES) : [];
  const oneMonth = Boolean(ready?.oneWork && saysOneWork(ready.oneWork));
  const oneShown = oneLines.length > 0 || oneMonth;
  // The setup's list already asks the registration at the bar while its step is open: the reminder waits for it.
  const setupAsksRegistration = Boolean(
    ready?.setup &&
      !ready.setup.state.dismissed &&
      !ready.setup.state.completedAt &&
      ready.setup.facts.oab_signer !== true,
  );

  return (
    <Box className="flex flex-col gap-6">
      <PageHeader title={t("today-home-title")} crumbs={[{ label: t("today-home-title") }]} />

      {/* The greeting, "Resumir a noite" and the way into each module, in one card at the top. */}
      {ready && now ? (
        <HomeHero
          id="today-hero"
          title={ready.firstName ? t("today-greeting", { name: ready.firstName }) : t("today-title")}
          description={t("home-date-firm", { date: dateSaid(now), firm: ready.firm.name })}
          aside={
            live.live && live.checkedAt
              ? t("today-live", {
                  time: new Intl.DateTimeFormat("pt-BR", {
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "America/Sao_Paulo",
                  }).format(new Date(live.checkedAt)),
                })
              : undefined
          }
          ornaments={HERO_ORNAMENTS}
        >
          {/* What the summary says waits for the person is the badge of their list: what is only to look at is not. */}
          <NightSummaryBlock waiting={pendingBadge(groups)} late={lateTotal} />
          {ready.modules ? <ModulesQuickAccess offer={ready.modules} inHero /> : null}
        </HomeHero>
      ) : null}

      {state.kind === "unavailable" ? (
        <Alert severity="info" className="neutral bg-background-paper/60!">
          {t("settings-unavailable")}
        </Alert>
      ) : null}

      {state.kind === "error" ? (
        <Alert
          severity="error"
          className="neutral bg-background-paper/60!"
          action={
            <Button color="inherit" size="small" onClick={() => router.refresh()}>
              {t("today-retry")}
            </Button>
          }
        >
          {t("today-load-error")}
        </Alert>
      ) : null}

      {state.kind === "no-firm" ? (
        <EmptyState
          icon={<NiUsers size="large" />}
          title={t("today-no-firm-title")}
          description={t("today-no-firm-body")}
          action={{ label: t("today-no-firm-action"), href: "/admin" }}
        />
      ) : null}

      {ready && now ? (
        <>
          {ready.today.whatsapp === "disconnected" ? (
            <Alert
              severity="warning"
              className="neutral bg-background-paper/60!"
              action={
                ready.manager ? (
                  <Button color="inherit" size="small" href="/settings/connections" LinkComponent={Link}>
                    {t("today-whatsapp-reconnect")}
                  </Button>
                ) : undefined
              }
            >
              {ready.manager ? t("today-whatsapp-disconnected-manager") : t("today-whatsapp-disconnected-member")}
            </Alert>
          ) : null}

          {ready.ownRegistrationMissing && !setupAsksRegistration ? (
            // Set aside in their own setup: the DJEN is read by the registrations of the firm's people.
            <Alert
              severity="warning"
              className="neutral bg-background-paper/60!"
              action={
                <Button color="inherit" size="small" href="/configurar?passo=oab" LinkComponent={Link}>
                  {t("today-own-oab-action")}
                </Button>
              }
            >
              {t("today-own-oab-missing")}
            </Alert>
          ) : null}

          {ready.setup ? (
            <OnboardingChecklistCard
              flowKey={ready.setup.flowKey}
              state={ready.setup.state}
              facts={ready.setup.facts}
              moduleSteps={ready.setup.moduleSteps}
              title={t("setup-title")}
            />
          ) : null}

          {ready.numbers ? <PeriodNumbers numbers={ready.numbers} period={ready.period} /> : null}

          {ready.attention === null ? (
            <Alert
              severity="error"
              className="neutral bg-background-paper/60!"
              action={
                <Button color="inherit" size="small" onClick={() => router.refresh()}>
                  {t("today-retry")}
                </Button>
              }
            >
              {t("today-attention-error")}
            </Alert>
          ) : null}

          {/* What only the person decides in the wide column, what ONE did in the side one; a column with nothing in
              it is not drawn, and the other then goes across (the owner, 2026-11-12). */}
          {ready.attention || oneShown ? (
            <Box
              className={cn(
                "grid grid-cols-1 items-start gap-6",
                ready.attention && oneShown && "lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]",
              )}
            >
              {ready.attention ? (
                <Box className="flex min-w-0 flex-col gap-6">
                  {attentionTotal > 0 ? (
                    <AttentionList
                      id="today-attention"
                      title={t("home-decide-title")}
                      description={t("home-decide-hint")}
                      total={
                        lateTotal > 0
                          ? t("home-decide-count-late", { count: attentionTotal, late: lateTotal })
                          : t("today-attention-count", { count: attentionTotal })
                      }
                      groups={attention}
                    />
                  ) : null}

                  {nothingWaits ? (
                    <Box component="section" aria-label={t("home-decide-title")}>
                      {ready.today.whatsapp === "none" && ready.manager ? (
                        <EmptyState
                          icon={<NiMessages size="large" />}
                          title={t("today-empty-title")}
                          description={t("today-empty-body-connect")}
                          action={{ label: t("today-empty-action-connect"), href: "/settings/connections" }}
                        />
                      ) : ready.waitsFirstCase && ready.today.whatsapp !== "none" ? (
                        // The firm gave ONE what it needs: the first case is ONE's to receive and carry, never the
                        // firm's step.
                        <EmptyState
                          icon={<NiRobot size="large" />}
                          title={t("today-one-waits-title")}
                          description={t("today-one-waits-body")}
                          action={{ label: t("today-one-waits-action"), href: "/settings/autonomia" }}
                        />
                      ) : (
                        <EmptyState
                          icon={<NiListCheck size="large" />}
                          title={t("today-empty-title")}
                          description={
                            ready.today.whatsapp === "none" ? t("today-empty-body-no-whatsapp") : t("today-empty-body")
                          }
                          action={
                            ready.today.whatsapp === "none"
                              ? { label: t("today-empty-action-team"), href: "/equipe" }
                              : { label: t("today-empty-action-inbox"), href: "/atendimento" }
                          }
                        />
                      )}
                    </Box>
                  ) : null}
                </Box>
              ) : null}

              {oneShown ? (
                <Card component="section" aria-labelledby="home-one-title" className="min-w-0">
                  <CardContent className="flex flex-col gap-4">
                    <CardTitle
                      id="home-one-title"
                      icon={<NiRobot size="medium" />}
                      tone="accent-1"
                      title={t("home-one-title")}
                      description={t("home-one-hint")}
                      actions={
                        <Button variant="text" size="small" href="/trabalho-do-one" LinkComponent={Link}>
                          {t("home-one-all")}
                        </Button>
                      }
                    />
                    {oneLines.length > 0 ? (
                      <ChronologyTimeline
                        days={timelineDays(
                          oneLines,
                          now,
                          (line) => {
                            const said = lineSaid(line);
                            const text = t(said.key, { ...said.values, kind: t(said.kind) });
                            return line.test ? t("home-one-line-test", { text }) : text;
                          },
                          { today: t("home-day-today"), yesterday: t("home-day-yesterday") },
                        )}
                        recordLabel={t("home-one-title")}
                        label={t("home-one-title")}
                      />
                    ) : (
                      <StateLine tone="info">{t("home-one-none")}</StateLine>
                    )}
                    {ready.oneWork && oneMonth ? (
                      <Box className="border-grey-100 flex flex-col gap-1 border-t pt-3">
                        <Typography variant="body1" className="mb-0">
                          {ready.oneWork.tasks > 0
                            ? t("one-work-line", { count: ready.oneWork.tasks, about: oneWorkAbout(t, ready.oneWork) })
                            : t("one-work-line-tests", { count: ready.oneWork.test })}
                        </Typography>
                      </Box>
                    ) : null}
                  </CardContent>
                </Card>
              ) : null}
            </Box>
          ) : null}

          <WeekCards home={ready} />

          {/* The firm's portfolio: what it brings, and ONE's cases from the DJEN (0287). */}
          {ready.portfolio ? <PortfolioCard lines={ready.portfolio} /> : null}

          {/* The whole portfolio after the day's work: shown once the firm has a case, of any stage. */}
          {ready.progress && ready.progress.stock.total + (ready.progress.ended ?? 0) > 0 ? (
            <CasesProgressCard progress={ready.progress} description={t("journey-overview-body")} />
          ) : null}
        </>
      ) : null}
    </Box>
  );
}

/**
 * A card of the week (Prazos, Intimações, Tarefas, Valores, Leads): its head with the icon of what it counts and the
 * count at the right, its lines, and at its foot the way to the whole list. The shape of `PortfolioCard`'s head
 * (`CardTitle`) with the lines of a list; nothing in the catalog holds a count, a few named lines and a link.
 */
function WeekCard({
  id,
  icon,
  tone,
  title,
  description,
  detail,
  count,
  link,
  children,
}: {
  id: string;
  icon: ReactNode;
  tone: TileTone;
  title: string;
  description?: string;
  detail?: string;
  count?: number;
  link?: { label: string; href: string };
  children: ReactNode;
}) {
  return (
    <Card component="section" aria-labelledby={id} className="h-full">
      <CardContent className="flex h-full flex-col gap-3">
        <CardTitle
          id={id}
          icon={icon}
          tone={tone}
          title={title}
          description={description}
          detail={detail}
          chip={
            count !== undefined ? (
              <Typography variant="h5" component="span" className="mb-0 tabular-nums">
                {countText(count)}
              </Typography>
            ) : undefined
          }
          as="h3"
        />
        <Box className="flex flex-col">{children}</Box>
        {link ? (
          <Box className="mt-auto">
            <Button variant="text" size="small" href={link.href} LinkComponent={Link} className="-ml-2">
              {link.label}
            </Button>
          </Box>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** One line of a card of the week: a lead (the day), what, and at its end a state or a value. */
function WeekLine({ lead, end, children }: { lead?: string; end?: ReactNode; children: ReactNode }) {
  return (
    <Box className="border-grey-100 flex items-center gap-3 border-t py-2 first:border-t-0">
      {lead ? (
        <Typography variant="body2" component="span" className="text-text-secondary w-14 flex-none font-semibold">
          {lead}
        </Typography>
      ) : null}
      <Typography variant="body2" component="span" className="min-w-0 flex-1">
        {children}
      </Typography>
      {end ? <Box className="flex-none">{end}</Box> : null}
    </Box>
  );
}

/** "Quinta-feira, 3 de dezembro", the day of the greeting, in Brasília. */
function dateSaid(at: Date): string {
  const words = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "America/Sao_Paulo",
  }).format(at);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "Sex 04", the day of a line of the week's deadlines. */
function weekDaySaid(day: string): string {
  const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" })
    .format(new Date(`${day}T12:00:00Z`))
    .replace(".", "");
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${day.slice(8, 10)}`;
}

/** "12/11", a day of the books. */
const shortDay = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** "cerca de 9 horas", the time ONE spared the firm this month, as its line says it. */
function oneWorkAbout(t: ReturnType<typeof useTranslations>, totals: OneWorkTotals): string {
  const duration = durationOf(totals.minutes);
  return duration.unit === "hours"
    ? t("one-work-hours", { count: duration.value })
    : t("one-work-minutes", { count: duration.value });
}

/** The numbers of the period, each beside the same span before, under the choice of the period. */
function PeriodNumbers({ numbers, period }: { numbers: HomeNumbers; period: HomePeriod }) {
  const t = useTranslations("product");
  const router = useRouter();
  const say = (said: Said): string => t(said.key, said.values);
  const vs = PERIOD_WORDS[period].vs;
  const countComparison = (span: { now: number; before: number }): NumberComparison => {
    const move = compared(span.now, span.before);
    return {
      delta: deltaText(move),
      same: t("home-same"),
      hoped: move.move === "up",
      text: t(vs, { value: countText(span.before) }),
    };
  };
  const seconds = (span: SpanSeconds): string =>
    span.now === null ? t("home-no-answer") : say(durationSaid(span.now));
  const secondsComparison = (span: SpanSeconds): NumberComparison | null => {
    if (span.now === null || span.before === null) return null;
    const move = durationMove(span);
    return {
      delta: move ? `${move.sign}${say(move.amount)}` : null,
      same: t("home-same"),
      hoped: Boolean(move?.hoped),
      text: t(vs, { value: say(durationSaid(span.before)) }),
    };
  };
  return (
    <Box component="section" aria-labelledby="home-numbers-title" className="flex flex-col gap-3">
      <SectionTitle
        id="home-numbers-title"
        title={t("home-numbers-title")}
        description={t("home-numbers-hint")}
        action={
          <ChoiceChips
            single
            labelledBy="home-numbers-title"
            options={HOME_PERIODS.map((value) => ({ value, label: t(PERIOD_WORDS[value].chip) }))}
            selected={[period]}
            onToggle={(value) =>
              router.replace(value === DEFAULT_PERIOD ? "/inicio" : `/inicio?periodo=${value}`, { scroll: false })
            }
          />
        }
      />
      <Box
        className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", numbers.meetings ? "xl:grid-cols-4" : "lg:grid-cols-3")}
      >
        <NumberCard
          icon={<NiMessages size="medium" />}
          tone="secondary"
          label={t("home-conversations")}
          hint={t("home-conversations-hint")}
          value={countText(numbers.conversations.now)}
          comparison={countComparison(numbers.conversations)}
        />
        <NumberCard
          icon={<NiClock size="medium" />}
          tone="accent-4"
          label={t("home-reply-time")}
          hint={t("home-reply-time-hint")}
          parts={[
            {
              key: "one",
              label: t("home-reply-one"),
              value: seconds(numbers.oneSeconds),
              comparison: secondsComparison(numbers.oneSeconds),
            },
            {
              key: "team",
              label: t("home-reply-team"),
              value: seconds(numbers.teamSeconds),
              comparison: secondsComparison(numbers.teamSeconds),
            },
          ]}
          footnote={
            numbers.teamWaiting > 0
              ? t("home-team-waiting", { count: numbers.teamWaiting })
              : t("home-team-waiting-none")
          }
        />
        {numbers.meetings ? (
          <NumberCard
            icon={<NiUsers size="medium" />}
            tone="accent-2"
            label={t("home-meetings")}
            hint={t("home-meetings-hint")}
            value={countText(numbers.meetings.now)}
            comparison={countComparison(numbers.meetings)}
          />
        ) : null}
        <NumberCard
          icon={<NiUserPlus size="medium" />}
          tone="primary"
          label={t("home-leads")}
          hint={t("home-leads-hint")}
          value={countText(numbers.leads.now)}
          comparison={countComparison(numbers.leads)}
        />
      </Box>
    </Box>
  );
}

/** The week's cards, each to who works on it, side by side; with none to show, nothing is drawn. */
function WeekCards({ home }: { home: Ready }) {
  const t = useTranslations("product");
  const cards: ReactNode[] = [];
  const week = home.week;

  if (week && home.worksDeadlines) {
    const deadlines = week.deadlines;
    cards.push(
      <WeekCard
        key="deadlines"
        id="home-week-deadlines"
        icon={<NiCalendarClock size="medium" />}
        tone="accent-3"
        title={t("home-week-deadlines")}
        count={deadlines.total}
        link={{ label: t("home-week-deadlines-more"), href: "/prazos?ver=proximos" }}
      >
        {deadlines.total === 0 ? (
          <StateLine tone="done">{t("home-week-deadlines-none")}</StateLine>
        ) : (
          deadlines.first.slice(0, WEEK_LINES).map((deadline) => (
            <WeekLine key={deadline.deadlineId} lead={weekDaySaid(deadline.day)}>
              {deadline.caseId && deadline.seq !== null ? (
                <Link href={`/casos/${deadline.caseId}`} className="text-text-primary hover:underline">
                  {t("home-week-deadline-case", { title: deadline.title, seq: deadline.seq })}
                </Link>
              ) : (
                deadline.title
              )}
              {deadline.test ? <> · {t("home-test")}</> : null}
            </WeekLine>
          ))
        )}
      </WeekCard>,
    );
  }

  if (week && home.triagesPublications) {
    const publications = week.publications;
    const mine = publications.items.filter((ack) => ackAsks(ack, home.viewer));
    const named = mine.slice(0, WEEK_LINES);
    const mineMore = Math.max(publications.owedMine - named.length, 0);
    const others = Math.max(publications.owed - publications.owedMine, 0);
    const nothing = Math.max(publications.read - publications.owed, 0);
    cards.push(
      <WeekCard
        key="publications"
        id="home-week-publications"
        icon={<NiInbox size="medium" />}
        tone="accent-1"
        title={t("home-week-publications")}
        count={publications.read}
        detail={
          publications.read > 0 ? t("home-week-publications-detail", { count: publications.owedMine }) : undefined
        }
        link={{ label: t("home-week-publications-more"), href: "/publicacoes" }}
      >
        {publications.read === 0 ? <StateLine tone="info">{t("home-week-publications-none")}</StateLine> : null}
        {named.map((ack) => {
          const category = ack.category && ack.category in CATEGORY_KEY ? ack.category : "outro";
          const what = t(CATEGORY_KEY[category as PublicationCategory]);
          return (
            <WeekLine key={ack.publicationId} end={<StatusChip tone="attention" label={t("home-ack-owed")} />}>
              {ack.caseId && ack.seq !== null ? (
                <Link href={`/casos/${ack.caseId}`} className="text-text-primary hover:underline">
                  {t("home-week-publication-case", { what, seq: ack.seq })}
                </Link>
              ) : (
                what
              )}
            </WeekLine>
          );
        })}
        {mineMore > 0 ? <WeekLine>{t("home-week-publications-mine-more", { count: mineMore })}</WeekLine> : null}
        {others > 0 ? <WeekLine>{t("home-week-publications-others", { count: others })}</WeekLine> : null}
        {nothing > 0 ? (
          <WeekLine end={<StatusChip tone="neutral" label={t("home-ack-read")} />}>
            {t("home-week-publications-nothing", { count: nothing })}
          </WeekLine>
        ) : null}
      </WeekCard>,
    );
  }

  if (home.tasksToday) {
    const tasks = home.tasksToday;
    cards.push(
      <WeekCard
        key="tasks"
        id="home-week-tasks"
        icon={<NiListCheck size="medium" />}
        tone="primary"
        title={t("home-week-tasks")}
        count={tasks.total}
        link={{ label: t("home-week-tasks-more"), href: "/tarefas?ver=mine" }}
      >
        {tasks.total === 0 ? (
          <StateLine tone="done">{t("home-week-tasks-none")}</StateLine>
        ) : (
          <>
            {tasks.items.slice(0, WEEK_LINES).map((task) => (
              <WeekLine key={task.id}>
                <Link href={`/tarefas?tarefa=${task.id}`} className="text-text-primary hover:underline">
                  {task.caseSeq !== null
                    ? t("home-week-task-case", { title: task.title, seq: task.caseSeq })
                    : task.title}
                </Link>
                {task.isTest ? <> · {t("home-test")}</> : null}
              </WeekLine>
            ))}
            {tasks.total > Math.min(tasks.items.length, WEEK_LINES) ? (
              <WeekLine>
                {t("home-week-tasks-others", { count: tasks.total - Math.min(tasks.items.length, WEEK_LINES) })}
              </WeekLine>
            ) : null}
          </>
        )}
      </WeekCard>,
    );
  }

  if (home.lateReceivables) {
    const late = home.lateReceivables;
    const named = late.first.slice(0, 2);
    cards.push(
      <WeekCard
        key="receivables"
        id="home-week-receivables"
        icon={<NiWallet size="medium" />}
        tone="accent-3"
        title={t("home-week-receivables")}
        description={t("home-week-receivables-hint")}
        link={{ label: t("home-week-receivables-more"), href: "/financeiro/contas?ver=cobrar" }}
      >
        <Typography variant="h4" component="p" className="mb-0 tabular-nums">
          {formatCents(late.cents)}
        </Typography>
        <Typography variant="body2" className="text-text-secondary">
          {late.oldest
            ? t("home-week-receivables-detail", { count: late.count, day: shortDay(late.oldest) })
            : t("home-week-receivables-count", { count: late.count })}
        </Typography>
        {named.map((bill) => (
          <WeekLine
            key={bill.id}
            end={
              <Typography variant="body2" component="span" className="font-semibold tabular-nums">
                {formatCents(bill.cents)}
              </Typography>
            }
          >
            {receivableSaid(t, bill)}
          </WeekLine>
        ))}
      </WeekCard>,
    );
  }

  if (home.numbers) {
    const leads = home.numbers.leads;
    cards.push(
      <WeekCard
        key="leads"
        id="home-week-leads"
        icon={<NiChartFunnel size="medium" />}
        tone="secondary"
        title={t("home-week-leads")}
        description={t("home-week-leads-hint")}
        count={leads.now}
      >
        {leads.now === 0 ? (
          <StateLine tone="info">{t("home-week-leads-none")}</StateLine>
        ) : (
          <MetricBars
            spacing="dense"
            total={leads.now}
            items={leads.channels.map((channel, index) => ({
              key: channel.key,
              label: t(channel.label),
              value: channel.count,
              tone: index === 0 ? "primary" : "secondary",
            }))}
          />
        )}
      </WeekCard>,
    );
  }

  if (cards.length === 0) return null;
  return <Box className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-2 xl:grid-cols-3">{cards}</Box>;
}

/** A receivable past its day as the card names it: what, and of which case or of whom. */
function receivableSaid(t: ReturnType<typeof useTranslations>, bill: LateReceivable): string {
  const what = bill.description ?? t("home-week-receivable-unnamed");
  if (bill.caseId && bill.seq !== null) return t("home-week-receivable-case", { what, seq: bill.seq });
  return bill.counterparty ? t("home-week-receivable-who", { what, who: bill.counterparty }) : what;
}
