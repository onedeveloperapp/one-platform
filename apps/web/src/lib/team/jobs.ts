import "server-only";

import { supabaseFileStore } from "@/lib/files/store";
import type { Sweep } from "@/lib/jobs/schedule";
import { takeBackFile } from "@flyee/documents/files";

/**
 * The upkeep of the firm's Time (migration 0322): on the day of a registered exit ONE ends the person's access to
 * ONE (`end_team_accesses_due`: never the owner's), and a document of an admission sent and never kept with a person
 * is taken back a day later, as the books' are. Counts only.
 */
export const teamSweeps: Sweep[] = [
  {
    // Clock only: an access ended twice is nothing, but nobody waits on it within the minute.
    key: "team-exits",
    when: { every: 30 },
    run: async (service) => {
      const { data, error } = await service.rpc("end_team_accesses_due", { target_limit: 50 });
      if (error) throw new Error(`end_team_accesses_due failed: ${error.code ?? "unknown"}`);
      return { ended: Number(data ?? 0) };
    },
  },
  {
    key: "team-documents",
    when: { daily: { hour: 5, minute: 45 } },
    run: async (service, until) => {
      const { data, error } = await service.rpc("team_unused_documents", { target_limit: 200 });
      if (error) throw new Error(`team_unused_documents failed: ${error.code ?? "unknown"}`);
      const store = supabaseFileStore(service);
      let taken = 0;
      for (const row of (data ?? []) as { file_id: string; storage_path: string }[]) {
        if (Date.now() >= until) break;
        if (await takeBackFile(store, row.file_id, row.storage_path)) taken += 1;
      }
      return { taken };
    },
  },
];

/** The payroll's upkeep (migration 0323): an accountant's report never kept with a month, taken back a day later. */
export const payrollSweeps: Sweep[] = [
  {
    key: "payroll-documents",
    when: { daily: { hour: 5, minute: 50 } },
    run: async (service, until) => {
      const { data, error } = await service.rpc("payroll_unused_documents", { target_limit: 200 });
      if (error) throw new Error(`payroll_unused_documents failed: ${error.code ?? "unknown"}`);
      const store = supabaseFileStore(service);
      let taken = 0;
      for (const row of (data ?? []) as { file_id: string; storage_path: string }[]) {
        if (Date.now() >= until) break;
        if (await takeBackFile(store, row.file_id, row.storage_path)) taken += 1;
      }
      return { taken };
    },
  },
];
