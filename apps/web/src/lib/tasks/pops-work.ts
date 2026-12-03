import "server-only";

import { todayInBrasilia } from "@/lib/deadlines/deadlines";
import type { Sweep } from "@/lib/jobs/schedule";
import { popDays, type PopPlace, readPopSteps } from "@/lib/tasks/tasks";
import type { SupabaseClient } from "@supabase/supabase-js";

type Opening = { org_id: string; case_id: string; pop_id: string; steps: unknown; opened_on: string };

/**
 * The client's onboarding (migration 0320, item I of M7): ONE applies the firm's POP of a case opened to each case
 * opened after the POP was written, once, its days counted by the rule from the day the case opened (on the case's
 * court calendar when it already has a lawsuit), never before today. What is owed is read again from the data on each
 * round; the database applies a case's POP once whatever runs twice. Counts only.
 */
export async function applyCaseOpenings(
  service: SupabaseClient,
  limit: number,
): Promise<{ applied: number; failed: number; read: number }> {
  const { data, error } = await service.rpc("pop_case_openings_due", { target_limit: limit });
  if (error) throw new Error("pop_case_openings_due");
  const owed = (Array.isArray(data) ? data : []) as Opening[];
  const today = todayInBrasilia();
  let applied = 0;
  let failed = 0;
  for (const opening of owed) {
    const { data: place } = await service.rpc("case_pop_place", {
      target_case: opening.case_id,
      target_year: Number(opening.opened_on.slice(0, 4)),
    });
    const days = popDays(
      readPopSteps(opening.steps),
      { startsOn: opening.opened_on, endsOn: opening.opened_on, notBefore: today },
      (place ?? null) as PopPlace | null,
    ).map((day) => day.day);
    const { data: answer, error: applyError } = await service.rpc("apply_pop_by_one", {
      target_case: opening.case_id,
      target_pop: opening.pop_id,
      target_days: days,
      target_on: opening.opened_on,
    });
    if (applyError || (answer as { ok?: boolean } | null)?.ok !== true) failed += 1;
    else if ((answer as { code?: string }).code === "applied") applied += 1;
  }
  return { applied, failed, read: owed.length };
}

export const popSweeps: Sweep[] = [
  {
    key: "pop-case-openings",
    when: { every: 10 },
    whileUsed: true,
    run: async (service) => applyCaseOpenings(service, 50),
  },
];
