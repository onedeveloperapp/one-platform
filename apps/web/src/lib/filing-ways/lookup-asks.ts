import { versionBelow } from "@/lib/filing-ways/versions";

/**
 * A filing that may be at the court and stays owed a lookup for a day, told once to the lawyer of its batch (migration
 * 0317; the owner, 2026-11-30: ONE calls the lawyer only when a while passed with no way to look): what ONE needs of
 * them depends on their extension. With none linked, they install it; below the least version, they update it; and
 * then they sign in at the court's system and open its panel there, which looks the filing up as it opens. A day went
 * by with no lookup alone, so the word asks what works whatever the lawyer's browsing taught the extension. Pure: what
 * `filing_lookup_asks_owed` answers, read, and the words, the key and the address of each word.
 */

/** One filing ONE waits to look up, with the lawyer it tells, as `filing_lookup_asks_owed` answers it. */
export type LookupAskOwed = {
  submissionId: string;
  caseId: string;
  seq: number | null;
  systemKey: string;
  systemName: string;
  userId: string;
};

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/** The rows of `filing_lookup_asks_owed`, read; a row missing what a word needs is left out. */
export function lookupAsksOwedOf(data: unknown): LookupAskOwed[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((raw) => {
    const row = (raw ?? {}) as Record<string, unknown>;
    const submissionId = text(row.submission_id);
    const caseId = text(row.case_id);
    const systemKey = text(row.system_key);
    const systemName = text(row.system_name);
    const userId = text(row.user_id);
    if (!submissionId || !caseId || !systemKey || !systemName || !userId) return [];
    return [{ submissionId, caseId, seq: typeof row.seq === "number" ? row.seq : null, systemKey, systemName, userId }];
  });
}

/** What ONE needs of the lawyer for the extension to look: install it, update it, or open its panel at the system. */
export type LookupAskStep = "install" | "update" | "panel";

/** The lawyer's extension as ONE knows it: its link (none, none) and the version it said. */
export type ExtensionAsKnown = { version: string | null } | null;

export function lookupAskStep(input: { extension: ExtensionAsKnown; minimum: string | null }): LookupAskStep {
  if (!input.extension) return "install";
  return versionBelow(input.extension.version, input.minimum) ? "update" : "panel";
}

/** The lawsuit a word names: "A ação do caso nº 19", or "A ação" for a case with no number. */
export const lookupAskWhat = (seq: number | null): string => (seq !== null ? `A ação do caso nº ${seq}` : "A ação");

/** What ONE needs of them, in the words of a sentence of its own. */
const STEP_SENTENCE: Record<LookupAskStep, string> = {
  install:
    "Instale a extensão do ONE no Chrome, em Configurações, Protocolo nos tribunais, entre no sistema com o seu login e abra o painel dela: ela confere lá.",
  update:
    "Atualize a extensão do ONE, em Configurações, Protocolo nos tribunais, entre no sistema com o seu login e abra o painel dela: ela confere lá.",
  panel: "Entre no sistema com o seu login, no Chrome da extensão do ONE, e abra o painel dela: ela confere lá.",
};

export const lookupAskSentence = (step: LookupAskStep): string => STEP_SENTENCE[step];

/** What the template asks of them, after "precisa de você:", in its own lower case words. */
const STEP_WORDS: Record<LookupAskStep, string> = {
  install: "a extensão do ONE confere quando você a instalar, entrar no sistema e abrir o painel dela",
  update: "a extensão do ONE confere quando você a atualizar, entrar no sistema e abrir o painel dela",
  panel: "a extensão do ONE confere quando você entrar no sistema e abrir o painel dela",
};

/**
 * The values of the firm's template of `filing_batch_waits` (0284: "Olá, {{1}}. O protocolo do ONE no {{2}} precisa de
 * você: {{3}}. Abra Protocolo no ONE para seguir."): the lawyer's first name, the system and what is asked.
 */
export function lookupAskParams(name: string, owed: Pick<LookupAskOwed, "seq" | "systemName">, step: LookupAskStep) {
  const first = name.trim().split(/\s+/)[0] || "equipe";
  const lawsuit = owed.seq !== null ? `a ação do caso nº ${owed.seq}` : "uma ação";
  return [
    first,
    owed.systemName,
    `${lawsuit} pode ter chegado ao tribunal sem o ONE ler a resposta, e ${STEP_WORDS[step]}`,
  ];
}

/** The bell's key of a word: once per filing and lawyer. */
export const lookupAskKey = (owed: Pick<LookupAskOwed, "submissionId" | "userId">): string =>
  `filing-lookup:${owed.submissionId}:${owed.userId}`;

/** The case with its filing in front. */
export const lookupAskHref = (owed: Pick<LookupAskOwed, "caseId">): string => `/casos/${owed.caseId}#case-filing`;
