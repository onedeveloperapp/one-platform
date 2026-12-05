"use client";

import { ItemDot, type ItemWords, useBandWords } from "./agenda-item";
import { DayCards, longDay } from "./agenda-month";
import { useTranslations } from "next-intl";

import { Box, Card, Typography } from "@mui/material";

import { type AgendaBand, bandsOn, type CalendarItem, hourShare, hoursOf } from "@/lib/agenda/calendars";
import { cn } from "@/lib/utils";

/** The height of an hour in the grid, in rem. */
const HOUR = 3.5;

const weekdayShort = (day: string) =>
  new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const dayNumber = (day: string) => Number.parseInt(day.slice(8, 10), 10);
const minutesOf = (time: string) => Number.parseInt(time.slice(0, 2), 10) * 60 + Number.parseInt(time.slice(3, 5), 10);

/** How long an item with an hour stands in the grid: a hearing the firm's duration, a session an hour, the limit to register half an hour. */
function lengthOf(item: CalendarItem, hearingMinutes: number): number {
  if (item.source.kind !== "entry") return 30;
  if (item.source.entry.kind === "hearing") return hearingMinutes;
  if (item.source.entry.kind === "session") return 60;
  return 30;
}

/** Items that meet in time stand side by side: each its lane, and the day as many lanes as it needs. */
function lanesOf(items: readonly CalendarItem[], hearingMinutes: number): { lane: Map<string, number>; count: number } {
  const lane = new Map<string, number>();
  const ends: number[] = [];
  const sorted = [...items].sort((a, b) => minutesOf(a.time!) - minutesOf(b.time!));
  for (const item of sorted) {
    const start = minutesOf(item.time!);
    const free = ends.findIndex((end) => end <= start);
    const at = free === -1 ? ends.length : free;
    ends[at] = start + lengthOf(item, hearingMinutes);
    lane.set(item.id, at);
  }
  return { lane, count: Math.max(ends.length, 1) };
}

/**
 * The week, or one day (the canvas the owner approved on 2026-12-04): a row of "O dia todo" for what has no hour (the
 * deadlines, the publications, the tasks, the bands of days with no deadline) and the grid of the hours for the
 * hearings and the sessions, with who goes. The line of now is the primary's: red is kept for risk. On a phone the
 * week reads as the days' cards; one day keeps its grid, which fits.
 */
export default function AgendaWeek({
  days,
  today,
  nowTime,
  byDay,
  bands,
  hearingMinutes,
  wordsOf,
  onOpen,
  onDay,
}: {
  days: readonly string[];
  today: string;
  /** "HH:MM" in Brasília, once the browser said it. */
  nowTime: string | null;
  byDay: ReadonlyMap<string, CalendarItem[]>;
  bands: readonly AgendaBand[];
  hearingMinutes: number;
  wordsOf: (item: CalendarItem) => ItemWords;
  /** Opens a day whole, at the side. */
  onOpen: (day: string) => void;
  /** Goes to one day (the week's heads). */
  onDay?: (day: string) => void;
}) {
  const t = useTranslations("product");
  const bandWords = useBandWords();
  const timed = days.flatMap((day) => (byDay.get(day) ?? []).filter((item) => item.time !== null));
  const { first, last } = hoursOf(timed);
  const height = (last - first) * HOUR;
  const hours = Array.from({ length: last - first }, (_, index) => first + index);
  const columns = { gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` };
  const single = days.length === 1;

  const grid = (
    <Card className="overflow-hidden">
      <Box className="grid" style={columns}>
        <Box aria-hidden />
        {days.map((day) => {
          const isToday = day === today;
          const head = (
            <>
              <Typography variant="caption" className="text-text-secondary font-bold capitalize">
                {weekdayShort(day)}
              </Typography>
              <Box
                component="span"
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-full text-base font-bold",
                  isToday && "bg-primary text-white",
                )}
              >
                {dayNumber(day)}
              </Box>
            </>
          );
          return (
            <Box key={day} className="border-grey-100 flex flex-col items-center gap-0.5 border-l py-2">
              {onDay && !single ? (
                <Box
                  component="button"
                  type="button"
                  onClick={() => onDay(day)}
                  aria-label={t("agenda-day-label", { day: longDay(day), count: byDay.get(day)?.length ?? 0 })}
                  aria-current={isToday ? "date" : undefined}
                  className="hover:bg-grey-50 focus-visible:outline-primary flex cursor-pointer flex-col items-center gap-0.5 rounded-md px-2 py-0.5 focus-visible:outline-2"
                >
                  {head}
                </Box>
              ) : (
                head
              )}
            </Box>
          );
        })}

        <Typography
          variant="caption"
          className="border-grey-100 text-text-secondary border-t pt-2 pr-2 text-right text-[11px] leading-4"
        >
          {t("agenda-all-day")}
        </Typography>
        {days.map((day) => (
          <Box key={day} className="border-grey-100 flex min-h-14 min-w-0 flex-col gap-1 border-t border-l p-1.5">
            {bandsOn(bands, day).map((band) => (
              <Box
                key={band.key}
                title={bandWords(band)}
                className="bg-grey-50 text-text-secondary truncate rounded-md px-2 py-0.5 text-[11px] font-bold"
              >
                {bandWords(band)}
              </Box>
            ))}
            {(byDay.get(day) ?? [])
              .filter((item) => item.time === null)
              .map((item) => {
                const words = wordsOf(item);
                return (
                  <Box
                    key={item.id}
                    component="button"
                    type="button"
                    onClick={() => onOpen(day)}
                    title={words.title}
                    className={cn(
                      "bg-grey-50 hover:bg-grey-100 focus-visible:outline-primary flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-0.5 text-left text-[11px] font-semibold focus-visible:outline-2",
                      (words.cancelled || words.done) && "line-through opacity-70",
                    )}
                  >
                    <ItemDot item={item} />
                    <span className="min-w-0 truncate">{words.title}</span>
                  </Box>
                );
              })}
          </Box>
        ))}

        <Box aria-hidden className="border-grey-100 relative border-t" style={{ height: `${height}rem` }}>
          {hours.map((hour) => (
            <Typography
              key={hour}
              variant="caption"
              className="text-text-secondary absolute right-2 -translate-y-1/2 text-[11px] first:translate-y-0"
              style={{ top: `${(hour - first) * HOUR}rem` }}
            >
              {`${String(hour).padStart(2, "0")}:00`}
            </Typography>
          ))}
        </Box>
        {days.map((day) => {
          const items = (byDay.get(day) ?? []).filter((item) => item.time !== null);
          const { lane, count } = lanesOf(items, hearingMinutes);
          const showNow =
            day === today &&
            nowTime !== null &&
            hourShare(nowTime, first, last) > 0 &&
            hourShare(nowTime, first, last) < 1;
          return (
            <Box key={day} className="border-grey-100 relative border-t border-l" style={{ height: `${height}rem` }}>
              {hours.slice(1).map((hour) => (
                <Box
                  key={hour}
                  aria-hidden
                  className="border-grey-50 absolute inset-x-0 border-t"
                  style={{ top: `${(hour - first) * HOUR}rem` }}
                />
              ))}
              {items.map((item) => {
                const words = wordsOf(item);
                const top = hourShare(item.time!, first, last) * height;
                const size = Math.max((lengthOf(item, hearingMinutes) / 60) * HOUR - 0.25, 1.75);
                const at = lane.get(item.id) ?? 0;
                return (
                  <Box
                    key={item.id}
                    component="button"
                    type="button"
                    onClick={() => onOpen(day)}
                    title={[words.title, ...words.detail].join(" · ")}
                    className={cn(
                      "bg-primary/10 border-primary hover:bg-primary/20 focus-visible:outline-primary absolute flex cursor-pointer flex-col gap-0.5 overflow-hidden rounded-md border-l-4 px-2 py-1 text-left text-xs focus-visible:outline-2",
                      words.cancelled && "line-through opacity-70",
                    )}
                    style={{
                      top: `${top + 0.125}rem`,
                      height: `${size}rem`,
                      left: `calc(${(at / count) * 100}% + 0.25rem)`,
                      width: `calc(${100 / count}% - 0.5rem)`,
                    }}
                  >
                    <span className="truncate font-bold">{words.title}</span>
                    {words.detail.length > 0 ? (
                      <span className="text-text-secondary truncate">{words.detail.slice(0, 2).join(" · ")}</span>
                    ) : null}
                  </Box>
                );
              })}
              {showNow ? (
                <Box
                  aria-hidden
                  className="bg-primary-dark pointer-events-none absolute inset-x-0 h-0.5"
                  style={{ top: `${hourShare(nowTime!, first, last) * height}rem` }}
                >
                  <Box component="span" className="bg-primary-dark absolute -top-1 -left-1 h-2.5 w-2.5 rounded-full" />
                </Box>
              ) : null}
            </Box>
          );
        })}
      </Box>
    </Card>
  );

  if (single) return grid;
  return (
    <>
      <Box className="hidden md:block">{grid}</Box>
      <Box className="md:hidden">
        <DayCards days={days} today={today} byDay={byDay} bands={bands} wordsOf={wordsOf} onOpen={onOpen} />
      </Box>
    </>
  );
}
