import { loadTeam, teamQuery } from "../settings/team/load-team";
import TimeView from "./time-view";

import type { EquipeTab } from "@/components/team/equipe-tabs";
import { getMemberContext } from "@/lib/member/context";
import { equipeTabs } from "@/lib/team/tabs";

/**
 * /equipe: the Time of Equipe (migration 0322, M7 item L), the firm's people with their functions and bonds, the
 * invitations and the admissions, and what the settings' team page held (it leads here since Equipe left the
 * settings, the owner's canvas of 2026-12-03). Vagas and Folha are tabs for whoever reads them (`equipeTabs`).
 */
export default async function EquipePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { outcome, backToCase } = teamQuery(await searchParams);
  const context = await getMemberContext();
  const tabs: EquipeTab[] = context ? await equipeTabs(context) : ["time"];
  return <TimeView state={await loadTeam(outcome, backToCase, true)} tabs={tabs} />;
}
