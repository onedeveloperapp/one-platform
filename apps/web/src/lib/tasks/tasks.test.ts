import { describe, expect, it } from "vitest";

import { taskAttentionItems } from "@/lib/tasks/attention";
import { mentionsIn, popDays, type PopStep, readTaskCard, type TaskCard, taskDue } from "@/lib/tasks/tasks";

const card = (over: Partial<TaskCard> = {}): TaskCard => ({
  ...(readTaskCard({ id: "t1", title: "Ler a contestação", column_id: "c1", origin: "internal" }) as TaskCard),
  ...over,
});

describe("where a task's day stands (0320)", () => {
  it("is late by its days, today, tomorrow, within the week or later", () => {
    expect(taskDue(card({ dueOn: "2026-12-01" }), "2026-12-03")).toEqual({ kind: "late", days: 2 });
    expect(taskDue(card({ dueOn: "2026-12-03" }), "2026-12-03")).toEqual({ kind: "today" });
    expect(taskDue(card({ dueOn: "2026-12-04" }), "2026-12-03")).toEqual({ kind: "tomorrow" });
    expect(taskDue(card({ dueOn: "2026-12-08" }), "2026-12-03")).toEqual({ kind: "soon", day: "2026-12-08" });
    expect(taskDue(card({ dueOn: "2026-12-20" }), "2026-12-03")).toEqual({ kind: "later", day: "2026-12-20" });
  });

  it("says nothing of a task with no day or done, and never calls ONE's own task late", () => {
    expect(taskDue(card(), "2026-12-03")).toBeNull();
    expect(taskDue(card({ dueOn: "2026-12-01", doneAt: "2026-12-02T10:00:00Z" }), "2026-12-03")).toBeNull();
    expect(taskDue(card({ dueOn: "2026-12-01", byOne: true }), "2026-12-03")).toEqual({
      kind: "later",
      day: "2026-12-01",
    });
  });
});

describe("the days of a POP's tasks (tarefa-v1)", () => {
  const steps: PopStep[] = [
    { title: "Ler", offset: "D+1u", who: "responsible" },
    { title: "Revisar", offset: "D-2u", who: "function", function: "socio" },
    { title: "Ruim", offset: "D+x", who: "applier" },
  ];

  it("counts from the notice and back from the fatal day, on the court's calendar at the place", () => {
    const days = popDays(
      steps,
      { startsOn: "2026-12-03", endsOn: "2026-12-15", notBefore: "2026-12-03" },
      {
        place: { proceeding_kind: "juizado", system: "eproc", comarca: "São Paulo" },
        years: [{ year: 2026, all_comarcas: false, comarcas: ["São Paulo"] }],
        days_off: [
          {
            day: "2026-12-04",
            kind: "closed",
            label: "Feriado local",
            proceeding_kinds: [],
            systems: [],
            comarcas: ["São Paulo"],
          },
        ],
      },
    );
    expect(days.map((day) => day.day)).toEqual(["2026-12-07", "2026-12-11", null]);
    expect(days[0]?.passed).toEqual([{ day: "2026-12-04", label: "Feriado local" }]);
  });

  it("counts an internal event with weekends and national holidays only", () => {
    const days = popDays([steps[0] as PopStep], { startsOn: "2026-11-19", endsOn: "2026-11-19" }, null);
    expect(days[0]?.day).toBe("2026-11-23");
  });
});

describe("who a comment names", () => {
  it("finds the colleagues written with @ and their whole name", () => {
    const people = [
      { id: "lia", name: "Lia Martins" },
      { id: "rui", name: "Rui Costa" },
      { id: "x", name: "" },
    ];
    expect(mentionsIn("@Lia Martins veja a página 14", people)).toEqual(["lia"]);
    expect(mentionsIn("Rui Costa sem arroba", people)).toEqual([]);
  });
});

describe("the late tasks on the home and the bell", () => {
  it("are one line each, then how many more, and none when nothing is late", () => {
    const late = [card({ id: "a", dueOn: "2026-12-01", caseSeq: 19 }), card({ id: "b", dueOn: "2026-12-02" })];
    const items = taskAttentionItems({ lateTotal: 4, late, todayTotal: 0, today: [] }, "2026-12-03");
    expect(items.map((item) => item.id)).toEqual(["task:a", "task:b", "tasks:late"]);
    expect(items[0]?.detail).toEqual({ key: "pending-task-detail-case", values: { days: 2, seq: 19 } });
    expect(items[2]?.count).toBe(2);
    expect(taskAttentionItems({ lateTotal: 0, late: [], todayTotal: 1, today: [] }, "2026-12-03")).toEqual([]);
    expect(taskAttentionItems(null, "2026-12-03")).toEqual([]);
  });
});
