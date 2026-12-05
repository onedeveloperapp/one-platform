"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Radio,
  RadioGroup,
  TextField,
  Typography,
} from "@mui/material";

import OutcomeDialog, { type OutcomeLine } from "@/components/product/outcome-dialog";
import StateLine from "@/components/product/state-line";
import NiCalendarClock from "@/icons/nexture/ni-calendar-clock";
import NiCheckSquare from "@/icons/nexture/ni-check-square";
import NiPause from "@/icons/nexture/ni-pause";
import NiPlay from "@/icons/nexture/ni-play";
import { decideMeeting, type MeetingDecision, type MeetingTold } from "@/lib/conversations/meeting-actions";
import { type MeetingView, momentWords } from "@/lib/conversations/meetings";

/** The codes a decision may answer, as the dialog says them. */
const ERROR_KEY: Record<string, string> = {
  not_yet: "meeting-error-not-yet",
  already_decided: "meeting-error-decided",
  not_scheduled: "meeting-error-not-scheduled",
  reason_required: "meeting-decide-error-reason",
  no_case: "meeting-error-no-case",
  not_allowed_in_support_session: "meeting-error-support",
};

/** What ONE told the client, as a line of the outcome. */
export function toldKey(told: MeetingTold): string | null {
  switch (told) {
    case "sent":
      return "meeting-told-sent";
    case "closed":
      return "meeting-told-closed";
    case "person":
      return "meeting-told-person";
    default:
      return null;
  }
}

/**
 * "Como o caso segue?" after a meeting with a client (0350, the canvas the owner agreed with on 2026-12-04): go on,
 * another meeting, the client did not come, or close the case with its reason. The choice is the lawyer's; ONE then
 * writes to the client, and the outcome says what changed and what ONE told them.
 */
export default function MeetingDecideDialog({
  meeting,
  client,
  onClose,
  onDone,
}: {
  meeting: MeetingView;
  /** The client's first name, as the outcome names them. */
  client: string;
  onClose: () => void;
  /** After the outcome was read: the screen reads itself again. */
  onDone: () => void;
}) {
  const t = useTranslations("product");
  const [choice, setChoice] = useState<MeetingDecision | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<{ outcome: MeetingDecision; told: MeetingTold } | null>(null);

  const choices: MeetingDecision[] = meeting.caseId
    ? ["seguir", "remarcar", "faltou", "encerrar"]
    : ["seguir", "remarcar", "faltou"];
  const when = meeting.startsAt ? momentWords(meeting.startsAt) : "";

  const submit = async () => {
    if (!choice) return;
    if (choice === "encerrar" && reason.trim().length < 8) {
      setProblem("meeting-decide-error-reason");
      return;
    }
    setBusy(true);
    setProblem(null);
    const answer = await decideMeeting(meeting.id, choice, choice === "encerrar" ? reason : null).catch(() => null);
    setBusy(false);
    if (!answer?.ok) {
      setProblem(ERROR_KEY[answer?.code ?? ""] ?? "meeting-error");
      return;
    }
    setDone({ outcome: choice, told: answer.told });
  };

  if (done) {
    const told = toldKey(done.told);
    const seq = meeting.caseSeq ?? 0;
    const lines: (OutcomeLine | null)[] = [
      done.outcome === "seguir" && meeting.caseId
        ? { key: "case", icon: <NiPlay size="small" />, text: t("meeting-done-resumed-line", { seq }) }
        : null,
      (done.outcome === "remarcar" || done.outcome === "faltou") && meeting.paused
        ? { key: "case", icon: <NiPause size="small" />, text: t("meeting-done-paused-line", { seq }) }
        : null,
      done.outcome === "encerrar"
        ? { key: "case", icon: <NiCheckSquare size="small" />, text: t("meeting-done-closed-line", { seq }) }
        : null,
      told ? { key: "told", icon: <NiCalendarClock size="small" />, text: t(told, { name: client }) } : null,
    ];
    return (
      <OutcomeDialog
        open
        title={t(`meeting-done-${done.outcome}-title`)}
        lines={lines.filter((line): line is OutcomeLine => line !== null)}
        closeLabel={t("meeting-done-ok")}
        onClose={onDone}
      />
    );
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="meeting-decide-title">
      <DialogTitle id="meeting-decide-title">{t("meeting-decide-title")}</DialogTitle>
      <DialogContent className="flex flex-col gap-3">
        <Typography variant="body2" className="text-text-secondary">
          {meeting.lawyer
            ? t("meeting-decide-what", { when, lawyer: meeting.lawyer })
            : t("meeting-decide-what-plain", { when })}
        </Typography>
        <RadioGroup
          value={choice ?? ""}
          onChange={(event) => {
            setChoice(event.target.value as MeetingDecision);
            setProblem(null);
          }}
        >
          {choices.map((item) => (
            <FormControlLabel
              key={item}
              value={item}
              className="items-start py-1"
              control={<Radio size="small" className="pt-0.5" />}
              label={
                <Box className="flex flex-col">
                  <Typography variant="body2" component="span" className="text-text-primary font-semibold">
                    {t(`meeting-decide-${item}`)}
                  </Typography>
                  <Typography variant="caption" component="span" className="text-text-secondary">
                    {t(`meeting-decide-${item}-hint`, { seq: meeting.caseSeq ?? 0 })}
                  </Typography>
                </Box>
              }
            />
          ))}
        </RadioGroup>
        {choice === "encerrar" ? (
          <TextField
            label={t("meeting-decide-reason")}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            multiline
            minRows={2}
            slotProps={{ htmlInput: { maxLength: 1000 } }}
          />
        ) : null}
        {problem ? (
          <Box role="alert">
            <StateLine tone="failed">{t(problem)}</StateLine>
          </Box>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button variant="text" color="grey" onClick={onClose} disabled={busy}>
          {t("cancel")}
        </Button>
        <Button variant="contained" onClick={() => void submit()} disabled={busy || !choice}>
          {t(busy ? "meeting-deciding" : "meeting-decide-confirm")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
