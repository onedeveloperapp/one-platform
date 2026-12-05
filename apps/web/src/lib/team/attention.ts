import type { PendingItem } from "@/lib/firm/pending";

/**
 * What waits for a decision in Equipe (migrations 0322 to 0324), as the center of what waits and the Hoje say it
 * (`firm_team_attention`, 0332): candidates nobody moved for days on an open vacancy the person reads, and a payroll
 * month that ended still open, for who may close it. Pure.
 */

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const whole = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
};
const DAY_MS = 86_400_000;

export type TeamAttention = {
  vacancies: { vacancyId: string; title: string; waiting: number; since: string | null }[];
  /** The payroll months that ended and are still open, "2026-10". */
  payroll: string[];
};

export function teamAttentionOf(raw: unknown): TeamAttention | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const answer = raw as Record<string, unknown>;
  return {
    vacancies: (Array.isArray(answer.vacancies) ? answer.vacancies : []).flatMap((item) => {
      const row = record(item);
      const vacancyId = text(row.vacancy_id);
      const title = text(row.title);
      const waiting = whole(row.waiting);
      return vacancyId && title && waiting > 0 ? [{ vacancyId, title, waiting, since: text(row.since) }] : [];
    }),
    payroll: (Array.isArray(answer.payroll) ? answer.payroll : []).filter(
      (month): month is string => typeof month === "string" && /^\d{4}-\d{2}$/.test(month),
    ),
  };
}

/**
 * The lines of the center for what waits in Equipe: each open vacancy with candidates nobody moved for days, to its
 * board, and each payroll month that ended still open, to its page. Decisions of a person, so they wait on the firm.
 */
export function teamAttentionItems(attention: TeamAttention | null, now: Date): PendingItem[] {
  if (!attention) return [];
  const items: PendingItem[] = attention.vacancies.map((vacancy) => ({
    id: `vacancy:${vacancy.vacancyId}`,
    href: `/equipe/vagas?vaga=${vacancy.vacancyId}`,
    tag: { key: "pending-tag-hiring" },
    label: { key: "pending-candidates-waiting", values: { count: vacancy.waiting } },
    detail: {
      key: "pending-candidates-waiting-detail",
      values: {
        title: vacancy.title,
        days: vacancy.since ? Math.max(Math.floor((now.getTime() - Date.parse(vacancy.since)) / DAY_MS), 1) : 1,
      },
    },
    count: vacancy.waiting,
  }));
  for (const month of attention.payroll) {
    items.push({
      id: `payroll:${month}`,
      href: `/equipe/folha?mes=${month}`,
      tag: { key: "pending-tag-payroll" },
      label: { key: "pending-payroll-open", values: { month: `${month.slice(5, 7)}/${month.slice(0, 4)}` } },
      count: 1,
    });
  }
  return items;
}
