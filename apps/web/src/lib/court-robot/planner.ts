import "server-only";

import { runFirmTask } from "@/lib/ai/executor";
import { type LookupPlanner, readLookupPlan } from "@/lib/court-robot/lookup";
import { readPlan, screenForAi } from "@/lib/court-robot/plan";
import type { ScreenPlanner } from "@/lib/court-robot/runner";

/**
 * The AI that reads a court's screen for a filing (migration 0264, task `protocolo.tela`), through the platform's
 * executor, which records every run (task, version of the instructions, model, cost) under the firm and the filing.
 * It is given the screen's structure, each field with the target a plan names it by (`screenForAi`, 2026-11-26: given
 * the bare selector, the AI answered with it and every action was dropped), and the facts' names (`PlanInput`), never
 * a person's data: the robot types the values. An answer that is not a plan, or no answer, is null, and the robot
 * stops there.
 */
export function aiScreenPlanner(orgId: string, submissionId: string): ScreenPlanner {
  return async (input) => {
    const result = await runFirmTask({
      orgId,
      task: "protocolo.tela",
      input: { ...input, tela: screenForAi(input.tela) },
      subject: { type: "filing_submission", id: submissionId },
    });
    if (result.kind !== "finished") return null;
    return readPlan(result.output);
  };
}

/**
 * The AI that reads a court's screen for a lookup of a filing (migration 0314, task `consulta.tela`): it takes the
 * system to its search of lawsuits and searches by the claimant, recorded under the firm and the lookup. It sees the
 * screen's structure and the facts' names, never a person's data nor a row of a table: the number is read from the
 * court's list by the robot's own code (`findLawsuit`).
 */
export function aiLookupPlanner(orgId: string, lookupId: string): LookupPlanner {
  return async (input) => {
    const result = await runFirmTask({
      orgId,
      task: "consulta.tela",
      input: { ...input, tela: screenForAi(input.tela) },
      subject: { type: "filing_lookup", id: lookupId },
    });
    if (result.kind !== "finished") return null;
    return readLookupPlan(result.output);
  };
}
