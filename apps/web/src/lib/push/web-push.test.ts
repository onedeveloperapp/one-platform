import {
  base64url,
  browserSubscriptionOf,
  encryptPushPayload,
  fromBase64url,
  pushOutcomeOf,
  vapidAuthorization,
} from "./web-push";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";

// RFC 8291, section 5 and appendix A: the example message, its keys, its salt and the body it produces.
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  authSecret: "BTBZMqHH6r4Tts7J_aSIgg",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
    "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

/** A fresh key pair of the application server, as the environment keeps it. */
function vapidKeys(): { publicKey: string; privateKey: string } {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = privateKey.export({ format: "jwk" }) as { d: string; x: string; y: string };
  return {
    publicKey: base64url(Buffer.concat([Buffer.from([4]), fromBase64url(jwk.x), fromBase64url(jwk.y)])),
    privateKey: jwk.d,
  };
}

describe("encryptPushPayload", () => {
  it("produces the body of the example of RFC 8291", () => {
    const body = encryptPushPayload({
      payload: Buffer.from(RFC.plaintext, "utf8"),
      p256dh: RFC.uaPublic,
      auth: RFC.authSecret,
      salt: fromBase64url(RFC.salt),
      serverPrivateKey: fromBase64url(RFC.asPrivate),
    });
    expect(base64url(body)).toBe(RFC.body);
  });

  it("draws a new salt and key for every message", () => {
    const input = { payload: Buffer.from("x"), p256dh: RFC.uaPublic, auth: RFC.authSecret };
    expect(base64url(encryptPushPayload(input))).not.toBe(base64url(encryptPushPayload(input)));
  });

  it("refuses keys of the wrong size and a message larger than one record", () => {
    expect(() =>
      encryptPushPayload({ payload: Buffer.from("x"), p256dh: RFC.authSecret, auth: RFC.authSecret }),
    ).toThrow("invalid_p256dh");
    expect(() => encryptPushPayload({ payload: Buffer.from("x"), p256dh: RFC.uaPublic, auth: RFC.uaPublic })).toThrow(
      "invalid_auth",
    );
    expect(() =>
      encryptPushPayload({ payload: Buffer.alloc(4080), p256dh: RFC.uaPublic, auth: RFC.authSecret }),
    ).toThrow("too_large");
  });
});

describe("vapidAuthorization", () => {
  it("signs a token for the push service's origin that the public key verifies", () => {
    const keys = vapidKeys();
    const header = vapidAuthorization({
      endpoint: "https://push.example.net/push/abc?x=1",
      keys,
      subject: "mailto:suporte@example.com",
      expiresAt: 2_000_000_000,
    });
    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, head, claims, signature, k] = match as RegExpExecArray;
    expect(k).toBe(keys.publicKey);
    expect(JSON.parse(fromBase64url(head).toString())).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(fromBase64url(claims).toString())).toEqual({
      aud: "https://push.example.net",
      exp: 2_000_000_000,
      sub: "mailto:suporte@example.com",
    });
    const raw = fromBase64url(keys.publicKey);
    const publicKey = createPublicKey({
      key: { kty: "EC", crv: "P-256", x: base64url(raw.subarray(1, 33)), y: base64url(raw.subarray(33)) },
      format: "jwk",
    });
    expect(
      verify(
        "sha256",
        Buffer.from(`${head}.${claims}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        fromBase64url(signature),
      ),
    ).toBe(true);
  });

  it("refuses keys that are not a P-256 pair", () => {
    expect(() =>
      vapidAuthorization({
        endpoint: "https://push.example.net/x",
        keys: { publicKey: RFC.authSecret, privateKey: RFC.asPrivate },
        subject: "mailto:a@example.com",
        expiresAt: 1,
      }),
    ).toThrow("invalid_vapid_keys");
  });
});

describe("pushOutcomeOf", () => {
  it("keeps a subscription the service took, drops one it no longer knows, counts the rest as failures", () => {
    expect(pushOutcomeOf(201)).toBe("ok");
    expect(pushOutcomeOf(410)).toBe("gone");
    expect(pushOutcomeOf(404)).toBe("gone");
    expect(pushOutcomeOf(429)).toBe("failed");
    expect(pushOutcomeOf(500)).toBe("failed");
  });
});

describe("browserSubscriptionOf", () => {
  it("reads what PushSubscription.toJSON gives and refuses anything else", () => {
    const good = {
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      keys: { p256dh: RFC.uaPublic, auth: RFC.authSecret },
    };
    expect(browserSubscriptionOf(good)).toEqual({
      endpoint: good.endpoint,
      p256dh: RFC.uaPublic,
      auth: RFC.authSecret,
    });
    expect(browserSubscriptionOf({ ...good, endpoint: "http://fcm.googleapis.com/x" })).toBeNull();
    expect(browserSubscriptionOf({ ...good, endpoint: "not a url" })).toBeNull();
    expect(browserSubscriptionOf({ ...good, keys: { p256dh: RFC.authSecret, auth: RFC.authSecret } })).toBeNull();
    expect(browserSubscriptionOf(null)).toBeNull();
  });
});
