/**
 * The extension's background: the toolbar's button opens the panel beside the court's screen (where ONE files, version
 * 0.2), and it keeps the map of the lawyer's diagnosis (the screens mapped and the path recorded, version 0.1) in the
 * browser's session storage, which ends with the browser, to be saved as a file. From version 0.6 (0317) it also looks
 * up, with no panel open, a filing that may be at the court: a logged-in page of the court's system that loads in the
 * lawyer's tab lets it ask ONE, at most every ten minutes, and the lookup runs in a tab of its own in the back
 * (`lookUpAlone`), never in the lawyer's, unless the lawyer turned it off in the panel.
 */
import { chromeApi, type MessageSender } from "./chrome";
import { tabDriver } from "./driver";

import { type CourtPage, learnedEntry, lookUpAlone, mayAsk, WORK_LOCK } from "@/lib/court-extension/background-lookups";
import {
  COURT_SYSTEMS,
  type CourtSystemKey,
  courtSystemOf,
  type MappedScreen,
  type MappedStep,
} from "@/lib/court-extension/capture";
import { oneApi } from "@/lib/court-extension/one-api";

/** One screen as the lawyer mapped it: each frame of the page (the Projudi draws some screens in frames). */
type Captured = { capturedAt: string; frames: MappedScreen[] };
type MapState = { recording: boolean; screens: Captured[]; steps: MappedStep[] };

const ext = chromeApi();
const EMPTY: MapState = { recording: false, screens: [], steps: [] };

// The toolbar's button opens the panel, which stays beside the court's screen while ONE files.
ext.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
const SCREEN_LIMIT = 200;
const STEP_LIMIT = 3000;

async function load(): Promise<MapState> {
  const stored = (await ext.storage.session.get("map")).map as Partial<MapState> | undefined;
  return { ...EMPTY, ...(stored ?? {}) };
}

const save = (state: MapState) => ext.storage.session.set({ map: state });

// One change at a time: a burst of clicks is never lost to two writes at once.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

/** The heading that names a mapped screen, for the popup to say which it was. */
const nameOf = (captured: Captured | undefined): string | null =>
  captured?.frames.map((frame) => frame.headings[0] ?? frame.title).find(Boolean) ?? null;

async function captureTab(tabId: number): Promise<Captured | null> {
  const results = await ext.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => (globalThis as unknown as { __oneCapture?: () => unknown }).__oneCapture?.() ?? null,
  });
  const frames = results
    .map((entry) => entry.result as MappedScreen | null | undefined)
    .filter((frame): frame is MappedScreen => !!frame && frame.system !== null);
  return frames.length > 0 ? { capturedAt: new Date().toISOString(), frames } : null;
}

type Asked = { type?: string; tabId?: number; on?: boolean; step?: MappedStep; signedOut?: boolean };

async function handle(asked: Asked, sender: MessageSender): Promise<unknown> {
  switch (asked.type) {
    case "court_page": {
      // Only the top frame of a tab of a court the extension knows, and never the tab of ONE's own.
      const tabId = sender.tab?.id;
      const host = sender.tab?.url ? new URL(sender.tab.url).host : "";
      if (typeof tabId !== "number" || sender.frameId !== 0 || !courtSystemOf(host)) return { ok: false };
      const address = new URL(sender.tab?.url ?? "");
      const signedOut = asked.signedOut === true;
      void heard(
        { host, signedOut, tabId, windowId: sender.tab?.windowId ?? null },
        learnedEntry({ signedOut, path: address.pathname, search: address.search }),
      );
      return { ok: true };
    }
    case "status": {
      const state = await load();
      return {
        ok: true,
        recording: state.recording,
        screens: state.screens.length,
        steps: state.steps.length,
        last: nameOf(state.screens.at(-1)),
      };
    }
    case "capture": {
      if (typeof asked.tabId !== "number") return { ok: false, code: "no_tab" };
      const captured = await captureTab(asked.tabId);
      if (!captured) return { ok: false, code: "no_screen" };
      return serial(async () => {
        const state = await load();
        state.screens = [...state.screens, captured].slice(-SCREEN_LIMIT);
        await save(state);
        return { ok: true, screens: state.screens.length, last: nameOf(captured) };
      });
    }
    case "record": {
      const on = asked.on === true;
      await serial(async () => save({ ...(await load()), recording: on }));
      if (typeof asked.tabId === "number") {
        await ext.tabs.sendMessage(asked.tabId, { type: "recording", on }).catch(() => undefined);
      }
      return { ok: true, recording: on };
    }
    case "step": {
      // Only from a frame of a court the extension maps.
      const host = sender.tab?.url ? new URL(sender.tab.url).host : "";
      if (!asked.step || !courtSystemOf(host)) return { ok: false };
      const step = asked.step;
      return serial(async () => {
        const state = await load();
        if (!state.recording) return { ok: false };
        state.steps = [...state.steps, step].slice(-STEP_LIMIT);
        await save(state);
        return { ok: true };
      });
    }
    case "export": {
      const state = await load();
      const systems = [
        ...new Set(state.screens.flatMap((screen) => screen.frames.map((frame) => frame.system))),
      ].filter((system): system is CourtSystemKey => system !== null);
      return {
        ok: true,
        file: {
          kind: "one-mapa-de-telas",
          version: 1,
          exportedAt: new Date().toISOString(),
          systems: systems.map((system) => ({ key: system, name: COURT_SYSTEMS[system].name })),
          screens: state.screens,
          steps: state.steps,
        },
      };
    }
    case "clear": {
      await serial(async () => save(EMPTY));
      return { ok: true };
    }
    default:
      return { ok: false, code: "unknown" };
  }
}

ext.runtime.onMessage.addListener((message, sender, reply) => {
  handle((message ?? {}) as Asked, sender).then(reply, () => reply({ ok: false, code: "failed" }));
  // The answer comes after the work: the channel stays open for it.
  return true;
});

// ---------- Looking up alone, with no panel open (version 0.6, 0317) ----------

/** ONE's address and this extension's version, written by `build.mjs`. */
declare const __ONE_URL__: string;
declare const __ONE_VERSION__: string;

/** Where the panel keeps the link (`panel.ts`), the last time ONE was asked at each system, and the tab of ONE's own. */
const LINK_KEY = "oneLink";
const ASKED_KEY = "oneAsked";
const TAB_KEY = "oneBackgroundTab";
/** What the last lookup alone came to, for the panel to say. */
const LAST_KEY = "oneBackgroundLast";

/** A call to ONE that takes longer is given up (the worker's fetch may not outlive thirty seconds): a clean stop. */
const CALL_MOST_MS = 25_000;
/** The worker's beat while it works: a call of the extension's API keeps it alive. */
const BEAT_MS = 20_000;

const closedTabs = new Set<number>();
ext.tabs.onRemoved.addListener((tabId) => {
  closedTabs.add(tabId);
});

// A tab of ONE's own that a stopped worker left open is closed as the worker starts again (one-4f).
void (async () => {
  const held = (await ext.storage.session.get(TAB_KEY))[TAB_KEY];
  if (typeof held === "number") await ext.tabs.remove(held).catch(() => undefined);
  await ext.storage.session.remove(TAB_KEY).catch(() => undefined);
})();

async function linkToken(): Promise<string | null> {
  const stored = (await ext.storage.local.get(LINK_KEY))[LINK_KEY] as { token?: unknown } | undefined;
  return typeof stored?.token === "string" ? stored.token : null;
}

function fetchSoon(url: string, init: { method: string; headers: Record<string, string>; body?: string }) {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), CALL_MOST_MS);
  return fetch(url, { ...init, signal: control.signal }).finally(() => clearTimeout(timer));
}

/** Where ONE may open a tab of its own at each system, as the lawyer's browsing taught it (kept here, never sent). */
const ENTRIES_KEY = "oneEntries";

/** A page of a court loaded in a tab: what it teaches of the system's entry is kept, then ONE may be asked. */
async function heard(page: Omit<CourtPage, "entry">, learned: string | null): Promise<void> {
  const own = (await ext.storage.session.get(TAB_KEY))[TAB_KEY];
  const entries = ((await ext.storage.local.get(ENTRIES_KEY))[ENTRIES_KEY] ?? {}) as Record<string, string>;
  // A page of the tab of ONE's own teaches nothing: only the lawyer's own browsing does.
  if (learned && page.tabId !== own && entries[page.host] !== learned) {
    entries[page.host] = learned;
    await ext.storage.local.set({ [ENTRIES_KEY]: entries });
  }
  await lookAlone({ ...page, entry: typeof entries[page.host] === "string" ? entries[page.host] : null });
}

async function lookAlone(page: CourtPage): Promise<void> {
  const token = await linkToken();
  const asked = ((await ext.storage.session.get(ASKED_KEY))[ASKED_KEY] ?? {}) as Record<string, number>;
  const own = (await ext.storage.session.get(TAB_KEY))[TAB_KEY];
  if (
    !mayAsk(page, {
      linked: token !== null,
      lastAsked: typeof asked[page.host] === "number" ? asked[page.host] : null,
      now: Date.now(),
      ownTab: typeof own === "number" ? own : null,
    })
  ) {
    return;
  }
  await ext.storage.session.set({ [ASKED_KEY]: { ...asked, [page.host]: Date.now() } });
  // One robot at a time: while the panel files or looks up, nothing starts here, and the panel waits for this one.
  await navigator.locks.request(WORK_LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    const beat = setInterval(() => {
      void ext.runtime.getPlatformInfo().catch(() => undefined);
    }, BEAT_MS);
    await ext.action?.setBadgeText({ text: "•" }).catch(() => undefined);
    await ext.action?.setTitle({ title: "O ONE procura no tribunal" }).catch(() => undefined);
    try {
      const end = await lookUpAlone(page, {
        api: oneApi(__ONE_URL__, () => token, fetchSoon, __ONE_VERSION__),
        // Opened blank, then sent to the entry: the tab exists before the court's page asks anything of it.
        openTab: async (url, windowId) => {
          const tab = await ext.tabs
            .create({ url: "about:blank", active: false, ...(windowId === null ? {} : { windowId }) })
            .catch(() => null);
          if (typeof tab?.id !== "number") return null;
          const sent = await ext.tabs.update(tab.id, { url }).catch(() => null);
          if (sent) return tab.id;
          await ext.tabs.remove(tab.id).catch(() => undefined);
          return null;
        },
        closeTab: (tabId) => (closedTabs.has(tabId) ? Promise.resolve() : ext.tabs.remove(tabId)),
        holding: (tabId) =>
          tabId === null ? ext.storage.session.remove(TAB_KEY) : ext.storage.session.set({ [TAB_KEY]: tabId }),
        driverFor: (tabId, stopped) => tabDriver(ext, tabId, stopped),
        tabGone: (tabId) => closedTabs.has(tabId),
        every: (ms, work) => {
          const timer = setInterval(work, ms);
          return () => clearInterval(timer);
        },
      });
      if (end.kind === "ran") {
        await ext.storage.local.set({
          [LAST_KEY]: { at: new Date().toISOString(), system: end.system.name, ...end.end },
        });
      }
    } catch {
      // A lookup that broke here is ONE's to take again: its claim runs out, and it is owed once more.
    } finally {
      clearInterval(beat);
      await ext.action?.setBadgeText({ text: "" }).catch(() => undefined);
      await ext.action?.setTitle({ title: "ONE · Protocolo nos tribunais" }).catch(() => undefined);
    }
  });
}
