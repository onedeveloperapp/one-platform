import { describe, expect, it } from "vitest";

import {
  cardDetailOf,
  columnOf,
  columnSum,
  type FunnelCard,
  funnelOf,
  LOST_COLUMN,
  monthOf,
  originRate,
  originsTotal,
  peopleMove,
  problemKey,
  readFunnelOutput,
  recentMonths,
  standingLine,
  subjectLine,
  whenOf,
  WON_COLUMN,
} from "@/lib/funnel/funnel";

const STAGE_A = "11111111-1111-4111-8111-111111111111";
const STAGE_B = "22222222-2222-4222-8222-222222222222";

const raw = {
  month: "2026-12-01",
  areas: [
    { id: "a1", name: "Direito do Passageiro", module: true },
    { id: "a2", name: "Família", module: false },
    { id: null, name: "sem id" },
  ],
  area: { id: "a2", name: "Família", kind: "script", proposed: false },
  stages: [
    { id: STAGE_A, key: "novo_contato", name: "Novo contato", rule: null },
    { id: STAGE_B, key: null, name: "Reunião marcada", rule: "A pessoa marcou dia e hora." },
  ],
  cards: [
    {
      id: "c1",
      name: "Renata Moura",
      stage_id: STAGE_B,
      outcome: null,
      subject: { tipo: "Divórcio consensual" },
      origin: "referral",
      value_cents: 450000,
      value_by: "person",
      one_now: false,
      last_direction: "in",
      last_at: "2026-12-04T12:00:00Z",
      last_move: {
        by_one: true,
        by: "reading",
        excerpt: "pode ser quinta às 15h",
        at: "2026-12-04T13:00:00Z",
        undoable: true,
      },
    },
    { id: "c2", name: "", stage_id: STAGE_A, outcome: "won", case_seq: 209, subject: {}, origin: "ads" },
    { id: null, stage_id: STAGE_A },
  ],
  numbers: { open: 1, open_with_value: 1, open_value_cents: 450000, leads: 2, won: 1, lost: 0, alone: 1 },
  origins: [{ origin: "referral", leads: 5, qualified: 3, cases: 2 }],
  reasons: ["Sem resposta", 3],
  firm_reasons: [{ id: "r1", name: "Mudou de cidade" }],
  mode: "approval",
  may: { stages: true, move: true },
};

describe("the Funil's reading", () => {
  it("reads the board and leaves out what is not one", () => {
    const funnel = funnelOf(raw);
    expect(funnel).not.toBeNull();
    expect(funnel?.areas.map((area) => area.id)).toEqual(["a1", "a2"]);
    expect(funnel?.area).toEqual({ id: "a2", name: "Família", kind: "script", proposed: false });
    expect(funnel?.cards.map((card) => card.id)).toEqual(["c1", "c2"]);
    expect(funnel?.cards[0].lastMove?.undoable).toBe(true);
    expect(funnel?.reasons).toEqual(["Sem resposta"]);
    expect(funnel?.mode).toBe("approval");
    expect(funnelOf(null)).toBeNull();
    expect(funnelOf({ month: "2026-12-01" })).toBeNull();
  });

  it("reads a card's panel only with its id and its kind", () => {
    expect(
      cardDetailOf({ id: "c1", kind: "module", events: [{ id: 3, kind: "moved", at: "2026-12-04T13:00:00Z" }] }),
    ).toMatchObject({ id: "c1", kind: "module", events: [{ id: 3, kind: "moved" }] });
    expect(cardDetailOf({ id: "c1", kind: "other" })).toBeNull();
  });
});

describe("the board", () => {
  const funnel = funnelOf(raw)!;

  it("puts a card in its stage, the case opened or the lost", () => {
    expect(columnOf({ outcome: null, stageId: STAGE_B })).toBe(STAGE_B);
    expect(columnOf({ outcome: "won", stageId: STAGE_B })).toBe(WON_COLUMN);
    expect(columnOf({ outcome: "lost", stageId: STAGE_B })).toBe(LOST_COLUMN);
  });

  it("lets a person move an area's cards, never the module's", () => {
    expect(peopleMove(funnel)).toBe(true);
    expect(peopleMove({ ...funnel, area: { ...funnel.area!, kind: "module" } })).toBe(false);
    expect(peopleMove({ ...funnel, may: { stages: true, move: false } })).toBe(false);
    expect(peopleMove({ ...funnel, area: null })).toBe(false);
  });

  it("adds a column's values, says nothing when none has one, and never adds the lost", () => {
    expect(columnSum([{ valueCents: 100 }, { valueCents: null }, { valueCents: 250 }], STAGE_A)).toBe(350);
    expect(columnSum([{ valueCents: null }], STAGE_A)).toBeNull();
    expect(columnSum([{ valueCents: 100 }], LOST_COLUMN)).toBeNull();
  });
});

describe("the origins", () => {
  it("gives a rate only from five leads", () => {
    expect(originRate({ leads: 4, cases: 4 })).toBeNull();
    expect(originRate({ leads: 9, cases: 5 })).toBe(56);
  });

  it("adds every origin into the total", () => {
    expect(
      originsTotal([
        { origin: "ads", leads: 14, qualified: 9, cases: 6 },
        { origin: "referral", leads: 5, qualified: 4, cases: 3 },
      ]),
    ).toEqual({ origin: "total", leads: 19, qualified: 13, cases: 9 });
  });
});

describe("what a card says", () => {
  const funnel = funnelOf(raw)!;
  const card = funnel.cards[0];

  it("names a passenger's problem by the cases' words, and asks for what was not said", () => {
    expect(problemKey("missed_connection")).toBe("case-incident-missed-connection");
    expect(problemKey("change")).toBe("funil-problem-change");
    expect(
      subjectLine({ problem: null, airline: null, from: null, to: null, delayHours: null, kind: null }, "module"),
    ).toEqual({ key: "funil-card-no-problem" });
    expect(
      subjectLine({ problem: "delay", airline: "LATAM", from: null, to: null, delayHours: 6, kind: null }, "module"),
    ).toBeNull();
    expect(
      subjectLine({ problem: null, airline: null, from: null, to: null, delayHours: null, kind: null }, "script"),
    ).toEqual({ key: "funil-card-no-subject" });
  });

  it("says first the suggestion, then the words ONE moved on, then who moved it, then the conversation", () => {
    const suggested: FunnelCard = {
      ...card,
      suggested: { stageId: STAGE_B, excerpt: "quinta", at: "2026-12-04T13:00:00Z" },
    };
    expect(standingLine(suggested, funnel.stages)).toEqual({
      key: "funil-card-suggested",
      values: { stage: "Reunião marcada" },
    });
    expect(standingLine(card, funnel.stages)).toEqual({
      key: "funil-card-read",
      values: { excerpt: "pode ser quinta às 15h" },
    });
    const byPerson: FunnelCard = {
      ...card,
      lastMove: {
        byOne: false,
        who: "Ana Ribeiro",
        by: null,
        fromStageId: STAGE_A,
        excerpt: null,
        at: "2026-12-02T16:40:00Z",
        undoable: false,
      },
    };
    expect(standingLine(byPerson, funnel.stages)?.key).toBe("funil-card-moved-by");
    const quiet: FunnelCard = { ...card, lastMove: null };
    expect(standingLine(quiet, funnel.stages)).toEqual({
      key: "funil-card-wrote",
      values: { at: "2026-12-04T12:00:00Z" },
    });
    expect(standingLine({ ...quiet, oneNow: true }, funnel.stages)?.key).toBe("funil-card-wrote-one");
    expect(standingLine({ ...quiet, with: "Ana Ribeiro" }, funnel.stages)).toEqual({
      key: "funil-card-with",
      values: { who: "Ana Ribeiro" },
    });
  });

  it("says the case a card became, and why it was lost", () => {
    expect(standingLine(funnel.cards[1], funnel.stages)).toEqual({ key: "funil-card-case", values: { seq: 209 } });
    expect(standingLine({ ...card, outcome: "lost", lostReason: "Achou caro" }, funnel.stages)).toEqual({
      key: "funil-card-lost",
      values: { reason: "Achou caro" },
    });
  });
});

describe("ONE's reading of a conversation", () => {
  const candidates = [{ id: STAGE_A }, { id: STAGE_B }];

  it("moves only to a stage it was offered, with the words that show it", () => {
    expect(readFunnelOutput({ etapa: "e2", trecho: "pode ser quinta" }, candidates)).toEqual({
      stageId: STAGE_B,
      excerpt: "pode ser quinta",
    });
    expect(readFunnelOutput({ etapa: "e3", trecho: "pode ser quinta" }, candidates)).toBeNull();
    expect(readFunnelOutput({ etapa: "e1", trecho: "" }, candidates)).toBeNull();
    expect(readFunnelOutput({ etapa: "nenhuma" }, candidates)).toBeNull();
    expect(readFunnelOutput("e1", candidates)).toBeNull();
  });
});

describe("the page's moments", () => {
  const now = new Date("2026-12-04T15:00:00Z");

  it("says a moment as the board does", () => {
    expect(whenOf("2026-12-04T14:59:40Z", now)).toEqual({ key: "funil-when-now" });
    expect(whenOf("2026-12-04T14:48:00Z", now)).toEqual({ key: "funil-when-minutes", values: { n: 12 } });
    expect(whenOf("2026-12-04T12:30:00Z", now)).toEqual({ key: "funil-when-hours", values: { n: 2 } });
    expect(whenOf("2026-12-03T12:00:00Z", now)).toEqual({ key: "funil-when-yesterday" });
    expect(whenOf("2026-12-01T12:00:00Z", now)).toEqual({ key: "funil-when-day", values: { day: "01/12" } });
    expect(whenOf(null, now)).toBeNull();
  });

  it("reads the month of the address and lists the last ones", () => {
    expect(monthOf("2026-11")).toBe("2026-11-01");
    expect(monthOf("2026-13")).toBeNull();
    expect(monthOf(undefined)).toBeNull();
    expect(recentMonths(now, 3)).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(recentMonths(new Date("2027-01-15T12:00:00Z"), 2)).toEqual(["2027-01", "2026-12"]);
  });
});
