import FolhaView, { type FolhaState } from "./folha-view";

import type { EquipeTab } from "@/components/team/equipe-tabs";
import { todayInBrasilia } from "@/lib/deadlines/deadlines";
import { getMemberContext } from "@/lib/member/context";
import { monthOf, previousMonth, readPayroll } from "@/lib/team/payroll";
import { equipeTabs } from "@/lib/team/tabs";

/**
 * /equipe/folha: the month's payroll (migration 0323), only for who decides for the firm and who reads the books.
 * `?mes=AAAA-MM` picks the month; with none, the month before this one.
 */
async function loadState(query: Record<string, string | string[] | undefined>): Promise<FolhaState> {
  const context = await getMemberContext();
  if (!context) return { kind: "unavailable" };
  if (!context.firm) return { kind: "no-firm" };
  const today = todayInBrasilia();
  const asked = typeof query.mes === "string" ? monthOf(query.mes) : null;
  const month = asked && asked <= `${today.slice(0, 7)}-01` ? asked : previousMonth(today);
  try {
    const [payroll, assurance] = await Promise.all([
      context.supabase.rpc("firm_payroll", { target_org: context.firm.id, target_month: month }),
      context.supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);
    if (payroll.error) return { kind: "error" };
    const read = readPayroll(payroll.data);
    if (!read) return { kind: "not-allowed" };
    const tabs: EquipeTab[] = await equipeTabs(context);
    return {
      kind: "ready",
      today,
      tabs,
      payroll: read,
      factor:
        assurance.data?.currentLevel === "aal2" ? "ok" : assurance.data?.nextLevel === "aal2" ? "challenge" : "missing",
    };
  } catch {
    return { kind: "error" };
  }
}

export default async function FolhaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <FolhaView state={await loadState(await searchParams)} />;
}
