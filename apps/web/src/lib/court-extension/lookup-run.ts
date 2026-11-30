import type { OneLookupApi } from "@/lib/court-extension/one-api";
import { type LookupState, runLookup } from "@/lib/court-robot/lookup";
import type { ScreenDriver } from "@/lib/court-robot/runner";
import type { ExtensionLookup, ExtensionLookupOwed, ExtensionSystem } from "@/lib/filing-ways/extension-protocol";

/**
 * The lookups of filings that may be at the court, run by the lawyer's extension in their own session (migration
 * 0314; the owner, 2026-11-29): one after the other, each of the system on the court's tab in front, ONE's robot takes
 * the system to its search of lawsuits and finds the lawsuit on the court's list (`runLookup`), and ONE records it as
 * filed with its number and that row as the receipt, or as not found, or unclear. What only the lawyer can do (log in,
 * type the court's code, answer what the court asks) pauses the lookup until they say go on; nothing of it is done
 * for them, and nothing that sends is pressed. Pure over ONE's calls, the driver of the court's screen and the panel,
 * so it is tested with stand-ins of them.
 */

export type LookupPause = {
  kind: "login" | "code" | "question" | "court_error" | "stuck";
  question: string | null;
  lookup: ExtensionLookup;
};

export type LookupNews =
  | { kind: "looking"; lookup: ExtensionLookup }
  | { kind: "found"; lookup: ExtensionLookup; number: string }
  | { kind: "not_found"; lookup: ExtensionLookup }
  | { kind: "unclear"; lookup: ExtensionLookup };

export type LookupPanel = {
  /** What ONE does now, and what came of each lookup, for the panel to say. */
  tell(news: LookupNews): void;
  /** The lawyer ends the pause: go on, or stop. */
  pause(pause: LookupPause): Promise<"continue" | "stop">;
  /** The lawyer asked the panel to stop. */
  stopped(): boolean;
};

export type LookupsRunInput = {
  api: OneLookupApi;
  driver: ScreenDriver;
  /** The system of the court's tab in front: only its lookups run. */
  system: ExtensionSystem;
  owed: readonly ExtensionLookupOwed[];
  panel: LookupPanel;
  /** Runs `work` every `ms` until the returned function is called: the claim of the lookup kept fresh. */
  every(ms: number, work: () => void): () => void;
  /**
   * With no panel open (0317): only the lookups the database lets go alone, and what only the lawyer can do ends the
   * run at once (`unattended_<what>`) instead of waiting for them, which leaves the lookup to their panel.
   */
  unattended?: boolean;
};

/** How the lookups ended: how many found, not found and unclear, and why they stopped, when they stopped. */
export type LookupsRunEnd = { found: number; notFound: number; unclear: number; stopped: string | null };

const KEEP_EVERY_MS = 60_000;

export async function runLookups(input: LookupsRunInput): Promise<LookupsRunEnd> {
  const { api } = input;
  const end = { found: 0, notFound: 0, unclear: 0 };
  for (const owed of input.owed) {
    if (owed.system.key !== input.system.key) continue;
    if (input.unattended && owed.unattended !== true) continue;
    if (input.panel.stopped()) return { ...end, stopped: "by_lawyer" };
    const started = await api.lookupStart(owed.submissionId);
    if (!started.ok) {
      // Taken meanwhile by another run, or no longer owed (a lawyer attached the receipt): the next one.
      if (started.error === "not_available" || started.error === "not_found") continue;
      return { ...end, stopped: started.error };
    }
    const lookup = started.value.lookup;
    const stopKeeping = input.every(KEEP_EVERY_MS, () => {
      void api.lookupKeep(lookup.id, lookup.claim);
    });
    try {
      input.panel.tell({ kind: "looking", lookup });
      let resume: LookupState | null = null;
      for (;;) {
        const run = await runLookup({
          driver: input.driver,
          planner: async (planInput) => {
            const answer = await api.lookupPlan(
              lookup.id,
              lookup.claim,
              planInput.tela,
              planInput.feito,
              planInput.percurso,
            );
            return answer.ok ? answer.value.plan : null;
          },
          system: input.system.name,
          facts: lookup.facts,
          resume,
        });
        const outcome = run.outcome;
        if (outcome.kind === "found") {
          const recorded = await api.lookupResult(lookup.id, lookup.claim, {
            outcome: "found",
            number: outcome.number,
            receipt: outcome.row,
            day: outcome.day,
          });
          if (recorded.ok && recorded.value.code === "found") {
            end.found += 1;
            input.panel.tell({ kind: "found", lookup, number: outcome.number });
          } else if (recorded.ok && recorded.value.code === "unclear") {
            end.unclear += 1;
            input.panel.tell({ kind: "unclear", lookup });
          }
          break;
        }
        if (outcome.kind === "not_found" || outcome.kind === "unclear") {
          await api.lookupResult(lookup.id, lookup.claim, { outcome: outcome.kind });
          if (outcome.kind === "not_found") end.notFound += 1;
          else end.unclear += 1;
          input.panel.tell({ kind: outcome.kind, lookup });
          break;
        }
        // With no panel open nobody is there to do it: the lookup ends, left to the lawyer's panel (0317).
        if (input.unattended) {
          const why = `unattended_${outcome.kind}`;
          await api.lookupResult(lookup.id, lookup.claim, { outcome: "stopped", error: why });
          return { ...end, stopped: why };
        }
        // Only the lawyer can end it: they act on the court's screen, then say go on, or stop.
        const word = input.panel.stopped()
          ? "stop"
          : await input.panel.pause({
              kind: outcome.kind,
              question: outcome.kind === "question" || outcome.kind === "court_error" ? outcome.question : null,
              lookup,
            });
        if (word === "continue") {
          resume = run.state;
          continue;
        }
        await api.lookupResult(lookup.id, lookup.claim, {
          outcome: "stopped",
          error: outcome.kind === "stuck" && !input.panel.stopped() ? outcome.why : "by_lawyer",
        });
        return { ...end, stopped: "by_lawyer" };
      }
    } finally {
      stopKeeping();
    }
  }
  return { ...end, stopped: null };
}
