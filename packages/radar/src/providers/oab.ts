import { type BarAnswer, type BarCount, type BarSource, isUf, UFS } from "@flyee/radar/types";

/**
 * The bar's own table of lawyers per seccional, published by its Conselho Federal at
 * `oab.org.br/institucionalconselhofederal/quadroadvogados` and, as the page says, "programada para ser atualizada
 * todos os dias às 00:01". The page is plain HTML with three tables, the first one (`#divTotal`) per seccional:
 * SECCIONAL, Advogado(a), Estagiário(a), Suplementar, Consultor Estrangeiro and TOTAL, the numbers with a dot for the
 * thousands, a first line of the whole country and one line per state. The table is read only when its columns are
 * those and every state is in it: anything else is a page that changed (`layout_changed`), never a guess.
 */

const PAGE = "https://www.oab.org.br/institucionalconselhofederal/quadroadvogados";
const COLUMNS = ["seccional", "advogado a", "estagiario a", "suplementar", "consultor estrangeiro", "total"];

export type OabConfig = { fetch?: typeof fetch; timeoutMs?: number };

const ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  atilde: "ã",
  otilde: "õ",
  ccedil: "ç",
  ecirc: "ê",
  ocirc: "ô",
};

/** A cell as plain words: no tags, its entities read, its spaces folded. */
function cellText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole)
    .replace(/\s+/g, " ")
    .trim();
}

/** A header as it is compared: no accents, no case, letters and digits only. */
const headerKey = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** A count of the table: digits with a dot for the thousands, or nothing. */
function countOf(text: string): number | null {
  const digits = text.replace(/\./g, "");
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null;
}

/** The first table of the page, per seccional, read whole or not at all. Pure, for the recorded page too. */
export function readBarTable(page: string): BarCount[] | null {
  const start = page.indexOf('id="divTotal"');
  if (start < 0) return null;
  const open = page.toLowerCase().indexOf("<table", start);
  const close = open < 0 ? -1 : page.toLowerCase().indexOf("</table>", open);
  if (open < 0 || close < 0) return null;
  const rows = [...page.slice(open, close).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
    [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => cellText(cell[1])),
  );
  if (rows.length === 0 || rows[0].map(headerKey).join("|") !== COLUMNS.join("|")) return null;
  const counts = new Map<string, BarCount>();
  for (const row of rows.slice(1)) {
    const uf = row[0]?.toUpperCase();
    if (uf === "TOTAL") continue;
    const values = row.slice(1, 6).map(countOf);
    if (!isUf(uf) || row.length !== 6 || values.some((value) => value === null) || counts.has(uf)) return null;
    const [lawyers, interns, supplementary, foreignConsultants, total] = values as number[];
    counts.set(uf, { uf, lawyers, interns, supplementary, foreignConsultants, total });
  }
  if (counts.size !== UFS.length) return null;
  return UFS.map((uf) => counts.get(uf) as BarCount);
}

export class OabBarSource implements BarSource {
  private readonly run: typeof fetch;
  private readonly timeoutMs: number;

  constructor(config: OabConfig = {}) {
    this.run = config.fetch ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 30_000;
  }

  async lawyersByState(): Promise<BarAnswer> {
    let response: Response;
    try {
      // A plain client that says what it is: never a browser's name.
      response = await this.run(PAGE, {
        headers: { accept: "text/html", "user-agent": "ONE-Radar/1.0" },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      return { kind: "unavailable", detail: "network" };
    }
    if (!response.ok) return { kind: "unavailable", detail: `status_${response.status}` };
    let page: string;
    try {
      page = await response.text();
    } catch {
      return { kind: "unavailable", detail: "network" };
    }
    const counts = readBarTable(page);
    return counts ? { kind: "read", counts } : { kind: "unavailable", detail: "layout_changed" };
  }
}
