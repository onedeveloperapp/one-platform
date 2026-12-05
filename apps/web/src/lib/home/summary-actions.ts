"use server";

import { getTranslations } from "next-intl/server";

import { runFirmTask } from "@/lib/ai/executor";
import {
  homeNumbersOf,
  homeWeekOf,
  type NightFacts,
  nightInput,
  nightParagraphs,
  nightStart,
  oneTimelineOf,
  teamWaitsOf,
} from "@/lib/home/today";
import { getMemberContext } from "@/lib/member/context";
import { kindLabelKey } from "@/lib/one-work/work";

/** The task of the summary (migration 0332). */
const NIGHT_TASK = "inicio.resumo_noite";

/** How many of the people who wait for the team the summary names; the rest are in the count. */
const CALLED_NAMED = 10;

export type NightSummary =
  | { ok: true; paragraphs: string[]; from: string; to: string }
  | { ok: false; code: "not_authorized" | "unreadable" | "running" | "failed" };

/** A count the screen sends, kept to a sane whole number: what waits for the person, as their list says it. */
const small = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? Math.min(Math.max(Math.trunc(parsed), 0), 999) : 0;
};

/**
 * "Resumir a noite" on the Hoje (M7, item C; the canvas the owner approved on 2026-12-04): what happened from 19:00 of
 * the last working day to now, written by ONE around the numbers the system counted for this person (the same reads
 * as the screen: `firm_home_numbers`, `firm_team_waits`, `firm_one_timeline`, `firm_home_week`, 0332). The model only
 * writes the words: every number it is given is the system's, and the screen says that the text may err.
 *
 * What waits for the person and how much of it is late come from their list on screen (`Só você decide`), whose rule
 * is the center's; the server reads the rest itself.
 */
export async function summarizeNight(input: { waiting: number; late: number }): Promise<NightSummary> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  const org = context.firm.id;
  const to = new Date();
  const from = nightStart(to);
  const window = { target_org: org, target_from: from.toISOString(), target_to: to.toISOString() };

  const [numbers, waits, timeline, week] = await Promise.all([
    context.supabase
      .rpc("firm_home_numbers", { ...window, target_back_days: 1 })
      .then(({ data, error }) => (error ? null : homeNumbersOf(data))),
    context.supabase
      .rpc("firm_team_waits", { target_org: org })
      .then(({ data, error }) => (error ? null : teamWaitsOf(data))),
    context.supabase.rpc("firm_one_timeline", window).then(({ data, error }) => (error ? null : oneTimelineOf(data))),
    context.supabase
      .rpc("firm_home_week", { target_org: org })
      .then(({ data, error }) => (error ? null : homeWeekOf(data))),
  ]);
  // A number the system could not count is never handed to the model to guess.
  if (!numbers || !waits || !timeline || !week) return { ok: false, code: "unreadable" };

  const t = await getTranslations("product");
  const facts: NightFacts = {
    from: from.toISOString(),
    to: to.toISOString(),
    conversations: numbers.conversations.now,
    oneSeconds: numbers.oneSeconds.now,
    teamWaiting: waits.total,
    called: waits.items
      .slice(0, CALLED_NAMED)
      .map((item) => ({ name: item.contact || null, reason: item.reason || null })),
    work: Object.entries(timeline.kinds)
      .sort(([, a], [, b]) => b - a)
      .map(([kind, times]) => ({ what: t(kindLabelKey(kind)), times })),
    leads: numbers.leads.now,
    channels: numbers.leads.channels.map((channel) => ({ channel: t(channel.label), count: channel.count })),
    publicationsRead: timeline.kinds.publicacao_capturada ?? 0,
    publicationsOwed: week.publications.owedMine,
    waiting: small(input?.waiting),
    late: Math.min(small(input?.late), small(input?.waiting)),
  };

  const result = await runFirmTask({
    orgId: org,
    task: NIGHT_TASK,
    input: nightInput(facts),
    requestedBy: context.userId,
  });
  if (result.kind === "replayed") return { ok: false, code: "running" };
  if (result.kind !== "finished") return { ok: false, code: "failed" };
  const paragraphs = nightParagraphs(result.output);
  return paragraphs.length > 0
    ? { ok: true, paragraphs, from: facts.from, to: facts.to }
    : { ok: false, code: "failed" };
}
