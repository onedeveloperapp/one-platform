"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  Typography,
} from "@mui/material";

import FilingApproveDialog from "@/components/firm/filing-approve-dialog";
import FilingChoiceDialog from "@/components/firm/filing-choice-dialog";
import CollapsibleCard from "@/components/product/collapsible-card";
import ConfirmActionDialog from "@/components/product/confirm-action-dialog";
import StateLine from "@/components/product/state-line";
import { caseLabel } from "@/lib/cases/cases";
import { confirmFilingSubmission, giveBatchCode, openBatchSummary, stopFilingBatch } from "@/lib/filing-ways/actions";
import {
  batchCounts,
  batchErrorKey,
  type BatchTurn,
  batchTurn,
  type BatchView,
  type EligibleGroup,
  heldSubmission,
  stopFixedInWays,
  type StoppedBatch,
  stopReason,
} from "@/lib/filing-ways/batches";
import type { FilingBatchesState } from "@/lib/filing-ways/batches-read";

const WAY_KEY = { browser: "filing-batches-way-browser", extension: "filing-batches-way-extension" } as const;
const CODE_KIND_KEY = { app: "filing-batches-code-app", email: "filing-batches-code-email" } as const;

/** Each turn of a batch: the words of its line and its tone. */
const TURN: Record<BatchTurn, { key: string; tone: "done" | "waiting" | "attention" }> = {
  code_mine: { key: "filing-batches-turn-code-mine", tone: "attention" },
  code_theirs: { key: "filing-batches-turn-code-theirs", tone: "waiting" },
  confirm_mine: { key: "filing-batches-turn-confirm-mine", tone: "attention" },
  confirm_theirs: { key: "filing-batches-turn-confirm-theirs", tone: "waiting" },
  extension_mine: { key: "filing-batches-turn-extension-mine", tone: "attention" },
  extension_theirs: { key: "filing-batches-turn-extension-theirs", tone: "waiting" },
  one_waits_browser: { key: "filing-batches-turn-one-waits-browser", tone: "waiting" },
  one_files: { key: "filing-batches-turn-one-files", tone: "waiting" },
};

/** How long a line that says what the person just did stays in place: the screen shows what came of it by then. */
const SAID_MS = 60_000;

/** A moment as the line says it: "14:32". */
const clock = (at: number) =>
  new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(
    new Date(at),
  );

/** A line of what the person just did, kept a minute: the write answered, and the screen brings itself up to it. */
function useSaid(): [string | null, (text: string) => void] {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const timer = window.setTimeout(() => setSaid(null), SAID_MS);
    return () => window.clearTimeout(timer);
  }, [said]);
  return [said, setSaid];
}

/**
 * What ONE files on the courts' screens, on /protocolo (the owner, 2026-11-20; migration 0264): the batches in course,
 * each saying whose turn it is (the court's code and the confirmation of ONE's first filing in a system are asked here
 * of the batch's lawyer), and, for a lawyer, the packages ready that they may hand ONE, by system, approved in one act
 * with the second factor. The page follows the database while it is open (`filing_pulse`, 0316), so a code the court
 * asks, and each filing of a batch as it goes, show by themselves; what the person does here is said in place the
 * moment it is written, and `onActed` has the page ask its pulse often for a while.
 */
export default function FilingBatches({ state, onActed }: { state: FilingBatchesState; onActed: () => void }) {
  const t = useTranslations("product");
  const router = useRouter();
  const [approving, setApproving] = useState<EligibleGroup | null>(null);
  // The system whose way the lawyer chooses or changes here, in place (the owner, 2026-11-24).
  const [choosing, setChoosing] = useState<string | null>(null);
  // A batch stopped here leaves its line: what came of it is said at the top of the card.
  const [said, say] = useSaid();
  const changed = () => {
    onActed();
    router.refresh();
  };

  if (
    !said &&
    state.batches.length === 0 &&
    state.stopped.length === 0 &&
    state.eligible.length === 0 &&
    state.unchosen.length === 0
  ) {
    return null;
  }

  return (
    <CollapsibleCard
      id="filing-batches"
      title={t("filing-batches-title")}
      description={t("filing-batches-description")}
      defaultOpen
      bodyClassName="gap-5"
    >
      {said ? (
        <Box role="status">
          <StateLine tone="done">{said}</StateLine>
        </Box>
      ) : null}
      {state.eligible.map((group) => (
        <StateLine
          key={group.system.key}
          tone="attention"
          action={
            <Box className="flex flex-wrap items-center gap-1">
              <Button size="small" variant="text" color="grey" onClick={() => setChoosing(group.system.key)}>
                {t("filing-one-screen-change")}
              </Button>
              <Button size="small" variant="contained" onClick={() => setApproving(group)}>
                {t("filing-batches-file")}
              </Button>
            </Box>
          }
        >
          {t("filing-batches-ready", { count: group.packages.length, system: group.system.name })}
        </StateLine>
      ))}

      {/* Where the lawyer never chose a way, the firm's way offering one: ONE files there once they choose. */}
      {state.unchosen.map((group) => (
        <StateLine
          key={`choose-${group.system.key}`}
          tone="info"
          action={
            <Button size="small" variant="outlined" onClick={() => setChoosing(group.system.key)}>
              {t("filing-batches-choose")}
            </Button>
          }
        >
          {t("filing-batches-unchosen", { count: group.count, system: group.system.name })}
        </StateLine>
      ))}

      {state.batches.map((batch) => (
        <BatchLine
          key={batch.id}
          batch={batch}
          viewerId={state.viewerId}
          onChanged={changed}
          onStopped={() => say(t("filing-batches-stopped-now", { system: batch.systemName, time: clock(Date.now()) }))}
        />
      ))}

      {/* Why ONE's browser or a lawyer's extension stopped a batch lately; what never went is back above to approve. */}
      {state.stopped.map((batch) => (
        <StoppedLine key={batch.id} batch={batch} mine={batch.personId === state.viewerId} />
      ))}

      {approving ? (
        <FilingApproveDialog
          systemKey={approving.system.key}
          systemName={approving.system.name}
          way={approving.way}
          packages={approving.packages.map((item) => ({
            id: item.id,
            label: [item.caseSeq !== null ? caseLabel(item.caseSeq) : null, item.client].filter(Boolean).join(" · "),
          }))}
          onClose={() => setApproving(null)}
          onApproved={changed}
        />
      ) : null}
      {choosing ? (
        <FilingChoiceDialog systemKey={choosing} signs onClose={() => setChoosing(null)} onSaved={changed} />
      ) : null}
    </CollapsibleCard>
  );
}

function StoppedLine({ batch, mine }: { batch: StoppedBatch; mine: boolean }) {
  const t = useTranslations("product");
  return (
    <StateLine
      tone={mine ? "attention" : "info"}
      action={
        mine && stopFixedInWays(batch.why) ? (
          <Button size="small" variant="outlined" href="/settings/atuacao#team-filing-ways">
            {t("filing-batches-why-fix")}
          </Button>
        ) : undefined
      }
    >
      {t("filing-batches-stopped", { system: batch.systemName, why: t(`filing-batches-why-${stopReason(batch.why)}`) })}
    </StateLine>
  );
}

function BatchLine({
  batch,
  viewerId,
  onChanged,
  onStopped,
}: {
  batch: BatchView;
  viewerId: string;
  onChanged: () => void;
  /** The batch was stopped here: the card says it, since this line leaves with it. */
  onStopped: () => void;
}) {
  const t = useTranslations("product");
  // What the person just gave here, said at once: the turn the screen reads next says the rest.
  const [said, say] = useSaid();
  const turn = batchTurn(batch, viewerId);
  const counts = batchCounts(batch);
  const held = heldSubmission(batch);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const [screen, setScreen] = useState<string | null>(null);

  const words = TURN[turn];
  const kindKey = CODE_KIND_KEY[batch.codeKind === "email" ? "email" : "app"];
  const head = t("filing-batches-head", {
    system: batch.systemName,
    count: counts.total,
    way: t(WAY_KEY[batch.way]),
    person: batch.personName,
  });

  async function sendCode() {
    setError(null);
    setBusy(true);
    try {
      const given = await giveBatchCode(batch.id, code);
      setCode("");
      if (!given.ok) return setError(t(batchErrorKey(given.code)));
      say(t("filing-batches-code-sent", { system: batch.systemName, time: clock(Date.now()) }));
      onChanged();
    } catch {
      setError(t("filing-batches-error"));
    } finally {
      setBusy(false);
    }
  }

  async function confirmFiling() {
    if (!held) return;
    setError(null);
    setBusy(true);
    try {
      const confirmed = await confirmFilingSubmission(held.id);
      if (!confirmed.ok) return setError(t(batchErrorKey(confirmed.code)));
      say(t("filing-batches-confirmed", { system: batch.systemName, time: clock(Date.now()) }));
      onChanged();
    } catch {
      setError(t("filing-batches-error"));
    } finally {
      setBusy(false);
    }
  }

  async function showScreen() {
    if (!held) return;
    const link = await openBatchSummary(held.id);
    if (link.ok && link.value) setScreen(link.value);
    else setError(t("filing-batches-error-no_screen"));
  }

  return (
    <Box className="border-grey-100 flex flex-col gap-2 rounded-lg border p-4">
      <Typography variant="subtitle2">{head}</Typography>

      {said ? (
        <Box role="status">
          <StateLine tone="done">{said}</StateLine>
        </Box>
      ) : null}

      <StateLine tone={words.tone}>
        {t(words.key, {
          system: batch.systemName,
          person: batch.personName,
          filed: counts.filed,
          total: counts.total,
          kind: t(kindKey),
        })}
      </StateLine>

      {turn === "code_mine" && !said ? (
        <Box className="flex flex-row flex-wrap items-end gap-3">
          <TextField
            variant="standard"
            label={t("filing-batches-code-label")}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\s+/g, "").slice(0, 12))}
            slotProps={{ htmlInput: { inputMode: "numeric", autoComplete: "one-time-code" } }}
            disabled={busy}
          />
          <Button variant="contained" onClick={() => void sendCode()} disabled={busy || code.length < 4}>
            {t("filing-batches-code-send")}
          </Button>
        </Box>
      ) : null}

      {turn === "confirm_mine" && !said ? (
        <Box className="flex flex-row flex-wrap items-center gap-2">
          {held?.summaryFileId ? (
            <Button variant="text" onClick={() => void showScreen()} disabled={busy}>
              {t("filing-batches-see-screen")}
            </Button>
          ) : null}
          <Button variant="contained" onClick={() => void confirmFiling()} disabled={busy}>
            {t("filing-batches-confirm")}
          </Button>
        </Box>
      ) : null}

      {counts.unknown > 0 ? (
        <StateLine tone="attention">
          {t("filing-batches-unknown", { count: counts.unknown, system: batch.systemName })}
        </StateLine>
      ) : null}
      {counts.filed > 0 && turn === "one_files" ? null : counts.filed > 0 ? (
        <StateLine tone="done">{t("filing-batches-filed", { count: counts.filed })}</StateLine>
      ) : null}

      <Box className="flex flex-row flex-wrap gap-1">
        <Button size="small" variant="text" color="grey" onClick={() => setStopping(true)} disabled={busy}>
          {t("filing-batches-stop")}
        </Button>
      </Box>

      {error ? (
        <Alert severity="error" className="neutral bg-background-paper/60!" onClose={() => setError(null)}>
          {error}
        </Alert>
      ) : null}

      {stopping ? (
        <ConfirmActionDialog
          title={t("filing-batches-stop-title", { system: batch.systemName })}
          consequences={[t("filing-batches-stop-consequence-1"), t("filing-batches-stop-consequence-2")]}
          confirmLabel={t("filing-batches-stop")}
          // The stop records its own audit event (`stop_filing_batch`): a reason asked here was thrown away.
          requireReason={false}
          tone="warning"
          onConfirm={async () => {
            const stopped = await stopFilingBatch(batch.id);
            if (!stopped.ok) return t(batchErrorKey(stopped.code));
            onStopped();
            onChanged();
            return null;
          }}
          onClose={() => setStopping(false)}
        />
      ) : null}

      <Dialog open={screen !== null} onClose={() => setScreen(null)} maxWidth="lg" fullWidth>
        <DialogTitle>{t("filing-batches-screen-title", { system: batch.systemName })}</DialogTitle>
        <DialogContent>
          {screen ? (
            <img src={screen} alt={t("filing-batches-screen-alt", { system: batch.systemName })} className="w-full" />
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setScreen(null)}>{t("filing-ways-term-close")}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
