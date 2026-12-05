"use client";

import { CALENDAR_LOOK } from "./agenda-item";
import { useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";

import { Box, Button, Card, CardContent, ListItemIcon, Menu, MenuItem, Typography } from "@mui/material";

import NiCalendar from "@/icons/nexture/ni-calendar";
import NiCalendarClock from "@/icons/nexture/ni-calendar-clock";
import NiChevronDownSmall from "@/icons/nexture/ni-chevron-down-small";
import NiListCheck from "@/icons/nexture/ni-list-check";
import NiPlus from "@/icons/nexture/ni-plus";
import { monthGrid } from "@/lib/agenda/agenda";
import { AGENDA_CALENDARS, type AgendaCalendar, type AgendaPlace } from "@/lib/agenda/calendars";
import type { Colleague } from "@/lib/hearings/facts";
import { cn } from "@/lib/utils";

export type AgendaAddKind = "deadline" | "hearing" | "task";

const ADD_LOOK: Record<AgendaAddKind, { label: string; icon: ReactNode }> = {
  deadline: { label: "agenda-add-deadline", icon: <NiCalendarClock size="small" /> },
  hearing: { label: "agenda-add-hearing", icon: <NiCalendar size="small" /> },
  task: { label: "agenda-add-task", icon: <NiListCheck size="small" /> },
};

const longDay = (day: string) =>
  new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );
const narrowWeekday = (day: string) =>
  new Intl.DateTimeFormat("pt-BR", { weekday: "narrow", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const monthName = (day: string) =>
  new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );

/** A person's initials: the first letter of their first and of their last name. */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.charAt(0) ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.charAt(0) ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

/**
 * One calendar or person switched on and off: a row on a wide screen, a chip on a phone (the canvas's "celular"). Its
 * state is said by `aria-pressed` and by its mark, full when on and empty when off.
 */
function CalendarToggle({
  on,
  mark,
  label,
  onFlip,
}: {
  on: boolean;
  mark: ReactNode;
  label: string;
  onFlip: () => void;
}) {
  return (
    <Button
      variant="text"
      color="grey"
      aria-pressed={on}
      onClick={onFlip}
      startIcon={mark}
      className={cn(
        "border-grey-100 min-h-9 justify-start rounded-full border border-solid px-3 text-left text-sm font-normal",
        "lg:w-full lg:rounded-lg lg:border-0 lg:px-1",
        on ? "text-text-primary" : "text-text-secondary bg-grey-50 lg:bg-transparent",
      )}
    >
      <span className="min-w-0 truncate">{label}</span>
    </Button>
  );
}

/**
 * The Agenda's left column (the canvas the owner approved on 2026-12-04): "Adicionar" with what this person may add,
 * the calendars to switch on and off, each in its colour, the people as calendars too, and the month in small, a dot
 * on each day with something. Below a wide screen it stacks over the days, the switches as chips.
 */
export default function AgendaSide({
  place,
  today,
  meId,
  colleagues,
  counts,
  adds,
  onAdd,
  onCalendar,
  onPerson,
  onDay,
}: {
  place: AgendaPlace;
  today: string;
  meId: string;
  colleagues: readonly Colleague[];
  /** How many items each day shows, of the calendars and the people switched on. */
  counts: ReadonlyMap<string, number>;
  /** What this person may add here, in the order of the menu. */
  adds: readonly AgendaAddKind[];
  onAdd: (kind: AgendaAddKind) => void;
  onCalendar: (calendar: AgendaCalendar) => void;
  onPerson: (id: string) => void;
  onDay: (day: string) => void;
}) {
  const t = useTranslations("product");
  const menuId = useId();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const day = place.day ?? today;
  const month = day.slice(0, 7);
  // Six weeks of the month in small, a last week wholly of the next month left out.
  const full = monthGrid(day);
  const grid = full[35]?.slice(0, 7) === month ? full : full.slice(0, 35);
  const people = [
    ...colleagues.filter((person) => person.id === meId),
    ...colleagues.filter((person) => person.id !== meId),
  ];

  return (
    <Card component="aside" aria-label={t("agenda-side-label")}>
      <CardContent className="flex flex-col gap-5">
        {adds.length > 0 ? (
          <Box>
            <Button
              variant="contained"
              fullWidth
              startIcon={<NiPlus size="small" />}
              endIcon={<NiChevronDownSmall size="small" />}
              aria-haspopup="menu"
              aria-expanded={anchor ? true : undefined}
              aria-controls={anchor ? menuId : undefined}
              onClick={(event) => setAnchor(event.currentTarget)}
            >
              {t("agenda-add")}
            </Button>
            <Menu id={menuId} anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
              {adds.map((kind) => (
                <MenuItem
                  key={kind}
                  onClick={() => {
                    setAnchor(null);
                    onAdd(kind);
                  }}
                >
                  <ListItemIcon>{ADD_LOOK[kind].icon}</ListItemIcon>
                  {t(ADD_LOOK[kind].label)}
                </MenuItem>
              ))}
            </Menu>
          </Box>
        ) : null}

        <Box component="section" aria-labelledby="agenda-calendars-title" className="flex flex-col gap-1">
          <Typography
            id="agenda-calendars-title"
            variant="caption"
            component="h2"
            className="text-text-secondary mb-1 font-bold tracking-wider uppercase"
          >
            {t("agenda-cal-title")}
          </Typography>
          <Box className="flex flex-wrap gap-2 lg:flex-col lg:gap-0">
            {AGENDA_CALENDARS.map((calendar) => {
              const on = !place.calendarsOff.includes(calendar);
              const look = CALENDAR_LOOK[calendar];
              return (
                <CalendarToggle
                  key={calendar}
                  on={on}
                  label={t(look.label)}
                  onFlip={() => onCalendar(calendar)}
                  mark={
                    <Box
                      component="span"
                      aria-hidden
                      className={cn(
                        "h-4 w-4 flex-none rounded-[5px] border-2",
                        look.border,
                        on ? look.fill : "bg-transparent",
                      )}
                    />
                  }
                />
              );
            })}
          </Box>
        </Box>

        {people.length > 0 ? (
          <Box component="section" aria-labelledby="agenda-people-title" className="flex flex-col gap-1">
            <Typography
              id="agenda-people-title"
              variant="caption"
              component="h2"
              className="text-text-secondary mb-1 font-bold tracking-wider uppercase"
            >
              {t("agenda-people-title")}
            </Typography>
            <Box className="flex flex-wrap gap-2 lg:flex-col lg:gap-0">
              {people.map((person) => {
                const on = !place.peopleOff.includes(person.id);
                return (
                  <CalendarToggle
                    key={person.id}
                    on={on}
                    label={person.id === meId ? t("agenda-people-me", { name: person.name }) : person.name}
                    onFlip={() => onPerson(person.id)}
                    mark={
                      <Box
                        component="span"
                        aria-hidden
                        className={cn(
                          "border-primary flex h-6 w-6 flex-none items-center justify-center rounded-full border-2 text-[10px] font-bold",
                          on ? "bg-primary text-white" : "text-primary bg-transparent",
                        )}
                      >
                        {initialsOf(person.name)}
                      </Box>
                    }
                  />
                );
              })}
            </Box>
          </Box>
        ) : null}

        <Box component="section" aria-labelledby="agenda-mini-title" className="flex flex-col gap-1">
          <Typography
            id="agenda-mini-title"
            variant="caption"
            component="h2"
            className="text-text-secondary mb-1 font-bold tracking-wider first-letter:uppercase"
          >
            {monthName(day)}
          </Typography>
          <Box className="grid max-w-xs grid-cols-7 gap-0.5 text-center text-xs lg:max-w-none">
            {grid.slice(0, 7).map((weekday) => (
              <Box
                key={weekday}
                component="span"
                aria-hidden
                className="text-text-secondary py-0.5 font-semibold uppercase"
              >
                {narrowWeekday(weekday)}
              </Box>
            ))}
            {grid.map((cell) => {
              const count = counts.get(cell) ?? 0;
              const other = cell.slice(0, 7) !== month;
              const isToday = cell === today;
              return (
                <Box
                  key={cell}
                  component="button"
                  type="button"
                  onClick={() => onDay(cell)}
                  aria-label={t("agenda-day-label", { day: longDay(cell), count })}
                  aria-current={isToday ? "date" : undefined}
                  className={cn(
                    "focus-visible:outline-primary relative cursor-pointer rounded-md py-1 focus-visible:outline-2",
                    isToday ? "bg-primary font-bold text-white" : "hover:bg-grey-50",
                    !isToday && other && "text-text-disabled",
                    !isToday && cell === day && "ring-primary ring-1",
                  )}
                >
                  {Number.parseInt(cell.slice(8, 10), 10)}
                  {count > 0 && !other ? (
                    <Box
                      component="span"
                      aria-hidden
                      className={cn(
                        "absolute bottom-0 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full",
                        isToday ? "bg-white" : "bg-accent-1",
                      )}
                    />
                  ) : null}
                </Box>
              );
            })}
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}
