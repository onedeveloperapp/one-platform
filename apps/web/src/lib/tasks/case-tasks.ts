import { readTaskCards, readTaskColumns, type TaskCard, type TaskColumn } from "@/lib/tasks/tasks";

/**
 * A case's tasks as its card reads them (migration 0320, `case_tasks_read`): the open ones, the latest done, the POPs
 * applied to it and those a person may apply, the board's columns, and who cares for the case. Pure.
 */
export type CaseTasks = {
  open: TaskCard[];
  done: TaskCard[];
  doneTotal: number;
  runs: { id: string; popName: string | null; trigger: string; appliedAt: string; appliedByName: string | null }[];
  pops: { id: string; name: string; steps: number }[];
  columns: TaskColumn[];
  responsibleId: string | null;
  responsibleName: string | null;
};

export function readCaseTasks(data: unknown): CaseTasks | null {
  if (!data || typeof data !== "object") return null;
  const r = data as Record<string, unknown>;
  const runs = Array.isArray(r.runs) ? (r.runs as Record<string, unknown>[]) : [];
  const pops = Array.isArray(r.pops) ? (r.pops as Record<string, unknown>[]) : [];
  return {
    open: readTaskCards(r.open),
    done: readTaskCards(r.done),
    doneTotal: typeof r.done_total === "number" ? r.done_total : 0,
    runs: runs.flatMap((run) =>
      typeof run.id === "string" && typeof run.applied_at === "string"
        ? [
            {
              id: run.id,
              popName: typeof run.pop_name === "string" ? run.pop_name : null,
              trigger: typeof run.trigger === "string" ? run.trigger : "manual",
              appliedAt: run.applied_at,
              appliedByName: typeof run.applied_by_name === "string" ? run.applied_by_name : null,
            },
          ]
        : [],
    ),
    pops: pops.flatMap((pop) =>
      typeof pop.id === "string" && typeof pop.name === "string"
        ? [{ id: pop.id, name: pop.name, steps: typeof pop.steps === "number" ? pop.steps : 0 }]
        : [],
    ),
    columns: readTaskColumns(r.columns),
    responsibleId: typeof r.responsible_id === "string" ? r.responsible_id : null,
    responsibleName: typeof r.responsible_name === "string" ? r.responsible_name : null,
  };
}
