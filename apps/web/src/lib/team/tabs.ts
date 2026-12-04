import "server-only";

import type { EquipeTab } from "@/components/team/equipe-tabs";
import type { MemberContext } from "@/lib/member/context";

/**
 * Which of Equipe's pages a person reads (M7 item L): the Time, anybody of the firm; the vacancies, who manages the
 * selection and whoever interviews for one (0324); the payroll, who reads the books (0323). A read that fails hides
 * its tab, never the page the person is on.
 */
export async function equipeTabs(context: MemberContext): Promise<EquipeTab[]> {
  if (!context.firm) return ["time"];
  const org = context.firm.id;
  const [books, hiring, interviews] = await Promise.all([
    context.supabase.rpc("finance_reads", { target_org: org }).then(({ data, error }) => !error && data === true),
    context.supabase.rpc("manages_hiring", { target_org: org }).then(({ data, error }) => !error && data === true),
    context.supabase
      .from("vacancy_interviewers")
      .select("vacancy_id")
      .eq("org_id", org)
      .eq("user_id", context.userId)
      .limit(1)
      .then(({ data, error }) => !error && (data ?? []).length > 0),
  ]);
  return ["time", ...(hiring || interviews ? (["vagas"] as const) : []), ...(books ? (["folha"] as const) : [])];
}
