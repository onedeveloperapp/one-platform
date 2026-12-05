"use client";

import { useAreasStep } from "../../configurar/setup-areas";
import { usePersonalityStep } from "../../configurar/setup-personality";
import type { AttendantState } from "./attendant-state";
import { ATTENDANT_TABS, type AttendantTab } from "./attendant-tabs";
import ColleaguesSection from "./colleagues-section";
import HoursSection from "./hours-section";
import TestPhoneCard, { useTestPhone } from "./test-phone";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";

import { Alert, Box, Button, Card, CardContent, Grid, Tab, Tabs, TextField, Typography } from "@mui/material";

import DecidesNotice from "@/components/firm/decides-notice";
import DecisionCard from "@/components/firm/decision-card";
import FirmMessages from "@/components/firm/firm-messages";
import CardTitle from "@/components/product/card-title";
import PageHeader from "@/components/product/page-header";
import SectionTitle from "@/components/product/section-title";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import StatusChip from "@/components/product/status-chip";
import NiChevronRightSmall from "@/icons/nexture/ni-chevron-right-small";
import NiMessages from "@/icons/nexture/ni-messages";
import NiPhone from "@/icons/nexture/ni-phone";
import NiPuzzle from "@/icons/nexture/ni-puzzle";
import NiRobot from "@/icons/nexture/ni-robot";
import NiShieldCheck from "@/icons/nexture/ni-shield-check";
import NiUser from "@/icons/nexture/ni-user";
import { openingText } from "@/lib/conversations/attendant";
import { setAttendantName } from "@/lib/conversations/attendant-actions";

const TAB_KEY: Record<AttendantTab, string> = {
  perfil: "attendant-tab-perfil",
  areas: "attendant-tab-areas",
  mensagens: "attendant-tab-mensagens",
  sozinho: "attendant-tab-sozinho",
  horarios: "attendant-tab-horarios",
};

const NAME_ERROR_KEY: Record<string, string> = {
  invalid_name: "attendant-name-error-invalid",
  second_factor_required: "attendant-error-second-factor",
  not_allowed_in_support_session: "attendant-error-support",
  not_authorized: "attendant-error-not-authorized",
};

/** What the attendant always keeps, whatever the firm chose (said on "O que faz sozinho"). */
const ALWAYS = [
  "attendant-always-assistant",
  "attendant-always-link",
  "attendant-always-promise",
  "attendant-always-colleague",
];

const PATH = "/atendimento/atendente";

const UNREADY_KEY: Record<"no-firm" | "unavailable", string> = {
  "no-firm": "attendant-no-firm",
  unavailable: "attendant-unavailable",
};

/**
 * The Atendente page (M7's round 3, item B): its head says who the attendant is, where it answers and what it covers;
 * five tabs hold what the firm sets of it; and, for who manages it, the test phone stays beside every tab (at the
 * side on a wide screen, one button away on a phone), since what it answers is what the page holds now.
 */
export default function AttendantView({ state, tab }: { state: AttendantState; tab: AttendantTab }) {
  const t = useTranslations("product");
  const router = useRouter();
  const [current, setCurrent] = useState<AttendantTab>(tab);
  useEffect(() => setCurrent(tab), [tab]);
  const pick = (next: AttendantTab) => {
    setCurrent(next);
    router.replace(next === "perfil" ? PATH : `${PATH}?aba=${next}`, { scroll: false });
  };

  const header = (
    <PageHeader
      title={t("attendant-title")}
      crumbs={[
        { label: t("inbox-home"), href: "/inicio" },
        { label: t("inbox-title"), href: "/atendimento" },
        { label: t("attendant-title") },
      ]}
      description={t("attendant-description")}
      action={
        <Button
          variant="outlined"
          color="grey"
          size="small"
          href="/atendimento"
          LinkComponent={Link}
          endIcon={<NiChevronRightSmall size="small" />}
        >
          {t("attendant-see-conversations")}
        </Button>
      }
    />
  );

  if (state.kind !== "ready") {
    return (
      <Box className="flex flex-col gap-6">
        {header}
        <Alert severity="info" className="neutral bg-background-paper/60!">
          {t(UNREADY_KEY[state.kind])}
        </Alert>
      </Box>
    );
  }
  return <Ready state={state} header={header} current={current} pick={pick} />;
}

function Ready({
  state,
  header,
  current,
  pick,
}: {
  state: Extract<AttendantState, { kind: "ready" }>;
  header: ReactNode;
  current: AttendantTab;
  pick: (tab: AttendantTab) => void;
}) {
  const t = useTranslations("product");
  const router = useRouter();
  const phone = useTestPhone();
  const [phoneOpen, setPhoneOpen] = useState(false);
  const showsPhone = state.manages && !state.supportVisit;
  const factorOk = state.secondFactor === "ok";
  const managesNow = state.manages && !state.supportVisit && factorOk;
  const decidesNow = state.decides && !state.supportVisit && factorOk;

  const personality = usePersonalityStep({
    initial: state.personality,
    blocked: !decidesNow,
    onApproved: () => router.refresh(),
  });
  const areas = useAreasStep({ initial: state.areaScripts, blocked: !decidesNow, inPage: true });

  const areaCount = state.modules.length + (state.areaScripts?.areas.length ?? 0);
  const colleagueCount = state.colleagues?.length ?? 0;

  const notice = (decides: boolean) => (
    <DecidesNotice
      decides={decides}
      supportVisit={state.supportVisit}
      secondFactor={state.secondFactor}
      next={current === "perfil" ? PATH : `${PATH}?aba=${current}`}
    />
  );

  const panels: Record<AttendantTab, ReactNode> = {
    perfil: (
      <Box className="flex flex-col gap-4">
        {notice(state.manages)}
        <NameCard firm={state.firm} name={state.name} editable={managesNow} />
        <Card component="section" aria-labelledby="attendant-personality">
          <CardContent className="flex flex-col gap-3">
            <CardTitle
              id="attendant-personality"
              icon={<NiMessages size="medium" />}
              title={t("attendant-personality-title")}
              description={t("attendant-personality-hint")}
            />
            {state.personality === null ? (
              <StateLine tone="failed">{t("attendant-personality-error")}</StateLine>
            ) : (
              personality.content
            )}
            {personality.primaryLabel && personality.onPrimary ? (
              <Box>
                <Button
                  variant="contained"
                  disabled={!personality.canAdvance || personality.busy}
                  onClick={() => void personality.onPrimary?.()}
                >
                  {personality.primaryLabel}
                </Button>
              </Box>
            ) : null}
          </CardContent>
        </Card>
      </Box>
    ),
    areas: (
      <Box className="flex flex-col gap-4">
        {notice(state.decides)}
        <Box component="section" aria-labelledby="attendant-areas" className="flex flex-col gap-3">
          <SectionTitle
            id="attendant-areas"
            title={t("attendant-areas-title")}
            variant="subtitle1"
            description={t("attendant-areas-hint")}
          />
          {state.modules.length > 0 ? (
            <Card>
              <CardContent className="flex flex-col gap-1">
                {state.modules.map((module) => (
                  <StateLine
                    key={module.key}
                    tone="done"
                    icon={<NiPuzzle size="small" />}
                    status={<StatusChip tone="positive" label={t("attendant-areas-module-chip")} />}
                  >
                    <Box component="span" className="flex flex-col">
                      <Box component="span" className="text-text-primary font-semibold">
                        {module.name}
                      </Box>
                      <Box component="span" className="text-text-secondary">
                        {t("attendant-areas-module-line")}
                      </Box>
                    </Box>
                  </StateLine>
                ))}
              </CardContent>
            </Card>
          ) : null}
          {state.areaScripts === null ? (
            <StateLine tone="failed">{t("attendant-areas-error")}</StateLine>
          ) : (
            areas.content
          )}
          {areas.primaryLabel && areas.onPrimary ? (
            <Box>
              <Button
                variant="contained"
                disabled={!areas.canAdvance || areas.busy}
                onClick={() => void Promise.resolve(areas.onPrimary?.()).then(() => router.refresh())}
              >
                {areas.primaryLabel}
              </Button>
            </Box>
          ) : null}
          <Typography variant="body2" className="text-text-secondary">
            {t.rich("attendant-areas-where", {
              link: (chunks) => (
                <Link
                  href="/settings/escritorio"
                  className="text-text-primary font-semibold underline underline-offset-2"
                >
                  {chunks}
                </Link>
              ),
            })}
          </Typography>
        </Box>
        <ColleaguesSection
          colleagues={state.colleagues}
          referable={state.referable}
          areaNames={state.areaNames}
          referrals={state.referrals}
          editable={managesNow}
        />
      </Box>
    ),
    mensagens: (
      <Box className="flex flex-col gap-4">
        <StateLine tone="info">
          {t.rich("attendant-messages-where", {
            link: (chunks) => (
              <Link href="/settings/mensagens" className="text-text-primary font-semibold underline underline-offset-2">
                {chunks}
              </Link>
            ),
          })}
        </StateLine>
        {notice(state.decides)}
        {state.messages === null ? (
          <Alert severity="error" className="neutral bg-background-paper/60!">
            {t("messages-error-read")}
          </Alert>
        ) : (
          <FirmMessages messages={state.messages} editable={state.messagesEditable} />
        )}
      </Box>
    ),
    sozinho: (
      <Box className="flex flex-col gap-4">
        <SectionTitle
          id="attendant-decides"
          title={t("attendant-decides-title")}
          variant="subtitle1"
          description={t("attendant-decides-hint")}
          action={
            <Button
              variant="text"
              size="small"
              color="grey"
              href="/settings/autonomia"
              LinkComponent={Link}
              endIcon={<NiChevronRightSmall size="small" />}
            >
              {t("attendant-decides-all")}
            </Button>
          }
        />
        {notice(state.decides)}
        {state.decisions === null ? (
          <Alert severity="error" className="neutral bg-background-paper/60!">
            {t("attendant-decides-error")}
          </Alert>
        ) : (
          state.decisions.map((decision) => (
            <DecisionCard
              key={decision.key}
              decision={decision}
              editable={decidesNow}
              onSaved={() => router.refresh()}
            />
          ))
        )}
        <Card component="section" aria-labelledby="attendant-always">
          <CardContent className="flex flex-col gap-2">
            <CardTitle
              id="attendant-always"
              icon={<NiShieldCheck size="medium" />}
              title={t("attendant-always-title")}
              description={t("attendant-always-hint")}
            />
            {ALWAYS.map((key) => (
              <StateLine key={key} tone="done">
                {t(key)}
              </StateLine>
            ))}
          </CardContent>
        </Card>
      </Box>
    ),
    horarios: (
      <HoursSection
        lawyers={state.lawyers}
        me={state.me}
        manages={state.manages}
        supportVisit={state.supportVisit}
        office={state.office}
        officeAddress={state.officeAddress}
      />
    ),
  };

  const testCard = <TestPhoneCard phone={phone} firm={state.firm} cases={state.testCases} />;

  return (
    <Box className="flex flex-col gap-6">
      {header}

      <Card component="section" aria-labelledby="attendant-who">
        <CardContent className="flex flex-wrap items-center gap-4">
          <Box
            aria-hidden
            className="bg-primary/15 text-primary flex h-14 w-14 flex-none items-center justify-center rounded-full text-xl font-semibold"
          >
            {state.name ? state.name[0]?.toUpperCase() : <NiRobot size="medium" />}
          </Box>
          {/* The name keeps its room on a phone: the facts go to a line of their own below it. */}
          <Box className="flex min-w-48 flex-1 flex-col">
            <Typography id="attendant-who" variant="h6" component="h2" className="mb-0">
              {state.name ?? t("attendant-nameless")}
            </Typography>
            <Typography variant="body2" className="text-text-secondary">
              {t("attendant-who", { firm: state.firm })}
            </Typography>
          </Box>
          <Box className="flex w-full flex-col gap-0.5 sm:w-auto sm:items-end">
            <Typography variant="body2">
              {state.number ? t("attendant-number", { number: state.number }) : t("attendant-no-number")}
            </Typography>
            <Typography variant="body2" className="text-text-secondary">
              {t("attendant-covers", { areas: areaCount, colleagues: colleagueCount })}
            </Typography>
          </Box>
          {showsPhone ? (
            <Button
              variant="outlined"
              color="grey"
              size="small"
              className="lg:hidden"
              startIcon={<NiPhone size="small" />}
              onClick={() => setPhoneOpen(true)}
            >
              {t("attendant-test-open")}
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <Grid container spacing={4} className="items-start">
        <Grid size={{ xs: 12, lg: showsPhone ? 8 : 12 }} className="flex flex-col gap-4">
          <Card className="px-2">
            <Tabs
              value={current}
              onChange={(_, value: AttendantTab) => pick(value)}
              variant="scrollable"
              scrollButtons={false}
              aria-label={t("attendant-tabs")}
              className="underlined border-b-0"
            >
              {ATTENDANT_TABS.map((key) => (
                <Tab
                  key={key}
                  value={key}
                  id={`attendant-tab-${key}`}
                  aria-controls={`attendant-panel-${key}`}
                  label={t(TAB_KEY[key])}
                  className="min-h-14"
                />
              ))}
            </Tabs>
          </Card>
          <Box role="tabpanel" id={`attendant-panel-${current}`} aria-labelledby={`attendant-tab-${current}`}>
            {panels[current]}
          </Box>
        </Grid>
        {showsPhone ? (
          <Grid size={{ xs: 12, lg: 4 }} className="sticky top-24 hidden lg:block">
            {phoneOpen ? null : testCard}
          </Grid>
        ) : null}
      </Grid>

      {showsPhone && phoneOpen ? (
        <SidePanel
          onClose={() => setPhoneOpen(false)}
          closeLabel={t("close")}
          title={t("attendant-test-title")}
          icon={<NiPhone size="medium" />}
        >
          {testCard}
        </SidePanel>
      ) : null}
    </Box>
  );
}

/** The attendant's name, and how it presents itself with it, as the person types it. */
function NameCard({ firm, name, editable }: { firm: string; name: string | null; editable: boolean }) {
  const t = useTranslations("product");
  const router = useRouter();
  const [value, setValue] = useState(name ?? "");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; key: string } | null>(null);
  useEffect(() => setValue(name ?? ""), [name]);
  const changed = value.trim() !== (name ?? "");

  const save = async () => {
    setBusy(true);
    setOutcome(null);
    const done = await setAttendantName(value).catch(() => null);
    setBusy(false);
    if (!done?.ok) {
      setOutcome({ ok: false, key: NAME_ERROR_KEY[done?.code ?? ""] ?? "attendant-name-error" });
      return;
    }
    setOutcome({ ok: true, key: value.trim() ? "attendant-name-saved" : "attendant-name-cleared" });
    router.refresh();
  };

  return (
    <Card component="section" aria-labelledby="attendant-name">
      <CardContent className="flex flex-col gap-3">
        <CardTitle
          id="attendant-name"
          icon={<NiUser size="medium" />}
          title={t("attendant-name-title")}
          description={t("attendant-name-hint")}
        />
        <TextField
          label={t("attendant-name-label")}
          value={value}
          onChange={(event) => {
            setValue(event.target.value.slice(0, 30));
            setOutcome(null);
          }}
          disabled={!editable || busy}
          helperText={editable ? undefined : t("attendant-name-readonly")}
        />
        <Box className="flex flex-col gap-1">
          <Typography variant="subtitle2" component="p" className="mb-0">
            {t("attendant-name-presents")}
          </Typography>
          <Box className="border-grey-100 bg-grey-25 rounded-xl border p-3">
            <Typography variant="body2">{openingText(firm, value.trim() || null)}</Typography>
          </Box>
        </Box>
        {outcome ? <StateLine tone={outcome.ok ? "done" : "failed"}>{t(outcome.key)}</StateLine> : null}
        {editable ? (
          <Box>
            <Button variant="contained" onClick={() => void save()} disabled={busy || !changed}>
              {t(busy ? "attendant-saving" : "attendant-name-save")}
            </Button>
          </Box>
        ) : null}
      </CardContent>
    </Card>
  );
}
