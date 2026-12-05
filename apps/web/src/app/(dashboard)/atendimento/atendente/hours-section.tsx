"use client";

import type { AttendantLawyer, MeetingMode } from "./attendant-state";
import {
  type DayEdit,
  dayProblem,
  editorWeek,
  hoursSummary,
  type HoursWords,
  MOST_SPANS_A_DAY,
  nextSpan,
  spansToSave,
} from "./meeting-hours";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  FormControlLabel,
  FormLabel,
  IconButton,
  MenuItem,
  Radio,
  RadioGroup,
  TextField,
  Typography,
} from "@mui/material";

import EmptyState from "@/components/product/empty-state";
import SectionTitle from "@/components/product/section-title";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import StatusChip from "@/components/product/status-chip";
import { useUnsavedGuard } from "@/components/product/unsaved-guard";
import IllustrationConfigure from "@/icons/illustrations/illustration-configure";
import NiCalendarClock from "@/icons/nexture/ni-calendar-clock";
import NiCross from "@/icons/nexture/ni-cross";
import NiPlus from "@/icons/nexture/ni-plus";
import { setMeetingHours } from "@/lib/conversations/attendant-actions";

const MINUTES = [15, 20, 30, 45, 60, 90] as const;
const GAPS = [0, 5, 10, 15, 20, 30, 45, 60] as const;

const SAVE_ERROR_KEY: Record<string, string> = {
  invalid_minutes: "attendant-hours-error-minutes",
  invalid_gap: "attendant-hours-error-gap",
  invalid_hours: "attendant-hours-error-hours",
  span_too_short: "attendant-hours-error-short",
  overlapping_hours: "attendant-hours-error-overlap",
  not_lawyer: "attendant-hours-error-not-lawyer",
  invalid_mode: "attendant-hours-error-mode",
  video_link_required: "attendant-hours-error-room",
  invalid_video_link: "attendant-hours-error-room-address",
  second_factor_required: "attendant-error-second-factor",
  not_allowed_in_support_session: "attendant-error-support",
  not_authorized: "attendant-error-not-authorized",
};

/** What a day typed wrong says. */
const DAY_PROBLEM_KEY: Record<"order" | "overlap" | "short", string> = {
  order: "attendant-hours-error-hours",
  overlap: "attendant-hours-error-overlap",
  short: "attendant-hours-error-short",
};

/** How a lawyer meets, as the panel offers it and `set_meeting_hours` takes it (`forma`, 0350). */
const MODES: readonly { mode: MeetingMode; forma: "ligacao" | "video" | "escritorio" }[] = [
  { mode: "call", forma: "ligacao" },
  { mode: "video", forma: "video" },
  { mode: "office", forma: "escritorio" },
];

/** A video room's address as `set_meeting_hours` takes it: https, with a host. */
const roomRight = (room: string) => /^https:\/\/\S+\.\S+$/.test(room.trim()) && room.trim().length <= 300;

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

/** The words of a week in one line, from the catalog. */
export function useHoursWords(): HoursWords {
  const t = useTranslations("product");
  return {
    day: (weekday) => t(`attendant-day-short-${weekday}`),
    through: (first, last) => t("attendant-hours-through", { first, last }),
    list: (items) =>
      items.length <= 1
        ? (items[0] ?? "")
        : t("attendant-hours-list", { head: items.slice(0, -1).join(", "), last: items.at(-1) ?? "" }),
    span: (from, to) => t("attendant-hours-span", { from, to }),
  };
}

/**
 * Each lawyer's hours for meetings (migration 0341): one line each, what the week is and whether the attendant may
 * offer a meeting with them. A lawyer changes their own; who manages the attendant changes anybody's.
 */
export default function HoursSection({
  lawyers,
  me,
  manages,
  supportVisit,
  office,
  officeAddress,
}: {
  lawyers: AttendantLawyer[] | null;
  me: string;
  manages: boolean;
  supportVisit: boolean;
  office: { from: string; to: string; saturdays: boolean } | null;
  officeAddress: boolean;
}) {
  const t = useTranslations("product");
  const router = useRouter();
  const words = useHoursWords();
  const [editing, setEditing] = useState<AttendantLawyer | null>(null);

  return (
    <Box className="flex flex-col gap-3">
      <SectionTitle
        id="attendant-hours"
        title={t("attendant-hours-title")}
        variant="subtitle1"
        description={t("attendant-hours-hint")}
      />
      {lawyers === null ? (
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {t("attendant-hours-error")}
        </Alert>
      ) : lawyers.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState
              illustration={<IllustrationConfigure />}
              layout="row"
              framed={false}
              titleAs="h3"
              title={t("attendant-hours-empty-title")}
              description={t("attendant-hours-empty-body")}
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-1">
            {lawyers.map((lawyer) => {
              const mine = lawyer.userId === me;
              const may = !supportVisit && (mine || manages);
              const summary = hoursSummary(lawyer.spans, words);
              const role = t(lawyer.partner ? "team-function-socio" : "team-function-advogado");
              return (
                <Box
                  key={lawyer.userId}
                  className="border-grey-100 flex flex-wrap items-center gap-3 border-b py-2 last:border-b-0"
                >
                  <Box
                    aria-hidden
                    className="bg-primary/10 text-primary flex h-10 w-10 flex-none items-center justify-center rounded-full text-sm font-semibold"
                  >
                    {initialsOf(lawyer.name)}
                  </Box>
                  <Box className="flex min-w-0 flex-1 flex-col">
                    <Typography variant="subtitle2" component="p" className="mb-0">
                      {lawyer.name}
                    </Typography>
                    <Typography variant="body2" className="text-text-secondary">
                      {summary
                        ? t("attendant-hours-line", {
                            role,
                            hours: summary,
                            minutes: lawyer.minutes,
                            how: t(`attendant-hours-mode-short-${lawyer.mode}`),
                          })
                        : t("attendant-hours-line-none", { role })}
                    </Typography>
                  </Box>
                  <StatusChip
                    tone={summary ? "positive" : "neutral"}
                    label={t(summary ? "attendant-hours-chip-on" : "attendant-hours-chip-off")}
                  />
                  {may ? (
                    <Button
                      variant="outlined"
                      size="small"
                      color="grey"
                      onClick={() => setEditing(lawyer)}
                      aria-label={t(summary ? "attendant-hours-change-of" : "attendant-hours-give-of", {
                        name: lawyer.name,
                      })}
                    >
                      {t(summary ? "attendant-hours-change" : "attendant-hours-give")}
                    </Button>
                  ) : null}
                </Box>
              );
            })}
          </CardContent>
        </Card>
      )}
      {editing ? (
        <HoursPanel
          lawyer={editing}
          office={office}
          officeAddress={officeAddress}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      ) : null}
    </Box>
  );
}

/** A lawyer's week in the panel at the side: the spans of each day, the length of a meeting, the gap between them. */
function HoursPanel({
  lawyer,
  office,
  officeAddress,
  onClose,
  onSaved,
}: {
  lawyer: AttendantLawyer;
  office: { from: string; to: string; saturdays: boolean } | null;
  officeAddress: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("product");
  const words = useHoursWords();
  const [week, setWeek] = useState<DayEdit[]>(() => editorWeek(lawyer.spans, office));
  const [minutes, setMinutes] = useState(lawyer.minutes);
  const [gap, setGap] = useState(lawyer.gap);
  const [mode, setMode] = useState<MeetingMode>(lawyer.mode);
  const [room, setRoom] = useState(lawyer.room ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const guard = useUnsavedGuard({ week, minutes, gap, mode, room }, onClose, { busy });
  const fresh = lawyer.spans.length === 0;

  const change = (weekday: number, spans: DayEdit["spans"]) =>
    setWeek((current) => current.map((day) => (day.weekday === weekday ? { ...day, spans } : day)));

  const wrong = week.find((day) => dayProblem(day, minutes) !== null);

  const submit = async () => {
    if (wrong) {
      setProblem(DAY_PROBLEM_KEY[dayProblem(wrong, minutes) ?? "order"]);
      return;
    }
    if (mode === "video" && !roomRight(room)) {
      setProblem(room.trim() ? "attendant-hours-error-room-address" : "attendant-hours-error-room");
      return;
    }
    setBusy(true);
    setProblem(null);
    const done = await setMeetingHours(lawyer.userId, {
      minutos: minutes,
      intervalo: gap,
      horarios: spansToSave(week),
      forma: MODES.find((item) => item.mode === mode)?.forma ?? "ligacao",
      sala: mode === "video" ? room.trim() : null,
    }).catch(() => null);
    setBusy(false);
    if (!done?.ok) {
      setProblem(SAVE_ERROR_KEY[done?.code ?? ""] ?? "attendant-hours-error-save");
      return;
    }
    onSaved();
  };

  const officeWords = office
    ? hoursSummary(
        [1, 2, 3, 4, 5, ...(office.saturdays ? [6] : [])].map((weekday) => ({
          weekday,
          from: office.from,
          to: office.to,
        })),
        words,
      )
    : hoursSummary(
        [1, 2, 3, 4, 5].map((weekday) => ({ weekday, from: "08:00", to: "18:00" })),
        words,
      );

  return (
    <>
      <SidePanel
        onClose={guard.close}
        closeLabel={t("close")}
        title={t("attendant-hours-panel-title", { name: lawyer.name })}
        description={fresh ? t("attendant-hours-panel-fresh", { hours: officeWords }) : t("attendant-hours-panel-hint")}
        icon={<NiCalendarClock size="medium" />}
        busy={busy}
        onSubmit={() => void submit()}
        actions={
          <>
            <Button type="submit" variant="contained" disabled={busy}>
              {t(busy ? "attendant-saving" : "attendant-hours-save")}
            </Button>
            <Button variant="text" color="grey" onClick={guard.close} disabled={busy}>
              {t("cancel")}
            </Button>
          </>
        }
      >
        <Box className="flex flex-col gap-4">
          {week.map((day) => {
            const dayName = t(`attendant-day-${day.weekday}`);
            const bad = dayProblem(day, minutes);
            const more = nextSpan(day.spans, minutes);
            return (
              <Box
                key={day.weekday}
                component="fieldset"
                className="border-grey-100 m-0 flex flex-col gap-2 rounded-xl border p-3"
              >
                <Typography component="legend" variant="subtitle2" className="px-1">
                  {dayName}
                </Typography>
                {day.spans.length === 0 ? (
                  <Box className="flex items-center justify-between gap-2">
                    <Typography variant="body2" className="text-text-secondary">
                      {t("attendant-hours-day-none")}
                    </Typography>
                    <Button
                      variant="text"
                      size="small"
                      startIcon={<NiPlus size="small" />}
                      onClick={() =>
                        change(day.weekday, [{ from: office?.from ?? "08:00", to: office?.to ?? "18:00" }])
                      }
                    >
                      {t("attendant-hours-give")}
                    </Button>
                  </Box>
                ) : (
                  day.spans.map((span, index) => (
                    <Box key={index} className="flex items-center gap-2">
                      <TextField
                        type="time"
                        size="small"
                        label={t("attendant-hours-from")}
                        value={span.from}
                        onChange={(event) =>
                          change(
                            day.weekday,
                            day.spans.map((item, at) => (at === index ? { ...item, from: event.target.value } : item)),
                          )
                        }
                        slotProps={{ htmlInput: { step: 900 }, inputLabel: { shrink: true } }}
                      />
                      <Typography variant="body2" className="text-text-secondary">
                        {t("attendant-hours-to-word")}
                      </Typography>
                      <TextField
                        type="time"
                        size="small"
                        label={t("attendant-hours-to")}
                        value={span.to}
                        onChange={(event) =>
                          change(
                            day.weekday,
                            day.spans.map((item, at) => (at === index ? { ...item, to: event.target.value } : item)),
                          )
                        }
                        slotProps={{ htmlInput: { step: 900 }, inputLabel: { shrink: true } }}
                      />
                      <IconButton
                        size="small"
                        aria-label={t("attendant-hours-remove-span", { day: dayName })}
                        onClick={() =>
                          change(
                            day.weekday,
                            day.spans.filter((_, at) => at !== index),
                          )
                        }
                      >
                        <NiCross size="small" />
                      </IconButton>
                    </Box>
                  ))
                )}
                {day.spans.length > 0 && day.spans.length < MOST_SPANS_A_DAY ? (
                  <Box>
                    <Button
                      variant="text"
                      size="small"
                      startIcon={<NiPlus size="small" />}
                      disabled={!more}
                      onClick={() => {
                        if (more) change(day.weekday, [...day.spans, more]);
                      }}
                    >
                      {t("attendant-hours-add-span")}
                    </Button>
                  </Box>
                ) : null}
                {bad ? <StateLine tone="failed">{t(DAY_PROBLEM_KEY[bad])}</StateLine> : null}
              </Box>
            );
          })}
          <Box component="fieldset" className="border-grey-100 m-0 flex flex-col gap-2 rounded-xl border p-3">
            <FormLabel component="legend" className="text-text-primary px-1 text-sm font-semibold">
              {t("attendant-hours-mode-title")}
            </FormLabel>
            <RadioGroup value={mode} onChange={(event) => setMode(event.target.value as MeetingMode)}>
              {MODES.map((item) => (
                <FormControlLabel
                  key={item.mode}
                  value={item.mode}
                  control={<Radio size="small" />}
                  label={t(`attendant-hours-mode-${item.mode}`)}
                />
              ))}
            </RadioGroup>
            {mode === "video" ? (
              <TextField
                label={t("attendant-hours-room")}
                value={room}
                onChange={(event) => setRoom(event.target.value)}
                placeholder="https://"
                helperText={t("attendant-hours-room-help")}
                slotProps={{ htmlInput: { inputMode: "url", maxLength: 300 } }}
              />
            ) : null}
            {mode === "office" && !officeAddress ? (
              <StateLine tone="attention">{t("attendant-hours-mode-office-none")}</StateLine>
            ) : null}
          </Box>
          <Box className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              select
              label={t("attendant-hours-minutes")}
              value={minutes}
              onChange={(event) => setMinutes(Number(event.target.value))}
            >
              {MINUTES.map((value) => (
                <MenuItem key={value} value={value}>
                  {t("attendant-hours-minutes-value", { minutes: value })}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label={t("attendant-hours-gap")}
              value={gap}
              onChange={(event) => setGap(Number(event.target.value))}
            >
              {GAPS.map((value) => (
                <MenuItem key={value} value={value}>
                  {value === 0 ? t("attendant-hours-gap-none") : t("attendant-hours-minutes-value", { minutes: value })}
                </MenuItem>
              ))}
            </TextField>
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
