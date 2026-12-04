import type { ConversationSummary, TeamRoom } from "@/lib/whatsapp/conversations";

/**
 * What is new for the person on the attendance screen between two readings of it (M7 of the plan, item A, round 1):
 * what earns a sound while the screen is in front of them, or the browser's notice when it is not. Pure: the screen
 * keeps the last reading and asks this rule with the next.
 *
 * What is theirs: a client wrote in a conversation they hold; a conversation was passed to them; ONE called a person
 * (the team's, whoever is on the screen); a message of somebody else in a room they are in. What the person did
 * themself (took a conversation, read it) is never news to them.
 */

export type AttentionRow = {
  unread: number;
  lastDirection: "in" | "out" | null;
  holderId: string | null;
  called: boolean;
};

/** A reading of the screen: its list's rows and its rooms, under the list's place (view, order, filters). */
export type AttentionSnapshot = {
  place: string;
  rows: Map<string, AttentionRow>;
  rooms: Map<string, number>;
};

export type AttentionNews =
  | { kind: "message"; conversationId: string; name: string; preview: string | null }
  | { kind: "passed"; conversationId: string; name: string }
  | { kind: "called"; conversationId: string; name: string; reason: string }
  | { kind: "room"; roomId: string; name: string };

export function attentionSnapshot(
  place: string,
  conversations: readonly ConversationSummary[],
  rooms: readonly TeamRoom[] | null,
): AttentionSnapshot {
  return {
    place,
    rows: new Map(
      conversations.map((row) => [
        row.id,
        {
          unread: row.unread,
          lastDirection: row.lastDirection,
          holderId: row.agent === "person" ? row.holderId : null,
          called: Boolean(row.calledReason),
        },
      ]),
    ),
    rooms: new Map((rooms ?? []).map((room) => [room.id, room.unread])),
  };
}

/**
 * The news between the last reading and this one. A list read under another place (another view, order or filter) is
 * no news: its rows are new to the screen, not to the firm. A conversation the person acted on a moment ago tells them
 * nothing of what they did.
 */
export function attentionNews(input: {
  before: AttentionSnapshot | null;
  after: AttentionSnapshot;
  me: string;
  conversations: readonly ConversationSummary[];
  rooms: readonly TeamRoom[] | null;
  /** The conversations the person acted on a moment ago. */
  actedOn: ReadonlySet<string>;
}): AttentionNews[] {
  const { before, after, me } = input;
  if (!before || before.place !== after.place) return [];
  const news: AttentionNews[] = [];
  for (const row of input.conversations) {
    const was = before.rows.get(row.id);
    const now = after.rows.get(row.id);
    if (!was || !now || input.actedOn.has(row.id)) continue;
    if (now.holderId === me && was.holderId !== me) {
      news.push({ kind: "passed", conversationId: row.id, name: row.name });
      continue;
    }
    if (now.called && !was.called) {
      news.push({ kind: "called", conversationId: row.id, name: row.name, reason: row.calledReason ?? "" });
      continue;
    }
    if (now.unread > was.unread && now.lastDirection === "in" && (now.holderId === me || now.called)) {
      news.push({ kind: "message", conversationId: row.id, name: row.name, preview: row.preview });
    }
  }
  for (const room of input.rooms ?? []) {
    const was = before.rooms.get(room.id);
    if (was !== undefined && room.unread > was) news.push({ kind: "room", roomId: room.id, name: room.name });
  }
  return news;
}
