import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from "node:crypto";

/**
 * Web Push from the server, by the standard alone: the message encrypted for one browser (RFC 8291, `aes128gcm` of
 * RFC 8188) and the application server's identification (VAPID, RFC 8292). Pure, over `node:crypto`, with no vendor
 * of its own: the push service is the one the person's browser chose, and its address arrives with the subscription.
 * Checked against the example of RFC 8291 (appendix A) in `web-push.test.ts`.
 */

export const base64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64url");
export const fromBase64url = (text: string): Buffer => Buffer.from(text, "base64url");

/** A browser's subscription, as `PushSubscription.toJSON()` gives it. */
export type BrowserSubscription = { endpoint: string; p256dh: string; auth: string };

/** The application server's key pair, both halves in base64url: the public key uncompressed (65 bytes), the private one raw (32). */
export type VapidKeys = { publicKey: string; privateKey: string };

const RECORD_SIZE = 4096;

const hmac = (key: Uint8Array, data: Uint8Array): Buffer => createHmac("sha256", key).update(data).digest();

/**
 * The body of a push message for one browser: the header (salt, record size, the server's ephemeral public key) and
 * the one record, encrypted with what only that browser can derive. `salt` and `serverPrivateKey` are fixed only by
 * a test; a real message draws both at random.
 */
export function encryptPushPayload(input: {
  payload: Uint8Array;
  p256dh: string;
  auth: string;
  salt?: Uint8Array;
  serverPrivateKey?: Uint8Array;
}): Buffer {
  const uaPublic = fromBase64url(input.p256dh);
  const authSecret = fromBase64url(input.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("invalid_p256dh");
  if (authSecret.length !== 16) throw new Error("invalid_auth");
  // The plaintext with its delimiter (0x02, the last record) must fit one record with the tag.
  if (input.payload.length + 1 + 16 > RECORD_SIZE) throw new Error("too_large");

  const ecdh = createECDH("prime256v1");
  if (input.serverPrivateKey) ecdh.setPrivateKey(Buffer.from(input.serverPrivateKey));
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const ecdhSecret = ecdh.computeSecret(uaPublic);
  const salt = Buffer.from(input.salt ?? randomBytes(16));

  // RFC 8291, section 3.4: the key of the browser's auth secret, then RFC 8188's content key and nonce.
  const prkKey = hmac(authSecret, ecdhSecret);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "latin1"), uaPublic, asPublic]);
  const ikm = hmac(prkKey, Buffer.concat([keyInfo, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "latin1")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "latin1")).subarray(0, 12);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const sealed = Buffer.concat([
    cipher.update(Buffer.concat([Buffer.from(input.payload), Buffer.from([2])])),
    cipher.final(),
  ]);
  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, sealed, cipher.getAuthTag()]);
}

/**
 * The `Authorization` header of a push request (RFC 8292): a token signed with the server's private key, for the
 * push service of the endpoint, valid until `expiresAt` (seconds; at most a day ahead), naming who to reach
 * (`subject`, a `mailto:` or an `https:` address).
 */
export function vapidAuthorization(input: {
  endpoint: string;
  keys: VapidKeys;
  subject: string;
  expiresAt: number;
}): string {
  const publicKey = fromBase64url(input.keys.publicKey);
  const privateKey = fromBase64url(input.keys.privateKey);
  if (publicKey.length !== 65 || publicKey[0] !== 4 || privateKey.length !== 32) throw new Error("invalid_vapid_keys");
  const audience = new URL(input.endpoint).origin;
  const encode = (value: unknown) => base64url(Buffer.from(JSON.stringify(value)));
  const unsigned = `${encode({ typ: "JWT", alg: "ES256" })}.${encode({ aud: audience, exp: input.expiresAt, sub: input.subject })}`;
  const key = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: base64url(privateKey),
      x: base64url(publicKey.subarray(1, 33)),
      y: base64url(publicKey.subarray(33, 65)),
    },
    format: "jwk",
  });
  const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${unsigned}.${base64url(signature)}, k=${input.keys.publicKey}`;
}

/** What a push service's answer means for the subscription: kept, gone for good (the browser dropped it), or a failure. */
export function pushOutcomeOf(status: number): "ok" | "gone" | "failed" {
  if (status >= 200 && status < 300) return "ok";
  if (status === 404 || status === 410) return "gone";
  return "failed";
}

/** A browser's subscription as the screen sends it, or null: an https endpoint and keys of the right size. */
export function browserSubscriptionOf(raw: unknown): BrowserSubscription | null {
  const value = (raw ?? null) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  if (!value || typeof value.endpoint !== "string" || value.endpoint.length > 1000) return null;
  let url: URL;
  try {
    url = new URL(value.endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const p256dh = typeof value.keys?.p256dh === "string" ? value.keys.p256dh : "";
  const auth = typeof value.keys?.auth === "string" ? value.keys.auth : "";
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) return null;
  if (fromBase64url(p256dh).length !== 65 || fromBase64url(auth).length !== 16) return null;
  return { endpoint: value.endpoint, p256dh, auth };
}
