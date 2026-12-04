"use client";

import { useTranslations } from "next-intl";

import { Box, Typography } from "@mui/material";

import StatusChip from "@/components/product/status-chip";
import NiFilter from "@/icons/nexture/ni-filter";
import NiFolder from "@/icons/nexture/ni-folder";
import NiHome from "@/icons/nexture/ni-home";
import NiListCheck from "@/icons/nexture/ni-list-check";
import NiLoader from "@/icons/nexture/ni-loader";
import NiMessage from "@/icons/nexture/ni-message";
import { type TaskCard, taskDue, type TaskStage } from "@/lib/tasks/tasks";
import { formatDayBr } from "@flyee/rules/person";

/** A person's initials, for the round mark of whose a task is. */
export function initialsOf(name: string | null): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  return `${words[0]?.[0] ?? ""}${words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : ""}`.toUpperCase();
}

/** Where a task came from, in one quiet line with its icon. */
export function TaskOriginLine({ task }: { task: TaskCard }) {
  const t = useTranslations("product");
  const icon =
    task.origin === "case" ? (
      <NiFolder size="small" />
    ) : task.origin === "conversation" ? (
      <NiMessage size="small" />
    ) : task.origin === "opportunity" ? (
      <NiFilter size="small" />
    ) : (
      <NiHome size="small" />
    );
  const words =
    task.origin === "case"
      ? task.caseSeq !== null
        ? t("task-origin-case", { seq: task.caseSeq, name: task.caseLabel ?? "" }).replace(/ · $/, "")
        : t("task-origin-case-plain")
      : task.origin === "conversation"
        ? task.conversationLabel
          ? t("task-origin-conversation", { name: task.conversationLabel })
          : t("task-origin-conversation-plain")
        : task.origin === "opportunity"
          ? t("task-origin-opportunity", { name: task.opportunityLabel ?? "" })
          : t("task-origin-internal");
  return (
    <Box className="text-text-secondary flex min-w-0 items-center gap-1">
      <Box component="span" className="flex shrink-0">
        {icon}
      </Box>
      <Typography component="span" variant="body2" className="truncate">
        {words}
      </Typography>
    </Box>
  );
}

/**
 * The content of a task's card (migration 0320): its title, where it came from, and a foot of whose it is, its day,
 * the POP it came from, its checklist and comments. ONE's own task says what ONE does with it instead of a person.
 */
export default function TaskCardContent({
  task,
  stage,
  today,
  onOpen,
}: {
  task: TaskCard;
  stage: TaskStage | null;
  today: string;
  /** Opens the task: its title is the button. */
  onOpen?: () => void;
}) {
  const t = useTranslations("product");
  const due = taskDue(task, today);
  return (
    <Box className="flex flex-col gap-2">
      {onOpen ? (
        <Box
          component="button"
          type="button"
          onClick={onOpen}
          className="text-text-primary cursor-pointer border-0 bg-transparent p-0 text-left font-semibold hover:underline"
        >
          {task.title}
        </Box>
      ) : (
        <Typography variant="subtitle2" className="mb-0">
          {task.title}
        </Typography>
      )}
      <TaskOriginLine task={task} />
      <Box className="flex flex-wrap items-center gap-1.5">
        {task.byOne ? (
          <StatusChip
            tone="primary"
            label={task.doneAt ? t("task-one-done") : stage === "doing" ? t("task-one-writing") : t("task-one-waits")}
            icon={
              stage === "doing" && !task.doneAt ? (
                <NiLoader size="small" className="animate-spin motion-reduce:animate-none" />
              ) : undefined
            }
          />
        ) : task.ownerName ? (
          <Box
            component="span"
            title={task.ownerName}
            aria-label={t("task-owner-is", { name: task.ownerName })}
            className="bg-primary-light/15 text-primary flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
          >
            {initialsOf(task.ownerName)}
          </Box>
        ) : (
          // A task nobody holds says so in words: a round "?" read as a person (2026-12-04, the POP's tasks of a case
          // with no responsible lawyer yet).
          <StatusChip tone="neutral" label={t("task-nobody-chip")} />
        )}
        {due?.kind === "late" ? (
          <StatusChip tone="attention" label={t("task-late", { count: due.days })} />
        ) : due?.kind === "today" ? (
          <StatusChip tone="info" label={t("task-today")} />
        ) : due?.kind === "tomorrow" ? (
          <Typography component="span" variant="body2" className="text-text-secondary">
            {t("task-tomorrow")}
          </Typography>
        ) : due ? (
          <Typography component="span" variant="body2" className="text-text-secondary">
            {formatDayBr(due.day)?.slice(0, 5) ?? due.day}
          </Typography>
        ) : null}
        {task.popName && task.stepPosition !== null && task.steps !== null ? (
          <StatusChip
            tone="neutral"
            label={t("task-pop-step", { pop: task.popName, step: task.stepPosition, steps: task.steps })}
          />
        ) : null}
        {task.checklistTotal > 0 ? (
          <Box component="span" className="text-text-secondary flex items-center gap-0.5 text-xs">
            <NiListCheck size="small" />
            {t("task-checklist-count", { done: task.checklistDone, total: task.checklistTotal })}
          </Box>
        ) : null}
        {task.comments > 0 ? (
          <Box component="span" className="text-text-secondary flex items-center gap-0.5 text-xs">
            <NiMessage size="small" />
            {task.comments}
          </Box>
        ) : null}
        {task.isTest ? <StatusChip tone="neutral" label={t("cases-test-mark")} /> : null}
      </Box>
      {task.waitsFor && task.waitsOpen && !task.doneAt ? (
        <Typography variant="body2" className="text-text-secondary">
          {t("task-waits-previous")}
        </Typography>
      ) : null}
    </Box>
  );
}
