import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CourtCalendar, DeadlinePlace } from "./deadlines.ts";
import { courtDayOff } from "./deadlines.ts";
import { popOffsetCode, popTaskDay, readPopOffset, type PopEvent, type PopOffset } from "./tasks.ts";

const EMPTY: CourtCalendar = { years: [], days: [] };
const NOWHERE: DeadlinePlace = { proceedingKind: null, system: null, comarca: null };
const SAO_PAULO: DeadlinePlace = { proceedingKind: "juizado", system: "eproc", comarca: "São Paulo" };
const CLOSED_IN_SAO_PAULO: CourtCalendar = {
  years: [{ year: 2026, allComarcas: false, comarcas: ["São Paulo"] }],
  days: [
    { day: "2026-12-08", kind: "closed", label: "Nossa Senhora da Conceição", proceedingKinds: [], systems: [], comarcas: ["São Paulo"] },
    { day: "2026-12-09", kind: "partial", label: "Expediente a partir das 12h", proceedingKinds: [], systems: [], comarcas: [] },
  ],
};

// A deadline whose term starts on Thursday 2026-12-03 and ends on Tuesday 2026-12-15.
const REPLICA: PopEvent = { startsOn: "2026-12-03", endsOn: "2026-12-15" };
const offset = (code: string): PopOffset => {
  const read = readPopOffset(code);
  assert.ok(read, code);
  return read;
};
const dayOf = (event: PopEvent, code: string, calendar: CourtCalendar = EMPTY, place: DeadlinePlace = NOWHERE): string => {
  const outcome = popTaskDay(event, offset(code), calendar, place);
  assert.ok(outcome.ok, code);
  return outcome.result.day;
};

describe("the code of a POP's offset", () => {
  it("reads D+N, D-N and the working days, and writes them back the same", () => {
    assert.deepEqual(readPopOffset("D+2"), { direction: "after", days: 2, counting: "calendar" });
    assert.deepEqual(readPopOffset("d-3u"), { direction: "before", days: 3, counting: "business" });
    assert.deepEqual(readPopOffset(" D + 1 u "), { direction: "after", days: 1, counting: "business" });
    for (const code of ["D+0", "D-0u", "D+12u", "D-365"]) assert.equal(popOffsetCode(offset(code)), code);
  });

  it("refuses what is no offset", () => {
    for (const code of ["", "D", "D+", "D*2", "2", "D+366", "D-1000u", "D+2x", null, undefined]) {
      assert.equal(readPopOffset(code), null, String(code));
    }
  });
});

describe("the day of a POP's task", () => {
  it("counts calendar days from the start and back from the end", () => {
    assert.equal(dayOf(REPLICA, "D+2"), "2026-12-05");
    assert.equal(dayOf(REPLICA, "D-4"), "2026-12-11");
    assert.equal(dayOf(REPLICA, "D+0"), "2026-12-03");
    assert.equal(dayOf(REPLICA, "D-0"), "2026-12-15");
  });

  it("counts working days past the weekends", () => {
    assert.equal(dayOf(REPLICA, "D+1u"), "2026-12-04");
    assert.equal(dayOf(REPLICA, "D+2u"), "2026-12-07");
    // Back from Tuesday the 15th: Monday the 14th, then Friday the 11th.
    assert.equal(dayOf(REPLICA, "D-1u"), "2026-12-14");
    assert.equal(dayOf(REPLICA, "D-2u"), "2026-12-11");
  });

  it("moves a day off the way the task points when it counts no days", () => {
    const weekend: PopEvent = { startsOn: "2026-12-05", endsOn: "2026-12-05" };
    assert.equal(dayOf(weekend, "D+0u"), "2026-12-07");
    assert.equal(dayOf(weekend, "D-0u"), "2026-12-04");
    const ending: PopEvent = { startsOn: "2026-12-01", endsOn: "2026-12-06" };
    assert.equal(dayOf(ending, "D-0u"), "2026-12-04");
  });

  it("skips the national holidays and says them", () => {
    // Friday 2026-11-20 is the Dia Nacional de Zumbi e da Consciência Negra.
    const outcome = popTaskDay({ startsOn: "2026-11-19", endsOn: "2026-11-30" }, offset("D+1u"), EMPTY, NOWHERE);
    assert.ok(outcome.ok);
    assert.equal(outcome.result.day, "2026-11-23");
    assert.deepEqual(outcome.result.passed, [{ day: "2026-11-20", label: "Dia Nacional de Zumbi e da Consciência Negra" }]);
  });

  it("skips a day the court was closed at the lawsuit's place, and only there", () => {
    // From Thursday the 3rd: Friday the 4th, Monday the 7th, the 8th closed in São Paulo, Wednesday the 9th.
    assert.equal(dayOf(REPLICA, "D+3u", CLOSED_IN_SAO_PAULO, SAO_PAULO), "2026-12-09");
    assert.equal(
      dayOf(REPLICA, "D+3u", CLOSED_IN_SAO_PAULO, { proceedingKind: "juizado", system: "eproc", comarca: "Campinas" }),
      "2026-12-08",
    );
    // A place not known counts the closure, as the deadlines do.
    assert.equal(dayOf(REPLICA, "D+3u", CLOSED_IN_SAO_PAULO, NOWHERE), "2026-12-09");
  });

  it("counts a day of partial business and a suspension of the terms as working days", () => {
    // From Tuesday the 8th (closed): the 9th, of partial business, is the first working day after it.
    assert.equal(dayOf({ startsOn: "2026-12-07", endsOn: "2026-12-20" }, "D+1u", CLOSED_IN_SAO_PAULO, SAO_PAULO), "2026-12-09");
    // Inside the year-end suspension (20/12 to 20/01) the firm works: Monday the 21st follows Friday the 18th.
    assert.equal(dayOf({ startsOn: "2026-12-18", endsOn: "2027-01-29" }, "D+1u"), "2026-12-21");
  });

  it("says a task that falls after the event's last day, and puts one that falls before its floor on the floor", () => {
    const short: PopEvent = { startsOn: "2026-12-03", endsOn: "2026-12-04", notBefore: "2026-12-03" };
    const after = popTaskDay(short, offset("D+3"), EMPTY, NOWHERE);
    assert.ok(after.ok);
    assert.equal(after.result.day, "2026-12-06");
    assert.equal(after.result.afterEnd, true);
    const before = popTaskDay(short, offset("D-5u"), EMPTY, NOWHERE);
    assert.ok(before.ok);
    assert.equal(before.result.day, "2026-12-03");
    assert.equal(before.result.moved, true);
    const inside = popTaskDay(REPLICA, offset("D-2u"), EMPTY, NOWHERE);
    assert.ok(inside.ok);
    assert.equal(inside.result.afterEnd, false);
    assert.equal(inside.result.moved, false);
  });

  it("lets the tasks of an event of one day fall before it, never before the day the POP is applied", () => {
    // An admission on Tuesday 2026-12-08, its POP applied on Thursday the 3rd.
    const admission: PopEvent = { startsOn: "2026-12-08", endsOn: "2026-12-08", notBefore: "2026-12-03" };
    assert.equal(dayOf(admission, "D-2u"), "2026-12-04");
    assert.equal(dayOf(admission, "D+1u"), "2026-12-09");
    const late = popTaskDay(admission, offset("D-10"), EMPTY, NOWHERE);
    assert.ok(late.ok);
    assert.equal(late.result.day, "2026-12-03");
    assert.equal(late.result.moved, true);
  });

  it("refuses an event it cannot read and an offset out of bounds", () => {
    assert.deepEqual(popTaskDay({ startsOn: "2026-12-15", endsOn: "2026-12-03" }, offset("D+1"), EMPTY, NOWHERE), {
      ok: false,
      code: "invalid_event",
    });
    assert.deepEqual(popTaskDay({ startsOn: "03/12/2026", endsOn: "2026-12-15" }, offset("D+1"), EMPTY, NOWHERE), {
      ok: false,
      code: "invalid_event",
    });
    assert.deepEqual(popTaskDay({ ...REPLICA, notBefore: "amanhã" }, offset("D+1"), EMPTY, NOWHERE), {
      ok: false,
      code: "invalid_event",
    });
    assert.deepEqual(
      popTaskDay(REPLICA, { direction: "after", days: 400, counting: "calendar" }, EMPTY, NOWHERE),
      { ok: false, code: "invalid_offset" },
    );
    assert.deepEqual(popTaskDay(REPLICA, { direction: "after", days: 1.5, counting: "business" }, EMPTY, NOWHERE), {
      ok: false,
      code: "invalid_offset",
    });
  });
});

describe("a day off at the lawsuit's place", () => {
  it("is a weekend, a national holiday or a closure there, never a partial day", () => {
    assert.deepEqual(courtDayOff("2026-12-05", EMPTY, NOWHERE), { off: true, label: null });
    assert.deepEqual(courtDayOff("2026-12-25", EMPTY, NOWHERE), { off: true, label: "Natal" });
    assert.deepEqual(courtDayOff("2026-12-08", CLOSED_IN_SAO_PAULO, SAO_PAULO), { off: true, label: "Nossa Senhora da Conceição" });
    assert.deepEqual(courtDayOff("2026-12-09", CLOSED_IN_SAO_PAULO, SAO_PAULO), { off: false, label: null });
    assert.deepEqual(courtDayOff("2026-12-04", EMPTY, NOWHERE), { off: false, label: null });
    assert.deepEqual(courtDayOff("not a day", EMPTY, NOWHERE), { off: true, label: null });
  });
});
