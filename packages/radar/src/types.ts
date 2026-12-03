/**
 * The public counts the Radar reads (M7, item M, of the plan): how many lawyers each seccional of the bar has, and how
 * many people live in each municipality. Counts only, never a person. A source that could not be read whole says so,
 * with a code, never its own text.
 */

export const UFS = [
  "AC",
  "AL",
  "AM",
  "AP",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MG",
  "MS",
  "MT",
  "PA",
  "PB",
  "PE",
  "PI",
  "PR",
  "RJ",
  "RN",
  "RO",
  "RR",
  "RS",
  "SC",
  "SE",
  "SP",
  "TO",
] as const;

export type Uf = (typeof UFS)[number];

export const isUf = (value: unknown): value is Uf => (UFS as readonly unknown[]).includes(value);

/** The state of an IBGE code, by its first two digits. */
export const UF_OF_CODE: Readonly<Record<string, Uf>> = {
  "11": "RO",
  "12": "AC",
  "13": "AM",
  "14": "RR",
  "15": "PA",
  "16": "AP",
  "17": "TO",
  "21": "MA",
  "22": "PI",
  "23": "CE",
  "24": "RN",
  "25": "PB",
  "26": "PE",
  "27": "AL",
  "28": "SE",
  "29": "BA",
  "31": "MG",
  "32": "ES",
  "33": "RJ",
  "35": "SP",
  "41": "PR",
  "42": "SC",
  "43": "RS",
  "50": "MS",
  "51": "MT",
  "52": "GO",
  "53": "DF",
};

/** One seccional's line of the bar's table: who is registered there, by kind, and the table's own total. */
export type BarCount = {
  uf: Uf;
  lawyers: number;
  interns: number;
  supplementary: number;
  foreignConsultants: number;
  /** As the table adds it: the foreign consultants left out. */
  total: number;
};

/**
 * What came of reading the bar's table:
 * - `read`: the line of each of the 27 states, in their order;
 * - `unavailable`: the table could not be read whole now (`detail`: `network`, `status_<n>`, `layout_changed`).
 */
export type BarAnswer = { kind: "read"; counts: BarCount[] } | { kind: "unavailable"; detail: string };

export interface BarSource {
  /** The bar's table of lawyers per seccional, as it stands today. */
  lawyersByState(): Promise<BarAnswer>;
}

/** One municipality's estimated resident population, by its 7-digit IBGE code. */
export type TownPopulation = { ibgeCode: number; uf: Uf; municipality: string; population: number };

/**
 * What came of reading the IBGE's estimate:
 * - `read`: the latest year it estimated and the population of each municipality it gave a number for;
 * - `unavailable`: it could not be read now (`detail`: `network`, `status_<n>`, `not_json`, `layout_changed`).
 */
export type PopulationAnswer =
  | { kind: "read"; year: number; towns: TownPopulation[] }
  | { kind: "unavailable"; detail: string };

export interface PopulationSource {
  /** The IBGE's latest estimate of the population of every municipality. */
  latestEstimate(): Promise<PopulationAnswer>;
}
