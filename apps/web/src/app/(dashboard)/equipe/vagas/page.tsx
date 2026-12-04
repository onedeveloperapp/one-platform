import VagasView, { type VagasState } from "./vagas-view";

import { getMemberContext } from "@/lib/member/context";
import { readHiring } from "@/lib/team/hiring";
import { readTeamPeople } from "@/lib/team/people";
import { equipeTabs } from "@/lib/team/tabs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * /equipe/vagas: the firm's vacancies (migration 0324), for who manages the firm, the partners, and each interviewer
 * for the vacancy they interview for. `?vaga=` picks the vacancy; with none, the first one open.
 */
async function loadState(query: Record<string, string | string[] | undefined>): Promise<VagasState> {
  const context = await getMemberContext();
  if (!context) return { kind: "unavailable" };
  if (!context.firm) return { kind: "no-firm" };
  try {
    const [hiring, team, tabs] = await Promise.all([
      context.supabase.rpc("firm_vacancies", { target_org: context.firm.id }),
      context.supabase.rpc("firm_team_people", { target_org: context.firm.id }),
      equipeTabs(context),
    ]);
    if (hiring.error) return { kind: "error" };
    const data = readHiring(hiring.data);
    if (!data) return { kind: "error" };
    const asked = typeof query.vaga === "string" && UUID.test(query.vaga) ? query.vaga : null;
    const chosen =
      data.vacancies.find((vacancy) => vacancy.id === asked) ??
      data.vacancies.find((vacancy) => vacancy.status === "open") ??
      data.vacancies[0] ??
      null;
    return {
      kind: "ready",
      data,
      chosen: chosen?.id ?? null,
      tabs,
      costCenters: readTeamPeople(team.data)?.costCenters ?? [],
      me: context.userId,
    };
  } catch {
    return { kind: "error" };
  }
}

export default async function VagasPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <VagasView state={await loadState(await searchParams)} />;
}
