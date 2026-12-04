import { describe, expect, it } from "vitest";

import { attentionNews, attentionSnapshot } from "@/lib/whatsapp/attention";
import { type ConversationSummary, NO_ROW_EXTRA } from "@/lib/whatsapp/conversations";

const ME = "21100000-0000-4000-8000-0000000000a1";
const PAULO = "21100000-0000-4000-8000-0000000000a2";

function row(id: string, change: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id,
    numberId: "n",
    contact: "5562900000142",
    name: `Pessoa ${id}`,
    phoneLabel: "+55 (62) 90000-0142",
    preview: "Segue o cartão",
    lastDirection: "in",
    waiting: true,
    lastLabel: "10:41",
    unread: 0,
    windowOpen: true,
    windowClosesLabel: "amanhã, 10:41",
    windowClosesAt: null,
    optedOut: false,
    numberActive: true,
    simulated: false,
    test: false,
    agent: "one",
    calledReason: null,
    replyWaiting: false,
    ...NO_ROW_EXTRA,
    ...change,
  };
}

const news = (
  before: ConversationSummary[],
  after: ConversationSummary[],
  options: { place?: string; acted?: string[]; roomsBefore?: number; roomsAfter?: number } = {},
) =>
  attentionNews({
    before: attentionSnapshot("todas", before, [{ id: "sala", name: "Geral", unread: options.roomsBefore ?? 0 }]),
    after: attentionSnapshot(options.place ?? "todas", after, [
      { id: "sala", name: "Geral", unread: options.roomsAfter ?? 0 },
    ]),
    me: ME,
    conversations: after,
    rooms: [{ id: "sala", name: "Geral", unread: options.roomsAfter ?? 0 }],
    actedOn: new Set(options.acted ?? []),
  });

describe("what is new for the person on the attendance screen", () => {
  it("is a client writing in a conversation they hold, never in one ONE or a colleague holds", () => {
    const mine = { agent: "person" as const, holderId: ME };
    expect(news([row("a", mine)], [row("a", { ...mine, unread: 1 })])).toEqual([
      { kind: "message", conversationId: "a", name: "Pessoa a", preview: "Segue o cartão" },
    ]);
    expect(news([row("a")], [row("a", { unread: 1 })])).toEqual([]);
    const paulo = { agent: "person" as const, holderId: PAULO };
    expect(news([row("a", paulo)], [row("a", { ...paulo, unread: 2 })])).toEqual([]);
  });

  it("is a conversation passed to them, unless they took it themself", () => {
    const passed = row("a", { agent: "person", holderId: ME });
    expect(news([row("a")], [passed])).toEqual([{ kind: "passed", conversationId: "a", name: "Pessoa a" }]);
    expect(news([row("a")], [passed], { acted: ["a"] })).toEqual([]);
  });

  it("is ONE calling a person, the team's whoever is on the screen", () => {
    expect(news([row("a")], [row("a", { calledReason: "Quer falar com o advogado" })])).toEqual([
      { kind: "called", conversationId: "a", name: "Pessoa a", reason: "Quer falar com o advogado" },
    ]);
  });

  it("is a new message of somebody else in a room of theirs", () => {
    expect(news([], [], { roomsBefore: 0, roomsAfter: 2 })).toEqual([{ kind: "room", roomId: "sala", name: "Geral" }]);
    expect(news([], [], { roomsBefore: 2, roomsAfter: 0 })).toEqual([]);
  });

  it("is nothing on the first reading, nor in a list read under another view", () => {
    const after = attentionSnapshot("todas", [row("a", { calledReason: "x" })], null);
    expect(attentionNews({ before: null, after, me: ME, conversations: [], rooms: null, actedOn: new Set() })).toEqual(
      [],
    );
    expect(news([row("a")], [row("a", { calledReason: "x" })], { place: "com-one" })).toEqual([]);
  });
});
