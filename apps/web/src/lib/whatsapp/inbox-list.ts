/**
 * The firm's conversations in the screen pattern (phase 0, migration 0109; the attendance screen of M7, round 1,
 * migration 0327): the views of the list, its tabs and the "Filtros" menu, its orders, and what the database answers
 * of a view (`firm_inbox`). Pure: the page and the search read the same rules, and a view the database does not have
 * is never asked for.
 */

/** Every view the database has (0327), in the order the screen names them. */
export const INBOX_VIEWS = [
  "todas",
  "com-one",
  "esperando-voce",
  "fechando",
  "longa-espera",
  "nao-lidas",
  "resposta",
  "chamou",
  "minhas",
  "falhou",
  "pararam",
  "esperando",
  "com-pessoa",
] as const;
export type InboxView = (typeof INBOX_VIEWS)[number];

export const isInboxView = (value: unknown): value is InboxView =>
  typeof value === "string" && (INBOX_VIEWS as readonly string[]).includes(value);

/**
 * The tabs above the list (the canvas the owner approved on 2026-12-03): every conversation, the ones ONE answers
 * alone, and the ones that wait for somebody of the firm.
 */
export const INBOX_TABS = ["todas", "com-one", "esperando-voce"] as const satisfies readonly InboxView[];
export type InboxTab = (typeof INBOX_TABS)[number];

export const isInboxTab = (view: InboxView): view is InboxTab => (INBOX_TABS as readonly string[]).includes(view);

/**
 * The views of the "Filtros" menu, by group: what waits for somebody, who attends, and the rest (the canvas). "Esperam
 * resposta", "O ONE chamou uma pessoa" and "Com uma pessoa" (0109) stay views a link of the home opens, the second
 * inside the tab "Esperando você"; the menu names them only while they are on.
 */
export const INBOX_FILTER_GROUPS = [
  { key: "waits", views: ["fechando", "longa-espera", "nao-lidas", "resposta"] },
  { key: "who", views: ["minhas"] },
  { key: "other", views: ["falhou", "pararam"] },
] as const satisfies readonly { key: string; views: readonly InboxView[] }[];

/** The latest message first, or the oldest first (who waits the longest, in a view of what waits). */
export const INBOX_SORTS = ["recent", "oldest"] as const;
export type InboxSort = (typeof INBOX_SORTS)[number];

export const isInboxSort = (value: unknown): value is InboxSort =>
  typeof value === "string" && (INBOX_SORTS as readonly string[]).includes(value);

/** How the order goes in the address: the default one is never written. */
export const SORT_PARAM: Record<InboxSort, string | null> = { recent: null, oldest: "antigas" };

export const sortOfParam = (value: unknown): InboxSort => (value === "antigas" ? "oldest" : "recent");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An id of the address (`?pessoa=`, `?area=`, `?sala=`), or null. */
export const idOfParam = (value: unknown): string | null =>
  typeof value === "string" && UUID.test(value) ? value.toLowerCase() : null;

/**
 * What a person asks of the list: a view, an order, the module, and who holds the conversations or the area they are
 * of. The search travels in the request's body, never in the address.
 */
export type InboxListQuery = {
  view: InboxView;
  search: string;
  sort: InboxSort;
  module: string | null;
  person: string | null;
  area: string | null;
};

/** The longest search the database reads; the rest of what was typed is left out. */
export const SEARCH_MAX = 120;

/** What the person typed, read whole by the server action: anything that is not a query is the default list. */
export function inboxListQuery(input: unknown): InboxListQuery {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return {
    view: isInboxView(raw.view) ? raw.view : "todas",
    search: typeof raw.search === "string" ? raw.search.trim().slice(0, SEARCH_MAX) : "",
    sort: isInboxSort(raw.sort) ? raw.sort : "recent",
    module: typeof raw.module === "string" && raw.module.trim() !== "" ? raw.module.trim() : null,
    person: idOfParam(raw.person),
    area: idOfParam(raw.area),
  };
}

export type InboxCounts = Record<InboxView, number>;

export const NO_COUNTS: InboxCounts = Object.fromEntries(INBOX_VIEWS.map((view) => [view, 0])) as InboxCounts;

/**
 * What `firm_inbox` answers: the ids of the list in its order, how many the list holds, every view's count, and how
 * many hours make a long wait (the setting, 2).
 */
export type InboxPage = { ids: string[]; total: number; counts: InboxCounts; longWaitHours: number };

/** How many hours make a long wait when the database does not say. */
export const LONG_WAIT_HOURS = 2;

const countOf = (value: unknown): number => {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : 0;
};

/** The database's answer as the screen reads it; anything else is a read that failed (null), never an empty list. */
export function inboxPageOf(data: unknown): InboxPage | null {
  if (!data || typeof data !== "object") return null;
  const raw = data as { ids?: unknown; total?: unknown; counts?: unknown; long_wait_hours?: unknown };
  if (!Array.isArray(raw.ids) || !raw.counts || typeof raw.counts !== "object") return null;
  const counts = raw.counts as Record<string, unknown>;
  const hours = countOf(raw.long_wait_hours);
  return {
    ids: raw.ids.filter((id): id is string => typeof id === "string" && UUID.test(id)),
    total: countOf(raw.total),
    counts: Object.fromEntries(INBOX_VIEWS.map((view) => [view, countOf(counts[view])])) as InboxCounts,
    longWaitHours: hours > 0 ? hours : LONG_WAIT_HOURS,
  };
}

/** The rows read by id, in the order the database gave the ids; an id whose row could not be read is left out. */
export function inOrder<Row extends { id: string }>(ids: readonly string[], rows: readonly Row[]): Row[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => byId.get(id)).filter((row): row is Row => row !== undefined);
}

/** What the address keeps of the list: the view, the order, the module and the filters by person and area. */
export type InboxPlace = {
  view: InboxView;
  sort: InboxSort;
  module: string | null;
  person?: string | null;
  area?: string | null;
};

function placeParams(place: InboxPlace, params: URLSearchParams): URLSearchParams {
  if (place.view !== "todas") params.set("ver", place.view);
  const order = SORT_PARAM[place.sort];
  if (order) params.set("ordem", order);
  if (place.module) params.set("modulo", place.module);
  if (place.person) params.set("pessoa", place.person);
  if (place.area) params.set("area", place.area);
  return params;
}

const atendimento = (params: URLSearchParams): string => {
  const search = params.toString();
  return search ? `/atendimento?${search}` : "/atendimento";
};

/** Where a conversation opens: the list as it is, with the conversation chosen. */
export function conversationHref(id: string, place: InboxPlace): string {
  return atendimento(placeParams(place, new URLSearchParams({ c: id })));
}

/** Where a room of the team opens: the list as it is, with the room open beside it. */
export function roomHref(id: string, place: InboxPlace): string {
  return atendimento(placeParams(place, new URLSearchParams({ sala: id })));
}

/** The list under a view, an order and its filters, with nothing chosen (what the tabs and the menu lead to). */
export function inboxHref(place: InboxPlace): string {
  return atendimento(placeParams(place, new URLSearchParams()));
}
