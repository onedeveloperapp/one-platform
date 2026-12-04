import FunnelView, { type FunnelState } from "./funnel-view";

import { funnelOf, monthOf } from "@/lib/funnel/funnel";
import { getMemberContext } from "@/lib/member/context";
import { readTaskColumns } from "@/lib/tasks/tasks";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type TeamRow = { user_id: string; display_name: string | null; email: string | null };

/**
 * /marketing/funil: the Funil of an area (migration 0336, M7's item E, the canvas the operator agreed on 2026-12-04),
 * read under the person's own session: `?area=` picks the area (the module first when none is given), `?mes=` the month
 * the case opened and the lost count (the open stages always show what is open today). The mark of what the board
 * shows (`funnel_pulse`) is read before it, so a change made while the page reads is never lost.
 */
async function loadState(query: Record<string, string | undefined>): Promise<FunnelState> {
  const context = await getMemberContext();
  if (!context) return { kind: "unavailable" };
  if (!context.firm) return { kind: "no-firm" };
  const area = query.area && UUID.test(query.area) ? query.area : null;
  const month = monthOf(query.mes);
  try {
    const pulse = await context.supabase.rpc("funnel_pulse", { target_org: context.firm.id, target_area: area }).then(
      ({ data, error }) => (error || typeof data !== "string" ? null : data),
      () => null,
    );
    const [board, team, columns] = await Promise.all([
      context.supabase.rpc("firm_funnel", { target_org: context.firm.id, target_area: area, target_month: month }),
      context.supabase.rpc("firm_team", { target_org: context.firm.id }),
      context.supabase
        .from("task_columns")
        .select("id, name, stage, position")
        .eq("org_id", context.firm.id)
        .is("archived_at", null)
        .order("position"),
    ]);
    if (board.error) return { kind: "error" };
    const funnel = funnelOf(board.data);
    if (!funnel) return { kind: "error" };
    return {
      kind: "ready",
      firmId: context.firm.id,
      me: context.userId,
      timeZone: context.profile.timezone ?? null,
      pulse,
      funnel,
      team: team.error
        ? []
        : ((team.data ?? []) as TeamRow[]).map((person) => ({
            id: person.user_id,
            name: person.display_name?.trim() || person.email?.split("@")[0] || "",
          })),
      taskColumns: columns.error ? [] : readTaskColumns(columns.data),
    };
  } catch {
    return { kind: "error" };
  }
}

export default async function FunnelPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const one = (key: string) => (typeof query[key] === "string" ? (query[key] as string) : undefined);
  return <FunnelView state={await loadState({ area: one("area"), mes: one("mes") })} />;
}
