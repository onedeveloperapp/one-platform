import PopsView, { type PopsState } from "./pops-view";

import { getMemberContext } from "@/lib/member/context";
import { type Pop, readPop } from "@/lib/tasks/tasks";
import { isSupportVisit } from "@/lib/whatsapp/session";

/**
 * /tarefas/pops: the firm's procedures (migration 0320), read under the person's own session: what pulls each (a
 * deadline of an act, a case opened, an admission, an exit, a person), the list, and the editor of who may write them
 * (who decides for the firm, or the controladoria).
 */
async function loadState(): Promise<PopsState> {
  const context = await getMemberContext();
  if (!context) return { kind: "unavailable" };
  if (!context.firm) return { kind: "no-firm" };
  try {
    const [pops, board, supportVisit] = await Promise.all([
      context.supabase.rpc("firm_pops", { target_org: context.firm.id }),
      context.supabase.rpc("firm_task_board", { target_org: context.firm.id, target_view: "mine", target_owner: null }),
      isSupportVisit(),
    ]);
    if (pops.error || !pops.data) return { kind: "error" };
    const read = pops.data as { pops?: unknown[]; acts?: { slug: string; name: string }[]; can_edit?: boolean };
    const people = board.error
      ? []
      : (((board.data as { people?: unknown[] } | null)?.people ?? []) as { id: string; name: string }[]);
    return {
      kind: "ready",
      pops: (read.pops ?? []).map(readPop).filter((pop): pop is Pop => pop !== null),
      acts: read.acts ?? [],
      people: people.map((person) => ({ id: person.id, name: person.name })),
      canEdit: read.can_edit === true && !supportVisit,
    };
  } catch {
    return { kind: "error" };
  }
}

export default async function PopsPage() {
  return <PopsView state={await loadState()} />;
}
