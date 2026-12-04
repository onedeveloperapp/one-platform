import "server-only";

import { BRAND } from "@/brand";
import { encryptPushPayload, pushOutcomeOf, vapidAuthorization, type VapidKeys } from "@/lib/push/web-push";
import { createServiceClient } from "@flyee/auth/service";

/**
 * The browser's notices (migration 0328): a short text sent to each device where a person allowed them, encrypted
 * for that device alone, so it reaches a phone with the screen closed. Without the application server's keys
 * (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`) nothing is sent and nothing breaks: the bell still rings.
 */

/** What a notice says and where it opens. `tag` groups the notices of one thing: a newer one replaces the older. */
export type PushNotice = { title: string; body: string; href: string; tag: string };

type SubscriptionRow = { id: string; endpoint: string; key_p256dh: string; key_auth: string };

/** How long a push service keeps a notice for a device that is off: a notice of a conversation is worth this long. */
const TTL_SECONDS = 4 * 60 * 60;
/** How long a push service is waited for. */
const SEND_TIMEOUT_MS = 8_000;
/** The longest text a notice carries: what fits a phone's line or two. */
const BODY_MAX = 140;
/** The most devices one call writes to. */
const DEVICES_MAX = 50;

function vapid(): { keys: VapidKeys; subject: string } | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const subject = process.env.VAPID_SUBJECT?.trim() || BRAND.siteUrl;
  // A push service accepts only a `mailto:` or an `https:` address of who to reach.
  if (!/^(mailto:|https:\/\/)/.test(subject)) return null;
  return { keys: { publicKey, privateKey }, subject };
}

/** The key the browser subscribes with, or null when this environment sends no notices. */
export function pushPublicKey(): string | null {
  return vapid()?.keys.publicKey ?? null;
}

/** A text cut to what a notice carries, on a word where one is near. */
export function clipNotice(text: string, max = BODY_MAX): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${space > max * 0.6 ? cut.slice(0, space) : cut}…`;
}

/**
 * Sends a notice to every device of these people. Best-effort and never throws: a device the push service no longer
 * knows is dropped, one that keeps failing is dropped after ten tries (`settle_push_subscription`). Answers counts only.
 */
export async function pushToUsers(
  userIds: readonly string[],
  notice: PushNotice,
): Promise<{ sent: number; gone: number; failed: number }> {
  const none = { sent: 0, gone: 0, failed: 0 };
  const config = vapid();
  const people = [...new Set(userIds)].filter(Boolean);
  if (!config || people.length === 0) return none;
  let service: ReturnType<typeof createServiceClient>;
  try {
    service = createServiceClient();
  } catch {
    return none;
  }
  const { data, error } = await service
    .from("push_subscriptions")
    .select("id, endpoint, key_p256dh, key_auth")
    .in("user_id", people)
    .limit(DEVICES_MAX);
  if (error || !data) return none;

  const payload = Buffer.from(
    JSON.stringify({ title: notice.title, body: clipNotice(notice.body), href: notice.href, tag: notice.tag }),
    "utf8",
  );
  const counts = { ...none };
  const expiresAt = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  await Promise.all(
    (data as SubscriptionRow[]).map(async (row) => {
      let outcome: "ok" | "gone" | "failed";
      try {
        const response = await fetch(row.endpoint, {
          method: "POST",
          headers: {
            TTL: String(TTL_SECONDS),
            Urgency: "high",
            Topic: notice.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || "one",
            "Content-Type": "application/octet-stream",
            "Content-Encoding": "aes128gcm",
            Authorization: vapidAuthorization({
              endpoint: row.endpoint,
              keys: config.keys,
              subject: config.subject,
              expiresAt,
            }),
          },
          body: new Uint8Array(encryptPushPayload({ payload, p256dh: row.key_p256dh, auth: row.key_auth })),
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
        outcome = pushOutcomeOf(response.status);
      } catch {
        outcome = "failed";
      }
      counts[outcome === "ok" ? "sent" : outcome] += 1;
      await service.rpc("settle_push_subscription", { target_id: row.id, target_outcome: outcome }).then(
        () => undefined,
        () => undefined,
      );
    }),
  );
  return counts;
}
