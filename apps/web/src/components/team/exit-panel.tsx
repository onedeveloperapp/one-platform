"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Box, Button, Checkbox, FormControlLabel, TextField, Typography } from "@mui/material";

import SecondFactorPrompt from "@/components/product/second-factor-prompt";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import { useUnsavedGuard } from "@/components/product/unsaved-guard";
import NiUserMinus from "@/icons/nexture/ni-user-minus";
import type { Pop } from "@/lib/tasks/tasks";
import { registerTeamExit } from "@/lib/team/actions";
import type { TeamMember } from "@/lib/team/people";

const ERROR_KEY: Record<string, string> = {
  not_allowed: "equipe-error-not-allowed",
  second_factor: "equipe-error-second-factor",
  support_visit: "equipe-error-support",
  already_left: "equipe-error-already-left",
  owner_cannot_leave: "equipe-error-owner-leaves",
  only_owner_changes_managers: "team-error-only-owner-managers",
  use_leave_firm: "equipe-error-self",
  pop_not_found: "equipe-error-pop",
  invalid_days: "equipe-error-pop",
};

/**
 * "Registrar a saída" (migration 0322): the day and the reason, the POP of exit ticked when the firm has one, and
 * what ONE does by itself, said before the person confirms: on the day of the exit it takes the person's access to
 * ONE away (at once when the day is today or past). The owner passes the ownership first.
 */
export default function ExitPanel({
  member,
  today,
  pop,
  factor,
  onClose,
  onDone,
}: {
  member: TeamMember;
  today: string;
  pop: Pop | null;
  factor: "ok" | "challenge" | "missing";
  onClose: () => void;
  onDone: (said: string) => void;
}) {
  const t = useTranslations("product");
  const [confirmed, setConfirmed] = useState(factor === "ok");
  const [leftOn, setLeftOn] = useState(today);
  const [reason, setReason] = useState("");
  const [applyPop, setApplyPop] = useState(pop !== null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ code: string; field?: string } | null>(null);
  const guard = useUnsavedGuard({ leftOn, reason, applyPop }, onClose, { busy });

  const access = member.userId !== null && member.member;
  const now = leftOn <= today;

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await registerTeamExit({
        personId: member.id,
        leftOn,
        reason: reason.trim(),
        popId: applyPop && pop ? pop.id : null,
      });
      if (!result.ok) {
        if (result.code === "second_factor") setConfirmed(false);
        setProblem({ code: result.code, field: result.field });
        return;
      }
      onDone(
        result.accessEnded
          ? t("equipe-exit-done-now", { name: member.name })
          : access
            ? t("equipe-exit-done-later", { name: member.name })
            : t("equipe-exit-done", { name: member.name }),
      );
    } catch {
      setProblem({ code: "failed" });
    } finally {
      setBusy(false);
    }
  };

  const generic = problem && !problem.field ? t(ERROR_KEY[problem.code] ?? "equipe-error-failed") : null;

  return (
    <SidePanel
      onClose={guard.close}
      closeLabel={t("equipe-close")}
      icon={<NiUserMinus size="medium" />}
      tone="accent-3"
      busy={busy}
      title={t("equipe-exit-title", { name: member.name })}
      onSubmit={() => {
        if (!busy && confirmed && reason.trim().length >= 3) void save();
      }}
      actions={
        <>
          <Button type="submit" variant="contained" disabled={busy || !confirmed || reason.trim().length < 3}>
            {busy ? t("equipe-working") : t("equipe-exit-save")}
          </Button>
          <Button variant="text" color="grey" onClick={guard.close} disabled={busy}>
            {t("equipe-cancel")}
          </Button>
        </>
      }
    >
      <Box className="flex flex-col gap-5">
        {!confirmed ? (
          <SecondFactorPrompt
            state={factor === "missing" ? "missing" : "challenge"}
            onConfirmed={() => setConfirmed(true)}
          />
        ) : null}
        {generic ? (
          <Alert severity="error" className="neutral bg-background-paper/60!">
            {generic}
          </Alert>
        ) : null}
        <TextField
          type="date"
          label={t("equipe-exit-day")}
          value={leftOn}
          onChange={(event) => setLeftOn(event.target.value)}
          error={problem?.field === "left_on"}
          helperText={problem?.field === "left_on" ? t("equipe-field-error-day") : undefined}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          label={t("equipe-exit-reason")}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          error={problem?.field === "reason"}
          helperText={problem?.field === "reason" ? t("equipe-field-error-reason") : t("equipe-exit-reason-help")}
          slotProps={{ htmlInput: { maxLength: 300 } }}
          multiline
          minRows={2}
          required
        />
        {access ? (
          <StateLine tone="info">
            {now
              ? t("equipe-exit-access-now", { name: member.name })
              : t("equipe-exit-access-later", { name: member.name })}
          </StateLine>
        ) : null}
        {pop ? (
          <FormControlLabel
            control={<Checkbox checked={applyPop} onChange={(event) => setApplyPop(event.target.checked)} />}
            label={
              <Box className="flex flex-col">
                <Typography variant="body1" component="span" className="font-semibold">
                  {t("equipe-apply-pop", { pop: pop.name })}
                </Typography>
                <Typography variant="body2" component="span" className="text-text-secondary">
                  {t("equipe-apply-pop-hint", {
                    count: pop.steps.length,
                    steps: pop.steps
                      .slice(0, 3)
                      .map((step) => step.title)
                      .join(", "),
                  })}
                </Typography>
              </Box>
            }
            className="items-start"
          />
        ) : (
          <StateLine tone="info">{t("equipe-no-exit-pop")}</StateLine>
        )}
        <StateLine tone="info">{t("equipe-exit-stays")}</StateLine>
      </Box>
      {guard.dialog}
    </SidePanel>
  );
}
