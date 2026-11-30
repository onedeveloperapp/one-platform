import { describe, expect, it } from "vitest";

import type { MappedScreen } from "@/lib/court-extension/capture";
import { type LookupNews, type LookupPause, runLookups } from "@/lib/court-extension/lookup-run";
import type { OneLookupApi } from "@/lib/court-extension/one-api";
import { lookupFactsOf, type LookupPlan } from "@/lib/court-robot/lookup";
import type { ScreenDriver } from "@/lib/court-robot/runner";
import type {
  ExtensionLookup,
  ExtensionLookupOutcome,
  ExtensionLookupOwed,
  ExtensionSystem,
} from "@/lib/filing-ways/extension-protocol";

// Every person and number here is invented: the lawsuits are of 2099, and the CPF is one every manual uses.

const SYSTEM: ExtensionSystem = { key: "pje-tjrj", name: "PJe do TJRJ", host: "tjrj.pje.jus.br" };
const OTHER: ExtensionSystem = { key: "eproc-tjsp", name: "eproc do TJSP", host: "eproc1g.tjsp.jus.br" };

const owed = (submissionId: string, system = SYSTEM): ExtensionLookupOwed => ({
  submissionId,
  system,
  caseSeq: 19,
  client: "Cliente",
  sentAt: "2026-11-27T19:50:24Z",
});

const lookupOf = (id: string): ExtensionLookup => ({
  id,
  claim: 1,
  system: SYSTEM,
  caseSeq: 19,
  client: "Cliente",
  facts: lookupFactsOf(
    {
      lookup_id: id,
      claim: 1,
      submission_id: `s-${id}`,
      system_key: "pje-tjrj",
      case_seq: 19,
      kind: "juizado",
      court: "TJSP",
      court_state: "SP",
      cnj_segment: "8",
      cnj_code: "26",
      comarca: "São Paulo",
      sent_at: "2026-11-27T19:50:24Z",
      claimants: [{ name: "Cliente Um de Teste", cpf: "52998224725" }],
      defendant: null,
      lawyer: null,
    },
    new Date("2026-11-29T13:00:00Z"),
  ),
});

/** A court whose screen is always its list, with the rows given. */
function listCourt(rows: string[]): ScreenDriver {
  const screen: MappedScreen = {
    system: "pje-tjrj",
    host: SYSTEM.host,
    path: "/1g/Processo/ConsultaProcesso/listView.seam",
    params: {},
    title: "PJe",
    headings: ["Consulta processos"],
    fields: [],
    tables: [],
    capturedAt: "2026-11-29T13:00:00.000Z",
  };
  return {
    capture: async () => [screen],
    text: async () => "",
    rows: async () => rows,
    fill: async () => true,
    select: async () => true,
    check: async () => true,
    click: async () => true,
    upload: async () => false,
    settle: async () => undefined,
  };
}

/** ONE's calls, standing in: each lookup started as given, the AI's plans as given, the results kept. */
function standInApi(plans: (LookupPlan | null)[], refusals: Record<string, string> = {}) {
  const results: { id: string; outcome: ExtensionLookupOutcome }[] = [];
  const started: string[] = [];
  let read = 0;
  const api = {
    lookupStart: async (submissionId: string) => {
      started.push(submissionId);
      const refused = refusals[submissionId];
      if (refused) return { ok: false as const, error: refused };
      return { ok: true as const, value: { lookup: lookupOf(`l-${submissionId}`) } };
    },
    lookupPlan: async () => {
      const plan = plans[Math.min(read, plans.length - 1)] ?? null;
      read += 1;
      return { ok: true as const, value: { plan } };
    },
    lookupKeep: async () => ({ ok: true as const, value: { held: true } }),
    lookupResult: async (id: string, _claim: number, outcome: ExtensionLookupOutcome) => {
      results.push({ id, outcome });
      return {
        ok: true as const,
        value: { code: outcome.outcome === "found" ? "found" : outcome.outcome },
      };
    },
  } as unknown as OneLookupApi;
  return { api, results, started };
}

function standInPanel(words: ("continue" | "stop")[] = []) {
  const news: LookupNews[] = [];
  const pauses: LookupPause[] = [];
  return {
    news,
    pauses,
    panel: {
      tell: (item: LookupNews) => news.push(item),
      pause: async (pause: LookupPause) => {
        pauses.push(pause);
        return words.shift() ?? "stop";
      },
      stopped: () => false,
    },
  };
}

const LIST: LookupPlan = {
  tela: { tipo: "lista", titulo: "Consulta processos" },
  acoes: [],
  pronto: true,
  pergunta: "",
};
const LOGIN: LookupPlan = { tela: { tipo: "login", titulo: "Entrar" }, acoes: [], pronto: false, pergunta: "" };
const ROW = "PJEC 3140001-10.2099.8.26.0100 | 27/11/2026 | CLIENTE UM DE TESTE X COMPANHIA AEREA";
const every = () => () => undefined;

describe("the lookups of the lawyer's extension", () => {
  it("records the lawsuit found with its number and its row of the court's list, for the system in front only", async () => {
    const { api, results, started } = standInApi([LIST]);
    const { panel, news } = standInPanel();
    const end = await runLookups({
      api,
      driver: listCourt([ROW]),
      system: SYSTEM,
      owed: [owed("a"), owed("b", OTHER)],
      panel,
      every,
    });
    expect(end).toEqual({ found: 1, notFound: 0, unclear: 0, stopped: null });
    expect(started).toEqual(["a"]);
    expect(results).toEqual([
      { id: "l-a", outcome: { outcome: "found", number: "31400011020998260100", receipt: ROW, day: "2026-11-27" } },
    ]);
    expect(news.map((item) => item.kind)).toEqual(["looking", "found"]);
  });

  it("says a lawsuit the court's search does not show as not found, and goes on to the next", async () => {
    const { api, results } = standInApi([LIST]);
    const end = await runLookups({
      api,
      driver: listCourt([]),
      system: SYSTEM,
      owed: [owed("a"), owed("b")],
      panel: standInPanel().panel,
      every,
    });
    expect(end).toEqual({ found: 0, notFound: 2, unclear: 0, stopped: null });
    expect(results.map((item) => item.outcome.outcome)).toEqual(["not_found", "not_found"]);
  });

  it("skips a filing another run took meanwhile, or no longer owed", async () => {
    const { api, results } = standInApi([LIST], { a: "not_available" });
    const end = await runLookups({
      api,
      driver: listCourt([ROW]),
      system: SYSTEM,
      owed: [owed("a"), owed("b")],
      panel: standInPanel().panel,
      every,
    });
    expect(end.found).toBe(1);
    expect(results.map((item) => item.id)).toEqual(["l-b"]);
  });

  it("pauses for the lawyer where the court asks the login, and ends the lookup when they stop", async () => {
    const goOn = standInApi([LOGIN, LIST]);
    const after = standInPanel(["continue"]);
    const found = await runLookups({
      api: goOn.api,
      driver: listCourt([ROW]),
      system: SYSTEM,
      owed: [owed("a")],
      panel: after.panel,
      every,
    });
    expect(after.pauses.map((pause) => pause.kind)).toEqual(["login"]);
    expect(found.found).toBe(1);

    const stops = standInApi([LOGIN]);
    const end = await runLookups({
      api: stops.api,
      driver: listCourt([ROW]),
      system: SYSTEM,
      owed: [owed("a"), owed("b")],
      panel: standInPanel(["stop"]).panel,
      every,
    });
    expect(end).toEqual({ found: 0, notFound: 0, unclear: 0, stopped: "by_lawyer" });
    expect(stops.results).toEqual([{ id: "l-a", outcome: { outcome: "stopped", error: "by_lawyer" } }]);
  });

  it("with no panel open, looks up only what may go alone, and ends at once where only the lawyer can act (0317)", async () => {
    const alone = standInApi([LOGIN, LIST]);
    const panel = standInPanel(["continue"]);
    const end = await runLookups({
      api: alone.api,
      driver: listCourt([ROW]),
      system: SYSTEM,
      owed: [{ ...owed("a"), unattended: true }, owed("b")],
      panel: panel.panel,
      every,
      unattended: true,
    });
    // Nobody is asked: the lookup ends, left to the lawyer's panel, and the one not to go alone is never started.
    expect(panel.pauses).toEqual([]);
    expect(alone.started).toEqual(["a"]);
    expect(end).toEqual({ found: 0, notFound: 0, unclear: 0, stopped: "unattended_login" });
    expect(alone.results).toEqual([{ id: "l-a", outcome: { outcome: "stopped", error: "unattended_login" } }]);
  });
});
