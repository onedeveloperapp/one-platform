"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Radio,
  RadioGroup,
  TextField,
  Typography,
} from "@mui/material";

import DocumentSlot, { type SlotState } from "@/components/cases/document-slot";
import { CpfField } from "@/components/product/fields";
import SecondFactorPrompt from "@/components/product/second-factor-prompt";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import { TILE_TONE } from "@/components/product/tile-tone";
import { useUnsavedGuard } from "@/components/product/unsaved-guard";
import NiDocumentFull from "@/icons/nexture/ni-document-full";
import NiUserPlus from "@/icons/nexture/ni-user-plus";
import { FIRM_FUNCTIONS, type FirmFunction, FUNCTION_LABEL_KEY } from "@/lib/firm/roles";
import type { Pop } from "@/lib/tasks/tasks";
import { admitTeamPerson } from "@/lib/team/actions";
import { dropUnsavedTeam, sendAdmissionDocument } from "@/lib/team/browser";
import { PAY_WAY, TEAM_BONDS, type TeamBond } from "@/lib/team/people";
import { onlyDigits } from "@flyee/fields";

/** Why ONE could not read the document, as its slot says it; the panel stays to be filled by hand. */
const FAILED_KEY: Record<string, string> = {
  document_limit: "equipe-doc-failed-limit",
  unsupported_type: "equipe-doc-failed-type",
  type_not_allowed: "equipe-doc-failed-type",
  image_unreadable: "equipe-doc-failed-image",
  too_large: "equipe-doc-failed-large",
  not_allowed: "equipe-error-not-allowed",
  second_factor: "equipe-error-second-factor",
};

/** The answers of the admission the panel says beside its field, or above it. */
const ERROR_KEY: Record<string, string> = {
  not_allowed: "equipe-error-not-allowed",
  second_factor: "equipe-error-second-factor",
  support_visit: "equipe-error-support",
  already_in_team: "equipe-error-already-in-team",
  already_member: "team-error-already-member",
  seat_limit: "team-error-seat-limit",
  invite_rate_limited: "team-error-invite-rate",
  pop_not_found: "equipe-error-pop",
  invalid_days: "equipe-error-pop",
};
const FIELD_KEY: Record<string, string> = {
  name: "equipe-field-error-name",
  cpf: "equipe-field-error-cpf",
  job_title: "equipe-field-error-job",
  bond: "equipe-field-error-bond",
  email: "equipe-field-error-email",
  firm_function: "equipe-field-error-function",
  cost_center_id: "equipe-field-error-center",
  admitted_on: "equipe-field-error-day",
};

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/**
 * "Admitir pessoa" (migration 0322, the owner's canvas of 2026-12-03): the admission starts from its document (the
 * contract or the registration form), which ONE reads into the fields, each marked as read until somebody writes over
 * it; then the bond, which says where the pay goes; whether the person will use ONE (the invitation goes to the
 * address with the function that decides what they see); and the POP of admission, ticked when the firm has one.
 * Who works without ONE (the reception) enters the Time with no account, for the payroll.
 */
export default function AdmitPanel({
  firmName,
  pop,
  costCenters,
  factor,
  onClose,
  onAdmitted,
}: {
  firmName: string;
  /** The POP of admission in force, when the firm wrote one. */
  pop: Pop | null;
  costCenters: { id: string; name: string }[];
  factor: "ok" | "challenge" | "missing";
  onClose: () => void;
  onAdmitted: (said: string) => void;
}) {
  const t = useTranslations("product");
  const [confirmed, setConfirmed] = useState(factor === "ok");
  const [slot, setSlot] = useState<SlotState>({ kind: "empty" });
  const [fileId, setFileId] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [read, setRead] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [admittedOn, setAdmittedOn] = useState(today());
  const [jobTitle, setJobTitle] = useState("");
  const [cpf, setCpf] = useState("");
  const [costCenterId, setCostCenterId] = useState("");
  const [bond, setBond] = useState<TeamBond | "">("");
  const [usesOne, setUsesOne] = useState(true);
  const [email, setEmail] = useState("");
  const [firmFunction, setFirmFunction] = useState<FirmFunction>("advogado");
  const [applyPop, setApplyPop] = useState(pop !== null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ code: string; field?: string } | null>(null);

  const readHelp = (field: string, current: string) =>
    read[field] !== undefined && read[field] === current ? t("fact-read-by-one") : undefined;
  const fieldError = (field: string) =>
    problem?.field === field ? t(FIELD_KEY[field] ?? "equipe-field-error-generic") : undefined;

  // Typed fields, or a contract ONE read, are not lost to a stray click outside: closing asks first.
  const guard = useUnsavedGuard(
    { fileId, name, admittedOn, jobTitle, cpf, costCenterId, bond, usesOne, email, firmFunction, applyPop },
    () => {
      dropUnsavedTeam(fileId);
      onClose();
    },
    { busy },
  );
  const close = guard.close;

  const sendDocument = async (file: File) => {
    dropUnsavedTeam(fileId);
    setFileId(null);
    setFileName(file.name);
    setSlot({ kind: "sending" });
    setProblem(null);
    const sent = await sendAdmissionDocument(file);
    setFileId(sent.fileId);
    if (!sent.ok) {
      setSlot({ kind: "failed", sentence: t(FAILED_KEY[sent.code] ?? "equipe-doc-failed-generic") });
      return;
    }
    const answer = sent.read;
    const filled: Record<string, string> = {};
    if (answer.name) {
      setName(answer.name);
      filled.name = answer.name;
    }
    if (answer.cpf) {
      setCpf(answer.cpf);
      filled.cpf = answer.cpf;
    }
    if (answer.admittedOn) {
      setAdmittedOn(answer.admittedOn);
      filled.admittedOn = answer.admittedOn;
    }
    if (answer.jobTitle) {
      setJobTitle(answer.jobTitle);
      filled.jobTitle = answer.jobTitle;
    }
    if (answer.bond) {
      setBond(answer.bond);
      filled.bond = answer.bond;
    }
    setRead(filled);
    const found = [
      filled.name ? t("equipe-read-name") : null,
      filled.cpf ? t("equipe-read-cpf") : null,
      filled.admittedOn ? t("equipe-read-day") : null,
      filled.jobTitle ? t("equipe-read-job") : null,
      filled.bond ? t("equipe-read-bond") : null,
    ].filter((item): item is string => item !== null);
    setSlot(
      !answer.isAdmission
        ? { kind: "read", tone: "attention", sentence: t("equipe-doc-not-admission") }
        : found.length === 0
          ? { kind: "read", tone: "attention", sentence: t("equipe-doc-read-nothing") }
          : {
              kind: "read",
              tone: answer.note ? "attention" : "positive",
              sentence: [
                t("equipe-doc-read", {
                  what: new Intl.ListFormat("pt-BR", { style: "long", type: "conjunction" }).format(found),
                }),
                answer.note,
              ]
                .filter(Boolean)
                .join(" "),
            },
    );
  };

  const admit = async () => {
    if (!bond) {
      setProblem({ code: "invalid_data", field: "bond" });
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const result = await admitTeamPerson({
        name: name.trim(),
        bond,
        jobTitle: jobTitle.trim() || null,
        cpf: onlyDigits(cpf) || null,
        costCenterId: costCenterId || null,
        admittedOn,
        fileId,
        usesOne,
        email: usesOne ? email.trim() : null,
        firmFunction: usesOne ? firmFunction : null,
        popId: applyPop && pop ? pop.id : null,
      });
      if (!result.ok) {
        if (result.code === "second_factor") setConfirmed(false);
        setProblem({ code: result.code, field: result.field });
        return;
      }
      const who = name.trim();
      onAdmitted(
        result.invited
          ? result.emailed
            ? t("equipe-admitted-invited", { name: who, email: email.trim() })
            : t("equipe-admitted-invite-by-hand", { name: who })
          : t("equipe-admitted", { name: who }),
      );
    } catch {
      setProblem({ code: "failed" });
    } finally {
      setBusy(false);
    }
  };

  const generic = problem && !problem.field ? t(ERROR_KEY[problem.code] ?? "equipe-error-failed") : null;
  const sending = slot.kind === "sending" || slot.kind === "reading";

  return (
    <SidePanel
      onClose={close}
      closeLabel={t("equipe-close")}
      icon={<NiUserPlus size="medium" />}
      tone="primary"
      busy={busy || sending}
      title={t("equipe-admit-title")}
      description={t("equipe-admit-description", { firm: firmName })}
      onSubmit={() => {
        if (!busy && !sending && confirmed) void admit();
      }}
      actions={
        <>
          <Button type="submit" variant="contained" disabled={busy || sending || !confirmed || name.trim().length < 2}>
            {busy ? t("equipe-working") : t("equipe-admit-save")}
          </Button>
          <Button variant="text" color="grey" onClick={close} disabled={busy}>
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
        <Box component="ul" className="m-0 flex list-none flex-col gap-3 p-0">
          <DocumentSlot
            id="equipe-admission-doc"
            icon={<NiDocumentFull size="medium" className={TILE_TONE.primary.text} />}
            title={t("equipe-doc-slot")}
            hint={t("equipe-doc-slot-hint")}
            state={slot}
            fileName={fileName}
            primary={slot.kind === "empty"}
            disabled={busy || !confirmed}
            labels={{
              send: t("prefill-send"),
              again: t("prefill-again"),
              sending: t("prefill-sending"),
              reading: t("prefill-reading"),
              read: t("prefill-read"),
              failed: t("prefill-failed"),
            }}
            onFile={(picked) => void sendDocument(picked)}
          />
        </Box>
        <TextField
          label={t("equipe-field-name")}
          value={name}
          onChange={(event) => setName(event.target.value)}
          helperText={fieldError("name") ?? readHelp("name", name)}
          error={Boolean(fieldError("name"))}
          slotProps={{ htmlInput: { maxLength: 120 } }}
          required
          fullWidth
        />
        <Box className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            type="date"
            label={t("equipe-field-admitted")}
            value={admittedOn}
            onChange={(event) => setAdmittedOn(event.target.value)}
            helperText={fieldError("admitted_on") ?? readHelp("admittedOn", admittedOn)}
            error={Boolean(fieldError("admitted_on"))}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <CpfField
            label={t("equipe-field-cpf")}
            value={cpf}
            onChange={(event) => setCpf(event.target.value)}
            invalidMessage={t("equipe-field-error-cpf")}
            helperText={fieldError("cpf") ?? readHelp("cpf", onlyDigits(cpf))}
            error={Boolean(fieldError("cpf"))}
          />
        </Box>
        <Box className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label={t("equipe-field-job")}
            value={jobTitle}
            onChange={(event) => setJobTitle(event.target.value)}
            helperText={fieldError("job_title") ?? readHelp("jobTitle", jobTitle)}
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
        </Box>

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
          {fieldError("bond") ? <StateLine tone="attention">{fieldError("bond")}</StateLine> : null}
          {bond && readHelp("bond", bond) ? (
            <Typography variant="caption" className="text-text-secondary">
              {t("fact-read-by-one")}
            </Typography>
          ) : null}
        </Box>

        <Box className="flex flex-col gap-3">
          <FormControlLabel
            control={<Checkbox checked={usesOne} onChange={(event) => setUsesOne(event.target.checked)} />}
            label={
              <Box className="flex flex-col">
                <Typography variant="body1" component="span" className="font-semibold">
                  {t("equipe-uses-one")}
                </Typography>
                <Typography variant="body2" component="span" className="text-text-secondary">
                  {t("equipe-uses-one-hint")}
                </Typography>
              </Box>
            }
            className="items-start"
          />
          {usesOne ? (
            <Box className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField
                type="email"
                label={t("equipe-field-email")}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                helperText={fieldError("email")}
                error={Boolean(fieldError("email"))}
                slotProps={{ htmlInput: { maxLength: 254 } }}
                required
              />
              <TextField
                select
                label={t("equipe-field-function")}
                value={firmFunction}
                onChange={(event) => setFirmFunction(event.target.value as FirmFunction)}
                helperText={fieldError("firm_function")}
                error={Boolean(fieldError("firm_function"))}
              >
                {FIRM_FUNCTIONS.map((option) => (
                  <MenuItem key={option} value={option}>
                    {t(FUNCTION_LABEL_KEY[option])}
                  </MenuItem>
                ))}
              </TextField>
            </Box>
          ) : (
            <StateLine tone="info">{t("equipe-without-one")}</StateLine>
          )}
        </Box>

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
          <StateLine tone="info">{t("equipe-no-admission-pop")}</StateLine>
        )}
      </Box>
      {guard.dialog}
    </SidePanel>
  );
}
