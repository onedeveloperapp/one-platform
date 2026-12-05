import type { ReferredColleague, Route, RouteState } from "@/lib/conversations/routing";

/**
 * The Atendente page's test phone (migration 0344, M7's round 3, item B): who manages the attendant writes as somebody
 * would and reads what the attendant would answer, by the firm's own AI. It simulates the conversation alone: it never
 * opens a case, sends nothing and writes nothing but the AI's own record. These are its pure rules: what the phone
 * accepts, where the simulated conversation stands, and what ONE read, said under each answer.
 */

/** A line of the simulated conversation: the person's, or the attendant's. */
export type TestLine = { from: "person" | "one"; text: string };

/** The most lines a simulated conversation keeps, and the most a line holds. */
export const MOST_TEST_LINES = 16;
export const MOST_TEST_TEXT = 500;

/** Where the simulated new contact stands, as a real conversation's route does (0257). */
export type TestState = RouteState & {
  /** The conversation went to the team (a person called, set aside, referred): ONE says nothing more. */
  team: boolean;
  /** A triage started (the passengers' or an area's script): it goes on as the real one would. */
  triage: boolean;
};

export const TEST_START: TestState = { greeted: false, asked: null, presented: false, team: false, triage: false };

/** The lines the browser sent, trimmed and capped; null when they are no conversation the phone could have had. */
export function testLinesOf(raw: unknown): TestLine[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MOST_TEST_LINES) return null;
  const lines: TestLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const from = (item as { from?: unknown }).from;
    const text = (item as { text?: unknown }).text;
    if ((from !== "person" && from !== "one") || typeof text !== "string") return null;
    const clean = text.trim().slice(0, MOST_TEST_TEXT);
    if (!clean) return null;
    lines.push({ from, text: clean });
  }
  // The phone answers what the person wrote last.
  return lines[lines.length - 1].from === "person" ? lines : null;
}

export function testStateOf(raw: unknown): TestState {
  if (!raw || typeof raw !== "object") return { ...TEST_START };
  const row = raw as Record<string, unknown>;
  return {
    greeted: row.greeted === true,
    asked: typeof row.asked === "string" && row.asked.length <= 60 ? row.asked : null,
    presented: row.presented === true,
    team: row.team === true,
    triage: row.triage === true,
  };
}

/** What ONE read and what it would do, said under the answer: a key of the catalog and its values. */
export type TestNote = { key: string; values: Record<string, string> };

/** What the phone shows after the person's line. */
export type TestAnswer = { reply: string | null; note: TestNote; state: TestState };

/** Where the conversation stands after a way of the routing. */
export function stateAfter(route: Route, state: TestState): TestState {
  switch (route.way) {
    case "greet":
      return { ...state, greeted: true, presented: true };
    case "ask":
      return { ...state, asked: route.key, presented: true };
    case "vacancy_ask":
      return { ...state, asked: "vaga", presented: true };
    case "passenger":
    case "area":
      return { ...state, presented: true, triage: true };
    default:
      return { ...state, presented: true, team: true };
  }
}

/** What ONE read of a new contact and what it would do. */
export function routeNote(route: Route, colleague: ReferredColleague | null = null): TestNote {
  switch (route.way) {
    case "closed":
      return { key: "attendant-test-read-closed", values: {} };
    case "passenger":
      return { key: "attendant-test-read-passenger", values: {} };
    case "area":
      return { key: "attendant-test-read-area", values: { area: route.area.name } };
    case "greet":
      return { key: "attendant-test-read-greet", values: {} };
    case "ask":
      return route.area
        ? { key: "attendant-test-read-ask-area", values: { area: route.area.name } }
        : { key: "attendant-test-read-ask", values: {} };
    case "person":
      return { key: "attendant-test-read-person", values: {} };
    case "decline":
      return colleague
        ? {
            key: "attendant-test-read-referral",
            values: { area: route.areaName, colleague: colleague.name, city: colleague.city },
          }
        : { key: "attendant-test-read-decline", values: { area: route.areaName } };
    case "aside":
      return { key: "attendant-test-read-aside", values: {} };
    case "vacancy":
      return { key: "attendant-test-read-vacancy", values: { vacancy: route.vacancy.title } };
    case "vacancy_ask":
      return { key: "attendant-test-read-vacancy-ask", values: {} };
    case "vacancy_unsure":
      return { key: "attendant-test-read-vacancy-unsure", values: {} };
  }
}

/** What ONE read of a client's question and what it would do: answer, or call the case's lawyer or a person. */
export function clientNote(input: {
  seq: number;
  answered: boolean;
  called: boolean;
  lawyer: string | null;
  flagged: boolean;
  /** The firm keeps ONE's answers to a person for a look first: in a real conversation this one would wait for it. */
  held?: boolean;
  /** The person asked to talk with a lawyer (0350): ONE would offer the lawyer's free times, and pause the case. */
  meeting?: "nao" | "marcar" | "marcar_e_parar" | "remarcar" | "desmarcar";
}): TestNote {
  const seq = String(input.seq);
  const who = { seq, lawyer: input.lawyer ?? "", known: input.lawyer ? "yes" : "no" };
  if (input.meeting === "marcar_e_parar") return { key: "attendant-test-read-client-meeting-pause", values: who };
  if (input.meeting === "marcar" || input.meeting === "remarcar")
    return { key: "attendant-test-read-client-meeting", values: who };
  if (input.meeting === "desmarcar") return { key: "attendant-test-read-client-meeting-off", values: { seq } };
  if (input.flagged) return { key: "attendant-test-read-client-flagged", values: { seq } };
  if (input.held && input.answered && !input.called) return { key: "attendant-test-read-client-held", values: { seq } };
  if (input.called)
    return input.lawyer
      ? { key: "attendant-test-read-client-lawyer", values: { seq, lawyer: input.lawyer } }
      : { key: "attendant-test-read-client-person", values: { seq } };
  return input.answered
    ? { key: "attendant-test-read-client-answered", values: { seq } }
    : { key: "attendant-test-read-client-person", values: { seq } };
}
