/**
 * What a lookup of a filing in the court's system may press and type (migrations 0314 and 0315; one-4f's review of
 * 2026-11-29): the menu's, the search's and the list's pages' words alone, and text fields of the search. Its own
 * module, with no I/O and nothing of the robot, so the extension's content script checks the live element with it
 * right before it acts (`act.ts`, 0317) as ONE's server and the runner check the plan with it. Pure.
 */

/** Words compared with no accents and no case, as the courts' screens and ONE's records are. */
export const plainWords = (text: string): string[] =>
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
export const LOOKUP_TYPED = new Set(["text", "search", "tel", "number", "date", "email", null]);
