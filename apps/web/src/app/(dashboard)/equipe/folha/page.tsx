import FolhaView, { type FolhaState } from "./folha-view";

import type { EquipeTab } from "@/components/team/equipe-tabs";
import { todayInBrasilia } from "@/lib/deadlines/deadlines";
import { readFinanceHome } from "@/lib/finance/read";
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
    const [payroll, assurance, home] = await Promise.all([
      context.supabase.rpc("firm_payroll", { target_org: context.firm.id, target_month: month }),
      context.supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      readFinanceHome(context.supabase, context.firm.id),
    ]);
    if (payroll.error) return { kind: "error" };
    const read = readPayroll(payroll.data);
    if (!read) return { kind: "not-allowed" };
    const tabs: EquipeTab[] = await equipeTabs(context);
    const books = home && home !== "error" ? home : null;
    return {
      kind: "ready",
      today,
      tabs,
      payroll: read,
      // A payroll goes to the books: while they are not opened nobody sends a report, and the page says why and, to
      // who configures the finance, where to open them (2026-12-04: it said only that the finance's operator sends it).
      booksClosed: books !== null && books.openedOn === null,
      opensBooks: books?.level === "configure",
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
