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
    const outcome = await applyOpening(service, opening, today);
    if (outcome === "failed") failed += 1;
    else if (outcome === "applied") applied += 1;
  }
  return { applied, failed, read: owed.length };
}

/** One case's onboarding: its days counted by the rule, applied by the database once whatever runs twice. */
async function applyOpening(
  service: SupabaseClient,
  opening: Opening,
  today: string,
): Promise<"applied" | "already" | "failed"> {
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
  if (applyError || (answer as { ok?: boolean } | null)?.ok !== true) return "failed";
  return (answer as { code?: string }).code === "applied" ? "applied" : "already";
}

/**
 * The onboarding ONE owes one case, asked for by the screen open on it (the rule of the case: a look ONE owes is asked
 * for by the open screen, never left to the clock), the very one `pop_case_openings_due` would list: the firm's latest
 * POP of a case opened, written before the case opened, the case not closed, no run of it yet. The caller has checked
 * that the case is the person's firm's. Answers what came of it, for the card to read the case again.
 */
export async function applyCaseOpeningOf(
  service: SupabaseClient,
  caseId: string,
): Promise<"applied" | "none" | "failed"> {
  const { data: row, error } = await service
    .from("cases")
    .select("id, org_id, created_at, closed_at")
    .eq("id", caseId)
    .maybeSingle();
  if (error || !row) return "failed";
  const opened = row as { id: string; org_id: string; created_at: string; closed_at: string | null };
  if (opened.closed_at) return "none";
  const { data: popRow, error: popError } = await service
    .from("pops")
    .select("id, steps, created_at")
    .eq("org_id", opened.org_id)
    .eq("trigger", "case_opened")
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (popError) return "failed";
  const pop = popRow as { id: string; steps: unknown; created_at: string } | null;
  if (!pop || Date.parse(opened.created_at) < Date.parse(pop.created_at)) return "none";
  const { data: run, error: runError } = await service
    .from("pop_runs")
    .select("id")
    .eq("case_id", opened.id)
    .eq("trigger", "case_opened")
    .maybeSingle();
  if (runError) return "failed";
  if (run) return "none";
  const outcome = await applyOpening(
    service,
    {
      org_id: opened.org_id,
      case_id: opened.id,
      pop_id: pop.id,
      steps: pop.steps,
      opened_on: dayInBrasilia(opened.created_at),
    },
    todayInBrasilia(),
  );
  return outcome === "applied" ? "applied" : outcome === "already" ? "none" : "failed";
}

/** The day of a moment in Brasília, as the database's `at time zone 'America/Sao_Paulo'` says it. */
function dayInBrasilia(moment: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(moment));
}

export const popSweeps: Sweep[] = [
  {
    key: "pop-case-openings",
    when: { every: 10 },
    whileUsed: true,
    run: async (service) => applyCaseOpenings(service, 50),
  },
];
