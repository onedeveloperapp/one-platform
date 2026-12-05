"use client";

import { toldKey } from "./meeting-decide";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Box, Button, FormControlLabel, MenuItem, Radio, RadioGroup, TextField, Typography } from "@mui/material";

import OutcomeDialog from "@/components/product/outcome-dialog";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import { useUnsavedGuard } from "@/components/product/unsaved-guard";
import NiCalendarClock from "@/icons/nexture/ni-calendar-clock";
import { bookMeeting, lawyerFreeTimes, type MeetingTold } from "@/lib/conversations/meeting-actions";
import { type MeetingTime, type MeetingView, momentWords, timeLabel } from "@/lib/conversations/meetings";

const ERROR_KEY: Record<string, string> = {
  busy: "meeting-book-error-busy",
  invalid_time: "meeting-book-error-time",
  not_lawyer: "meeting-book-error-lawyer",
  not_open: "meeting-book-error-open",
  not_allowed_in_support_session: "meeting-error-support",
};

/** The value of the choice that is a moment typed, not one of the free times. */
const TYPED = "typed";

/**
 * "Marcar horário" (0350): a person sets the time the client agreed on, when ONE could not (the client asked another
 * time, or no lawyer had a free one): a lawyer of the firm, one of their free times or another moment free in their
 * Agenda. ONE confirms it to the client in the conversation and tells the lawyer.
 */
export default function MeetingBookPanel({
  meeting,
  client,
  lawyers,
  onClose,
  onDone,
}: {
  /** The ask the client left to a person. */
  meeting: MeetingView;
  /** The client's first name. */
  client: string;
  /** The lawyers and partners of the firm, as the choice of who meets. */
  lawyers: { id: string; name: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("product");
  const [lawyer, setLawyer] = useState(meeting.lawyerId ?? lawyers[0]?.id ?? "");
  const [times, setTimes] = useState<MeetingTime[] | null | "loading">("loading");
  const [chosen, setChosen] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<{ when: string; lawyer: string; told: MeetingTold } | null>(null);
  const guard = useUnsavedGuard({ lawyer, chosen, typed }, onClose, { busy });

  useEffect(() => {
    if (!lawyer) {
      setTimes([]);
      return;
    }
    let live = true;
    setTimes("loading");
    setChosen("");
    void lawyerFreeTimes(lawyer)
      .catch(() => null)
      .then((found) => {
        if (live) setTimes(found);
      });
    return () => {
      live = false;
    };
  }, [lawyer]);

  const submit = async () => {
    const startsAt = chosen === TYPED ? (typed ? new Date(typed).toISOString() : "") : chosen;
    if (!lawyer || !startsAt) {
      setProblem("meeting-book-choose");
      return;
    }
    setBusy(true);
    setProblem(null);
    const answer = await bookMeeting(meeting.id, lawyer, startsAt).catch(() => null);
    setBusy(false);
    if (!answer?.ok) {
      setProblem(ERROR_KEY[answer?.code ?? ""] ?? "meeting-error");
      return;
    }
    setDone({
      when: momentWords(startsAt),
      lawyer: lawyers.find((person) => person.id === lawyer)?.name ?? "",
      told: answer.told,
    });
  };

  if (done) {
    const told = toldKey(done.told);
    return (
      <OutcomeDialog
        open
        title={t("meeting-booked-title")}
        lines={[
          {
            key: "when",
            icon: <NiCalendarClock size="small" />,
            text: t("meeting-booked-line", { when: done.when, lawyer: done.lawyer }),
          },
          ...(told ? [{ key: "told", icon: <NiCalendarClock size="small" />, text: t(told, { name: client }) }] : []),
        ]}
        closeLabel={t("meeting-done-ok")}
        onClose={onDone}
      />
    );
  }

  return (
    <>
      <SidePanel
        onClose={guard.close}
        closeLabel={t("close")}
        title={t("meeting-book-title", { name: client })}
        description={meeting.subject ? t("meeting-book-subject", { subject: meeting.subject }) : undefined}
        icon={<NiCalendarClock size="medium" />}
        busy={busy}
        onSubmit={() => void submit()}
        actions={
          <>
            <Button type="submit" variant="contained" disabled={busy}>
              {t(busy ? "meeting-booking" : "meeting-book-save")}
            </Button>
            <Button variant="text" color="grey" onClick={guard.close} disabled={busy}>
              {t("cancel")}
            </Button>
          </>
        }
      >
        <Box className="flex flex-col gap-4">
          <TextField
            select
            label={t("meeting-book-lawyer")}
            value={lawyer}
            onChange={(event) => setLawyer(event.target.value)}
          >
            {lawyers.map((person) => (
              <MenuItem key={person.id} value={person.id}>
                {person.name}
              </MenuItem>
            ))}
          </TextField>
          <Box component="fieldset" className="border-grey-100 m-0 flex flex-col gap-1 rounded-xl border p-3">
            <Typography component="legend" variant="subtitle2" className="px-1">
              {t("meeting-book-times")}
            </Typography>
            {times === "loading" ? (
              <StateLine tone="waiting">{t("meeting-book-times-loading")}</StateLine>
            ) : times === null ? (
              <StateLine tone="failed">{t("meeting-book-times-error")}</StateLine>
            ) : times.length === 0 ? (
              <StateLine tone="info">{t("meeting-book-times-none")}</StateLine>
            ) : null}
            <RadioGroup
              value={chosen}
              onChange={(event) => {
                setChosen(event.target.value);
                setProblem(null);
              }}
            >
              {(Array.isArray(times) ? times : []).map((time) => (
                <FormControlLabel
                  key={time.startsAt}
                  value={time.startsAt}
                  control={<Radio size="small" />}
                  label={timeLabel(time.startsAt)}
                />
              ))}
              <FormControlLabel value={TYPED} control={<Radio size="small" />} label={t("meeting-book-other")} />
            </RadioGroup>
            {chosen === TYPED ? (
              <TextField
                type="datetime-local"
                label={t("meeting-book-other-when")}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 900 } }}
              />
            ) : null}
          </Box>
          {problem ? (
            <Box role="alert">
              <StateLine tone="failed">{t(problem)}</StateLine>
            </Box>
          ) : null}
        </Box>
      </SidePanel>
      {guard.dialog}
    </>
  );
}
