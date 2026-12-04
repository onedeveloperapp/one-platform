import {
  clientNote,
  MOST_TEST_LINES,
  MOST_TEST_TEXT,
  routeNote,
  stateAfter,
  TEST_START,
  testLinesOf,
  testStateOf,
} from "./attendant-test";
import { describe, expect, it } from "vitest";

describe("the Atendente page's test phone", () => {
  it("takes only a conversation the phone could have had, ending on the person's line", () => {
    expect(testLinesOf([{ from: "person", text: "  Oi  " }])).toEqual([{ from: "person", text: "Oi" }]);
    expect(testLinesOf([])).toBeNull();
    expect(testLinesOf([{ from: "one", text: "Oi" }])).toBeNull();
    expect(testLinesOf([{ from: "person", text: "   " }])).toBeNull();
    expect(testLinesOf([{ from: "someone", text: "Oi" }])).toBeNull();
    expect(testLinesOf("Oi")).toBeNull();
    const long = Array.from({ length: MOST_TEST_LINES + 1 }, () => ({ from: "person", text: "Oi" }));
    expect(testLinesOf(long)).toBeNull();
    const [line] = testLinesOf([{ from: "person", text: "a".repeat(MOST_TEST_TEXT + 50) }]) ?? [];
    expect(line.text).toHaveLength(MOST_TEST_TEXT);
  });

  it("reads back only the state it knows, and starts over on anything else", () => {
    expect(testStateOf(null)).toEqual(TEST_START);
    expect(testStateOf({ greeted: true, asked: "area", presented: true, team: "yes", extra: 1 })).toEqual({
      greeted: true,
      asked: "area",
      presented: true,
      team: false,
      triage: false,
    });
  });

  it("goes where the routing goes: a greeting waits, a triage starts, the rest goes to the team", () => {
    expect(stateAfter({ way: "greet" }, TEST_START)).toMatchObject({ greeted: true, presented: true, team: false });
    expect(stateAfter({ way: "passenger" }, TEST_START)).toMatchObject({ triage: true, presented: true });
    expect(stateAfter({ way: "aside" }, TEST_START)).toMatchObject({ team: true, presented: true });
    expect(
      stateAfter({ way: "decline", areaName: "Família", areaKey: "familia", city: null }, TEST_START),
    ).toMatchObject({ team: true });
  });

  it("says the colleague it would refer, or that the firm does not attend the area", () => {
    const decline = { way: "decline", areaName: "Família", areaKey: "familia", city: null } as const;
    expect(routeNote(decline, { name: "Renata Lins", oab: "OAB/GO 99.101", city: "Goiânia", contact: "x" })).toEqual({
      key: "attendant-test-read-referral",
      values: { area: "Família", colleague: "Renata Lins", city: "Goiânia" },
    });
    expect(routeNote(decline)).toEqual({ key: "attendant-test-read-decline", values: { area: "Família" } });
  });

  it("says what it did with a client's question: answered from the link, or called who answers", () => {
    const base = { seq: 41, answered: false, called: false, lawyer: null, flagged: false };
    expect(clientNote({ ...base, answered: true }).key).toBe("attendant-test-read-client-answered");
    expect(clientNote({ ...base, called: true, lawyer: "Caio Rocha" })).toEqual({
      key: "attendant-test-read-client-lawyer",
      values: { seq: "41", lawyer: "Caio Rocha" },
    });
    expect(clientNote({ ...base, called: true }).key).toBe("attendant-test-read-client-person");
    expect(clientNote({ ...base, answered: true, flagged: true }).key).toBe("attendant-test-read-client-flagged");
    expect(clientNote({ ...base, answered: true, held: true })).toEqual({
      key: "attendant-test-read-client-held",
      values: { seq: "41" },
    });
    expect(clientNote({ ...base, called: true, held: true }).key).toBe("attendant-test-read-client-person");
  });
});
