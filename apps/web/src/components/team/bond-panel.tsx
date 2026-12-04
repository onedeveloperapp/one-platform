"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Alert,
  Box,
  Button,
  FormControlLabel,
  MenuItem,
  Radio,
  RadioGroup,
  TextField,
  Typography,
} from "@mui/material";

import { CpfField } from "@/components/product/fields";
import SecondFactorPrompt from "@/components/product/second-factor-prompt";
import SidePanel from "@/components/product/side-panel";
import { useUnsavedGuard } from "@/components/product/unsaved-guard";
import NiBriefcase from "@/icons/nexture/ni-briefcase";
import { saveTeamPerson } from "@/lib/team/actions";
import { PAY_WAY, TEAM_BONDS, type TeamBond, type TeamMember } from "@/lib/team/people";
import { onlyDigits } from "@flyee/fields";

const ERROR_KEY: Record<string, string> = {
  not_allowed: "equipe-error-not-allowed",
  second_factor: "equipe-error-second-factor",
  support_visit: "equipe-error-support",
};
const FIELD_KEY: Record<string, string> = {
  name: "equipe-field-error-name",
  cpf: "equipe-field-error-cpf",
  job_title: "equipe-field-error-job",
  bond: "equipe-field-error-bond",
  cost_center_id: "equipe-field-error-center",
  admitted_on: "equipe-field-error-day",
};

/**
 * "Mudar o vínculo" (migration 0322): what the Time keeps of a person besides the function, for who manages the team:
 * the bond (where the pay goes), the job, the cost centre, the day of admission and the CPF; the name only of who has
 * no account (an account's name is the person's own). Nothing of a salary: the payroll keeps it.
 */
export default function BondPanel({
  member,
  costCenters,
  factor,
  onClose,
  onSaved,
}: {
  member: TeamMember;
  costCenters: { id: string; name: string }[];
  factor: "ok" | "challenge" | "missing";
  onClose: () => void;
  onSaved: (said: string) => void;
}) {
  const t = useTranslations("product");
  const [confirmed, setConfirmed] = useState(factor === "ok");
  const [name, setName] = useState(member.name);
  const [bond, setBond] = useState<TeamBond | "">(member.bond ?? "");
  const [jobTitle, setJobTitle] = useState(member.jobTitle ?? "");
  const [costCenterId, setCostCenterId] = useState(member.costCenter?.id ?? "");
  const [admittedOn, setAdmittedOn] = useState(member.admittedOn ?? "");
  const [cpf, setCpf] = useState(member.cpf ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ code: string; field?: string } | null>(null);
  const guard = useUnsavedGuard({ name, bond, jobTitle, costCenterId, admittedOn, cpf }, onClose, { busy });
  const withAccount = member.userId !== null;

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await saveTeamPerson({
        personId: member.id,
        ...(withAccount ? {} : { name: name.trim() }),
        bond: bond || null,
        jobTitle: jobTitle.trim() || null,
        costCenterId: costCenterId || null,
        admittedOn: admittedOn || null,
        cpf: onlyDigits(cpf) || null,
      });
      if (!result.ok) {
        if (result.code === "second_factor") setConfirmed(false);
        setProblem({ code: result.code, field: "field" in result ? result.field : undefined });
        return;
      }
      onSaved(t("equipe-bond-saved", { name: withAccount ? member.name : name.trim() }));
    } catch {
      setProblem({ code: "failed" });
    } finally {
      setBusy(false);
    }
  };

  const fieldError = (field: string) =>
    problem?.field === field ? t(FIELD_KEY[field] ?? "equipe-field-error-generic") : undefined;
  const generic = problem && !problem.field ? t(ERROR_KEY[problem.code] ?? "equipe-error-failed") : null;

  return (
    <SidePanel
      onClose={guard.close}
      closeLabel={t("equipe-close")}
      icon={<NiBriefcase size="medium" />}
      tone="primary"
      busy={busy}
      title={t("equipe-bond-title", { name: member.name })}
      onSubmit={() => {
        if (!busy && confirmed) void save();
      }}
      actions={
        <>
          <Button type="submit" variant="contained" disabled={busy || !confirmed}>
            {busy ? t("equipe-working") : t("equipe-save")}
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
        {withAccount ? null : (
          <TextField
            label={t("equipe-field-name")}
            value={name}
            onChange={(event) => setName(event.target.value)}
            helperText={fieldError("name")}
            error={Boolean(fieldError("name"))}
            slotProps={{ htmlInput: { maxLength: 120 } }}
            required
          />
        )}
        <Box component="fieldset" className="m-0 flex flex-col gap-1 border-0 p-0">
          <Typography component="legend" variant="subtitle2" className="mb-1">
            {t("equipe-field-bond")}
          </Typography>
          <RadioGroup value={bond} onChange={(event) => setBond(event.target.value as TeamBond)}>
            {TEAM_BONDS.map((option) => (
              <FormControlLabel
                key={option}
                value={option}
                control={<Radio size="small" />}
                className="items-start py-0.5"
                label={
                  <Box className="flex flex-col pt-0.5">
                    <Typography variant="body1" component="span" className="font-semibold">
                      {t(`equipe-bond-${option}`)}
                    </Typography>
                    <Typography variant="body2" component="span" className="text-text-secondary">
                      {t(`equipe-pay-${PAY_WAY[option]}`)}
                    </Typography>
                  </Box>
                }
              />
            ))}
          </RadioGroup>
        </Box>
        <Box className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label={t("equipe-field-job")}
            value={jobTitle}
            onChange={(event) => setJobTitle(event.target.value)}
            helperText={fieldError("job_title")}
            error={Boolean(fieldError("job_title"))}
            slotProps={{ htmlInput: { maxLength: 80 } }}
          />
          {costCenters.length > 0 ? (
            <TextField
              select
              label={t("equipe-field-center")}
              value={costCenterId}
              onChange={(event) => setCostCenterId(event.target.value)}
              helperText={fieldError("cost_center_id")}
              error={Boolean(fieldError("cost_center_id"))}
            >
              <MenuItem value="">{t("equipe-field-center-none")}</MenuItem>
              {costCenters.map((center) => (
                <MenuItem key={center.id} value={center.id}>
                  {center.name}
                </MenuItem>
              ))}
            </TextField>
          ) : null}
          <TextField
            type="date"
            label={t("equipe-field-admitted")}
            value={admittedOn}
            onChange={(event) => setAdmittedOn(event.target.value)}
            helperText={fieldError("admitted_on")}
            error={Boolean(fieldError("admitted_on"))}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <CpfField
            label={t("equipe-field-cpf")}
            value={cpf}
            onChange={(event) => setCpf(event.target.value)}
            invalidMessage={t("equipe-field-error-cpf")}
            helperText={fieldError("cpf")}
            error={Boolean(fieldError("cpf"))}
          />
        </Box>
      </Box>
      {guard.dialog}
    </SidePanel>
  );
}
