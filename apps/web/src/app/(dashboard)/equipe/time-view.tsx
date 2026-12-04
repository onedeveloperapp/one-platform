"use client";

import CloudSignatureCard from "../settings/team/components/cloud-signature-card";
import HearingContactsCard from "../settings/team/components/hearing-contacts-card";
import TeamRoster from "../settings/team/components/team-roster";
import { isTeamView, teamCounts, teamRows, type TeamView, teamViewsFor } from "../settings/team/team-list";
import type { TeamState } from "../settings/team/team-types";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useSnackbar } from "notistack";
import { type ReactNode, useMemo, useState } from "react";

import { Alert, Button, Grid } from "@mui/material";

import EmptyState from "@/components/product/empty-state";
import ListBar, { type ListView } from "@/components/product/list-bar";
import NumberCard from "@/components/product/number-card";
import PageHeader from "@/components/product/page-header";
import type { TileTone } from "@/components/product/tile-tone";
import AdmitPanel from "@/components/team/admit-panel";
import BondPanel from "@/components/team/bond-panel";
import EquipeTabs, { type EquipeTab } from "@/components/team/equipe-tabs";
import ExitPanel from "@/components/team/exit-panel";
import NiEmail from "@/icons/nexture/ni-email";
import NiListCheck from "@/icons/nexture/ni-list-check";
import NiUsers from "@/icons/nexture/ni-users";
import { isManager } from "@/lib/firm/roles";
import { countText } from "@/lib/numbers/compare";
import { admissionGoing, type TeamMember, teamPopFor, timeRows } from "@/lib/team/people";

/** The numbers above the Time, each the view it opens. */
const CARD: Record<"todos" | "convites" | "admissoes", { icon: ReactNode; tone: TileTone }> = {
  todos: { icon: <NiUsers size="medium" />, tone: "primary" },
  convites: { icon: <NiEmail size="medium" />, tone: "accent-1" },
  admissoes: { icon: <NiListCheck size="medium" />, tone: "accent-4" },
};

/** Words compared as a person types them: no accents, no case. */
const folded = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/**
 * Equipe, the Time (M7 item L, the owner's canvas of 2026-12-03): who works in the firm, with an account in ONE or
 * without one, what each does and the bond that says where the pay goes; the invitations nobody answered; the
 * admissions under way, each one click from its POP's tasks. Who manages the team admits a person (the document
 * first, the invitation when they will use ONE, the POP of admission) and registers an exit, on which day ONE takes
 * the access away by itself. What the settings' team page did stays here as it was: the functions, the
 * administration, the second factor, who goes to hearings with no account, the team's signatures in the cloud.
 */
export default function TimeView({ state, tabs }: { state: TeamState; tabs: EquipeTab[] }) {
  const t = useTranslations("product");
  const router = useRouter();
  const { enqueueSnackbar } = useSnackbar();
  const [view, setView] = useState<TeamView>("todos");
  const [search, setSearch] = useState("");
  const [admitting, setAdmitting] = useState(false);
  const [bondOf, setBondOf] = useState<TeamMember | null>(null);
  const [exitOf, setExitOf] = useState<TeamMember | null>(null);

  const ready = state.kind === "ready" ? state : null;
  const manager = ready ? isManager(ready.me.role) : false;
  const readsTeamSignatures = ready ? manager || ready.me.firmFunction === "socio" : false;
  const refresh = () => router.refresh();
  const said = (text: string) => {
    enqueueSnackbar(text, { variant: "success" });
    refresh();
  };

  const people = useMemo(() => ready?.people ?? [], [ready]);
  const invitations = useMemo(() => ready?.invitations ?? [], [ready]);
  const time = ready?.time ?? null;
  const rows = useMemo(() => (time ? timeRows(time.people, time.today) : null), [time]);
  const outside = useMemo(() => {
    const words = folded(search);
    return (rows?.outside ?? []).filter(
      (member) => !words || folded(`${member.name} ${member.email ?? ""} ${member.jobTitle ?? ""}`).includes(words),
    );
  }, [rows, search]);
  const counts = useMemo(() => teamCounts(people, invitations, search), [people, invitations, search]);
  const shown = teamRows(people, invitations, view, search);
  const admissions = (time?.people ?? []).filter(admissionGoing).length;
  const views: ListView[] = teamViewsFor(manager).map((key) => ({
    key,
    label: t(`team-view-${key}`),
    count: countText(key === "todos" ? counts.todos + outside.length : counts[key]),
    group: key === "todos" ? "all" : key === "sem-fator" || key === "convites" ? "manager" : "function",
  }));

  const header = (
    <PageHeader
      title={t("equipe-title")}
      crumbs={[{ label: t("settings-home"), href: "/inicio" }, { label: t("equipe-title") }]}
      description={ready ? t("equipe-description", { firm: ready.firm.name }) : undefined}
    />
  );

  if (!ready) {
    return (
      <Grid container spacing={5}>
        <Grid size={12}>{header}</Grid>
        <Grid size={12}>
          {state.kind === "error" ? (
            <Alert
              severity="error"
              className="neutral bg-background-paper/60!"
              action={
                <Button color="inherit" size="small" onClick={refresh}>
                  {t("team-retry")}
                </Button>
              }
            >
              {t("team-load-error")}
            </Alert>
          ) : state.kind === "no-firm" ? (
            <EmptyState
              icon={<NiUsers size="large" />}
              title={t("team-no-firm-title")}
              description={t("team-no-firm-body")}
              action={{ label: t("team-no-firm-action"), href: "/admin" }}
            />
          ) : (
            <Alert severity="info" className="neutral bg-background-paper/60!">
              {t("settings-unavailable")}
            </Alert>
          )}
        </Grid>
      </Grid>
    );
  }

  const cards = manager ? (["todos", "convites", "admissoes"] as const) : (["todos"] as const);
  const cardValue = (key: (typeof cards)[number]) =>
    key === "todos" ? counts.todos + outside.length : key === "convites" ? counts.convites : admissions;

  return (
    <Grid container spacing={5}>
      <Grid size={12} className="flex flex-col gap-4">
        {header}
        <EquipeTabs tab="time" available={tabs} />
      </Grid>

      {!time ? (
        <Grid size={12}>
          <Alert
            severity="error"
            className="neutral bg-background-paper/60!"
            action={
              <Button color="inherit" size="small" onClick={refresh}>
                {t("team-retry")}
              </Button>
            }
          >
            {t("equipe-time-error")}
          </Alert>
        </Grid>
      ) : null}

      <Grid size={12} container spacing={2.5}>
        {cards.map((key, index) => (
          // An odd last tile takes the phone's row: three tiles had left one in half a row (2026-12-04).
          <Grid key={key} size={{ xs: cards.length % 2 === 1 && index === cards.length - 1 ? 12 : 6, sm: 4 }}>
            <NumberCard
              icon={CARD[key].icon}
              tone={CARD[key].tone}
              label={t(`equipe-card-${key}`)}
              value={countText(cardValue(key))}
              onClick={
                key === "admissoes"
                  ? () => router.push("/tarefas")
                  : () => setView(view === key && key !== "todos" ? "todos" : key)
              }
              pressed={key !== "admissoes" && view === key}
            />
          </Grid>
        ))}
      </Grid>

      <Grid size={12} className="flex flex-col gap-2">
        <ListBar
          label={t("team-bar-label")}
          viewsTitle={t("list-views-title")}
          views={views}
          view={view}
          onView={(key) => {
            if (isTeamView(key)) setView(key);
          }}
          search={{
            label: t("team-search-label"),
            placeholder: t("list-bar-search"),
            value: search,
            onChange: setSearch,
          }}
          create={manager && time ? { label: t("equipe-admit"), onClick: () => setAdmitting(true) } : undefined}
        />
      </Grid>
      <Grid size={12}>
        <TeamRoster
          data={ready}
          view={view}
          title={t(`team-view-${view}`)}
          people={shown.people}
          invitations={shown.invitations}
          narrowed={search.trim() !== ""}
          onChanged={refresh}
          onInvite={() => setAdmitting(true)}
          onClearSearch={() => setSearch("")}
          time={
            time && rows
              ? {
                  accounts: rows.accounts,
                  outside,
                  manages: time.manages,
                  onBond: (member) => setBondOf(member),
                  onExit: (member) => setExitOf(member),
                }
              : undefined
          }
        />
      </Grid>
      <Grid size={12}>
        <HearingContactsCard />
      </Grid>
      {readsTeamSignatures ? (
        <CloudSignatureCard data={ready.cloudSignature} mayAuthorize={false} readsTeam onChanged={refresh} />
      ) : null}

      {admitting && time ? (
        <AdmitPanel
          firmName={ready.firm.name}
          pop={teamPopFor(time.pops, "admission")}
          costCenters={time.costCenters}
          factor={ready.factor}
          onClose={() => setAdmitting(false)}
          onAdmitted={(text) => {
            setAdmitting(false);
            said(text);
          }}
        />
      ) : null}
      {bondOf && time ? (
        <BondPanel
          member={bondOf}
          costCenters={time.costCenters}
          factor={ready.factor}
          onClose={() => setBondOf(null)}
          onSaved={(text) => {
            setBondOf(null);
            said(text);
          }}
        />
      ) : null}
      {exitOf && time ? (
        <ExitPanel
          member={exitOf}
          today={time.today}
          pop={teamPopFor(time.pops, "exit")}
          factor={ready.factor}
          onClose={() => setExitOf(null)}
          onDone={(text) => {
            setExitOf(null);
            said(text);
          }}
        />
      ) : null}
    </Grid>
  );
}
