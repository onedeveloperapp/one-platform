import { describe, expect, it } from "vitest";

import { teamAttentionItems, teamAttentionOf } from "@/lib/team/attention";

const NOW = new Date("2026-12-04T12:00:00Z");

describe("what waits for a decision in Equipe", () => {
  it("reads the vacancies with candidates waiting and the payroll months left open, nothing else", () => {
    expect(
      teamAttentionOf({
        vacancies: [
          { vacancy_id: "v1", title: "Vaga de estágio", waiting: 2, since: "2026-11-30T12:00:00Z" },
          { vacancy_id: "v2", title: "Vaga sem ninguém", waiting: 0, since: null },
          { title: "Sem id", waiting: 1 },
        ],
        payroll: ["2026-10", "outubro", 3],
      }),
    ).toEqual({
      vacancies: [{ vacancyId: "v1", title: "Vaga de estágio", waiting: 2, since: "2026-11-30T12:00:00Z" }],
      payroll: ["2026-10"],
    });
    expect(teamAttentionOf(null)).toBeNull();
  });

  it("makes each a line of the center, one click from where it is decided", () => {
    const items = teamAttentionItems(
      { vacancies: [{ vacancyId: "v1", title: "Vaga de estágio", waiting: 2, since: null }], payroll: ["2026-10"] },
      NOW,
    );
    expect(items.map((item) => [item.id, item.href, item.count])).toEqual([
      ["vacancy:v1", "/equipe/vagas?vaga=v1", 2],
      ["payroll:2026-10", "/equipe/folha?mes=2026-10", 1],
    ]);
    // With no day to count from, the candidates wait one day at least.
    expect(items[0].detail).toEqual({
      key: "pending-candidates-waiting-detail",
      values: { title: "Vaga de estágio", days: 1 },
    });
    expect(teamAttentionItems(null, NOW)).toEqual([]);
  });
});
