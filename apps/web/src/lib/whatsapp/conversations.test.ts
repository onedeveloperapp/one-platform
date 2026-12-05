import { describe, expect, it } from "vitest";

import { type ConversationSummary, inboxRowExtras, NO_ROW_EXTRA, rowStatus } from "@/lib/whatsapp/conversations";

const ME = "21100000-0000-4000-8000-0000000000a1";
const ROW = "21100000-0000-4000-8000-0000000000c1";
const NOW = Date.parse("2099-03-05T15:00:00Z");

function row(change: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id: ROW,
    numberId: "n",
    contact: "5562900000352",
    name: "Lúcia Andrade",
    phoneLabel: "+55 (62) 90000-0352",
    preview: "Obrigada",
    lastDirection: "in",
    waiting: false,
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

describe("a meeting nobody decided, on the attendance screen's row (0352)", () => {
  it("reads the mark of firm_inbox_rows, and nothing else as one", () => {
    const extras = inboxRowExtras([
      { id: ROW, meeting_owed: true },
      { id: "21100000-0000-4000-8000-0000000000c2", meeting_owed: "true" },
    ]);
    expect(extras.get(ROW)?.meetingOwed).toBe(true);
    expect(extras.get("21100000-0000-4000-8000-0000000000c2")?.meetingOwed).toBe(false);
  });

  it("says why the row waits for the team when only the meeting does", () => {
    expect(rowStatus(row({ meetingOwed: true }), ME, NOW)).toEqual({ kind: "meeting" });
  });

  it("lets a client who wrote and waits come first", () => {
    expect(rowStatus(row({ meetingOwed: true, waitSide: "team", waitSince: "2099-03-05T14:30:00Z" }), ME, NOW)).toEqual(
      { kind: "waits-person" },
    );
    expect(rowStatus(row({ meetingOwed: true, calledReason: "O cliente pediu uma pessoa." }), ME, NOW)).toEqual({
      kind: "waits-person",
    });
  });

  it("says nothing of a meeting when none is owed", () => {
    expect(rowStatus(row(), ME, NOW)).toEqual({ kind: "one" });
  });
});
