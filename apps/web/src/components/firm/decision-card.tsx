"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Alert, Box, Button, FormControlLabel, Radio, RadioGroup, TextField, Typography } from "@mui/material";

import CollapsibleCard from "@/components/product/collapsible-card";
import StatusChip from "@/components/product/status-chip";
import {
  type AutonomyDecision,
  autonomyErrorKey,
  type AutonomyMode,
  DECISION_KEY,
  type FirmAutonomy,
  LAWYER_ACTS,
  MODE_KEY,
} from "@/lib/firm/autonomy";
import { setFirmAutonomy } from "@/lib/firm/autonomy-actions";

/**
 * One of ONE's decisions as the firm has it (migration 0016), the same card on "O que o ONE decide" and on the
 * Atendente page (M7's round 3), which shows the three of the conversation: how it is taken now, who chose it, and, for
 * who decides for the firm with the second factor, the way to change it.
 */

export type AutonomyDecisionView = FirmAutonomy & { changedByName: string | null; changedLabel: string | null };

/** A link to a decision opens its card: the triage of the publications is reached from `/publicacoes`. */
const DECISION_ANCHOR: Partial<Record<AutonomyDecision, string>> = { publication_triage: "triagem-das-publicacoes" };

/**
 * One decision: what ONE does alone in it, how the firm has it now, and, for a partner, the way to change it.
 * Closed, it says how the firm has it and who chose it; the card stays open while the choice is saved and the
 * screen reads it again, and says it was saved.
 */
export default function DecisionCard({
  decision,
  editable,
  onSaved,
  children,
}: {
  decision: AutonomyDecisionView;
  /** A partner, outside a support visit, with the second factor confirmed in this session. */
  editable: boolean;
  onSaved: () => void;
  /** What else the firm says of this decision, in its card (the triage of the publications: the firm's switch). */
  children?: ReactNode;
}) {
  const t = useTranslations("product");
  const [saved, setSaved] = useState(false);
  const words = DECISION_KEY[decision.key];
  const titleId = `autonomy-${decision.key}`;

  return (
    <CollapsibleCard
      id={titleId}
      anchor={DECISION_ANCHOR[decision.key]}
      title={t(words.title)}
      chip={
        <StatusChip
          tone={decision.mode === "approval" ? "neutral" : "positive"}
          label={
            decision.mode === "sampled"
              ? t("autonomy-now-sampled", { percent: decision.samplePercent })
              : t(MODE_KEY[decision.mode])
          }
        />
      }
      summary={
        decision.held
          ? t("autonomy-summary-held")
          : decision.chosen && decision.changedLabel
            ? decision.changedByName
              ? t("autonomy-changed", { name: decision.changedByName, when: decision.changedLabel })
              : t("autonomy-changed-unnamed", { when: decision.changedLabel })
            : t("autonomy-default")
      }
      detail={t(words.body)}
      bodyClassName="gap-3"
    >
      {LAWYER_ACTS.includes(decision.key) && (
        <Typography variant="body2" className="text-text-secondary">
          {t("autonomy-privative")}
        </Typography>
      )}
      {decision.held && (
        <Alert severity="warning" className="neutral bg-background-paper/60!">
          {t("autonomy-held")}
        </Alert>
      )}
      {editable && (
        <DecisionChoice
          // A choice changed elsewhere (another partner, the operator) starts the form again from it.
          key={`${decision.chosen ?? "-"}:${decision.samplePercent}:${decision.held}`}
          decision={decision}
          titleId={titleId}
          onSaved={() => {
            setSaved(true);
            onSaved();
          }}
          onReread={onSaved}
          onTouched={() => setSaved(false)}
        />
      )}
      {saved && (
        <Alert severity="success" role="status" className="neutral bg-background-paper/60!">
          {t("autonomy-saved")}
        </Alert>
      )}
      {children}
    </CollapsibleCard>
  );
}

/** The ways a partner may have a decision, as the screen read it last, and the one to save. */
function DecisionChoice({
  decision,
  titleId,
  onSaved,
  onReread,
  onTouched,
}: {
  decision: AutonomyDecisionView;
  titleId: string;
  onSaved: () => void;
  /** The decision or its ways changed since the screen was read: it reads them again. */
  onReread: () => void;
  onTouched: () => void;
}) {
  const t = useTranslations("product");
  const [mode, setMode] = useState<AutonomyMode>(decision.chosen ?? decision.defaultMode);
  const [sample, setSample] = useState(String(decision.samplePercent));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const current = decision.chosen ?? decision.defaultMode;
  const samplePercent = Number(sample);
  const sampleOk = Number.isInteger(samplePercent) && samplePercent >= 1 && samplePercent <= 100;
  const changed = mode !== current || (mode === "sampled" && samplePercent !== decision.samplePercent);

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await setFirmAutonomy(decision.key, mode, mode === "sampled" ? samplePercent : null);
      if (!result.ok) {
        setProblem(result.code);
        if (result.code === "invalid_mode" || result.code === "decision_not_found") onReread();
      } else {
        onSaved();
      }
    } catch {
      setProblem("failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box className="flex flex-col gap-2">
      <RadioGroup
        aria-labelledby={titleId}
        value={mode}
        onChange={(event) => {
          setMode(event.target.value as AutonomyMode);
          onTouched();
        }}
      >
        {decision.modes.map((option) => (
          <FormControlLabel
            key={option}
            value={option}
            control={<Radio />}
            label={t(MODE_KEY[option])}
            disabled={busy}
          />
        ))}
      </RadioGroup>
      {mode === "sampled" && (
        <TextField
          size="small"
          className="max-w-56"
          id={`${titleId}-sample`}
          label={t("autonomy-sample-label")}
          value={sample}
          disabled={busy}
          slotProps={{ htmlInput: { inputMode: "numeric" } }}
          error={!sampleOk}
          helperText={sampleOk ? t("autonomy-sample-help") : t("autonomy-sample-invalid")}
          onChange={(event) => {
            setSample(event.target.value.replace(/\D/g, "").slice(0, 3));
            onTouched();
          }}
        />
      )}
      {problem && (
        <Alert severity="error" className="neutral bg-background-paper/60!" onClose={() => setProblem(null)}>
          {t(autonomyErrorKey(problem))}
        </Alert>
      )}
      <Box>
        <Button
          variant="contained"
          size="small"
          disabled={busy || !changed || (mode === "sampled" && !sampleOk)}
          onClick={() => void save()}
        >
          {busy ? t("cases-working") : t("autonomy-save")}
        </Button>
      </Box>
    </Box>
  );
}
