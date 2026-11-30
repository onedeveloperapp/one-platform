import "server-only";

import {
  type ExtensionAsKnown,
  lookupAskHref,
  lookupAskKey,
  lookupAskParams,
  lookupAskSentence,
  lookupAsksOwedOf,
  lookupAskStep,
  lookupAskWhat,
} from "@/lib/filing-ways/lookup-asks";
import type { Sweep } from "@/lib/jobs/schedule";
import { notifyLocalized } from "@/lib/notifications";
import { deliverOutbox } from "@/lib/whatsapp/send";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * ONE tells the lawyer of a batch that a filing of theirs that may be at the court waits a day for a lookup (migration
 * 0317): each word owed (`filing_lookup_asks_owed`) is kept first (`reserve_filing_lookup_ask`, once per filing and
 * lawyer, which also writes the firm's template to their WhatsApp, or says why it could not), then rung on the bell
 * with the case open on its filing, and the message sent at once (the outbox's sweep sends what is left). What it asks
 * of them follows their extension (`lookupAskStep`). Counts only: nothing of a case goes to the round's record.
 */

/** How many words one round looks at. */
const PER_ROUND = 50;

export async function askFilingLookups(service: SupabaseClient, until: number): Promise<Record<string, number>> {
  const outcomes: Record<string, number> = { asked: 0, whatsapp: 0, skipped: 0, gone: 0 };
  const { data, error } = await service.rpc("filing_lookup_asks_owed", { target_limit: PER_ROUND });
  if (error) throw new Error("the lookups owed could not be read");
  const owed = lookupAsksOwedOf(data);
  if (owed.length === 0) return outcomes;
  const users = [...new Set(owed.map((row) => row.userId))];
  const [people, links, settings] = await Promise.all([
    service.from("profiles").select("id, display_name").in("id", users),
    service
      .from("extension_links")
      .select("user_id, version")
      .in("user_id", users)
      .is("ended_at", null)
      .not("linked_at", "is", null),
    service.from("platform_settings").select("value").eq("key", "extension").maybeSingle(),
  ]);
  if (links.error) throw new Error("the lawyers' extensions could not be read");
  const nameOf = new Map(
    ((people.data ?? []) as { id: string; display_name: string | null }[]).map((row) => [
      row.id,
      row.display_name ?? "",
    ]),
  );
  const extensionOf = new Map<string, ExtensionAsKnown>(
    ((links.data ?? []) as { user_id: string; version: string | null }[]).map((row) => [
      row.user_id,
      { version: row.version ?? null },
    ]),
  );
  const minimum = (settings.data as { value?: { minimum_version?: unknown } } | null)?.value?.minimum_version;

  for (const row of owed) {
    if (Date.now() >= until) break;
    const step = lookupAskStep({
      extension: extensionOf.get(row.userId) ?? null,
      minimum: typeof minimum === "string" ? minimum : null,
    });
    const kept = await service.rpc("reserve_filing_lookup_ask", {
      target_submission: row.submissionId,
      target_user: row.userId,
      target_params: lookupAskParams(nameOf.get(row.userId) ?? "", row, step),
    });
    if (kept.error) continue;
    const answer = (kept.data ?? {}) as { code?: string; message_id?: unknown };
    if (answer.code !== "queued" && answer.code !== "skipped") {
      outcomes.gone += 1;
      continue;
    }
    await notifyLocalized(
      [row.userId],
      (copy) => copy.filingLookupAsk(lookupAskWhat(row.seq), row.systemName, lookupAskSentence(step)),
      { type: "team", href: lookupAskHref(row), sourceKey: lookupAskKey(row) },
    );
    outcomes.asked += 1;
    if (answer.code === "queued" && typeof answer.message_id === "string") {
      outcomes.whatsapp += 1;
      await deliverOutbox(service, { messageId: answer.message_id }).catch(() => undefined);
    } else {
      outcomes.skipped += 1;
    }
  }
  return outcomes;
}

export const filingLookupAskSweeps: Sweep[] = [
  /**
   * A filing that may be at the court and waits a day for a lookup, told once to the lawyer of its batch (0317), on
   * the bell and on their WhatsApp. Every thirty minutes: it waits a day before anyone is told.
   */
  {
    key: "filing-lookup-asks",
    when: { every: 30 },
    run: async (service, until) => askFilingLookups(service, until),
  },
];
