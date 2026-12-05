"use server";

import { readWaitingDecisions } from "@/lib/ai/decisions-read";
import { cloudSigningOffered } from "@/lib/cases/filing-facts";
import { outcomeAttentionOf } from "@/lib/cases/outcomes";
import { readFinanceAttention } from "@/lib/finance/attention";
import { readFilingAttention } from "@/lib/firm/filing-attention";
import {
  pendingBadge,
  type PendingGroup,
  pendingGroups,
  pendingLate,
  readFirmPending,
  withTeamWaits,
} from "@/lib/firm/pending";
import { readPublicationAcks } from "@/lib/firm/publication-acks";
import { readFirmToday, todayViewerOf } from "@/lib/firm/today";
import { teamWaitsOf } from "@/lib/home/today";
import { sweepWhileUsed } from "@/lib/jobs/while-used";
import { getMemberContext } from "@/lib/member/context";
import { readDjenOutage } from "@/lib/publications/djen-watch";
import { readTaskAttention } from "@/lib/tasks/attention";
import { teamAttentionOf } from "@/lib/team/attention";

export type PendingRead =
  | { ok: true; groups: PendingGroup[]; badge: number; late: boolean }
  | { ok: false; code: "no_firm" | "unavailable" };

/**
 * What waits for the person who asks, in their firm (migrations 0038 and
 * 0044), for the center of the header: read under their own session, so it
 * holds what the home would show them and nothing of another firm. A read
 * that fails is said as such, never as nothing waiting.
 */
export async function readPendingCenter(): Promise<PendingRead> {
  const context = await getMemberContext();
  if (!context) return { ok: false, code: "unavailable" };
  if (!context.firm) return { ok: false, code: "no_firm" };
  // The center asks every minute while a screen is in front of somebody: the sweeps that serve what people wait on
  // run now and then, after the answer (lib/jobs/while-used.ts).
  sweepWhileUsed();

  const [today, pending, decisions, filing, cloudSigning, acks, finance, outcomes, djen, tasks, waits, team] =
    await Promise.all([
      context.supabase.rpc("firm_today", { target_org: context.firm.id }),
      context.supabase.rpc("firm_pending", { target_org: context.firm.id }),
      // Each decision that waits, placed where it is decided; unread, the center counts them as before.
      readWaitingDecisions(context.supabase, context.firm.id, context.firm.firmFunction).catch(() => null),
      // What ONE's filing waits on a person for (0102); unread, the center says the rest as before.
      context.supabase.rpc("firm_filing_attention", { target_org: context.firm.id }),
      cloudSigningOffered(context.supabase).catch(() => false),
      // The awareness of ONE's triage of the publications owed (0104); unread, the center says the rest as before.
      context.supabase
        .rpc("firm_publication_acks", { target_org: context.firm.id })
        .then(({ data, error }) => (error ? null : readPublicationAcks(data))),
      // What waits in the books (0127), only for who reads them (the database answers null to anybody else).
      context.supabase
        .rpc("firm_finance_attention", { target_org: context.firm.id })
        .then(({ data, error }) => (error ? null : readFinanceAttention(data))),
      // What the lawsuits' results ask of the firm's people (0130).
      context.supabase
        .rpc("firm_outcome_attention", { target_org: context.firm.id })
        .then(({ data, error }) => (error ? null : outcomeAttentionOf(data))),
      // The DJEN silent for more than a day (0201); unread, the center says the rest as before.
      context.supabase
        .rpc("firm_djen_outage", { target_org: context.firm.id })
        .then(({ data, error }) => (error ? null : readDjenOutage(data))),
      // The person's own late tasks (0320); unread, the center says the rest as before.
      context.supabase
        .rpc("my_task_attention", { target_org: context.firm.id })
        .then(({ data, error }) => (error ? null : readTaskAttention(data))),
      // The conversations that wait for a person of the firm, by the waits the Hoje and the attendance screen count
      // (0326, 0332); unread, the center lists ONE's calls as before.
      context.supabase
        .rpc("firm_team_waits", { target_org: context.firm.id })
        .then(({ data, error }) => (error ? null : teamWaitsOf(data))),
      // What waits for a decision in Equipe (0332); unread, the center says the rest as before.
      context.supabase
        .rpc("firm_team_attention", { target_org: context.firm.id })
        .then(({ data, error }) => (error ? null : teamAttentionOf(data))),
    ]);
  const todayRead = today.error ? null : readFirmToday(today.data);
  const pendingRead = pending.error ? null : withTeamWaits(readFirmPending(pending.data), waits);
  if (!todayRead || !pendingRead) return { ok: false, code: "unavailable" };

  const viewer = todayViewerOf(context.firm);
  const attention = filing.error ? null : readFilingAttention(filing.data);
  const groups = pendingGroups(
    todayRead,
    pendingRead,
    viewer,
    new Date(),
    decisions,
    attention
      ? {
          attention,
          viewer: {
            userId: context.userId,
            firmFunction: context.firm.firmFunction,
            managesFirm: viewer.managesFirm,
            cloudSigning,
            timeZone: context.profile.timezone,
          },
        }
      : null,
    acks ? { acks, viewer: { userId: context.userId, firmFunction: context.firm.firmFunction } } : null,
    finance,
    outcomes,
    djen,
    tasks,
    team,
  );
  return { ok: true, groups, badge: pendingBadge(groups), late: pendingLate(groups) };
}
