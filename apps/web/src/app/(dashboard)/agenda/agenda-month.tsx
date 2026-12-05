"use client";

import { ItemDot, type ItemWords, useBandWords } from "./agenda-item";
import { useTranslations } from "next-intl";
import { type KeyboardEvent, useRef, useState } from "react";

import { Box, Button, Card, CardContent, Typography } from "@mui/material";

import { monthGrid, weekdayNumber } from "@/lib/agenda/agenda";
import { type AgendaBand, bandsOn, type CalendarItem } from "@/lib/agenda/calendars";
import { cn } from "@/lib/utils";

/** The weekday's short name in Portuguese ("seg."): Intl's words, never the project's. */
const weekdayShort = (day: string) =>
  new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
export const longDay = (day: string) =>
  new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );
export const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const dayNumber = (day: string) => Number.parseInt(day.slice(8, 10), 10);

/** How many items a day of the month shows before "+N". */
const SHOWN = 3;

/** The line of one item in a cell: its colour, its hour, what it is and its case. */
export function ItemLine({ item, words, onOpen }: { item: CalendarItem; words: ItemWords; onOpen: () => void }) {
  return (
    <Box
      component="button"
      type="button"
      onClick={onOpen}
      title={words.title}
      className={cn(
        "hover:bg-grey-50 focus-visible:outline-primary flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-1 py-px text-left text-[11px] leading-4 focus-visible:outline-2",
        (words.cancelled || words.done) && "line-through opacity-70",
      )}
    >
      <ItemDot item={item} />
      <span className="min-w-0 truncate">{words.title}</span>
    </Box>
  );
}

/**
 * The month (the canvas the owner approved on 2026-12-04): six weeks of rounded days, today's number in the primary,
 * each item a line with its calendar's dot, the days with no deadline under one band, and "+N" opening the day whole.
 * The days' numbers are one group of buttons: the arrows move a day or a week, Home and End to the week's ends, and
 * Enter opens the day. On a phone the days with something are cards, in order (`DayCards`).
 */
export default function AgendaMonth({
  day,
  today,
  byDay,
  bands,
  wordsOf,
  onOpen,
}: {
  day: string;
  today: string;
  byDay: ReadonlyMap<string, CalendarItem[]>;
  bands: readonly AgendaBand[];
  wordsOf: (item: CalendarItem) => ItemWords;
  onOpen: (day: string) => void;
}) {
  const t = useTranslations("product");
  const bandWords = useBandWords();
  const grid = monthGrid(day);
  const month = day.slice(0, 7);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const [focus, setFocus] = useState(() => Math.max(grid.indexOf(day), 0));

  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let next = index + (delta[event.key] ?? 0);
    if (event.key === "Home") next = index - (index % 7);
    if (event.key === "End") next = index - (index % 7) + 6;
    if (next === index || next < 0 || next >= grid.length) return;
    event.preventDefault();
    setFocus(next);
    cells.current[next]?.focus();
  };

  const monthDays = grid.filter((cell) => cell.slice(0, 7) === month);
  return (
    <>
      <Box className="hidden md:block">
        <Box className="grid grid-cols-7 gap-1.5 pb-1.5" aria-hidden>
          {grid.slice(0, 7).map((weekday) => (
            <Typography key={weekday} variant="caption" className="text-text-secondary px-2 font-bold capitalize">
              {weekdayShort(weekday)}
            </Typography>
          ))}
        </Box>
        <Box className="grid grid-cols-7 gap-1.5">
          {grid.map((cell, index) => {
            const items = byDay.get(cell) ?? [];
            const over = bandsOn(bands, cell);
            const other = cell.slice(0, 7) !== month;
            const isToday = cell === today;
            const rowStart = weekdayNumber(cell) === 1;
            const rowEnd = weekdayNumber(cell) === 0;
            return (
              <Box
                key={cell}
                className={cn(
                  "border-grey-100 flex min-h-32 min-w-0 flex-col gap-0.5 overflow-hidden rounded-xl border p-1.5",
                  other ? "bg-grey-50/60" : "bg-background-paper",
                )}
              >
                <Box
                  component="button"
                  type="button"
                  ref={(node: HTMLButtonElement | null) => {
                    cells.current[index] = node;
                  }}
                  tabIndex={index === focus ? 0 : -1}
                  onFocus={() => setFocus(index)}
                  onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => move(event, index)}
                  onClick={() => onOpen(cell)}
                  aria-label={t("agenda-day-label", { day: longDay(cell), count: items.length })}
                  aria-current={isToday ? "date" : undefined}
                  className={cn(
                    "focus-visible:outline-primary min-w-7 cursor-pointer self-start rounded-full px-2 py-0.5 text-xs font-bold focus-visible:outline-2",
                    isToday
                      ? "bg-primary text-white"
                      : other
                        ? "text-text-disabled hover:bg-grey-50"
                        : "hover:bg-grey-50",
                  )}
                >
                  {dayNumber(cell)}
                </Box>
                {over.map((band) => {
                  // The band's words on its first day and at the start of each week it crosses; the rest is its colour.
                  const said = band.from === cell || rowStart;
                  return (
                    <Box
                      key={band.key}
                      aria-hidden={said ? undefined : true}
                      title={bandWords(band)}
                      className={cn(
                        "bg-grey-50 text-text-secondary -mx-1.5 min-h-5 truncate px-2 py-0.5 text-[11px] font-bold",
                        (band.from === cell || rowStart) && "ml-0 rounded-l-lg",
                        (band.to === cell || rowEnd) && "mr-0 rounded-r-lg",
                      )}
                    >
                      {said ? bandWords(band) : " "}
                    </Box>
                  );
                })}
                {items.slice(0, SHOWN).map((item) => (
                  <ItemLine key={item.id} item={item} words={wordsOf(item)} onOpen={() => onOpen(cell)} />
                ))}
                {items.length > SHOWN ? (
                  <Button
                    size="small"
                    variant="text"
                    onClick={() => onOpen(cell)}
                    aria-label={t("agenda-more-label", { count: items.length - SHOWN, day: longDay(cell) })}
                    className="bg-primary/10 min-h-0 min-w-0 self-start rounded-md px-2 py-0 text-[11px] font-bold"
                  >
                    {t("agenda-more-count", { count: items.length - SHOWN })}
                  </Button>
                ) : null}
              </Box>
            );
          })}
        </Box>
      </Box>
      <Box className="md:hidden">
        <DayCards days={monthDays} today={today} byDay={byDay} bands={bands} wordsOf={wordsOf} onOpen={onOpen} />
      </Box>
    </>
  );
}

/**
 * The days on a phone (the canvas's "celular"): each day with something a card, today's outlined in the primary, each
 * item with its colour and what is said of it; a band of days with no deadline in its place among them, said once.
 */
export function DayCards({
  days,
  today,
  byDay,
  bands,
  wordsOf,
  onOpen,
}: {
  days: readonly string[];
  today: string;
  byDay: ReadonlyMap<string, CalendarItem[]>;
  bands: readonly AgendaBand[];
  wordsOf: (item: CalendarItem) => ItemWords;
  onOpen: (day: string) => void;
}) {
  const t = useTranslations("product");
  const bandWords = useBandWords();
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return null;
  // Each band said at the first of these days it covers.
  const shownBands = bands
    .filter((band) => band.to >= first && band.from <= last)
    .map((band) => ({ band, at: band.from < first ? first : band.from }));
  const rows: ({ kind: "day"; day: string } | { kind: "band"; band: AgendaBand; at: string })[] = [
    ...shownBands.map(({ band, at }) => ({ kind: "band" as const, band, at })),
    ...days.filter((day) => (byDay.get(day)?.length ?? 0) > 0).map((day) => ({ kind: "day" as const, day })),
  ].sort((a, b) => {
    const dayA = a.kind === "day" ? a.day : a.at;
    const dayB = b.kind === "day" ? b.day : b.at;
    return dayA.localeCompare(dayB) || (a.kind === "band" ? -1 : 1) - (b.kind === "band" ? -1 : 1);
  });
  if (rows.length === 0) return null;
  return (
    <Box component="ul" className="m-0 flex list-none flex-col gap-3 p-0">
      {rows.map((row) =>
        row.kind === "band" ? (
          <Box
            component="li"
            key={`band:${row.band.key}`}
            className="bg-grey-50 text-text-secondary rounded-lg px-3 py-2 text-xs font-bold"
          >
            {[
              row.band.from === row.band.to
                ? shortDay(row.band.from)
                : t("agenda-week-range", { from: shortDay(row.band.from), to: shortDay(row.band.to) }),
              bandWords(row.band),
            ].join(" · ")}
          </Box>
        ) : (
          <Box component="li" key={row.day}>
            <Card className={cn(row.day === today && "border-primary border")}>
              <CardContent className="flex flex-col gap-2 p-3">
                <Button
                  variant="text"
                  color="grey"
                  size="small"
                  onClick={() => onOpen(row.day)}
                  className="justify-start px-1 font-bold"
                  aria-label={t("agenda-day-label", { day: longDay(row.day), count: byDay.get(row.day)?.length ?? 0 })}
                >
                  <span className="first-letter:uppercase">
                    {row.day === today ? t("agenda-today-day", { day: longDay(row.day) }) : longDay(row.day)}
                  </span>
                </Button>
                <Box component="ul" className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {(byDay.get(row.day) ?? []).map((item) => {
                    const words = wordsOf(item);
                    return (
                      <Box component="li" key={item.id} className="flex items-start gap-2">
                        <ItemDot item={item} className="mt-1.5" />
                        <Box className="flex min-w-0 flex-col">
                          <Typography
                            variant="body2"
                            className={cn("font-semibold", (words.cancelled || words.done) && "line-through")}
                          >
                            {words.title}
                          </Typography>
                          {words.detail[0] ? (
                            <Typography variant="caption" className="text-text-secondary">
                              {words.detail[0]}
                            </Typography>
                          ) : null}
                        </Box>
                      </Box>
                    );
                  })}
                </Box>
              </CardContent>
            </Card>
          </Box>
        ),
      )}
    </Box>
  );
}
