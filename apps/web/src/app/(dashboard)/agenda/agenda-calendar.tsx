"use client";

import { DayPanel, useItemWords } from "./agenda-item";
import AgendaMonth, { longDay } from "./agenda-month";
import AgendaSide, { type AgendaAddKind } from "./agenda-side";
import AgendaWeek from "./agenda-week";
import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Alert, Box, Button, Skeleton, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";

import AddPanel from "@/components/layout/add/add-panel";
import EmptyState from "@/components/product/empty-state";
import TaskPanel from "@/components/tasks/task-panel";
import IllustrationPlatforms from "@/icons/illustrations/illustration-platforms";
import NiChevronLeftSmall from "@/icons/nexture/ni-chevron-left-small";
import NiChevronRightSmall from "@/icons/nexture/ni-chevron-right-small";
import { readAgenda } from "@/lib/agenda/actions";
import { type AgendaItems, type AgendaMode, rangeOf, stepOf, weekDays } from "@/lib/agenda/agenda";
import {
  agendaBands,
  type AgendaCalendar as Calendar,
  type AgendaPlace,
  bandsOn,
  calendarItems,
  itemsByDay,
  visibleItems,
} from "@/lib/agenda/calendars";
import type { Colleague } from "@/lib/hearings/facts";

type CalendarMode = Exclude<AgendaMode, "lista">;

/** The ways to see the Agenda, in the canvas's order. */
const MODES: readonly AgendaMode[] = ["mes", "semana", "dia", "lista"];
const MODE_KEY: Record<AgendaMode, string> = {
  lista: "agenda-mode-lista",
  dia: "agenda-mode-dia",
  semana: "agenda-mode-semana",
  mes: "agenda-mode-mes",
};

const monthName = (day: string) =>
  new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );
const dayAndMonth = (day: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );

/** The hour in Brasília, said once the browser runs and every minute after. */
function useNowTime(): string | null {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const tell = () =>
      setNow(
        new Intl.DateTimeFormat("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
          timeZone: "America/Sao_Paulo",
        }).format(new Date()),
      );
    tell();
    const timer = window.setInterval(tell, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

type Read = { kind: "loading" } | { kind: "ready"; items: AgendaItems; from: string } | { kind: "error" };

/**
 * The Agenda in calendars (M7, item G; the canvas the owner approved on 2026-12-04). Who works the firm's lawsuits comes
 * to see what each day holds and whose it is: the deadlines, the hearings with who goes, the publications on the day
 * the DJEN made them available, the days with no deadline of the courts of the firm's lawsuits, and the tasks with a
 * day. Each calendar and each person is switched on and off at the left, and the address keeps the way, the day and
 * what is off. A day opens whole at the side, each item with its lawsuit and the way to its case. A deadline and a
 * hearing are written on their case, through "Adicionar", which asks the case first; a task through the board's panel.
 *
 * The month's grid of days is read at once (at most 42 days), so the week, the day and the month in small move within
 * it without asking again.
 */
export default function AgendaCalendar({
  place,
  today,
  meId,
  colleagues,
  adds,
  onPlace,
  initial,
}: {
  place: AgendaPlace & { mode: CalendarMode };
  today: string;
  meId: string;
  colleagues: readonly Colleague[];
  /** What this person may add here. */
  adds: readonly AgendaAddKind[];
  /** Moves the Agenda: a new day or way is a step of the history, a switch is not. */
  onPlace: (next: AgendaPlace, how: "push" | "replace") => void;
  /** A first read of the month on screen, drawn with no request (a preview on fixtures). */
  initial?: AgendaItems;
}) {
  const t = useTranslations("product");
  const day = place.day ?? today;
  const month = day.slice(0, 7);
  const range = useMemo(() => rangeOf("mes", `${month}-01`), [month]);
  const [read, setRead] = useState<Read>(() =>
    initial ? { kind: "ready", items: initial, from: range.from } : { kind: "loading" },
  );
  // A first read handed in is not asked again; moving to another month asks for its days.
  const handed = useRef(initial ? range.from : null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [adding, setAdding] = useState<AgendaAddKind | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const asked = useRef(0);
  const nowTime = useNowTime();
  const wordsOf = useItemWords(colleagues);

  const load = useCallback(async () => {
    const ticket = ++asked.current;
    setRead((current) => (current.kind === "ready" && current.from === range.from ? current : { kind: "loading" }));
    try {
      const answer = await readAgenda(range.from, range.to, place.module);
      if (ticket !== asked.current) return;
      setRead(answer.ok ? { kind: "ready", items: answer.items, from: range.from } : { kind: "error" });
    } catch {
      if (ticket === asked.current) setRead({ kind: "error" });
    }
  }, [range.from, range.to, place.module]);

  useEffect(() => {
    if (handed.current === range.from) return;
    handed.current = null;
    void load();
  }, [load, range.from]);

  const ready = read.kind === "ready" && read.from === range.from ? read : null;
  const all = useMemo(
    () => (ready ? calendarItems(ready.items, range.from, range.to, today) : []),
    [ready, range.from, range.to, today],
  );
  const shown = useMemo(
    () => visibleItems(all, new Set(place.calendarsOff), new Set(place.peopleOff)),
    [all, place.calendarsOff, place.peopleOff],
  );
  const byDay = useMemo(() => itemsByDay(shown), [shown]);
  const bands = useMemo(
    () => (ready && !place.calendarsOff.includes("recesso") ? agendaBands(ready.items, range.from, range.to) : []),
    [ready, place.calendarsOff, range.from, range.to],
  );
  const counts = useMemo(() => new Map([...byDay].map(([key, list]) => [key, list.length])), [byDay]);

  const view = rangeOf(place.mode, day);
  const inView = shown.filter((item) => item.day >= view.from && item.day <= view.to).length;
  const somethingOff = place.calendarsOff.length > 0 || place.peopleOff.length > 0;
  const title =
    place.mode === "dia"
      ? longDay(day)
      : place.mode === "semana"
        ? t("agenda-week-range", { from: dayAndMonth(view.from), to: dayAndMonth(view.to) })
        : monthName(day);

  const go = (next: Partial<AgendaPlace>, how: "push" | "replace" = "push") => onPlace({ ...place, ...next }, how);
  const flip = <T extends string>(list: readonly T[], value: T): T[] =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

  const toolbar = (
    <Box className="flex flex-wrap items-center gap-2">
      <Button variant="outlined" color="grey" size="small" onClick={() => go({ day: today })}>
        {t("agenda-today")}
      </Button>
      <Box className="flex items-center gap-1">
        <Button
          variant="outlined"
          color="grey"
          size="small"
          className="min-w-0 px-2"
          aria-label={t("agenda-previous")}
          onClick={() => go({ day: stepOf(place.mode, day, -1) })}
        >
          <NiChevronLeftSmall size="small" />
        </Button>
        <Button
          variant="outlined"
          color="grey"
          size="small"
          className="min-w-0 px-2"
          aria-label={t("agenda-next")}
          onClick={() => go({ day: stepOf(place.mode, day, 1) })}
        >
          <NiChevronRightSmall size="small" />
        </Button>
      </Box>
      <Typography
        id="agenda-calendar-title"
        variant="h6"
        component="h2"
        aria-live="polite"
        className="mb-0 min-w-0 flex-1 first-letter:uppercase"
      >
        {title}
      </Typography>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={place.mode}
        aria-label={t("agenda-mode-label")}
        className="w-full sm:w-auto"
        onChange={(_event, value: AgendaMode | null) => {
          if (value) go({ mode: value });
        }}
      >
        {MODES.map((mode) => (
          <ToggleButton key={mode} value={mode} className="flex-1 sm:flex-none">
            {t(MODE_KEY[mode])}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </Box>
  );

  let body: ReactNode;
  if (read.kind === "error") {
    body = (
      <Alert
        severity="error"
        className="neutral bg-background-paper/60!"
        action={
          <Button color="inherit" size="small" onClick={() => void load()}>
            {t("approvals-retry")}
          </Button>
        }
      >
        {t("agenda-load-failed")}
      </Alert>
    );
  } else if (!ready) {
    body = <Skeleton variant="rounded" height={place.mode === "mes" ? 640 : 520} />;
  } else {
    body = (
      <Box className="flex flex-col gap-4">
        {place.mode === "mes" ? (
          <AgendaMonth day={day} today={today} byDay={byDay} bands={bands} wordsOf={wordsOf} onOpen={setOpenDay} />
        ) : (
          <AgendaWeek
            days={place.mode === "semana" ? weekDays(day) : [day]}
            today={today}
            nowTime={nowTime}
            byDay={byDay}
            bands={bands}
            hearingMinutes={ready.items.durationMinutes}
            wordsOf={wordsOf}
            onOpen={setOpenDay}
            onDay={(next) => go({ mode: "dia", day: next })}
          />
        )}
        {inView === 0 ? (
          <EmptyState
            illustration={<IllustrationPlatforms />}
            layout="row"
            framed={false}
            title={t("agenda-range-empty-title")}
            description={t(somethingOff ? "agenda-range-empty-body-off" : "agenda-range-empty-body")}
            action={
              somethingOff
                ? {
                    label: t("agenda-range-empty-all-on"),
                    onClick: () => go({ calendarsOff: [], peopleOff: [] }, "replace"),
                  }
                : undefined
            }
          />
        ) : null}
      </Box>
    );
  }

  return (
    <Box
      component="section"
      aria-labelledby="agenda-calendar-title"
      className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:items-start"
    >
      <Box className="flex flex-col gap-3 lg:col-start-2">
        {toolbar}
        {said ? (
          <Alert severity="success" className="neutral bg-background-paper/60!" onClose={() => setSaid(null)}>
            {said}
          </Alert>
        ) : null}
      </Box>
      <Box className="lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <AgendaSide
          place={{ ...place, day }}
          today={today}
          meId={meId}
          colleagues={colleagues}
          counts={counts}
          adds={adds}
          onAdd={setAdding}
          onCalendar={(calendar: Calendar) => go({ calendarsOff: flip(place.calendarsOff, calendar) }, "replace")}
          onPerson={(id) => go({ peopleOff: flip(place.peopleOff, id) }, "replace")}
          onDay={(next) => {
            go({ day: next });
            if (place.mode === "mes") setOpenDay(next);
          }}
        />
      </Box>
      <Box className="min-w-0 lg:col-start-2">{body}</Box>

      {openDay ? (
        <DayPanel
          day={openDay}
          items={byDay.get(openDay) ?? []}
          bands={bandsOn(bands, openDay)}
          colleagues={colleagues}
          onClose={() => setOpenDay(null)}
        />
      ) : null}
      {adding === "deadline" || adding === "hearing" ? (
        <AddPanel
          kind={adding}
          onClose={() => {
            setAdding(null);
            void load();
          }}
        />
      ) : null}
      <TaskPanel
        open={adding === "task"}
        taskId={null}
        create={{ origin: "internal" }}
        people={[...colleagues]}
        columns={[]}
        me={meId}
        writable={adds.includes("task")}
        onClose={() => setAdding(null)}
        onChanged={(words) => {
          setSaid(words ?? null);
          void load();
        }}
      />
    </Box>
  );
}
