import type { PendingItem } from "@/lib/firm/pending";
import { daysBetween, readTaskCards, type TaskCard } from "@/lib/tasks/tasks";

/**
 * What the home and the bell say of a person's own tasks (migration 0320, `my_task_attention`): their late tasks, each
 * one line of the center's "late" group (the oldest few, then how many more), and the ones due today, for the home's
 * card. ONE's own work is never a person's late task. Pure.
 */
export type TaskAttention = {
  lateTotal: number;
  late: TaskCard[];
  todayTotal: number;
  today: TaskCard[];
};

export function readTaskAttention(data: unknown): TaskAttention | null {
  if (!data || typeof data !== "object") return null;
  const r = data as Record<string, unknown>;
  return {
    lateTotal: typeof r.late_total === "number" ? r.late_total : 0,
    late: readTaskCards(r.late),
    todayTotal: typeof r.today_total === "number" ? r.today_total : 0,
    today: readTaskCards(r.today),
  };
}

/** The person's late tasks as lines of the center: each task to its place, the rest to the board's view of them. */
export function taskAttentionItems(attention: TaskAttention | null, today: string): PendingItem[] {
  if (!attention || attention.lateTotal === 0) return [];
  const items: PendingItem[] = attention.late.map((task) => ({
    id: `task:${task.id}`,
    href: `/tarefas?tarefa=${task.id}`,
    tag: { key: "pending-tag-task" },
    label: { key: "pending-task", values: { title: task.title } },
    detail: {
      key: task.caseSeq !== null ? "pending-task-detail-case" : "pending-task-detail",
      values: {
        days: task.dueOn ? Math.max(daysBetween(task.dueOn, today), 1) : 1,
        ...(task.caseSeq !== null ? { seq: task.caseSeq } : {}),
      },
    },
    count: 1,
  }));
  const unlisted = attention.lateTotal - attention.late.length;
  if (unlisted > 0) {
    items.push({
      id: "tasks:late",
      href: "/tarefas?ver=late",
      tag: { key: "pending-tag-task" },
      label: { key: "pending-tasks-more", values: { count: unlisted } },
      count: unlisted,
    });
  }
  return items;
}
