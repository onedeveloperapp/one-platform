import { type PopDay, popDays, type PopPlace, type PopStep, readPopSteps } from "@/lib/tasks/tasks";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * What ONE proposes on confirmed deadlines (migration 0320): the POP in force of each deadline's act, each of its tasks
 * with who does it (the database's rule) and its day (the rule `tarefa-v1`, counted here over the court's calendar at
 * the lawsuit's place, from the day of the notice and back from the fatal day, never before today). A person applies
 * it; the database keeps who and what.
 */

export type ProposedTask = {
  title: string;
  offset: string;
  ownerName: string | null;
  byOne: boolean;
  day: string | null;
  afterEnd: boolean;
  moved: boolean;
};

export type PopProposal = {
  deadlineId: string;
  caseId: string | null;
  startsOn: string;
  endsOn: string;
  pop: { id: string; name: string; steps: PopStep[] };
  tasks: ProposedTask[];
  days: PopDay[];
  firstDay: string | null;
  lastDay: string | null;
};

type ProposalRow = PopPlace & {
  deadline_id: string;
  case_id: string | null;
  starts_on: string | null;
  ends_on: string | null;
  pop: { id: string; name: string; steps: unknown };
  owners: { owner: string | null; by_one: boolean; name: string | null }[] | null;
};

/** ONE's proposals on the deadlines given, with their days counted; none for a deadline already answered. */
export async function proposalsFor(
  supabase: SupabaseClient,
  org: string,
  deadlineIds: readonly string[],
  today: string,
): Promise<PopProposal[]> {
  if (deadlineIds.length === 0) return [];
  const { data, error } = await supabase.rpc("deadline_pop_proposals", {
    target_org: org,
    target_deadlines: [...deadlineIds],
  });
  if (error || !Array.isArray(data)) return [];
  return (data as ProposalRow[]).flatMap((row): PopProposal[] => {
    if (!row.starts_on || !row.ends_on || !row.pop?.id) return [];
    const steps = readPopSteps(row.pop.steps);
    const notBefore = row.starts_on > today ? row.starts_on : today;
    const days = popDays(steps, { startsOn: row.starts_on, endsOn: row.ends_on, notBefore }, row);
    const tasks = steps.map((step, index): ProposedTask => {
      const owner = row.owners?.[index] ?? null;
      return {
        title: step.title,
        offset: step.offset,
        ownerName: owner?.name ?? null,
        byOne: owner?.by_one === true,
        day: days[index]?.day ?? null,
        afterEnd: days[index]?.afterEnd ?? false,
        moved: days[index]?.moved ?? false,
      };
    });
    const known = tasks
      .map((task) => task.day)
      .filter((day): day is string => day !== null)
      .sort();
    return [
      {
        deadlineId: row.deadline_id,
        caseId: row.case_id,
        startsOn: row.starts_on,
        endsOn: row.ends_on,
        pop: { id: row.pop.id, name: row.pop.name, steps },
        tasks,
        days,
        firstDay: known[0] ?? null,
        lastDay: known[known.length - 1] ?? null,
      },
    ];
  });
}
