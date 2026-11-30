"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Typography,
} from "@mui/material";

import OutcomeDialog, { type OutcomeLine } from "@/components/product/outcome-dialog";
import SecondFactorPrompt from "@/components/product/second-factor-prompt";
import NiCheck from "@/icons/nexture/ni-check";
import NiClock from "@/icons/nexture/ni-clock";
import NiExclamationSquare from "@/icons/nexture/ni-exclamation-square";
import { approveFilingBatch } from "@/lib/filing-ways/actions";
import { batchErrorKey } from "@/lib/filing-ways/batches";

const DONE_KEY = { browser: "filing-batches-done-browser", extension: "filing-batches-done-extension" } as const;
/** What the lawyer approves, said for the packages marked of a list, or for the one action of a case. */
const APPROVE_KEY = {
  browser: "filing-batches-approve-browser",
  extension: "filing-batches-approve-extension",
} as const;
const APPROVE_ONE_KEY = {
  browser: "filing-approve-one-browser",
  extension: "filing-approve-one-extension",
} as const;

export type ApprovedPackage = { id: string; label: string };

/**
 * A lawyer hands ONE packages ready at one court's screen, by their way there (the owner, 2026-11-20; migration 0264):
 * the packages marked, approved in one act with the second factor, and what comes of it confirmed in front of them.
 * On /protocolo it lists the packages of a system to mark; on a case's card it approves that case's one action, in
 * place, never sending the lawyer to another page for it (the audit of /protocolo, 2026-11-30).
 */
export default function FilingApproveDialog({
  systemKey,
  systemName,
  way,
  packages,
  onClose,
  onApproved,
}: {
  systemKey: string;
  systemName: string;
  way: "browser" | "extension";
  packages: ApprovedPackage[];
  onClose: () => void;
  /** The batch exists: the screen reads itself again once the person closed what came of it. */
  onApproved: () => void;
}) {
  const t = useTranslations("product");
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(packages.map((item) => item.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [factor, setFactor] = useState(false);
  const [outcome, setOutcome] = useState<{ count: number; learning: boolean } | null>(null);
  const single = packages.length === 1;

  async function approve() {
    setError(null);
    setBusy(true);
    try {
      const approved = await approveFilingBatch(systemKey, [...chosen]);
      if (!approved.ok) {
        if (approved.code === "second_factor_required") return setFactor(true);
        return setError(t(batchErrorKey(approved.code)));
      }
      setOutcome({ count: chosen.size - (approved.skipped?.length ?? 0), learning: approved.learning === true });
    } catch {
      // A request that failed on the way: the dialog stays, with the button back.
      setError(t("filing-batches-error"));
    } finally {
      setBusy(false);
    }
  }

  if (outcome) {
    const lines: OutcomeLine[] = [
      { key: "files", icon: <NiClock size="medium" />, text: t(DONE_KEY[way], { system: systemName }) },
      { key: "number", icon: <NiCheck size="medium" />, text: t("filing-batches-done-number") },
      ...(outcome.learning
        ? [
            {
              key: "learning",
              icon: <NiExclamationSquare size="medium" />,
              text: t("filing-batches-done-learning", { system: systemName }),
            },
          ]
        : []),
    ];
    return (
      <OutcomeDialog
        open
        title={t("filing-batches-done-title", { count: outcome.count })}
        lines={lines}
        closeLabel={t("filing-batches-done-close")}
        onClose={() => {
          onApproved();
          onClose();
        }}
      />
    );
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{t("filing-batches-approve-title", { system: systemName })}</DialogTitle>
      <DialogContent className="flex flex-col gap-4">
        <Typography variant="body2">
          {t(single ? APPROVE_ONE_KEY[way] : APPROVE_KEY[way], { system: systemName })}
        </Typography>
        {single ? null : (
          <Box className="flex flex-col">
            {packages.map((item) => (
              <FormControlLabel
                key={item.id}
                control={
                  <Checkbox
                    checked={chosen.has(item.id)}
                    onChange={(event) => {
                      const next = new Set(chosen);
                      if (event.target.checked) next.add(item.id);
                      else next.delete(item.id);
                      setChosen(next);
                    }}
                  />
                }
                label={item.label}
              />
            ))}
          </Box>
        )}
        {factor ? (
          <SecondFactorPrompt
            state="challenge"
            reason={t("filing-batches-factor-reason")}
            onConfirmed={() => {
              setFactor(false);
              void approve();
            }}
          />
        ) : null}
        {error ? (
          <Alert severity="error" className="neutral bg-background-paper/60!" onClose={() => setError(null)}>
            {error}
          </Alert>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button color="grey" onClick={onClose} disabled={busy}>
          {t("filing-batches-cancel")}
        </Button>
        <Button variant="contained" onClick={() => void approve()} disabled={busy || chosen.size === 0}>
          {busy
            ? t("saving")
            : single
              ? t("filing-approve-one-action")
              : t("filing-batches-approve", { count: chosen.size })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
