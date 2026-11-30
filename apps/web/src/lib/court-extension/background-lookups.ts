import { SIGN_IN_WORDS } from "@/lib/court-extension/act";
import type { MappedScreen } from "@/lib/court-extension/capture";
import { type LookupsRunEnd, runLookups } from "@/lib/court-extension/lookup-run";
import type { OneApi, OneLookupApi } from "@/lib/court-extension/one-api";
import type { ScreenDriver } from "@/lib/court-robot/runner";
import type { ExtensionLookupOwed, ExtensionSituation, ExtensionSystem } from "@/lib/filing-ways/extension-protocol";

/**
 * The lookups of a filing that may be at the court with no panel open (migration 0317; the owner, 2026-11-30: "sim,
 * pode seguir como sugerido"): while the lawyer works logged in at the court's system, a page of it that loads in
 * their tab lets the extension ask ONE, at most every ten minutes, whether a filing waits for a lookup there; if one
 * does, and the lawyer lets their extension look up alone, it opens a tab of its own in the back, at the system's
 * entry (the lawyer's own tab is never touched), looks the filings up as the panel does (`runLookups`, unattended),
 * and closes the tab. A tab that opens on the court's sign-in is closed at once with nothing pressed: the PJe of TJRJ
 * would ask the lawyer's certificate through the PJeOffice out of nowhere (one-4f, 2026-11-30). What only the lawyer
 * can do ends the lookup, left to their panel. Pure over ONE's calls, the browser's tabs and the driver, so it is
 * tested with stand-ins of them.
 */

/** A page of a court's system that loaded in the top frame of a tab, as the content script tells it. */
export type CourtPage = {
  host: string;
  /** The page is the court's sign-in: nobody is logged in there now. */
  signedOut: boolean;
  tabId: number;
  windowId: number | null;
  /**
   * Where a tab of ONE's own may open at this system when the platform names no entry: the page the lawyer last opened
   * there logged in with nothing in its address after the path, read in their browser and never sent to ONE.
   */
  entry: string | null;
};

/** A path of a court's page a tab of ONE's own may open at: only letters, digits and the path's own marks. */
const ENTRY_PATH = /^\/[A-Za-z0-9/._-]{0,120}$/;

/**
 * The page the lawyer's tab loaded, as an entry ONE may open again (0317): a logged-in page with nothing in its address
 * after the path (no conversation, no lawsuit, no act named there), which opens the same with the session alive.
 */
export function learnedEntry(page: { signedOut: boolean; path: string; search: string }): string | null {
  return !page.signedOut && page.search === "" && ENTRY_PATH.test(page.path) ? page.path : null;
}

/** The lock the panel's runs and the lookups alone share (`navigator.locks`): one robot at a time in the lawyer's session. */
export const WORK_LOCK = "one-court-work";

/** How long the extension waits before asking ONE again at a system: the court's pages load at every click. */
export const ASK_EVERY_MS = 10 * 60_000;

/** Whether a page that loaded lets the extension ask ONE now. */
export function mayAsk(
  page: CourtPage,
  input: { linked: boolean; lastAsked: number | null; now: number; ownTab: number | null },
): boolean {
  if (!input.linked || page.signedOut || page.tabId === input.ownTab) return false;
  return input.lastAsked === null || input.now - input.lastAsked >= ASK_EVERY_MS;
}

/**
 * The address a tab of ONE's own opens at, at a system: the entry the platform names (data, 0317), else the one the
 * lawyer's own browsing taught (`learnedEntry`), else none, and no lookup alone there.
 */
export function entryOf(system: ExtensionSystem, learned: string | null = null): string | null {
  const entry = system.entry ?? learned;
  return entry && ENTRY_PATH.test(entry) ? `https://${system.host}${entry}` : null;
}

/**
 * The filings ONE may look up alone at the system of the page: none from an extension below the least version, nor
 * where the lawyer turned it off, nor at a system with no entry; the database says which may go alone (`unattended`).
 */
export function lookupsAlone(
  situation: ExtensionSituation,
  host: string,
  learned: string | null = null,
): { system: ExtensionSystem; owed: ExtensionLookupOwed[] } | null {
  if (situation.outdated === true || situation.background === false) return null;
  const owed = (situation.lookups ?? []).filter(
    (item) => item.system.host === host && item.unattended === true && entryOf(item.system, learned) !== null,
  );
  const system = owed[0]?.system;
  return system ? { system, owed: owed.filter((item) => item.system.key === system.key) } : null;
}

/** Whether a screen read is the court's sign-in, or none of the court's: where a tab of ONE's own presses nothing. */
export function screenSignedOut(frames: readonly MappedScreen[]): boolean {
  if (frames.length === 0) return true;
  return frames.some((frame) =>
    frame.fields.some((field) => field.type === "password" || SIGN_IN_WORDS.test(field.label ?? "")),
  );
}

export type BackgroundDeps = {
  api: Pick<OneApi, "situation"> & OneLookupApi;
  /** A tab in the back of the window of the lawyer's tab, at the address; null when it could not open. */
  openTab(url: string, windowId: number | null): Promise<number | null>;
  closeTab(tabId: number): Promise<void>;
  /** The tab of ONE's own, kept while it is open so the next start closes one a stopped worker left (one-4f). */
  holding(tabId: number | null): Promise<void>;
  driverFor(tabId: number, stopped: () => boolean): ScreenDriver;
  /** The lawyer closed the tab of ONE's own. */
  tabGone(tabId: number): boolean;
  every(ms: number, work: () => void): () => void;
};

export type BackgroundEnd =
  | { kind: "unavailable" | "off" | "none" | "no_tab" | "signed_out" }
  | { kind: "ran"; system: ExtensionSystem; end: LookupsRunEnd };

/** Looks up alone, at the system of the page, the filings ONE may look up there with no panel open. */
export async function lookUpAlone(page: CourtPage, deps: BackgroundDeps): Promise<BackgroundEnd> {
  const answer = await deps.api.situation();
  if (!answer.ok) return { kind: "unavailable" };
  if (answer.value.outdated === true || answer.value.background === false) return { kind: "off" };
  const here = lookupsAlone(answer.value, page.host, page.entry);
  const url = here ? entryOf(here.system, page.entry) : null;
  if (!here || !url) return { kind: "none" };
  const tabId = await deps.openTab(url, page.windowId);
  if (tabId === null) return { kind: "no_tab" };
  await deps.holding(tabId);
  try {
    const stopped = () => deps.tabGone(tabId);
    const driver = deps.driverFor(tabId, stopped);
    await driver.settle();
    // Nothing is pressed on a sign-in, nor on a page that is not the court's.
    if (screenSignedOut(await driver.capture())) return { kind: "signed_out" };
    const end = await runLookups({
      api: deps.api,
      driver,
      system: here.system,
      owed: here.owed,
      panel: {
        tell: () => undefined,
        // Never asked: with no panel open what only the lawyer can do ends the lookup (`unattended`).
        pause: async () => "stop",
        stopped,
      },
      every: deps.every,
      unattended: true,
    });
    return { kind: "ran", system: here.system, end };
  } finally {
    await deps.closeTab(tabId).catch(() => undefined);
    await deps.holding(null).catch(() => undefined);
  }
}
