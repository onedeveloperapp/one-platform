import type { MappedScreen } from "@/lib/court-extension/capture";
import type { FactDescriptor } from "@/lib/court-robot/facts";
import { sameScreen, type ScreenSignature, signatureOf } from "@/lib/court-robot/map";
import {
  checkPlan,
  type DoneAction,
  fieldsByTarget,
  parseTarget,
  PATH_SCREENS_MOST,
  type PathStep,
  pathStepOf,
  type PlanAction,
  type PlanProblem,
} from "@/lib/court-robot/plan";
import { type ScreenDriver, SIGNS } from "@/lib/court-robot/runner";

/**
 * ONE looks in the court's system for a filing that may be there (migration 0314; the owner, 2026-11-29: "sim,
 * construa a consulta pela extensão"): the test case 19 went to the PJe of TJRJ, whose screen after "Protocolar" shows
 * no number, and the answer was never read. In the lawyer's own session, screen by screen, the AI that reads screens
 * (`consulta.tela`) takes the system to its search of lawsuits and searches by the claimant, the values typed by this
 * code; the lawsuit's number is read here, from the court's list, beside the claimant's name or CPF (`findLawsuit`),
 * never by the AI, which sees no row of a table. Nothing that sends, signs, opens a lawsuit or a draft, or asks the
 * court anything is ever pressed (`checkLookupPlan`). Pure over its driver and its planner, so it is tested with
 * stand-ins of them.
 */

/** What a lookup looks for, as `filing_lookup_to_find` hands it. */
export type ToFind = {
  lookup_id: string;
  claim: number;
  submission_id: string;
  system_key: string;
  case_seq: number | null;
  kind: string;
  court: string;
  court_state: string | null;
  cnj_segment: string;
  cnj_code: string;
  comarca: string | null;
  sent_at: string | null;
  claimants: { name: string | null; cpf: string | null }[];
  defendant: { name: string | null; airline: string | null } | null;
  lawyer: { uf: string; number: string } | null;
};

/** How the lawsuit is told apart on the court's list: its court's digits, its year and day, its claimants. */
export type LookupMatch = {
  /** The digits a lawsuit of the court carries at the 14th, and the 15th and 16th, places of its number. */
  segment: string;
  code: string;
  /** The day the filing went, in Brasília (YYYY-MM-DD). */
  sentDay: string;
  names: string[];
  cpfs: string[];
};

export type LookupFacts = {
  /** What the AI sees: each fact by its key and its words, its value only when it is no person's. */
  fatos: FactDescriptor[];
  /** Every value by its key, for this code to type. Never sent to the AI. */
  values: Record<string, string>;
  match: LookupMatch;
};

const brasiliaDay = (at: Date): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(at);

/** A day as the courts' forms take it: 27/11/2026. */
const formDay = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

const digits = (value: string | null | undefined): string => String(value ?? "").replace(/\D/g, "");

/** The facts of a lookup: the claimant to search by, the days to search between, the lawyer's registration. */
export function lookupFactsOf(toFind: ToFind, now: Date): LookupFacts {
  const fatos: FactDescriptor[] = [];
  const values: Record<string, string> = {};
  const said = (chave: string, descricao: string, value: string | null | undefined, personal: boolean) => {
    const clean = String(value ?? "").trim();
    if (!clean) return;
    values[chave] = clean;
    fatos.push(personal ? { chave, descricao } : { chave, descricao, valor: clean });
  };
  const sentDay = toFind.sent_at ? brasiliaDay(new Date(toFind.sent_at)) : brasiliaDay(now);
  const first = toFind.claimants[0] ?? null;
  const cpf = digits(first?.cpf);
  said("consulta.cpf", "CPF do autor, só os números", cpf.length === 11 ? cpf : null, true);
  said("consulta.nome", "Nome completo do autor", first?.name, true);
  said("consulta.desde", "Dia em que a ação foi enviada ao tribunal (início da pesquisa)", formDay(sentDay), false);
  said("consulta.ate", "Dia de hoje (fim da pesquisa)", formDay(brasiliaDay(now)), false);
  said("consulta.oab", "Número da inscrição do advogado na OAB", toFind.lawyer?.number, true);
  said("consulta.oab_uf", "Estado da inscrição do advogado na OAB", toFind.lawyer?.uf, false);
  said("processo.tribunal", "Tribunal da ação", toFind.court, false);
  said("processo.comarca", "Comarca da ação", toFind.comarca, false);
  // Typed to clear a field a search before filled.
  values["consulta.vazio"] = "";
  fatos.push({ chave: "consulta.vazio", descricao: "Nada: limpa um campo já preenchido", valor: "" });
  return {
    fatos,
    values,
    match: {
      segment: toFind.cnj_segment,
      code: toFind.cnj_code,
      sentDay,
      names: toFind.claimants.map((claimant) => String(claimant.name ?? "").trim()).filter((name) => name.length >= 5),
      cpfs: toFind.claimants.map((claimant) => digits(claimant.cpf)).filter((value) => value.length === 11),
    },
  };
}

// ---------- The plan of a screen of the lookup ----------

export type LookupKind =
  | "login"
  | "segundo_fator"
  | "navegacao"
  | "busca"
  | "lista"
  | "processo"
  | "erro"
  | "aviso"
  | "outra";

export type LookupPlan = {
  tela: { tipo: LookupKind; titulo: string };
  acoes: PlanAction[];
  pronto: boolean;
  pergunta: string;
};

const KINDS: readonly LookupKind[] = [
  "login",
  "segundo_fator",
  "navegacao",
  "busca",
  "lista",
  "processo",
  "erro",
  "aviso",
  "outra",
];
const DOINGS: readonly PlanAction["fazer"][] = ["preencher", "escolher", "marcar", "desmarcar", "clicar", "esperar"];

/** A model's answer read as a plan of the lookup, or null when it is not one. Never a file, never a send. */
export function readLookupPlan(output: unknown): LookupPlan | null {
  if (typeof output !== "object" || output === null) return null;
  const raw = output as Record<string, unknown>;
  const tela = raw.tela as Record<string, unknown> | undefined;
  if (!tela || !KINDS.includes(tela.tipo as LookupKind) || !Array.isArray(raw.acoes)) return null;
  const acoes: PlanAction[] = [];
  for (const item of raw.acoes) {
    if (typeof item !== "object" || item === null) return null;
    const action = item as Record<string, unknown>;
    if (!DOINGS.includes(action.fazer as PlanAction["fazer"]) || typeof action.alvo !== "string") return null;
    acoes.push({
      fazer: action.fazer as PlanAction["fazer"],
      alvo: action.alvo,
      ...(typeof action.fato === "string" && action.fato ? { fato: action.fato } : {}),
      ...(typeof action.opcao === "string" && action.opcao ? { opcao: action.opcao } : {}),
      ...(typeof action.motivo === "string" && action.motivo ? { motivo: action.motivo.slice(0, 200) } : {}),
    });
  }
  return {
    tela: { tipo: tela.tipo as LookupKind, titulo: typeof tela.titulo === "string" ? tela.titulo.slice(0, 160) : "" },
    acoes: acoes.slice(0, 20),
    pronto: raw.pronto === true,
    pergunta: typeof raw.pergunta === "string" ? raw.pergunta.trim().slice(0, 300) : "",
  };
}

/** Words compared with no accents and no case, as the courts' screens and ONE's records are. */
const plainWords = (text: string): string[] =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/**
 * The only words a lookup presses (one-4f's review of 2026-11-29): the system's menu, its search of lawsuits and the
 * pages of the list. Every word of what is pressed must be one of these, or a page's number; anything else, a press
 * with no words included, is the lawyer's. A list of what never to press let "Tomar ciência", "Responder" and
 * "Reenviar" through: in the PJe, opening an act among the "Expedientes", or its ciência, records the lawyer's ciência
 * and starts a deadline in their name (Lei 11.419/2006, art. 5º, § 1º), which nothing undoes.
 */
const MAY_PRESS = new Set([
  "menu",
  "abrir",
  "fechar",
  "processo",
  "processos",
  "processual",
  "processuais",
  "pesquisar",
  "pesquisa",
  "pesquisas",
  "consultar",
  "consulta",
  "consultas",
  "buscar",
  "busca",
  "localizar",
  "procurar",
  "filtrar",
  "filtro",
  "filtros",
  "limpar",
  "avancada",
  "avancado",
  "de",
  "do",
  "da",
  "dos",
  "das",
  "e",
  "a",
  "para",
  "proxima",
  "proximo",
  "anterior",
  "primeira",
  "primeiro",
  "ultima",
  "ultimo",
  "pagina",
  "paginas",
  "ver",
  "mais",
  "icone",
  "lupa",
  "seta",
  "direita",
  "esquerda",
]);

/** A page of the court's list by its arrows alone ("»", "›"). */
const PAGE_ARROWS = /^[\s»«›‹<>]+$/;

/**
 * The stems of what a lookup never presses, read on the field's own words with no accents, wherever they fall in a
 * word ("Reenviar"): the net under `MAY_PRESS`. What sends, protocols, petitions, signs, joins, distributes, finishes,
 * forwards or transmits; what opens a lawsuit or a draft ("Novo processo", the PJe's "Não protocolado"); what takes
 * notice of an act or answers it (ciência, expedientes, intimações, "Responder"); what asks the court anything
 * ("Solicitar habilitação", "Incluir no push"); what saves, records, accepts, deletes, cancels or confirms.
 */
export const NEVER_IN_LOOKUP =
  /(protocol|peticion|assin|junt|envi|finaliz|distribu|ajuiz|novo processo|rascunh|habilit|solicit|push|inclu|salv|exclu|remov|apag|cancel|confirm|cienc|cient|expedient|intima|cita[cç]|teor|respond|encaminh|transmit|conclu|grav|registr|aceit|visualiz)/;

/** Whether a lookup may press what bears these words: all of them the menu's, the search's or the list's pages'. */
export function mayPressInLookup(label: string | null | undefined): boolean {
  const text = String(label ?? "").trim();
  if (!text) return false;
  if (PAGE_ARROWS.test(text)) return true;
  const words = plainWords(text);
  if (words.length === 0 || NEVER_IN_LOOKUP.test(words.join(" "))) return false;
  return words.every((word) => MAY_PRESS.has(word) || /^\d{1,3}$/.test(word));
}

/** A field a lookup may type in: a text field of the search, never a box, a list, a file or a button. */
const TYPED = new Set(["text", "search", "tel", "number", "date", "email", null]);

/**
 * Checks a plan of the lookup against the screen and its facts, action by action, as the filing's plans are checked
 * (`checkPlan`: every target on the screen, every fact the lookup's, nothing typed in a field of a login or a code).
 * A lookup only types in a text field of the search and presses what `mayPressInLookup` allows: no list's line is
 * chosen and no box is ticked (a list of the court's own may act as it changes), and anything else is refused
 * (`never_in_lookup`), for the lawyer. Pure.
 */
export function checkLookupPlan(
  plan: LookupPlan,
  frames: readonly MappedScreen[],
  facts: Pick<LookupFacts, "values">,
): { actions: PlanAction[]; problems: PlanProblem[] } {
  const fields = fieldsByTarget(frames);
  const actions: PlanAction[] = [];
  const problems: PlanProblem[] = [];
  plan.acoes.forEach((asked, index) => {
    const checked = checkPlan(
      { tela: { tipo: "outra", titulo: plan.tela.titulo }, acoes: [asked], pronto: plan.pronto, pergunta: "" },
      frames,
      { values: facts.values, arquivos: [] },
    );
    const problem = checked.problems[0];
    if (problem) return problems.push({ action: index, code: problem.code });
    const action = checked.actions[0];
    if (!action) return problems.push({ action: index, code: "unknown_target" });
    if (action.fazer === "esperar") return actions.push(action);
    const field = fields.get(action.alvo);
    const allowed =
      action.fazer === "preencher"
        ? (field?.kind === "input" || field?.kind === "textarea") && TYPED.has(field.type ?? null)
        : action.fazer === "clicar" &&
          action.envia !== true &&
          !SIGNS.test(field?.label ?? "") &&
          mayPressInLookup(field?.label);
    if (!allowed) return problems.push({ action: index, code: "never_in_lookup" });
    actions.push(action);
  });
  return { actions, problems };
}

// ---------- The lawsuit on the court's list ----------

/** Words as the courts' lists and ONE's records are compared: no accents, no case, single spaces. */
export const folded = (text: string): string =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Whether twenty digits are a lawsuit's number, by its check digits (Res. CNJ 65/2008), as `cnj_is_valid`. */
export function cnjValid(number: string): boolean {
  if (!/^\d{20}$/.test(number)) return false;
  return BigInt(number.slice(0, 7) + number.slice(9, 20) + number.slice(7, 9)) % 97n === 1n;
}

const FORMATTED = /\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/g;
const PLAIN = /(?<!\d)\d{20}(?!\d)/g;
const DAY = /\b(\d{2})\/(\d{2})\/(\d{4})\b/g;
const CPF = /(?<!\d)(\d{3}\.?\d{3}\.?\d{3}-?\d{2})(?!\d)/g;

export type LawsuitOnList =
  | { kind: "found"; number: string; row: string; day: string | null }
  | { kind: "none" }
  | { kind: "several"; numbers: string[] };

/** A name's words as whole words: the first and the last tell a claimant on a list that cuts the middle ones. */
const wordsOf = (text: string): string =>
  ` ${folded(text)
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;

/**
 * Whether a row names one of the claimants: their whole name, or their first and last names as whole words (a list
 * that cuts or abbreviates the middle ones, "MARIA S. DE TESTE"), or their CPF.
 */
function namesClaimant(row: string, match: LookupMatch): boolean {
  const words = wordsOf(row);
  const named = match.names.some((name) => {
    const parts = wordsOf(name).trim().split(" ").filter(Boolean);
    if (parts.length < 2) return false;
    if (words.includes(` ${parts.join(" ")} `)) return true;
    return words.includes(` ${parts[0]} `) && words.includes(` ${parts[parts.length - 1]} `);
  });
  if (named) return true;
  return [...row.matchAll(CPF)].some((hit) => match.cpfs.includes((hit[1] ?? "").replace(/\D/g, "")));
}

/**
 * The lawsuit of the filing on the court's list, read here, never by the AI: a row (a table's line, else a line of the
 * page's text) with a valid number of the lawsuit's court, of the year the filing went or after, and one of its
 * claimants (`namesClaimant`). A row that shows days and none from the day the filing went on is an older lawsuit of
 * the same people. One number: found, with the earliest such day of its row (the court's own day of it); more than
 * one: several, and nothing is taken; none: none. Pure.
 */
export function findLawsuit(rows: readonly string[], match: LookupMatch): LawsuitOnList {
  const year = Number(match.sentDay.slice(0, 4));
  const found = new Map<string, { row: string; day: string | null }>();
  for (const raw of rows) {
    const row = raw.replace(/\s+/g, " ").trim();
    if (!row) continue;
    const numbers = new Set<string>([
      ...[...row.matchAll(FORMATTED)].map((hit) => hit[0].replace(/\D/g, "")),
      ...[...row.matchAll(PLAIN)].map((hit) => hit[0]),
    ]);
    const ofCourt = [...numbers].filter(
      (number) =>
        number.slice(13, 14) === match.segment &&
        number.slice(14, 16) === match.code &&
        Number(number.slice(9, 13)) >= year &&
        cnjValid(number),
    );
    if (ofCourt.length === 0 || !namesClaimant(row, match)) continue;
    const days = [...row.matchAll(DAY)].map((hit) => `${hit[3]}-${hit[2]}-${hit[1]}`).sort();
    const after = days.filter((day) => day >= match.sentDay);
    if (days.length > 0 && after.length === 0) continue;
    for (const number of ofCourt) if (!found.has(number)) found.set(number, { row, day: after[0] ?? null });
  }
  if (found.size === 0) return { kind: "none" };
  if (found.size > 1) return { kind: "several", numbers: [...found.keys()].sort() };
  const [number, at] = [...found.entries()][0] as [string, { row: string; day: string | null }];
  return { kind: "found", number, row: at.row, day: at.day };
}

// ---------- The run ----------

export type LookupPlanInput = {
  sistema: string;
  fatos: FactDescriptor[];
  tela: MappedScreen[];
  /** What ONE did on this same screen before this reading, with what came of each action. */
  feito: DoneAction[];
  /** The screens ONE went through in this lookup before this one, with what it did on each. */
  percurso: PathStep[];
};

/** Asks the AI what to do on a screen of the lookup. Null when it gave no usable answer. */
export type LookupPlanner = (input: LookupPlanInput) => Promise<LookupPlan | null>;

/** A screen as the run left it, for the run that takes it up again after the lawyer's "Continuar". */
export type LookupState = {
  signature: ScreenSignature | null;
  done: DoneAction[];
  titulo: string;
  path: PathStep[];
  /** How many of the court's lists ONE read without the lawsuit on them. */
  lists: number;
};

export type LookupOutcome =
  | { kind: "found"; number: string; row: string; day: string | null }
  | { kind: "not_found" }
  | { kind: "unclear"; numbers: string[] }
  | { kind: "login" }
  | { kind: "code" }
  | { kind: "question"; question: string }
  | { kind: "court_error"; question: string }
  | { kind: "stuck"; why: string };

export type LookupRunInput = {
  driver: ScreenDriver;
  planner: LookupPlanner;
  system: string;
  facts: LookupFacts;
  /** How many screens the AI reads at most in this run. */
  maxScreens?: number;
  resume?: LookupState | null;
};

export type LookupRunResult = { outcome: LookupOutcome; aiScreens: number; state: LookupState };

/** What the AI reads in `feito` of a court's list ONE read without the lawsuit on it. */
export const LIST_WITHOUT = "lista_sem_o_processo";
/** How many of the court's lists without the lawsuit end the lookup: one by the CPF, one by the name, and a spare. */
const LISTS_MOST = 3;
const IDLE_READINGS_MOST = 3;
const ONE_SCREEN_READINGS_MOST = 12;
const DONE_SHOWN_MOST = 40;

const actionKey = (action: PlanAction): string =>
  [action.fazer, action.alvo, action.fato ?? "", action.opcao ?? ""].join("|");

async function act(driver: ScreenDriver, action: PlanAction, values: Record<string, string>): Promise<string> {
  driver.pressing?.(false);
  if (action.fazer === "esperar") {
    await driver.settle();
    return "ok";
  }
  const target = parseTarget(action.alvo);
  if (!target) return "unknown_target";
  switch (action.fazer) {
    case "preencher": {
      const value = action.fato !== undefined ? values[action.fato] : undefined;
      if (value === undefined) return "unknown_fact";
      return (await driver.fill(target, value)) ? "ok" : "not_done";
    }
    case "escolher": {
      if (action.opcao) return (await driver.select(target, { code: action.opcao })) ? "ok" : "not_done";
      return "unknown_option";
    }
    case "marcar":
    case "desmarcar":
      return (await driver.check(target, action.fazer === "marcar")) ? "ok" : "not_done";
    case "clicar":
      return (await driver.click(target)) ? "ok" : "not_done";
    default:
      return "never_in_lookup";
  }
}

/** The rows of the court's screen, read here only: a table's lines, else the page's lines. */
async function rowsOf(driver: ScreenDriver): Promise<string[]> {
  const rows = driver.rows ? await driver.rows().catch(() => null) : null;
  if (rows && rows.length > 0) return rows;
  return (await driver.text().catch(() => "")).split("\n");
}

export async function runLookup(input: LookupRunInput): Promise<LookupRunResult> {
  const { driver, facts } = input;
  const maxScreens = input.maxScreens ?? 25;
  let aiScreens = 0;
  let previous: ScreenSignature | null = input.resume?.signature ?? null;
  let doneOnScreen: DoneAction[] = input.resume ? [...input.resume.done] : [];
  let doneKeys = new Set(doneOnScreen.filter((item) => item.resultado === "ok").map((item) => actionKey(item.acao)));
  const path: PathStep[] = input.resume ? [...input.resume.path] : [];
  let title = input.resume?.titulo ?? "";
  let lists = input.resume?.lists ?? 0;
  let readings = 0;
  let idleReadings = 0;

  const done = (outcome: LookupOutcome): LookupRunResult => ({
    outcome,
    aiScreens,
    state: { signature: previous, done: doneOnScreen, titulo: title, path, lists },
  });

  for (;;) {
    if (aiScreens >= maxScreens) return done({ kind: "stuck", why: "too_many_screens" });
    const frames = await driver.capture();
    if (frames.length === 0) return done({ kind: "stuck", why: "no_screen" });
    const signature = signatureOf(frames);
    const again = previous !== null && sameScreen(previous, signature);
    if (!again) {
      // The screen ONE leaves joins the path with what it did there.
      const left = previous ? pathStepOf(title || previous.titulo, doneOnScreen) : null;
      if (left) path.push(left);
      previous = signature;
      doneOnScreen = [];
      doneKeys = new Set();
      readings = 0;
      idleReadings = 0;
      title = signature.titulo;
    }
    readings += 1;
    if (again && (idleReadings >= IDLE_READINGS_MOST || readings > ONE_SCREEN_READINGS_MOST)) {
      return done({ kind: "stuck", why: "same_screen" });
    }

    aiScreens += 1;
    const plan = await input.planner({
      sistema: input.system,
      fatos: facts.fatos,
      tela: frames,
      feito: doneOnScreen.slice(-DONE_SHOWN_MOST),
      percurso: path.slice(-PATH_SCREENS_MOST),
    });
    if (!plan) return done({ kind: "stuck", why: "no_plan" });
    if (plan.tela.titulo.trim()) title = plan.tela.titulo.trim();
    const kind = plan.tela.tipo;
    if (kind === "login") return done({ kind: "login" });
    if (kind === "segundo_fator") return done({ kind: "code" });
    if (kind === "aviso") return done({ kind: "question", question: plan.pergunta || plan.tela.titulo });
    if (kind === "erro") return done({ kind: "court_error", question: plan.pergunta || plan.tela.titulo });

    if (kind === "lista" || kind === "processo") {
      // The court's list (or a lawsuit's page), read here: the number beside the claimant, never the AI's word of it.
      const onList = findLawsuit(await rowsOf(driver), facts.match);
      if (onList.kind === "found") {
        return done({ kind: "found", number: onList.number, row: onList.row, day: onList.day });
      }
      if (onList.kind === "several") return done({ kind: "unclear", numbers: onList.numbers });
      lists += 1;
      doneOnScreen.push({ acao: { fazer: "esperar", alvo: "" }, resultado: LIST_WITHOUT });
      // One search by the CPF, one by the name: a list with no new search asked of it, after one, ends the lookup.
      if (lists >= LISTS_MOST || kind === "processo" || (plan.acoes.length === 0 && lists >= 2)) {
        return done({ kind: "not_found" });
      }
      if (plan.acoes.length === 0) continue;
    } else if (plan.pergunta && plan.acoes.length === 0) {
      return done({ kind: "question", question: plan.pergunta });
    }

    const { actions, problems } = checkLookupPlan(plan, frames, facts);
    const fields = fieldsByTarget(frames);
    for (const problem of problems) {
      const asked = plan.acoes[problem.action];
      if (!asked) continue;
      const told = { ...asked };
      delete told.motivo;
      const rotulo = fields.get(asked.alvo)?.label;
      doneOnScreen.push({ acao: told, resultado: problem.code, ...(rotulo ? { rotulo } : {}) });
    }
    if (actions.length === 0) {
      idleReadings += 1;
      await driver.settle();
      continue;
    }

    let progressed = false;
    for (const action of actions) {
      const result = await act(driver, action, facts.values);
      const told = { ...action };
      delete told.motivo;
      const rotulo = fields.get(action.alvo)?.label;
      doneOnScreen.push({ acao: told, resultado: result, ...(rotulo ? { rotulo } : {}) });
      if (result !== "ok") break;
      if (action.fazer !== "esperar" && !doneKeys.has(actionKey(action))) {
        doneKeys.add(actionKey(action));
        progressed = true;
      }
      if (action.fazer !== "esperar" && action.fazer !== "preencher") await driver.settle();
    }
    idleReadings = progressed ? 0 : idleReadings + 1;
  }
}
