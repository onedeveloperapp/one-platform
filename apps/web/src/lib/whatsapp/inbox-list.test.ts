import { describe, expect, it } from "vitest";

import {
  conversationHref,
  idOfParam,
  INBOX_FILTER_GROUPS,
  INBOX_TABS,
  INBOX_VIEWS,
  inboxHref,
  inboxListQuery,
  inboxPageOf,
  inOrder,
  isInboxTab,
  isInboxView,
  roomHref,
  sortOfParam,
} from "@/lib/whatsapp/inbox-list";

const A = "21100000-0000-4000-8000-000000000001";
const B = "21100000-0000-4000-8000-000000000002";

describe("the views of the inbox", () => {
  it("are the database's: the tabs and every view of the menu among them, none twice", () => {
    expect(INBOX_VIEWS).toEqual([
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
    ]);
    expect(INBOX_TABS).toEqual(["todas", "com-one", "esperando-voce"]);
    const menu = INBOX_FILTER_GROUPS.flatMap((group) => [...group.views]);
    for (const view of [...INBOX_TABS, ...menu]) expect(isInboxView(view)).toBe(true);
    expect(new Set([...INBOX_TABS, ...menu]).size).toBe(INBOX_TABS.length + menu.length);
    expect(isInboxTab("com-one")).toBe(true);
    expect(isInboxTab("fechando")).toBe(false);
    expect(isInboxView("outra")).toBe(false);
  });
});

describe("what a person asks of the list", () => {
  it("reads only what is a query, the search trimmed to what the database reads", () => {
    expect(
      inboxListQuery({
        view: "esperando-voce",
        sort: "oldest",
        search: "  Paula ",
        module: "direito-do-passageiro",
        person: A,
        area: "nada",
      }),
    ).toEqual({
      view: "esperando-voce",
      sort: "oldest",
      search: "Paula",
      module: "direito-do-passageiro",
      person: A,
      area: null,
    });
    expect(inboxListQuery({ view: "outra", sort: "nome", search: 12, module: " " })).toEqual({
      view: "todas",
      sort: "recent",
      search: "",
      module: null,
      person: null,
      area: null,
    });
    expect(inboxListQuery(null).view).toBe("todas");
    expect(inboxListQuery({ search: "x".repeat(300) }).search).toHaveLength(120);
  });

  it("takes from the address an id only", () => {
    expect(idOfParam(A.toUpperCase())).toBe(A);
    expect(idOfParam("1; drop")).toBeNull();
    expect(idOfParam(["x"])).toBeNull();
  });

  it("writes the order and the filters in the address only when they are not the default", () => {
    expect(sortOfParam("antigas")).toBe("oldest");
    expect(sortOfParam("recent")).toBe("recent");
    expect(sortOfParam(undefined)).toBe("recent");
    expect(inboxHref({ view: "todas", sort: "recent", module: null })).toBe("/atendimento");
    expect(inboxHref({ view: "esperando", sort: "oldest", module: "direito-do-passageiro" })).toBe(
      "/atendimento?ver=esperando&ordem=antigas&modulo=direito-do-passageiro",
    );
    expect(conversationHref(A, { view: "chamou", sort: "recent", module: null })).toBe(
      `/atendimento?c=${A}&ver=chamou`,
    );
    expect(inboxHref({ view: "todas", sort: "recent", module: null, person: A, area: B })).toBe(
      `/atendimento?pessoa=${A}&area=${B}`,
    );
    expect(roomHref(B, { view: "esperando-voce", sort: "recent", module: null })).toBe(
      `/atendimento?sala=${B}&ver=esperando-voce`,
    );
  });
});

describe("what the database answers", () => {
  it("is read whole, an id that is none and a count that is none left out", () => {
    const page = inboxPageOf({
      ids: [A, "nada", B],
      total: "3",
      counts: { todas: 7, "esperando-voce": "2", fechando: -1, outra: 9 },
      long_wait_hours: 3,
    });
    expect(page?.ids).toEqual([A, B]);
    expect(page?.longWaitHours).toBe(3);
    expect(inboxPageOf({ ids: [], counts: {} })?.longWaitHours).toBe(2);
    expect(page?.total).toBe(3);
    expect(page?.counts.todas).toBe(7);
    expect(page?.counts["esperando-voce"]).toBe(2);
    expect(page?.counts.fechando).toBe(0);
    expect(page?.counts["com-one"]).toBe(0);
    expect(Object.keys(page?.counts ?? {})).toEqual([...INBOX_VIEWS]);
  });

  it("is a read that failed when it is not a list, never an empty one", () => {
    expect(inboxPageOf(null)).toBeNull();
    expect(inboxPageOf({ ids: "x", counts: {} })).toBeNull();
    expect(inboxPageOf({ ids: [] })).toBeNull();
  });

  it("keeps the rows in the database's order, leaving out what could not be read", () => {
    expect(inOrder([B, A, "21100000-0000-4000-8000-000000000009"], [{ id: A }, { id: B }])).toEqual([
      { id: B },
      { id: A },
    ]);
  });
});
