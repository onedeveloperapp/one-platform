import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { FakeBarSource, FakePopulationSource } from "./fake.ts";
import { IbgePopulationSource } from "./providers/ibge.ts";
import { OabBarSource } from "./providers/oab.ts";
import { type BarCount, type BarSource, type PopulationSource, type TownPopulation, UFS } from "./types.ts";

/** The counts of the scenario are invented: a contract never depends on what a real page says today. */
const COUNTS: BarCount[] = UFS.map((uf, index) => ({
  uf,
  lawyers: 1000 * (index + 1) + 7,
  interns: index,
  supplementary: 100 + index,
  foreignConsultants: index % 3,
  total: 1000 * (index + 1) + 7 + index + 100 + index,
}));
const TOWNS: TownPopulation[] = [
  { ibgeCode: 5208707, uf: "GO", municipality: "Cidade Inventada", population: 1200345 },
  { ibgeCode: 3304557, uf: "RJ", municipality: "Outra Cidade", population: 98765 },
];

const dotted = (value: number): string => value.toLocaleString("pt-BR");

/** The scenario as the bar's page writes it: the first table, a line of the whole country, a line per state. */
function barPage(counts: readonly BarCount[]): string {
  const cells = (values: string[], tag = "td") =>
    `<tr>${values.map((value) => `<${tag}>${value}</${tag}>`).join("")}</tr>`;
  const line = (count: BarCount) =>
    cells([
      count.uf,
      ...[count.lawyers, count.interns, count.supplementary, count.foreignConsultants, count.total].map(dotted),
    ]);
  return (
    '<div id="divTotal" class="tab_content"><div class="contentTable"><table>' +
    cells(["SECCIONAL", "Advogado(a)", "Estagi&aacute;rio(a)", "Suplementar", "Consultor Estrangeiro", "TOTAL"], "th") +
    cells(["TOTAL", "1", "1", "1", "1", "1"]) +
    counts.map(line).join("") +
    "</table></div></div><table><tr><td>outra tabela</td></tr></table>"
  );
}

/** The scenario as the IBGE's aggregates API answers it. */
const estimate = (year: number, towns: readonly TownPopulation[]) => [
  {
    id: "9324",
    variavel: "População residente estimada",
    resultados: [
      {
        classificacoes: [],
        series: towns.map((town) => ({
          localidade: { id: String(town.ibgeCode), nivel: { id: "N6" }, nome: `${town.municipality} - ${town.uf}` },
          serie: { [String(year)]: String(town.population) },
        })),
      },
    ],
  },
];

type Scripted = { status: number; body: string; type?: string } | Error;

function scriptedFetch(answers: Scripted[]) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const run = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    calls.push({ url: String(input), headers: (init?.headers ?? {}) as Record<string, string> });
    const next = answers.shift();
    if (!next) throw new Error(`unexpected call to ${String(input)}`);
    if (next instanceof Error) throw next;
    return new Response(next.body, { status: next.status, headers: { "content-type": next.type ?? "text/html" } });
  }) as typeof fetch;
  return { run, calls };
}

function barContract(name: string, make: (counts: readonly BarCount[]) => BarSource) {
  describe(`${name}: the bar's table of lawyers per seccional`, () => {
    it("answers the line of each of the 27 states, in their order", async () => {
      assert.deepEqual(await make(COUNTS).lawyersByState(), { kind: "read", counts: COUNTS });
    });

    it("never answers a table with a state missing", async () => {
      const answer = await make(COUNTS.filter((count) => count.uf !== "SP")).lawyersByState();
      assert.deepEqual(answer, { kind: "unavailable", detail: "layout_changed" });
    });
  });
}

function populationContract(name: string, make: (year: number, towns: readonly TownPopulation[]) => PopulationSource) {
  describe(`${name}: the IBGE's estimate of each municipality`, () => {
    it("answers the latest year and each municipality's population", async () => {
      assert.deepEqual(await make(2026, TOWNS).latestEstimate(), { kind: "read", year: 2026, towns: TOWNS });
    });

    it("never answers an estimate with no municipality", async () => {
      assert.deepEqual(await make(2026, []).latestEstimate(), { kind: "unavailable", detail: "layout_changed" });
    });
  });
}

barContract("the fake", (counts) => new FakeBarSource(counts));
barContract(
  "the bar's page",
  (counts) => new OabBarSource({ fetch: scriptedFetch([{ status: 200, body: barPage(counts) }]).run }),
);
populationContract("the fake", (year, towns) => new FakePopulationSource(year, towns));
populationContract(
  "the IBGE",
  (year, towns) =>
    new IbgePopulationSource({
      fetch: scriptedFetch([{ status: 200, body: JSON.stringify(estimate(year, towns)), type: "application/json" }])
        .run,
    }),
);

describe("the bar's own page", () => {
  const recorded = readFileSync(new URL("./recorded/oab-quadro-2026-12-03.html", import.meta.url), "utf8");

  it("reads the page as it was on 2026-12-03, the dots of the thousands taken out", async () => {
    const script = scriptedFetch([{ status: 200, body: recorded }]);
    const answer = await new OabBarSource({ fetch: script.run }).lawyersByState();
    assert.equal(answer.kind, "read");
    if (answer.kind !== "read") return;
    assert.equal(answer.counts.length, 27);
    assert.deepEqual(answer.counts[0], {
      uf: "AC",
      lawyers: 4248,
      interns: 35,
      supplementary: 612,
      foreignConsultants: 0,
      total: 4895,
    });
    assert.deepEqual(
      answer.counts.find((count) => count.uf === "SP"),
      {
        uf: "SP",
        lawyers: 397209,
        interns: 1958,
        supplementary: 20184,
        foreignConsultants: 238,
        total: 419351,
      },
    );
    // A plain client that names itself, never a browser.
    assert.equal(script.calls[0].url, "https://www.oab.org.br/institucionalconselhofederal/quadroadvogados");
    assert.equal(script.calls[0].headers["user-agent"], "ONE-Radar/1.0");
  });

  it("takes a page whose columns changed as a page that changed, never a guess", async () => {
    const changed = recorded.replaceAll("Suplementar", "Inscrições suplementares");
    const answer = await new OabBarSource({
      fetch: scriptedFetch([{ status: 200, body: changed }]).run,
    }).lawyersByState();
    assert.deepEqual(answer, { kind: "unavailable", detail: "layout_changed" });
  });

  it("says a refused or unreachable page as such", async () => {
    const source = new OabBarSource({ fetch: scriptedFetch([{ status: 503, body: "" }, new Error("offline")]).run });
    assert.deepEqual(await source.lawyersByState(), { kind: "unavailable", detail: "status_503" });
    assert.deepEqual(await source.lawyersByState(), { kind: "unavailable", detail: "network" });
  });
});

describe("the IBGE's own answers", () => {
  const recorded = readFileSync(new URL("./recorded/ibge-6579-2026.json", import.meta.url), "utf8");

  it("reads the answer as it was on 2026-12-03, the state by the code and the name without it", async () => {
    const script = scriptedFetch([{ status: 200, body: recorded, type: "application/json" }]);
    const answer = await new IbgePopulationSource({ fetch: script.run }).latestEstimate();
    assert.equal(answer.kind, "read");
    if (answer.kind !== "read") return;
    assert.equal(answer.year, 2026);
    assert.equal(answer.towns.length, 4);
    assert.deepEqual(
      answer.towns.find((town) => town.ibgeCode === 5208707),
      {
        ibgeCode: 5208707,
        uf: "GO",
        municipality: "Goiânia",
        population: 1511709,
      },
    );
    assert.equal(answer.towns.find((town) => town.ibgeCode === 1100015)?.municipality, "Alta Floresta D'Oeste");
    assert.match(script.calls[0].url, /agregados\/6579\/periodos\/-1\/variaveis\/9324\?localidades=N6%5Ball%5D$/);
  });

  it("leaves out a municipality with no number, and one of an older year than the rest", async () => {
    const body = estimate(2026, TOWNS);
    body[0].resultados[0].series.push(
      { localidade: { id: "1100023", nivel: { id: "N6" }, nome: "Sem Número - RO" }, serie: { "2026": "-" } },
      { localidade: { id: "1100031", nivel: { id: "N6" }, nome: "Ano Velho - RO" }, serie: { "2025": "5000" } },
    );
    const source = new IbgePopulationSource({
      fetch: scriptedFetch([{ status: 200, body: JSON.stringify(body), type: "application/json" }]).run,
    });
    assert.deepEqual(await source.latestEstimate(), { kind: "read", year: 2026, towns: TOWNS });
  });

  it("says an answer that is not JSON, or no answer, as such", async () => {
    const source = new IbgePopulationSource({
      fetch: scriptedFetch([
        { status: 200, body: "<html>", type: "text/html" },
        { status: 500, body: "" },
        new Error("x"),
      ]).run,
    });
    assert.deepEqual(await source.latestEstimate(), { kind: "unavailable", detail: "not_json" });
    assert.deepEqual(await source.latestEstimate(), { kind: "unavailable", detail: "status_500" });
    assert.deepEqual(await source.latestEstimate(), { kind: "unavailable", detail: "network" });
  });

  it("the fakes say when they are out", async () => {
    assert.deepEqual(await new FakeBarSource(COUNTS, { down: true }).lawyersByState(), {
      kind: "unavailable",
      detail: "down",
    });
    assert.deepEqual(await new FakePopulationSource(2026, TOWNS, { down: true }).latestEstimate(), {
      kind: "unavailable",
      detail: "down",
    });
  });
});
