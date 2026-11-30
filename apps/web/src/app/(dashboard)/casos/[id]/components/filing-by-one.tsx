"use client";

import type { CaseFiling } from "../case-types";
import { useCaseAction } from "./case-action";
import { onScreen } from "./filing-by-one-rules";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from "@mui/material";

import FilingApproveDialog from "@/components/firm/filing-approve-dialog";
import FilingChoiceDialog from "@/components/firm/filing-choice-dialog";
import StateLine from "@/components/product/state-line";
import { caseErrorKey } from "@/lib/cases/cases";
import type { FilingBatchState } from "@/lib/cases/filing-facts";
import { confirmFilingSubmission, giveBatchCode, openBatchSummary } from "@/lib/filing-ways/actions";
import { batchErrorKey, batchTurn } from "@/lib/filing-ways/batches";
import { type ScreenFilingFacts, screenStanding, waysOffered } from "@/lib/filing-ways/ways";

/**
 * What ONE does with the filing of a package itself (migration 0101): it
 * files the lawsuit through the court's own channel (or the test court of a
 * test case), and says where that stands: about to go, going, tried again
 * after the court did not answer, filed, refused with the court's reason,
 * failed, or sent with no answer to read (it may be in the court already, so
 * a lawyer looks before it goes again). Where the firm keeps the filing to a
 * lawyer, the lawyer asks ONE here. Where the court has no channel but ONE
 * files on its screen (0264), a lawyer hands the package to ONE in a batch
 * on /protocolo, and the card says where that batch stands: waiting, going,
 * or held at the court's summary for the lawyer's word; before any batch, it
 * says whose turn it is for ONE to file it there (`screenStanding`): who
 * decides for the firm choosing the firm's way, a lawyer of the lawsuit
 * choosing theirs at that system (both in place, `FilingChoiceDialog`), or
 * a lawyer handing it to ONE in a batch. Nothing is shown where ONE does not
 * file the package: the lawyer's own way stays as it was.
 *
 * What the lawyer does for ONE's filing on a court's screen is done here, on
 * the case, never on another page (the audit of /protocolo, 2026-11-30, where
 * "Ver em Protocolo" sent the lawyer away for each of them): approving the
 * batch of this action (`FilingApproveDialog`), typing the code the court
 * asked, and confirming ONE's first filing in a system at the court's summary
 * (`BatchTurnLine`). Only a batch held for another case's filing leads to
 * /protocolo, where that one is.
 */

const time = (iso: string | null): string =>
  iso
    ? new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(
        new Date(iso),
      )
    : "";

/** A moment of another day as the card says it: "29/11 às 10:32". */
const dayAndTime = (iso: string): string => {
  const at = new Date(iso);
  const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
  return `${day.format(at)} às ${time(iso)}`;
};

export default function FilingByOne({
  filing,
  systemName,
  mayAct,
  mayDecide,
  busy,
  nameOf,
  onRequest,
  onRetry,
  onChanged,
}: {
  filing: CaseFiling;
  /** The court's system, as the card names it. */
  systemName: string;
  /** A partner or a lawyer, writing (never a support visit). */
  mayAct: boolean;
  /** Who decides for the firm, writing: the firm's way is theirs to choose. */
  mayDecide: boolean;
  busy: boolean;
  /** A person of the firm by their id, in words. */
  nameOf: (id: string) => string;
  onRequest: () => void;
  onRetry: (notInCourt: boolean) => void;
  /** A way to file chosen here: the case is read again. */
  onChanged: () => void;
}) {
  const t = useTranslations("product");
  const byOne = filing.byOne;
  if (!byOne) return null;
  const sub = byOne.submission;
  const where =
    byOne.channel === "test_court" || sub?.channel === "test_court" ? t("filing-one-test-court") : systemName;

  if (sub?.status === "filed") {
    // The number read at the DJEN, of a filing whose answer ONE never read (0313); a protocol the court gave, when it
    // gave one, never an empty one.
    const said =
      filing.status === "filed"
        ? sub.error === "number_from_djen"
          ? t("filing-one-filed-djen", { system: where })
          : sub.error === "number_from_lookup"
            ? t("filing-one-filed-lookup", { system: where })
            : sub.protocol
              ? t("filing-one-filed", { system: where, protocol: sub.protocol })
              : t("filing-one-filed-no-protocol", { system: where })
        : sub.protocol
          ? t("filing-one-filed-unnumbered", { system: where, protocol: sub.protocol })
          : t("filing-one-filed-unnumbered-no-protocol", { system: where });
    return <StateLine tone="done">{[said, t("filing-one-may-err", { system: where })].join(" ")}</StateLine>;
  }
  if (filing.status !== "ready") return null;

  if (sub?.status === "refused" || sub?.status === "failed" || sub?.status === "unknown") {
    const words =
      sub.status === "refused"
        ? t("filing-one-refused", { system: where, message: sub.message ?? t("filing-one-no-reason") })
        : sub.status === "failed"
          ? t("filing-one-failed", { system: where })
          : t("filing-one-unknown", { system: where });
    // Where a lookup in the court's system by a lawyer's extension stands (0314), or that one will be made there.
    const lookup = sub.status === "unknown" ? (byOne.lookup ?? null) : null;
    const looks = sub.status === "unknown" && (byOne.screen?.ways ?? []).includes("extension");
    const lookupLine =
      lookup?.status === "working" ? (
        <StateLine tone="waiting">{t("filing-one-lookup-working", { system: where })}</StateLine>
      ) : lookup?.status === "not_found" ? (
        <StateLine tone="attention">
          {t("filing-one-lookup-not-found", { system: where, when: dayAndTime(lookup.at) })}
        </StateLine>
      ) : lookup?.status === "unclear" ? (
        <StateLine tone="attention">
          {t("filing-one-lookup-unclear", { system: where, when: dayAndTime(lookup.at) })}
        </StateLine>
      ) : looks ? (
        // The viewer's own extension, where they are a lawyer of the lawsuit (0317): what it needs, or what it does.
        byOne.extension === "none" ? (
          <StateLine tone="attention">{t("filing-one-lookup-install", { system: where })}</StateLine>
        ) : byOne.extension === "outdated" ? (
          <StateLine tone="attention">{t("filing-one-lookup-update", { system: where })}</StateLine>
        ) : byOne.extension === "ready" ? (
          <StateLine tone="info">{t("filing-one-lookup-mine", { system: where })}</StateLine>
        ) : (
          <StateLine tone="info">{t("filing-one-lookup-ahead", { system: where })}</StateLine>
        )
      ) : null;
    return (
      <Box className="flex flex-col gap-2">
        <StateLine tone={sub.status === "unknown" ? "attention" : "failed"}>{words}</StateLine>
        {lookupLine}
        {mayAct ? (
          <Box className="flex flex-wrap gap-2">
            <Button variant="outlined" size="small" disabled={busy} onClick={() => onRetry(sub.status === "unknown")}>
              {sub.status === "unknown"
                ? t("filing-one-unknown-action", { system: where })
                : t("filing-one-retry-action")}
            </Button>
          </Box>
        ) : null}
      </Box>
    );
  }

  // Something holds the package before ONE took it (what holds its case, built for the lawsuit as it was, a contact
  // the court's screen asks, 0288): the card says what above, and ONE's way waits until it is put right.
  if (
    !sub &&
    (filing.blocker !== null ||
      Boolean(filing.held) ||
      byOne.blocker === "package_outdated" ||
      byOne.blocker === "contact_missing")
  ) {
    return null;
  }

  // A lawyer's batch on the court's screen: whose turn it is there, answered here (0316). Where the batch could not be
  // read, the line says where the filing stands and where its batch is followed.
  const toBatches = (
    <Button variant="outlined" color="grey" size="small" href="/protocolo" LinkComponent={Link}>
      {t("filing-one-see-protocol")}
    </Button>
  );
  if (
    sub &&
    onScreen(sub.channel) &&
    (sub.status === "owed" || sub.status === "claimed" || sub.status === "confirming")
  ) {
    if (byOne.batch) {
      return (
        <BatchTurnLine
          proceedingId={filing.proceedingId}
          submission={{ id: sub.id, status: sub.status }}
          batch={byOne.batch}
          system={where}
          viewerId={byOne.screen?.viewerId ?? null}
          mayAct={mayAct}
          busy={busy}
          nameOf={nameOf}
          toBatches={toBatches}
        />
      );
    }
    if (sub.status === "owed" || sub.status === "confirming") {
      return (
        <StateLine tone={sub.status === "confirming" ? "attention" : "waiting"} action={toBatches}>
          {sub.status === "confirming"
            ? t("filing-one-screen-confirming", { system: where })
            : t("filing-one-screen-owed", { system: where })}
        </StateLine>
      );
    }
  }

  if (sub && (sub.status === "owed" || sub.status === "claimed" || sub.status === "sending")) {
    return (
      <StateLine tone="waiting">
        {sub.status === "owed" && sub.attempts > 0 && sub.retryAfter
          ? t("filing-one-retry", { system: where, time: time(sub.retryAfter) })
          : sub.status === "owed"
            ? t("filing-one-soon", { system: where })
            : t("filing-one-sending", { system: where })}
      </StateLine>
    );
  }

  // No channel of the court, and its screen is one ONE files on: whose turn it is for ONE to file it there.
  if (!sub && !byOne.channel && byOne.blocker === "no_channel" && byOne.screen && byOne.screen.ways.length > 0) {
    return (
      <ScreenLine
        screen={byOne.screen}
        packageId={filing.id}
        signs={filing.signature.viewerSigns}
        mayAct={mayAct}
        mayDecide={mayDecide}
        busy={busy}
        nameOf={nameOf}
        onChanged={onChanged}
      />
    );
  }
  if (!byOne.channel || byOne.blocker === "no_channel" || byOne.blocker === "court_codes_missing") {
    return <StateLine tone="info">{t("filing-one-no-channel", { system: where })}</StateLine>;
  }
  if (byOne.blocker === "awaits_lawyer") {
    return (
      <StateLine
        tone="attention"
        action={
          mayAct ? (
            <Button variant="contained" size="small" disabled={busy} onClick={onRequest}>
              {t("filing-one-request")}
            </Button>
          ) : undefined
        }
      >
        {t("filing-one-awaits", { system: where })}
      </StateLine>
    );
  }
  // What only the firm puts right before ONE can file it: a lawyer who signs, the company of the case.
  if (byOne.blocker === "no_signer" || byOne.blocker === "no_airline") {
    return <StateLine tone="attention">{t(caseErrorKey(byOne.blocker))}</StateLine>;
  }
  if (byOne.blocker === "not_signed") {
    return <StateLine tone="waiting">{t("filing-one-after-signature", { system: where })}</StateLine>;
  }
  if (byOne.blocker === null) {
    return <StateLine tone="waiting">{t("filing-one-soon", { system: where })}</StateLine>;
  }
  return null;
}

/**
 * Whose turn it is for ONE to file a package on its court's screen (the owner's test of 2026-11-23, where the card
 * showed only the steps by hand): the choice that is missing, made in place by whom it belongs to (the firm's way by
 * who decides for the firm, a lawyer's at that system by the lawyer), or the batch a lawyer of the lawsuit approves,
 * here, for this action (0316: it was "Ver em Protocolo"); a colleague reads whose it is. A lawyer who chose may change their way here before anything goes
 * (the owner, 2026-11-24, "Trocar a forma"): beside the batch to approve, or, filing by hand where ONE could file it,
 * on a line that says so. Filed by hand as the firm chose: nothing.
 */
function ScreenLine({
  screen,
  packageId,
  signs,
  mayAct,
  mayDecide,
  busy,
  nameOf,
  onChanged,
}: {
  screen: ScreenFilingFacts;
  /** The package this action goes in, which the lawyer hands ONE here. */
  packageId: string;
  /** The person reading signs the lawsuit. */
  signs: boolean;
  mayAct: boolean;
  mayDecide: boolean;
  busy: boolean;
  nameOf: (id: string) => string;
  onChanged: () => void;
}) {
  const t = useTranslations("product");
  const standing = screenStanding(screen);
  // The batch of this action, approved here with the second factor (0316).
  const [approving, setApproving] = useState(false);
  // The bell's ask of the lawyer's access (0304) brings their choice in front (`?acesso=<system>`), to a lawyer whose
  // choice it is: when the case opens with it, and when it arrives while the case is open (the bell's notice clicked
  // on this very case): a page is never mounted again for a new query, so the ask is followed, not read once.
  const askedHere =
    useSearchParams()?.get("acesso") === screen.key &&
    mayAct &&
    standing?.kind === "choose" &&
    Boolean(screen.viewerId) &&
    standing.lawyers.includes(screen.viewerId ?? "");
  const [choosing, setChoosing] = useState(askedHere);
  const [wasAsked, setWasAsked] = useState(askedHere);
  if (askedHere !== wasAsked) {
    setWasAsked(askedHere);
    if (askedHere) setChoosing(true);
  }
  // The choice made or set aside: the ask leaves the address, so coming back does not reopen it and the bell's link
  // opens it again.
  const closeChoice = () => {
    setChoosing(false);
    const url = new URL(window.location.href);
    if (!url.searchParams.has("acesso")) return;
    url.searchParams.delete("acesso");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  };
  if (!standing) return null;

  const system = screen.name;
  // The ways the firm's way leaves the lawyers at this system: by hand alone leaves nothing to change.
  const offered = waysOffered(
    { ways: screen.ways.filter((way): way is "browser" | "extension" => way === "browser" || way === "extension") },
    screen.firmWay,
  );
  const dialog = choosing ? (
    <FilingChoiceDialog systemKey={screen.key} signs={signs} onClose={closeChoice} onSaved={onChanged} />
  ) : null;
  const changeButton = (
    <Button variant="text" color="grey" size="small" disabled={busy} onClick={() => setChoosing(true)}>
      {t("filing-one-screen-change")}
    </Button>
  );
  const viewerWay = screen.lawyers.find((lawyer) => lawyer.userId === screen.viewerId)?.way ?? null;
  if (standing.kind === "hand") {
    // The lawyer chose to file by hand where ONE could file it: they may change it before filing.
    return mayAct && viewerWay === "hand" && offered.length > 1 ? (
      <>
        <StateLine tone="info" action={changeButton}>
          {t("filing-one-screen-hand-mine", { system })}
        </StateLine>
        {dialog}
      </>
    ) : null;
  }
  const mine = (ids: string[]) => Boolean(screen.viewerId) && ids.includes(screen.viewerId ?? "");
  // Any one of them may do it: "Ana", "Ana ou Caio".
  const who = (ids: string[]) =>
    new Intl.ListFormat("pt-BR", { type: "disjunction" }).format(ids.map(nameOf).filter((name) => name !== "")) ||
    t("filing-one-screen-someone");
  const chooseHere = (text: string) => (
    <>
      <StateLine
        tone="attention"
        action={
          <Button variant="contained" size="small" disabled={busy} onClick={() => setChoosing(true)}>
            {t("filing-one-screen-choose-action")}
          </Button>
        }
      >
        {text}
      </StateLine>
      {dialog}
    </>
  );

  if (standing.kind === "firm_unchosen") {
    return mayDecide ? (
      chooseHere(t("filing-one-screen-firm-mine", { system }))
    ) : (
      <StateLine tone="info">{t("filing-one-screen-firm", { system })}</StateLine>
    );
  }
  if (standing.kind === "choose") {
    return mayAct && mine(standing.lawyers) ? (
      chooseHere(t("filing-one-screen-choose-mine", { system }))
    ) : (
      <StateLine tone="info">{t("filing-one-screen-choose", { system, who: who(standing.lawyers) })}</StateLine>
    );
  }
  // The way the lawyer files there, which the batch goes by: what the database files by (0264).
  const approveWay =
    (viewerWay === "browser" || viewerWay === "extension") && offered.includes(viewerWay) ? viewerWay : null;
  return mayAct && mine(standing.lawyers) && approveWay ? (
    <>
      <StateLine
        tone="attention"
        action={
          <Box className="flex flex-wrap items-center gap-1">
            {changeButton}
            <Button variant="contained" size="small" disabled={busy} onClick={() => setApproving(true)}>
              {t("filing-one-screen-approve")}
            </Button>
          </Box>
        }
      >
        {t("filing-one-screen-batch-mine", { system })}
      </StateLine>
      {dialog}
      {approving ? (
        <FilingApproveDialog
          systemKey={screen.key}
          systemName={system}
          way={approveWay}
          packages={[{ id: packageId, label: "" }]}
          onClose={() => setApproving(false)}
          onApproved={onChanged}
        />
      ) : null}
    </>
  ) : (
    <StateLine tone="info">{t("filing-one-screen-batch", { system, who: who(standing.lawyers) })}</StateLine>
  );
}

/**
 * Whose turn the batch of this action is on the court's screen (0264), said on the case and answered here (the audit of
 * /protocolo, 2026-11-30): the code the court asked, typed by the batch's lawyer; ONE's first filing in a system held
 * at the court's summary, looked at and confirmed by them; their extension awaited; or ONE at work. A colleague reads
 * whose turn it is. Each write goes through the case's one action at a time (`useCaseAction`): its button says "Feito"
 * once written, and the card says what came of it.
 */
function BatchTurnLine({
  proceedingId,
  submission,
  batch,
  system,
  viewerId,
  mayAct,
  busy,
  nameOf,
  toBatches,
}: {
  proceedingId: string;
  submission: { id: string; status: "owed" | "claimed" | "confirming" };
  batch: FilingBatchState;
  system: string;
  viewerId: string | null;
  mayAct: boolean;
  busy: boolean;
  nameOf: (id: string) => string;
  /** Where the batch is followed: for a batch held at another case's filing, the place that one is confirmed. */
  toBatches: React.ReactNode;
}) {
  const t = useTranslations("product");
  const action = useCaseAction("filing");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [screen, setScreen] = useState<string | null>(null);
  // Only the batch's own lawyer, writing, answers it: anybody else reads whose turn it is.
  const turn = batchTurn(batch, mayAct && viewerId ? viewerId : "");
  const person = (batch.personId ? nameOf(batch.personId) : "") || t("filing-one-screen-someone");
  const kindKey = batch.codeKind === "email" ? "filing-batches-code-email" : "filing-batches-code-app";
  const kind = t(kindKey);
  const keyOf = (what: "code" | "confirm") => `${proceedingId}:batch-${what}`;
  const words = {
    code: {
      doing: t("case-action-filing-code-doing"),
      done: t("case-action-filing-code-done"),
      failed: t("case-action-filing-failed"),
    },
    confirm: {
      doing: t("case-action-filing-confirm-doing"),
      done: t("case-action-filing-confirm-done"),
      failed: t("case-action-filing-failed"),
    },
  };

  const answer = (what: "code" | "confirm") => {
    setError(null);
    void action.run(keyOf(what), words[what], async () => {
      try {
        const done =
          what === "code" ? await giveBatchCode(batch.id, code) : await confirmFilingSubmission(submission.id);
        if (!done.ok) {
          setError(t(batchErrorKey(done.code)));
          return false;
        }
        if (what === "code") setCode("");
        return true;
      } catch {
        setError(t("filing-batches-error"));
        return false;
      }
    });
  };

  async function showScreen() {
    const link = await openBatchSummary(submission.id).catch(() => null);
    if (link?.ok && link.value) setScreen(link.value);
    else setError(t("filing-batches-error-no_screen"));
  }

  const problem = error ? (
    <Alert severity="error" className="neutral bg-background-paper/60!" onClose={() => setError(null)}>
      {error}
    </Alert>
  ) : null;

  if (turn === "code_mine") {
    return (
      <Box className="flex flex-col gap-2">
        <StateLine tone="attention">{t("filing-batches-turn-code-mine", { system, kind })}</StateLine>
        <Box className="flex flex-row flex-wrap items-end gap-3">
          <TextField
            variant="standard"
            label={t("filing-batches-code-label")}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\s+/g, "").slice(0, 12))}
            slotProps={{ htmlInput: { inputMode: "numeric", autoComplete: "one-time-code" } }}
            disabled={busy}
          />
          <Button variant="contained" size="small" onClick={() => answer("code")} disabled={busy || code.length < 4}>
            {action.label(keyOf("code"), t("case-action-filing-code-button-doing"), t("filing-batches-code-send"))}
          </Button>
        </Box>
        {problem}
      </Box>
    );
  }
  if (turn === "confirm_mine" && submission.status === "confirming") {
    return (
      <Box className="flex flex-col gap-2">
        <StateLine tone="attention">{t("filing-batches-turn-confirm-mine", { system })}</StateLine>
        <Box className="flex flex-row flex-wrap items-center gap-2">
          {batch.summaryFileId ? (
            <Button variant="outlined" color="grey" size="small" onClick={() => void showScreen()}>
              {t("filing-batches-see-screen")}
            </Button>
          ) : null}
          <Button variant="contained" size="small" onClick={() => answer("confirm")} disabled={busy}>
            {action.label(keyOf("confirm"), t("case-action-filing-confirm-button-doing"), t("filing-batches-confirm"))}
          </Button>
        </Box>
        {problem}
        <Dialog open={screen !== null} onClose={() => setScreen(null)} maxWidth="lg" fullWidth>
          <DialogTitle>{t("filing-batches-screen-title", { system })}</DialogTitle>
          <DialogContent>
            {screen ? <img src={screen} alt={t("filing-batches-screen-alt", { system })} className="w-full" /> : null}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setScreen(null)}>{t("filing-ways-term-close")}</Button>
          </DialogActions>
        </Dialog>
      </Box>
    );
  }
  if (turn === "confirm_mine") {
    // The batch stopped at another case's filing: that one is confirmed where it is, and this one goes after it.
    return (
      <StateLine tone="waiting" action={toBatches}>
        {t("filing-one-batch-held-elsewhere-mine", { system })}
      </StateLine>
    );
  }
  if (turn === "code_theirs") {
    return <StateLine tone="waiting">{t("filing-batches-turn-code-theirs", { system, person })}</StateLine>;
  }
  if (turn === "confirm_theirs") {
    return <StateLine tone="waiting">{t("filing-batches-turn-confirm-theirs", { system, person })}</StateLine>;
  }
  if (turn === "extension_mine") {
    return <StateLine tone="attention">{t("filing-batches-turn-extension-mine", { system })}</StateLine>;
  }
  if (turn === "extension_theirs") {
    return <StateLine tone="waiting">{t("filing-batches-turn-extension-theirs", { system, person })}</StateLine>;
  }
  return (
    <StateLine tone="waiting">
      {submission.status === "claimed" ? t("filing-one-sending", { system }) : t("filing-one-screen-owed", { system })}
    </StateLine>
  );
}
