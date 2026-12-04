"use client";

import SettingsMenu from "../components/settings-menu";
import NoticesCard from "./notices-card";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Box, Button, Card, CardContent, Drawer, Grid, Tooltip } from "@mui/material";

import CardTitle from "@/components/product/card-title";
import PageHeader from "@/components/product/page-header";
import NiChevronRightSmall from "@/icons/nexture/ni-chevron-right-small";
import NiListCircle from "@/icons/nexture/ni-list-circle";
import NiMessage from "@/icons/nexture/ni-message";
import type { SecondFactorState } from "@/lib/ai/approvals";
import type { FirmNotices } from "@/lib/notices/facts";

/**
 * The notices the firm's clients get on WhatsApp by themselves (migration 0038), here since 2026-11-11 (they were in
 * Conexões): anybody of the firm reads them, and who manages the firm turns each on, with the second factor.
 */
export type MessagesNotices = {
  notices: FirmNotices;
  manager: boolean;
  supportVisit: boolean;
  secondFactor: SecondFactorState;
};

export type MessagesState =
  | { kind: "ready"; notices: MessagesNotices | null }
  | { kind: "unavailable" }
  | { kind: "no-firm" };

/**
 * The notices of a client's lawsuit, which go outside the 24 hours as templates the WhatsApp approves, the number that
 * sends them in Conexões. What the attendant says in a conversation moved to the Atendente page (M7's round 3, item B):
 * a card here leads there.
 */
export default function MessagesView({ state }: { state: MessagesState }) {
  const t = useTranslations("product");
  const router = useRouter();
  const [openDrawer, setOpenDrawer] = useState(false);
  const factorMissing = state.kind === "ready" && state.notices?.secondFactor === "missing";
  return (
    <Grid container spacing={5} className="items-start">
      <Grid size={"auto"} className="hidden pr-8 lg:flex">
        <SettingsMenu active="messages" />
      </Grid>
      <Grid size={"grow"} spacing={5} container>
        <Grid size={12} spacing={2.5} container>
          <Grid size={{ xs: 12, md: "grow" }}>
            <PageHeader
              title={t("settings-messages")}
              crumbs={[
                { label: t("settings-home"), href: "/inicio" },
                { label: t("settings-title"), href: "/settings" },
                { label: t("settings-messages") },
              ]}
              description={t("messages-page-description")}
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

        {state.kind !== "ready" ? (
          <Grid size={12}>
            <Alert severity="info" className="neutral bg-background-paper/60!">
              {t("settings-unavailable")}
            </Alert>
          </Grid>
        ) : (
          <Grid size={12} className="flex flex-col gap-4">
            {state.notices ? (
              <>
                {state.notices.manager && !state.notices.supportVisit && state.notices.secondFactor !== "ok" ? (
                  <Alert
                    severity="warning"
                    className="neutral bg-background-paper/60!"
                    action={
                      <Button
                        color="inherit"
                        size="small"
                        href={factorMissing ? "/settings/security" : "/auth/two-factor?next=/settings/mensagens"}
                        LinkComponent={Link}
                      >
                        {t(
                          factorMissing
                            ? "autonomy-second-factor-missing-action"
                            : "autonomy-second-factor-challenge-action",
                        )}
                      </Button>
                    }
                  >
                    {t(factorMissing ? "messages-notices-factor-missing" : "messages-notices-factor-challenge")}
                  </Alert>
                ) : null}
                <NoticesCard
                  notices={state.notices.notices}
                  blocked={!state.notices.manager || state.notices.supportVisit || state.notices.secondFactor !== "ok"}
                  onChanged={() => router.refresh()}
                />
              </>
            ) : (
              <Alert severity="error" className="neutral bg-background-paper/60!">
                {t("messages-notices-read-error")}
              </Alert>
            )}
            <Card component="section" aria-labelledby="messages-conversation">
              <CardContent className="flex flex-col gap-2">
                <CardTitle
                  id="messages-conversation"
                  icon={<NiMessage size="medium" />}
                  title={t("messages-conversation-title")}
                  description={t("messages-conversation-moved")}
                  actions={
                    <Button
                      variant="outlined"
                      size="small"
                      color="grey"
                      href="/atendimento/atendente?aba=mensagens"
                      LinkComponent={Link}
                      endIcon={<NiChevronRightSmall size="small" />}
                    >
                      {t("messages-conversation-open")}
                    </Button>
                  }
                />
              </CardContent>
            </Card>
          </Grid>
        )}
      </Grid>
      <Drawer anchor="left" open={openDrawer} onClose={() => setOpenDrawer(false)}>
        <Box className="p-4">
          <SettingsMenu active="messages" />
        </Box>
      </Drawer>
    </Grid>
  );
}
