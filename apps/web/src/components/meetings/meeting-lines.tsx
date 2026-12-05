"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Box, Button, Typography } from "@mui/material";

import MeetingBookPanel from "@/components/meetings/meeting-book-panel";
import MeetingDecideDialog, { toldKey } from "@/components/meetings/meeting-decide";
import OutcomeDialog, { type OutcomeLine } from "@/components/product/outcome-dialog";
import StateLine from "@/components/product/state-line";
import NiCalendarClock from "@/icons/nexture/ni-calendar-clock";
import NiPause from "@/icons/nexture/ni-pause";
import NiPlay from "@/icons/nexture/ni-play";
import { agendaPlaceAddress } from "@/lib/agenda/calendars";
import { rescheduleMeeting, undoCasePause } from "@/lib/conversations/meeting-actions";
import { brasiliaDay, type ContactMeetings, type MeetingView, momentWords } from "@/lib/conversations/meetings";
import { formatDayBr } from "@flyee/rules/person";

/** Whether there is anything of a meeting to show: an ask, a meeting set or held, or a case paused until one. */
export const hasMeetings = (meetings: ContactMeetings): boolean =>
  Boolean(meetings.open || meetings.next) || meetings.undecided.length > 0 || meetings.paused.length > 0;

/**
 * The meetings of a client with a lawyer of the firm (0350, the canvas the owner agreed with on 2026-12-04), as the
 * contact's card and the case's card show them: what is owed first (a meeting held whose case waits for how it goes
 * on, a time a person agrees on), then the meeting set and the times waiting for the client's choice, then the cases
 * paused until a meeting, each with its one act.
 */
export default function MeetingLines({
  meetings,
  client,
  lawyers,
  writable,
  onChanged,
}: {
  meetings: ContactMeetings;
  /** The client's first name. */
  client: string;
  lawyers: { id: string; name: string }[];
  writable: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations("product");
  const [deciding, setDeciding] = useState<MeetingView | null>(null);
  const [booking, setBooking] = useState<MeetingView | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ title: string; lines: OutcomeLine[] } | null>(null);
  const { open, next, undecided, paused } = meetings;

  const reschedule = async (meeting: MeetingView) => {
    setBusy(true);
    setProblem(null);
    const answer = await rescheduleMeeting(meeting.id).catch(() => null);
    setBusy(false);
    if (!answer?.ok) {
      setProblem(answer?.code === "not_allowed_in_support_session" ? "meeting-error-support" : "meeting-error");
      return;
    }
    const told = toldKey(answer.told);
    setOutcome({
      title: t("meeting-moved-title"),
      lines: [
        {
          key: "stands",
          icon: <NiCalendarClock size="small" />,
          text: t("meeting-moved-line", { when: meeting.startsAt ? momentWords(meeting.startsAt) : "", name: client }),
        },
        ...(told ? [{ key: "told", icon: <NiCalendarClock size="small" />, text: t(told, { name: client }) }] : []),
      ],
    });
  };

  const undo = async (caseId: string, seq: number) => {
    setBusy(true);
    setProblem(null);
    const answer = await undoCasePause(caseId).catch(() => null);
    setBusy(false);
    if (!answer?.ok) {
      setProblem(answer?.code === "not_allowed_in_support_session" ? "meeting-error-support" : "meeting-error");
      return;
    }
    setOutcome({
      title: t("meeting-undone-title", { seq }),
      lines: [
        { key: "asks", icon: <NiPlay size="small" />, text: t("meeting-undone-asks") },
        { key: "stands", icon: <NiCalendarClock size="small" />, text: t("meeting-undone-stands") },
      ],
    });
  };

  const who = (meeting: MeetingView) => meeting.lawyer ?? t("meeting-lawyer-unnamed");

  return (
    <Box className="flex flex-col gap-2">
      {undecided.map((meeting) => (
        <Box key={meeting.id} className="flex flex-col gap-1">
          <StateLine tone="attention">
            {t("meeting-held", { when: meeting.startsAt ? momentWords(meeting.startsAt) : "", lawyer: who(meeting) })}
          </StateLine>
          {writable ? (
            <Box>
              <Button variant="contained" size="small" onClick={() => setDeciding(meeting)} disabled={busy}>
                {t("meeting-decide")}
              </Button>
            </Box>
          ) : null}
        </Box>
      ))}

      {open?.status === "to_person" ? (
        <Box className="flex flex-col gap-1">
          <StateLine tone="attention">{t("meeting-to-person", { name: client })}</StateLine>
          {writable ? (
            <Box>
              <Button variant="contained" size="small" onClick={() => setBooking(open)} disabled={busy}>
                {t("meeting-book")}
              </Button>
            </Box>
          ) : null}
        </Box>
      ) : open?.status === "offered" ? (
        <Box className="flex flex-col gap-1">
          <StateLine tone="waiting">{t("meeting-offered", { name: client, lawyer: who(open) })}</StateLine>
          {writable ? (
            <Box>
              <Button variant="text" size="small" onClick={() => setBooking(open)} disabled={busy}>
                {t("meeting-book")}
              </Button>
            </Box>
          ) : null}
        </Box>
      ) : null}

      {next?.startsAt ? (
        <Box className="flex flex-col gap-1">
          <StateLine tone="done">
            {next.how
              ? t("meeting-next", { when: momentWords(next.startsAt), lawyer: who(next), how: next.how })
              : t("meeting-next-plain", { when: momentWords(next.startsAt), lawyer: who(next) })}
          </StateLine>
          {next.subject ? (
            <Typography variant="caption" className="text-text-secondary">
              {t("meeting-subject", { subject: next.subject })}
            </Typography>
          ) : null}
          <Box className="flex flex-wrap gap-1">
            {writable && !open ? (
              <Button variant="text" size="small" onClick={() => void reschedule(next)} disabled={busy}>
                {t("meeting-reschedule")}
              </Button>
            ) : null}
            {/* The day of the meeting on the Agenda, its calendar "Reuniões" (0352). */}
            <Button
              variant="text"
              size="small"
              component={Link}
              href={agendaPlaceAddress(
                { mode: "dia", day: brasiliaDay(next.startsAt), calendarsOff: [], peopleOff: [], module: null },
                "",
              )}
            >
              {t("meeting-agenda")}
            </Button>
          </Box>
        </Box>
      ) : null}

      {paused.map((pause) => (
        <Box key={pause.caseId} className="flex flex-col gap-1">
          <StateLine tone="info">
            {t("meeting-paused", { seq: pause.seq, day: formatDayBr(pause.since.slice(0, 10)) ?? "" })}
          </StateLine>
          <Typography variant="caption" className="text-text-secondary">
            {t("meeting-paused-holds")}
          </Typography>
          {writable ? (
            <Box>
              <Button
                variant="text"
                size="small"
                startIcon={<NiPause size="small" />}
                onClick={() => void undo(pause.caseId, pause.seq)}
                disabled={busy}
                aria-label={t("meeting-undo-pause-of", { seq: pause.seq })}
              >
                {t("meeting-undo-pause")}
              </Button>
            </Box>
          ) : null}
        </Box>
      ))}

      {problem ? (
        <Box role="alert">
          <StateLine tone="failed">{t(problem)}</StateLine>
        </Box>
      ) : null}

      {deciding ? (
        <MeetingDecideDialog
          meeting={deciding}
          client={client}
          onClose={() => setDeciding(null)}
          onDone={() => {
            setDeciding(null);
            onChanged();
          }}
        />
      ) : null}
      {booking ? (
        <MeetingBookPanel
          meeting={booking}
          client={client}
          lawyers={lawyers}
          onClose={() => setBooking(null)}
          onDone={() => {
            setBooking(null);
            onChanged();
          }}
        />
      ) : null}
      <OutcomeDialog
        open={outcome !== null}
        title={outcome?.title ?? ""}
        lines={outcome?.lines ?? []}
        closeLabel={t("meeting-done-ok")}
        onClose={() => {
          setOutcome(null);
          onChanged();
        }}
      />
    </Box>
  );
}
