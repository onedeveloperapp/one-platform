import { clockWords, dayProblem, editorWeek, hoursSummary, type HoursWords, spansToSave } from "./meeting-hours";
import { describe, expect, it } from "vitest";

const SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const words: HoursWords = {
  day: (weekday) => SHORT[weekday],
  through: (first, last) => `${first} a ${last}`,
  list: (items) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} e ${items.at(-1)}`),
  span: (from, to) => `das ${from} às ${to}`,
};

describe("a lawyer's hours for meetings", () => {
  it("says a clock the way people say it", () => {
    expect(clockWords("14:00")).toBe("14h");
    expect(clockWords("09:30")).toBe("9h30");
  });

  it("says days in a row as a run, and days apart one by one", () => {
    const week = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, from: "09:00", to: "12:00" }));
    expect(hoursSummary(week, words)).toBe("seg a sex, das 9h às 12h");
    const apart = [1, 3, 5].map((weekday) => ({ weekday, from: "14:00", to: "18:00" }));
    expect(hoursSummary(apart, words)).toBe("seg, qua e sex, das 14h às 18h");
  });

  it("keeps the days with the same spans together, a day with two spans apart", () => {
    const spans = [
      { weekday: 1, from: "14:00", to: "18:00" },
      { weekday: 1, from: "08:00", to: "12:00" },
      ...[2, 3, 4, 5].map((weekday) => ({ weekday, from: "08:00", to: "18:00" })),
    ];
    expect(hoursSummary(spans, words)).toBe("seg, das 8h às 12h e das 14h às 18h · ter a sex, das 8h às 18h");
    expect(hoursSummary([], words)).toBe("");
  });

  it("opens the editor on the lawyer's hours, else the office's, else 8h to 18h on weekdays", () => {
    const own = editorWeek([{ weekday: 2, from: "10:00", to: "11:00" }], null);
    expect(own.find((day) => day.weekday === 2)?.spans).toEqual([{ from: "10:00", to: "11:00" }]);
    expect(own.find((day) => day.weekday === 1)?.spans).toEqual([]);

    const office = editorWeek([], { from: "09:00", to: "17:00", saturdays: true });
    expect(office.find((day) => day.weekday === 6)?.spans).toEqual([{ from: "09:00", to: "17:00" }]);

    const plain = editorWeek([], null);
    expect(plain.find((day) => day.weekday === 5)?.spans).toEqual([{ from: "08:00", to: "18:00" }]);
    expect(plain.find((day) => day.weekday === 6)?.spans).toEqual([]);
    expect(spansToSave(plain)).toHaveLength(5);
  });

  it("says a day typed wrong before it goes", () => {
    expect(dayProblem({ weekday: 1, spans: [{ from: "12:00", to: "09:00" }] })).toBe("order");
    expect(
      dayProblem({
        weekday: 1,
        spans: [
          { from: "08:00", to: "12:00" },
          { from: "11:00", to: "13:00" },
        ],
      }),
    ).toBe("overlap");
    expect(dayProblem({ weekday: 1, spans: [{ from: "08:00", to: "12:00" }] })).toBeNull();
  });
});
