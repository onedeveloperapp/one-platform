"use client";

import SettingsMenu from "../../components/settings-menu";
import SupportAccessCard from "../../components/support-access-card";
import WeeklyDigestCard from "../../components/weekly-digest-card";
import type { TeamState } from "../team-types";
import CertificatesCard from "./certificates-card";
import CloudSignatureCard from "./cloud-signature-card";
import FilingWaysCard from "./filing-ways-card";
import FirmCard from "./firm-card";
import OabCard from "./oab-card";
import OfficeCard from "./office-card";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Box, Button, Drawer, Grid, Tooltip } from "@mui/material";

import EmptyState from "@/components/product/empty-state";
import PageHeader from "@/components/product/page-header";
import NiListCircle from "@/icons/nexture/ni-list-circle";
import NiUsers from "@/icons/nexture/ni-users";
import { isManager } from "@/lib/firm/roles";

/**
 * Which of the settings' pages this is (the owner's canvas "ONE · Configurações", 2026-11-11): what each setting is
 * of decides where it lives. The firm's people, which were the `team` page here, are Equipe's Time since 2026-12-03
 * (`/equipe`, migration 0322).
 * - `professional`, the person's own practice: their registrations at the bar, the certificate they sign with in
 *   each court system and their own signature in the cloud. A lawyer's, whatever firm they are in.
 * - `firm`, the firm's own data: its name, the partner's weekly digest and the support of ONE's access.
 */
export type TeamPart = "professional" | "firm";

const PART_TITLE: Record<TeamPart, string> = {
  professional: "settings-professional-title",
  firm: "settings-firm-title",
};
const PART_CRUMB: Record<TeamPart, string> = {
  professional: "settings-professional",
  firm: "settings-firm",
};
const PART_ACTIVE = { professional: "professional", firm: "firm" } as const;

/** The person's own practice and the firm's data (`part`), read from what the team's loader reads. */
export default function TeamView({ state, part }: { state: TeamState; part: TeamPart }) {
  const t = useTranslations("product");
  const router = useRouter();
  const [openDrawer, setOpenDrawer] = useState(false);

  const ready = state.kind === "ready" ? state : null;
  const manager = ready ? isManager(ready.me.role) : false;
  const lawyer = ready ? ready.me.firmFunction === "socio" || ready.me.firmFunction === "advogado" : false;
  const refresh = () => router.refresh();

  return (
    <Grid container spacing={5} className="items-start">
      <Grid size={"auto"} className="hidden pr-8 lg:flex">
        <SettingsMenu active={PART_ACTIVE[part]} />
      </Grid>
      <Grid size={"grow"} spacing={5} container>
        <Grid size={12} spacing={2.5} container>
          <Grid size={{ xs: 12, md: "grow" }}>
            <PageHeader
              title={t(PART_TITLE[part])}
              crumbs={[
                { label: t("settings-home"), href: "/inicio" },
                { label: t("settings-title"), href: "/settings" },
                { label: t(PART_CRUMB[part]) },
              ]}
              description={
                part === "professional" ? t("settings-professional-description") : t("settings-firm-description")
              }
            />
          </Grid>
          <Grid size={{ xs: 12, md: "auto" }} className="lg:hidden">
            <Tooltip title={t("settings-open-menu")}>
              <Button
                className="icon-only surface-standard"
                color="grey"
                variant="surface"
                onClick={() => setOpenDrawer(true)}
                aria-label={t("settings-open-menu")}
              >
                <NiListCircle size={"medium"} />
              </Button>
            </Tooltip>
          </Grid>
        </Grid>

        {state.kind === "unavailable" && (
          <Grid size={12}>
            <Alert severity="info" className="neutral bg-background-paper/60!">
              {t("settings-unavailable")}
            </Alert>
          </Grid>
        )}

        {state.kind === "error" && (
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
              {t("team-load-error")}
            </Alert>
          </Grid>
        )}

        {state.kind === "no-firm" && (
          <Grid size={12}>
            <EmptyState
              icon={<NiUsers size="large" />}
              title={t("team-no-firm-title")}
              description={t("team-no-firm-body")}
              action={{ label: t("team-no-firm-action"), href: "/admin" }}
            />
          </Grid>
        )}

        {ready && part === "professional" && (
          <>
            <OabCard registrations={ready.myOab} lawyer={lawyer} onChanged={refresh} />
            {lawyer && <CertificatesCard entries={ready.myCertificates} today={ready.today} onChanged={refresh} />}
            {lawyer && (
              <CloudSignatureCard data={ready.cloudSignature} mayAuthorize readsTeam={false} onChanged={refresh} />
            )}
            {lawyer && ready.filingWays ? <FilingWaysCard data={ready.filingWays} onChanged={refresh} /> : null}
            {lawyer && !ready.filingWays ? (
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
                  {t("filing-ways-read-error")}
                </Alert>
              </Grid>
            ) : null}
          </>
        )}

        {ready && part === "firm" && (
          <>
            {manager ? <FirmCard data={ready} onChanged={refresh} /> : null}
            {manager ? <OfficeCard data={ready} onChanged={refresh} /> : null}
            <WeeklyDigestCard />
            <SupportAccessCard />
          </>
        )}

        <Drawer open={openDrawer} anchor="right" onClose={() => setOpenDrawer(false)}>
          <Box className="min-w-80 p-7">
            <SettingsMenu active={PART_ACTIVE[part]} />
          </Box>
        </Drawer>
      </Grid>
    </Grid>
  );
}
