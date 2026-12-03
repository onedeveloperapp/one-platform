import { type PopulationAnswer, type PopulationSource, type TownPopulation, UF_OF_CODE } from "@flyee/radar/types";

/**
 * The IBGE's estimate of the resident population of each municipality, from its aggregates API with no key: table
 * 6579 ("População residente estimada", variable 9324), the latest period (`periodos/-1`), every municipality
 * (`localidades=N6[all]`, 5,571 of them in 2026, about 700 KB). It answers JSON as a list of variables, each with its
 * `resultados[0].series`: `{ localidade: { id: "5208707", nome: "Goiânia - GO" }, serie: { "2026": "1511709" } }`. A
 * municipality with no number (the IBGE writes "-" or "...") is left out; an answer in another shape is
 * `layout_changed`.
 */

const ESTIMATE =
  "https://servicodados.ibge.gov.br/api/v3/agregados/6579/periodos/-1/variaveis/9324?localidades=N6%5Ball%5D";

export type IbgeConfig = { fetch?: typeof fetch; timeoutMs?: number };

type Series = { localidade?: { id?: unknown; nome?: unknown }; serie?: Record<string, unknown> };

/** The municipalities of an answer of table 6579, read as nothing more than they may be. Pure. */
export function readEstimate(body: unknown): { year: number; towns: TownPopulation[] } | null {
  if (!Array.isArray(body)) return null;
  const variable = body.find((item) => typeof item === "object" && item !== null && String(item.id) === "9324");
  const series: unknown = variable?.resultados?.[0]?.series;
  if (!Array.isArray(series)) return null;
  const read: { year: number; town: TownPopulation }[] = [];
  for (const entry of series as Series[]) {
    const code = String(entry?.localidade?.id ?? "");
    const name = String(entry?.localidade?.nome ?? "")
      // "Goiânia - GO" in the whole list, "Goiânia (GO)" when a few are asked: the state is said by the code.
      .replace(/\s*(\([A-Z]{2}\)|-\s*[A-Z]{2})\s*$/, "")
      .trim();
    const uf = UF_OF_CODE[code.slice(0, 2)];
    const years = Object.keys(entry?.serie ?? {}).filter((key) => /^\d{4}$/.test(key));
    const latest = years.sort().at(-1);
    const value = latest ? String(entry.serie?.[latest] ?? "") : "";
    if (!/^\d{7}$/.test(code) || !uf || name.length < 2 || !latest || !/^\d{1,9}$/.test(value) || Number(value) <= 0) {
      continue;
    }
    read.push({
      year: Number(latest),
      town: { ibgeCode: Number(code), uf, municipality: name, population: Number(value) },
    });
  }
  if (read.length === 0) return null;
  // One year per reading: a municipality of an older period than the rest is left out.
  const year = Math.max(...read.map((item) => item.year));
  return { year, towns: read.filter((item) => item.year === year).map((item) => item.town) };
}

export class IbgePopulationSource implements PopulationSource {
  private readonly run: typeof fetch;
  private readonly timeoutMs: number;

  constructor(config: IbgeConfig = {}) {
    this.run = config.fetch ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 60_000;
  }

  async latestEstimate(): Promise<PopulationAnswer> {
    let response: Response;
    try {
      response = await this.run(ESTIMATE, {
        headers: { accept: "application/json", "user-agent": "ONE-Radar/1.0" },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      return { kind: "unavailable", detail: "network" };
    }
    if (!response.ok) return { kind: "unavailable", detail: `status_${response.status}` };
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { kind: "unavailable", detail: "not_json" };
    }
    const read = readEstimate(body);
    return read ? { kind: "read", ...read } : { kind: "unavailable", detail: "layout_changed" };
  }
}
