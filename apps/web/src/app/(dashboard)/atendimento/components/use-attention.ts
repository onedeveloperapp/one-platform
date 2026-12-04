"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { dropPushDevice, savePushDevice } from "@/lib/whatsapp/attendance-actions";

/**
 * "Som e aviso" of the attendance screen (the canvas the owner approved on 2026-12-03): a short sound while the screen
 * is in front of the person, and the browser's notice when it is not, for what is theirs (a client writing in a
 * conversation they hold, a conversation passed to them, ONE calling a person, a room of theirs). The device takes the
 * notices from the server too (Web Push, migration 0328), so a phone with the screen closed hears of it.
 *
 * The person's choice is kept on the device; nothing of it reaches the database but the device's address for the
 * notices, saved and dropped by the person alone.
 */

const STORAGE_KEY = "one.atendimento.avisos";
/** The service worker that shows the server's notices (`public/sw.js`). */
const WORKER = "/sw.js";
/** Two sounds this close apart are one. */
const PING_GAP_MS = 3_000;

export type NoticeSetting = "unset" | "on" | "off";
export type NoticePermission = NotificationPermission | "unsupported";
export type AttentionNotice = { title: string; body: string; href: string; tag: string };

/** The key a push service takes (the URL-safe base64 of the server's public key), as bytes. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = `${base64url}${"=".repeat((4 - (base64url.length % 4)) % 4)}`.replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export function useAttention(publicKey: string | null) {
  const [setting, setSetting] = useState<NoticeSetting>("unset");
  const [permission, setPermission] = useState<NoticePermission>("default");
  const [pushOn, setPushOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const lastPing = useRef(0);
  const settingRef = useRef<NoticeSetting>("unset");
  const pushRef = useRef(false);

  useEffect(() => {
    settingRef.current = setting;
  }, [setting]);
  useEffect(() => {
    pushRef.current = pushOn;
  }, [pushOn]);

  // What the device said before, read once the screen is on it.
  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    setSetting(stored === "on" || stored === "off" ? stored : "unset");
    setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    if (!pushSupported()) return;
    void navigator.serviceWorker
      .getRegistration("/")
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => setPushOn(Boolean(subscription)))
      .catch(() => setPushOn(false));
  }, []);

  // A browser plays a sound only after the person touched the page: the first touch opens the sound.
  useEffect(() => {
    const open = () => {
      if (settingRef.current !== "on" || audio.current) return;
      const Context =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Context) audio.current = new Context();
    };
    window.addEventListener("pointerdown", open);
    window.addEventListener("keydown", open);
    return () => {
      window.removeEventListener("pointerdown", open);
      window.removeEventListener("keydown", open);
    };
  }, []);

  /** This device takes the server's notices, under the key of this environment. */
  const subscribe = useCallback(async (): Promise<boolean> => {
    if (!publicKey || !pushSupported()) return false;
    try {
      const registration = await navigator.serviceWorker.register(WORKER, { scope: "/" });
      await navigator.serviceWorker.ready;
      const key = keyBytes(publicKey);
      let subscription = await registration.pushManager.getSubscription();
      // One made under another key (the keys were changed) is made again.
      const current = subscription?.options.applicationServerKey;
      if (subscription && current && new Uint8Array(current).join() !== key.join()) {
        await subscription.unsubscribe().catch(() => undefined);
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const saved = await savePushDevice(subscription.toJSON());
      setPushOn(saved.ok);
      return saved.ok;
    } catch {
      setPushOn(false);
      return false;
    }
  }, [publicKey]);

  const unsubscribe = useCallback(async () => {
    if (!pushSupported()) return;
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await dropPushDevice(subscription.endpoint).catch(() => undefined);
        await subscription.unsubscribe().catch(() => undefined);
      }
    } finally {
      setPushOn(false);
    }
  }, []);

  // Turned on before: the device is kept taking the notices (a new key, a subscription the browser dropped).
  useEffect(() => {
    if (setting === "on" && permission === "granted" && publicKey && !pushOn) void subscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setting, permission, publicKey]);

  const turnOn = useCallback(async () => {
    setBusy(true);
    try {
      if (!audio.current) {
        const Context =
          window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Context) audio.current = new Context();
      }
      let granted: NoticePermission = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
      if (granted === "default") granted = await Notification.requestPermission();
      setPermission(granted);
      window.localStorage.setItem(STORAGE_KEY, "on");
      setSetting("on");
      if (granted === "granted") await subscribe();
    } finally {
      setBusy(false);
    }
  }, [subscribe]);

  const turnOff = useCallback(async () => {
    setBusy(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, "off");
      setSetting("off");
      await unsubscribe();
    } finally {
      setBusy(false);
    }
  }, [unsubscribe]);

  /** A short sound, while the person has the screen in front of them. */
  const ping = useCallback(() => {
    if (settingRef.current !== "on") return;
    const now = Date.now();
    if (now - lastPing.current < PING_GAP_MS) return;
    lastPing.current = now;
    const context = audio.current;
    if (!context) return;
    if (context.state === "suspended") void context.resume().catch(() => undefined);
    const start = context.currentTime;
    [
      { at: 0, frequency: 880 },
      { at: 0.16, frequency: 1175 },
    ].forEach(({ at, frequency }) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + at);
      gain.gain.exponentialRampToValueAtTime(0.16, start + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.15);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start + at);
      oscillator.stop(start + at + 0.16);
    });
  }, []);

  /**
   * The browser's notice, when the screen is not in front of the person and this device takes none from the server
   * (where it does, the server's notice says it, under the same tag).
   */
  const notify = useCallback(async (notice: AttentionNotice) => {
    if (settingRef.current !== "on" || pushRef.current) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    try {
      const registration =
        "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration("/") : undefined;
      const options: NotificationOptions = {
        body: notice.body,
        tag: notice.tag,
        icon: "/brand/one-mark.png",
        data: { href: notice.href },
      };
      if (registration) {
        await registration.showNotification(notice.title, options);
      } else {
        const shown = new Notification(notice.title, options);
        shown.onclick = () => {
          window.focus();
          window.location.assign(notice.href);
          shown.close();
        };
      }
    } catch {
      // A notice that could not be shown leaves the screen as it is: the bell still has it.
    }
  }, []);

  return { setting, permission, pushOn, busy, turnOn, turnOff, ping, notify };
}
