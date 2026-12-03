import { courtDayOff, DEADLINE_FIRST_DAY, DEADLINE_LAST_DAY, type CourtCalendar, type DeadlinePlace } from "@flyee/rules/deadlines";
import { readDay } from "@flyee/rules/person";

/**
 * The day of a task a firm's procedure (POP) creates (item I of M7, the owner's decisions of 2026-12-03). A POP's task
 * says when it falls relative to the event that pulled the POP: D+N days after it, D-N days before it, and with "úteis"
 * the days are the firm's working days at the lawsuit's place, read on the court's calendar the deadlines already use
 * (`courtDayOff`). The event has a first day and a last one: a confirmed deadline starts on the day its term starts and
 * ends on its fatal day, so "after" counts from the start and "before" counts back from the end; an event of one day
 * (a case opened, an admission, a departure) has both on the same day. Pure: the same input gives the same day,
 * whenever and wherever it is counted.
 */
export const TASK_RULE_VERSION = "tarefa-v1";

export const POP_DIRECTIONS = ["after", "before"] as const;
export type PopDirection = (typeof POP_DIRECTIONS)[number];

export const POP_COUNTINGS = ["calendar", "business"] as const;
export type PopCounting = (typeof POP_COUNTINGS)[number];

/** No step of a procedure falls further than a year from its event. */
export const MAX_POP_DAYS = 365;

/** When a POP's task falls: D+2 is two days after, D-2u two working days before. */
export interface PopOffset {
  direction: PopDirection;
  days: number;
  counting: PopCounting;
}

/**
 * The event that pulled the POP: its first day and its last one, the same for an event of one day. `notBefore` is the
 * first day a task may fall on: for a deadline, the later of the term's start and the day the POP is applied (nobody
 * prepares a reply before the notice, nor in the past); for an admission, the day the POP is applied, its tasks before
 * the admission day being the point of them. None: no floor.
 */
export interface PopEvent {
  startsOn: string;
  endsOn: string;
  notBefore?: string | null;
}

export interface PopTaskDay {
  /** The task's day. */
  day: string;
  /** The holidays and the days the court was closed the count passed over, with their labels (weekends are not said). */
  passed: { day: string; label: string }[];
  /** An "after" task that falls past the event's last day (a task after a deadline's fatal day): the screen says so. */
  afterEnd: boolean;
  /** A task that would fall before `notBefore`: it is put on that day, and the screen says so. */
  moved: boolean;
}

export type PopTaskDayFailure = "invalid_offset" | "invalid_event";

const MS_PER_DAY = 86_400_000;

function dayNumber(day: string): number | null {
  if (day < DEADLINE_FIRST_DAY || day > DEADLINE_LAST_DAY) return null;
  const read = readDay(day);
  return read ? Date.UTC(read.year, read.month - 1, read.day) / MS_PER_DAY : null;
}

const dayText = (number: number): string => new Date(number * MS_PER_DAY).toISOString().slice(0, 10);

/** Whether an offset is one a POP may hold. */
export function isPopOffset(offset: PopOffset): boolean {
  return (
    (POP_DIRECTIONS as readonly string[]).includes(offset.direction) &&
    (POP_COUNTINGS as readonly string[]).includes(offset.counting) &&
    Number.isInteger(offset.days) &&
    offset.days >= 0 &&
    offset.days <= MAX_POP_DAYS
  );
}

/** The short code of an offset, as the firm writes it and the database keeps it: "D+2", "D-3u", "D+0". */
export function popOffsetCode(offset: PopOffset): string {
  return `D${offset.direction === "before" ? "-" : "+"}${offset.days}${offset.counting === "business" ? "u" : ""}`;
}

/** Reads a code ("D+2", "d-3u", "D + 1 u"); null when it is none. */
export function readPopOffset(code: string | null | undefined): PopOffset | null {
  const match = /^d\s*([+-])\s*(\d{1,3})\s*(u?)$/i.exec((code ?? "").trim());
  if (!match) return null;
  const offset: PopOffset = {
    direction: match[1] === "-" ? "before" : "after",
    days: Number(match[2]),
    counting: match[3] ? "business" : "calendar",
  };
  return isPopOffset(offset) ? offset : null;
}

/**
 * The day of a POP's task. Calendar days count every day from the event's day; working days skip the weekends, the
 * national holidays and the days the court was closed at the place (the place of an internal task is none, and its
 * calendar empty: only weekends and national holidays). D+0u on a day off is the next working day, D-0u the one before.
 * No task falls before the event's `notBefore`: one that would (a deadline whose term is shorter than the POP thought,
 * a POP applied late) is put on that day and said so.
 */
export function popTaskDay(
  event: PopEvent,
  offset: PopOffset,
  calendar: CourtCalendar,
  place: DeadlinePlace,
): { ok: true; result: PopTaskDay } | { ok: false; code: PopTaskDayFailure } {
  if (!isPopOffset(offset)) return { ok: false, code: "invalid_offset" };
  const start = dayNumber(event.startsOn);
  const end = dayNumber(event.endsOn);
  const floor = event.notBefore ? dayNumber(event.notBefore) : null;
  if (start === null || end === null || end < start) return { ok: false, code: "invalid_event" };
  if (event.notBefore && floor === null) return { ok: false, code: "invalid_event" };

  const step = offset.direction === "after" ? 1 : -1;
  let number = offset.direction === "after" ? start : end;
  const passed: { day: string; label: string }[] = [];
  const offOn = (at: number): boolean => {
    const off = courtDayOff(dayText(at), calendar, place);
    if (off.off && off.label !== null) passed.push({ day: dayText(at), label: off.label });
    return off.off;
  };

  if (offset.counting === "calendar") {
    number += step * offset.days;
  } else {
    // The event's own day is day 0: a day off is first moved past, the way the task points.
    let guard = 0;
    while (offOn(number) && guard < MAX_POP_DAYS * 2) {
      number += step;
      guard += 1;
    }
    let counted = 0;
    while (counted < offset.days && guard < MAX_POP_DAYS * 4) {
      number += step;
      guard += 1;
      if (!offOn(number)) counted += 1;
    }
  }

  const moved = floor !== null && number < floor;
  const day = moved ? floor : number;
  return {
    ok: true,
    result: {
      day: dayText(day),
      passed,
      afterEnd: offset.direction === "after" && day > end,
      moved,
    },
  };
}
