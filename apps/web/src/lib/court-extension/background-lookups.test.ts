import { describe, expect, it } from "vitest";

import {
  ASK_EVERY_MS,
  type CourtPage,
  entryOf,
  learnedEntry,
  lookUpAlone,
  lookupsAlone,
  mayAsk,
  screenSignedOut,
} from "@/lib/court-extension/background-lookups";
import type { MappedField, MappedScreen } from "@/lib/court-extension/capture";
import type { OneLookupApi } from "@/lib/court-extension/one-api";
import { lookupFactsOf } from "@/lib/court-robot/lookup";
import type { ScreenDriver } from "@/lib/court-robot/runner";
import type {
  ExtensionLookupOutcome,
  ExtensionLookupOwed,
  ExtensionSituation,
  ExtensionSystem,
} from "@/lib/filing-ways/extension-protocol";

// Every person and number here is invented: the lawsuits are of 2099, and the CPF is one every manual uses.

const SYSTEM: ExtensionSystem = { key: "pje-tjrj", name: "PJe do TJRJ", host: "tjrj.pje.jus.br", entry: "/1g/" };
const NO_ENTRY: ExtensionSystem = { key: "eproc-tjsp", name: "eproc do TJSP", host: "eproc1g.tjsp.jus.br" };
const PAGE: CourtPage = { host: SYSTEM.host, signedOut: false, tabId: 7, windowId: 3, entry: null };
const ROW = "PJEC 3140001-10.2099.8.26.0100 | 27/11/2026 | CLIENTE UM DE TESTE X COMPANHIA AEREA";

const owed = (submissionId: string, system = SYSTEM, unattended = true): ExtensionLookupOwed => ({
  submissionId,
  system,
  caseSeq: 19,
  client: "Cliente",
  sentAt: "2026-11-27T19:50:24Z",
  unattended,
});

const situation = (more: Partial<ExtensionSituation> = {}): ExtensionSituation => ({
  lawyer: "Ana Lima",
  firm: "Lima Advogados",
  batches: [],
  lookups: [owed("a")],
  outdated: false,
  minimum: "0.6.0",
  current: "0.6.0",
  background: true,
  ...more,
});

const field = (more: Partial<MappedField>): MappedField => ({
  kind: "input",
  type: "text",
  id: null,
  name: null,
  label: null,
  required: false,
  disabled: false,
  readOnly: false,
  visible: true,
  options: null,
  optionCount: null,
  selector: "#campo",
  index: 0,
  ...more,
});

const screen = (fields: MappedField[]): MappedScreen => ({
  system: "pje-tjrj",
  host: SYSTEM.host,
  path: "/1g/Painel/painel_usuario/advogado.seam",
  params: {},
  title: "PJe",
  headings: [],
  fields,
  tables: [],
  capturedAt: "2026-11-30T13:00:00.000Z",
});

/** A court whose screen is the one given, then its list with the rows given; what it was asked is kept. */
function court(first: MappedScreen[], rows: string[]) {
  let read = 0;
  const pressed: string[] = [];
  const driver: ScreenDriver = {
    capture: async () => (read++ === 0 ? first : [screen([])]),
    text: async () => "",
    rows: async () => rows,
    fill: async () => true,
    select: async () => true,
    check: async () => true,
    click: async (target) => {
      pressed.push(target.selector);
      return true;
    },
    upload: async () => false,
    settle: async () => undefined,
  };
  return { driver, pressed };
}

function standIn(answer: ExtensionSituation | null) {
  const opened: { url: string; windowId: number | null }[] = [];
  const closed: number[] = [];
  const held: (number | null)[] = [];
  const results: ExtensionLookupOutcome[] = [];
  const api = {
    situation: async () => (answer ? { ok: true as const, value: answer } : { ok: false as const, error: "offline" }),
    lookupStart: async (submissionId: string) => ({
      ok: true as const,
      value: {
        lookup: {
          id: `l-${submissionId}`,
          claim: 1,
          system: SYSTEM,
          caseSeq: 19,
          client: "Cliente",
          facts: lookupFactsOf(
            {
              lookup_id: `l-${submissionId}`,
              claim: 1,
              submission_id: submissionId,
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
            new Date("2026-11-30T13:00:00Z"),
          ),
        },
      },
    }),
    lookupPlan: async () => ({
      ok: true as const,
      value: { plan: { tela: { tipo: "lista", titulo: "Consulta" }, acoes: [], pronto: true, pergunta: "" } },
    }),
    lookupKeep: async () => ({ ok: true as const, value: { held: true } }),
    lookupResult: async (_id: string, _claim: number, outcome: ExtensionLookupOutcome) => {
      results.push(outcome);
      return { ok: true as const, value: { code: outcome.outcome } };
    },
  } as unknown as Pick<import("@/lib/court-extension/one-api").OneApi, "situation"> & OneLookupApi;
  return { api, opened, closed, held, results };
}

const depsOf = (stand: ReturnType<typeof standIn>, driver: ScreenDriver) => ({
  api: stand.api,
  openTab: async (url: string, windowId: number | null) => {
    stand.opened.push({ url, windowId });
    return 99;
  },
  closeTab: async (tabId: number) => {
    stand.closed.push(tabId);
  },
  holding: async (tabId: number | null) => {
    stand.held.push(tabId);
  },
  driverFor: () => driver,
  tabGone: () => false,
  every: () => () => undefined,
});

describe("the lookups with no panel open (0317)", () => {
  it("asks ONE only from a logged-in page of a linked extension, never its own tab, at most every ten minutes", () => {
    const now = 1_000_000_000;
    const base = { linked: true, lastAsked: null, now, ownTab: null };
    expect(mayAsk(PAGE, base)).toBe(true);
    expect(mayAsk(PAGE, { ...base, linked: false })).toBe(false);
    expect(mayAsk({ ...PAGE, signedOut: true }, base)).toBe(false);
    expect(mayAsk(PAGE, { ...base, ownTab: PAGE.tabId })).toBe(false);
    expect(mayAsk(PAGE, { ...base, lastAsked: now - ASK_EVERY_MS + 1 })).toBe(false);
    expect(mayAsk(PAGE, { ...base, lastAsked: now - ASK_EVERY_MS })).toBe(true);
  });

  it("looks up alone only where the lawyer lets it, the database says it may, and the system has an entry", () => {
    expect(entryOf(SYSTEM)).toBe("https://tjrj.pje.jus.br/1g/");
    expect(entryOf(NO_ENTRY)).toBeNull();
    expect(entryOf({ ...SYSTEM, entry: "javascript:alert(1)" })).toBeNull();
    expect(lookupsAlone(situation(), SYSTEM.host)?.owed.map((item) => item.submissionId)).toEqual(["a"]);
    expect(lookupsAlone(situation({ background: false }), SYSTEM.host)).toBeNull();
    expect(lookupsAlone(situation({ outdated: true }), SYSTEM.host)).toBeNull();
    expect(lookupsAlone(situation({ lookups: [owed("a", SYSTEM, false)] }), SYSTEM.host)).toBeNull();
    expect(lookupsAlone(situation({ lookups: [owed("b", NO_ENTRY)] }), NO_ENTRY.host)).toBeNull();
    expect(lookupsAlone(situation(), NO_ENTRY.host)).toBeNull();
  });

  it("learns where to open from the lawyer's own logged-in pages with nothing after the path, where the platform names none", () => {
    const panel = "/1g/Painel/painel_usuario/advogado.seam";
    expect(learnedEntry({ signedOut: false, path: panel, search: "" })).toBe(panel);
    expect(learnedEntry({ signedOut: false, path: panel, search: "?cid=12" })).toBeNull();
    expect(learnedEntry({ signedOut: true, path: "/1g/login.seam", search: "" })).toBeNull();
    expect(entryOf(NO_ENTRY, "/eproc/")).toBe("https://eproc1g.tjsp.jus.br/eproc/");
    // The platform's own entry comes first.
    expect(entryOf(SYSTEM, panel)).toBe("https://tjrj.pje.jus.br/1g/");
    expect(lookupsAlone(situation({ lookups: [owed("b", NO_ENTRY)] }), NO_ENTRY.host, "/eproc/")?.system.key).toBe(
      "eproc-tjsp",
    );
  });

  it("knows a court's sign-in by its password or its words, and a page that is none of the court's", () => {
    expect(screenSignedOut([])).toBe(true);
    expect(screenSignedOut([screen([field({ type: "password" })])])).toBe(true);
    expect(screenSignedOut([screen([field({ kind: "button", type: null, label: "Certificado digital" })])])).toBe(true);
    expect(screenSignedOut([screen([field({ kind: "link", type: null, label: "Consultar processos" })])])).toBe(false);
  });

  it("looks the filing up in a tab of its own in the back, at the system's entry, and closes it", async () => {
    const stand = standIn(situation());
    const { driver } = court([screen([field({ kind: "link", type: null, label: "Consultar processos" })])], [ROW]);
    const end = await lookUpAlone(PAGE, depsOf(stand, driver));
    expect(end).toMatchObject({ kind: "ran", end: { found: 1, stopped: null } });
    expect(stand.opened).toEqual([{ url: "https://tjrj.pje.jus.br/1g/", windowId: 3 }]);
    expect(stand.closed).toEqual([99]);
    expect(stand.held).toEqual([99, null]);
    expect(stand.results[0]).toMatchObject({ outcome: "found", number: "31400011020998260100" });
  });

  it("closes a tab that opened on the court's sign-in at once, with nothing pressed and no lookup started", async () => {
    const stand = standIn(situation());
    const { driver, pressed } = court([screen([field({ type: "password", label: "Senha" })])], [ROW]);
    const end = await lookUpAlone(PAGE, depsOf(stand, driver));
    expect(end).toEqual({ kind: "signed_out" });
    expect(pressed).toEqual([]);
    expect(stand.results).toEqual([]);
    expect(stand.closed).toEqual([99]);
  });

  it("opens nothing where the lawyer turned it off, the extension is outdated, or ONE cannot be reached", async () => {
    for (const [answer, kind] of [
      [situation({ background: false }), "off"],
      [situation({ outdated: true }), "off"],
      [situation({ lookups: [] }), "none"],
      [null, "unavailable"],
    ] as const) {
      const stand = standIn(answer);
      const { driver } = court([], []);
      expect(await lookUpAlone(PAGE, depsOf(stand, driver))).toEqual({ kind });
      expect(stand.opened).toEqual([]);
    }
  });
});
