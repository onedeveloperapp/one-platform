"use client";

import type { CaseState } from "../case-types";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Alert, Box, Button, FormControl, InputLabel, MenuItem, Select } from "@mui/material";

import CollapsibleCard from "@/components/product/collapsible-card";
import EmptyState from "@/components/product/empty-state";
import FactGrid from "@/components/product/fact-grid";
import ItemRows, { type ItemRow, type ItemSection } from "@/components/product/item-rows";
import QuickActions from "@/components/product/quick-actions";
import SidePanel from "@/components/product/side-panel";
import TaskPanel from "@/components/tasks/task-panel";
import IllustrationConfigure from "@/icons/illustrations/illustration-configure";
import NiListCheck from "@/icons/nexture/ni-list-check";
import NiLoader from "@/icons/nexture/ni-loader";
import NiUsers from "@/icons/nexture/ni-users";
import { updateCase } from "@/lib/cases/actions";
import { opensOnArrival } from "@/lib/cases/sections";
import { applyPop, askCaseOnboarding } from "@/lib/tasks/actions";
import { type TaskCard, taskDue } from "@/lib/tasks/tasks";
import { formatDayBr } from "@flyee/rules/person";

type Ready = Extract<CaseState, { kind: "ready" }>;

/**
 * The case's tasks (migration 0320, item I of M7, the owner's canvas of 2026-12-03): what the firm's people do in
 * this case and what ONE does, from the POPs the case pulled (a deadline's, the client's onboarding) or written by
 * hand. What asks for somebody today comes first; ONE's own work on a line of its own; then what comes later and the
 * latest done. Who cares for the case is here, where it decides who gets the case's tasks.
 */
export default function TasksCard({
  state,
  writable,
  onChanged,
}: {
  state: Ready;
  writable: boolean;
  /** A write of the card: the case screen says it saved and reads the case again. */
  onChanged: (saved?: boolean) => void;
}) {
  const t = useTranslations("product");
  const [panel, setPanel] = useState<{ taskId: string | null } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tasks = state.tasks;
  // The client's onboarding ONE owes this case (the firm's POP of a case opened) is asked for by the open screen,
  // once, instead of waiting for the clock's next round: a case just opened showed "Nenhuma tarefa" for up to ten
  // minutes (2026-12-04). The database applies it once, whoever asks.
  const onboardingAsked = useRef(false);
  const owesOnboarding =
    !!tasks &&
    !state.supportVisit &&
    tasks.open.length === 0 &&
    tasks.doneTotal === 0 &&
    !tasks.runs.some((run) => run.trigger === "case_opened");
  const caseId = state.case.id;
  useEffect(() => {
    if (!owesOnboarding || onboardingAsked.current) return;
    onboardingAsked.current = true;
    void askCaseOnboarding(caseId)
      .then((answer) => {
        if (answer.applied) onChanged();
      })
      .catch(() => undefined);
  }, [owesOnboarding, caseId, onChanged]);

  if (!tasks) {
    return (
      <CollapsibleCard id="case-tasks" title={t("case-tasks-title")} defaultOpen={false}>
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {t("case-tasks-error")}
        </Alert>
      </CollapsibleCard>
    );
  }

  const today = state.today;
  const stageOf = new Map(tasks.columns.map((column) => [column.id, column.stage]));
  const now = tasks.open.filter(
    (task) =>
      !task.byOne &&
      (() => {
        const due = taskDue(task, today);
        return due?.kind === "late" || due?.kind === "today";
      })(),
  );
  const byOne = tasks.open.filter((task) => task.byOne);
  const later = tasks.open.filter((task) => !task.byOne && !now.includes(task));
  const late = now.filter((task) => taskDue(task, today)?.kind === "late").length;

  const rowOf = (task: TaskCard): ItemRow => {
    const due = taskDue(task, today);
    const who = task.byOne ? t("task-history-one") : (task.ownerName ?? t("task-nobody"));
    const when = task.doneAt
      ? null
      : due?.kind === "late"
        ? t("task-late", { count: due.days })
        : due?.kind === "today"
          ? t("task-today")
          : due?.kind === "tomorrow"
            ? t("task-tomorrow")
            : task.dueOn
              ? t("case-tasks-until", { day: formatDayBr(task.dueOn) ?? task.dueOn })
              : null;
    return {
      key: task.id,
      icon: task.byOne ? <NiLoader size="medium" /> : <NiListCheck size="medium" />,
      tone: task.byOne ? "primary" : "secondary",
      title: task.title,
      detail: [who, when, task.waitsFor && task.waitsOpen && !task.doneAt ? t("task-waits-previous") : null]
        .filter(Boolean)
        .join(" · "),
      state: task.doneAt
        ? { tone: "done", text: task.byOne ? t("task-one-done") : t("case-tasks-done") }
        : task.byOne
          ? {
              tone: "waiting",
              text: stageOf.get(task.columnId) === "doing" ? t("task-one-writing") : t("task-one-waits"),
            }
          : due?.kind === "late"
            ? { tone: "attention", text: t("case-tasks-late") }
            : { tone: "info", text: tasks.columns.find((column) => column.id === task.columnId)?.name ?? "" },
      action: (
        <Button variant="outlined" color="grey" size="small" onClick={() => setPanel({ taskId: task.id })}>
          {t("tasks-open")}
        </Button>
      ),
    };
  };

  const sections: ItemSection[] = [
    { key: "now", title: t("case-tasks-now"), rows: now.map(rowOf), ask: true },
    { key: "one", title: t("case-tasks-one"), rows: byOne.map(rowOf) },
    { key: "later", title: t("case-tasks-later"), rows: later.map(rowOf) },
    { key: "done", title: t("case-tasks-done-title"), rows: tasks.done.map(rowOf), shown: 3 },
  ].filter((section) => section.rows.length > 0);

  const apply = async (popId: string) => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await applyPop({ popId, caseId: state.case.id });
      if (result.ok) onChanged();
      else setProblem(t(result.code === "not_allowed_in_support_session" ? "task-error-support" : "task-error-failed"));
    } finally {
      setBusy(false);
    }
  };

  const empty = tasks.open.length === 0 && tasks.doneTotal === 0;

  return (
    <CollapsibleCard
      id="case-tasks"
      title={t("case-tasks-title")}
      description={t("case-tasks-description")}
      summary={
        empty ? t("case-tasks-summary-none") : t("case-tasks-summary", { open: tasks.open.length, one: byOne.length })
      }
      ask={late > 0 ? { tone: "firm", label: t("case-tasks-ask-late", { count: late }) } : null}
      add={writable ? { label: t("case-tasks-add"), onClick: () => setPanel({ taskId: null }) } : null}
      more={{ label: t("case-tasks-board"), href: "/tarefas" }}
      action={
        writable && tasks.pops.length > 0 ? (
          <QuickActions
            label={t("case-tasks-apply")}
            text={t("case-tasks-apply")}
            actions={tasks.pops.map((pop) => ({
              key: pop.id,
              label: t("case-tasks-apply-pop", { pop: pop.name, count: pop.steps }),
              onClick: () => void apply(pop.id),
              disabled: busy,
            }))}
          />
        ) : undefined
      }
      defaultOpen={opensOnArrival(state.case.status, "tasks", late > 0, empty)}
      bodyClassName="gap-3"
    >
      {problem ? (
        <Alert severity="error" className="neutral bg-background-paper/60!" onClose={() => setProblem(null)}>
          {problem}
        </Alert>
      ) : null}
      <FactGrid
        facts={[
          {
            key: "responsible",
            label: t("case-tasks-responsible"),
            value: (
              <Box component="span" className="flex items-center gap-2">
                {tasks.responsibleName ?? t("task-nobody")}
                {writable ? (
                  <Button variant="text" size="small" className="min-w-0 p-0" onClick={() => setChoosing(true)}>
                    {tasks.responsibleId ? t("case-tasks-responsible-change") : t("case-tasks-responsible-set")}
                  </Button>
                ) : null}
              </Box>
            ),
            hint: t("case-tasks-responsible-hint"),
          },
          {
            key: "runs",
            label: t("case-tasks-runs"),
            value:
              tasks.runs.length > 0
                ? tasks.runs
                    .map((run) =>
                      run.appliedByName
                        ? t("case-tasks-run-by", { pop: run.popName ?? "", who: run.appliedByName })
                        : t("case-tasks-run-one", { pop: run.popName ?? "" }),
                    )
                    .join(" · ")
                : undefined,
          },
        ]}
      />
      {empty ? (
        <EmptyState
          titleAs="h3"
          layout="row"
          framed={false}
          illustration={<IllustrationConfigure />}
          title={t("case-tasks-empty-title")}
          description={t("case-tasks-empty-body")}
        />
      ) : (
        <ItemRows sections={sections} />
      )}

      <TaskPanel
        open={panel !== null}
        taskId={panel?.taskId ?? null}
        create={{ origin: "case", caseId: state.case.id, label: t("case-tasks-of-case", { seq: state.case.seq }) }}
        people={state.team.map((member) => ({ id: member.userId, name: member.name }))}
        columns={tasks.columns}
        me={state.me}
        writable={writable}
        onClose={() => setPanel(null)}
        onChanged={() => onChanged()}
      />
      <ResponsiblePanel
        open={choosing}
        caseId={state.case.id}
        current={tasks.responsibleId}
        team={state.team.map((member) => ({ id: member.userId, name: member.name }))}
        onClose={() => setChoosing(false)}
        onSaved={() => {
          setChoosing(false);
          onChanged();
        }}
      />
    </CollapsibleCard>
  );
}

/** Who cares for the case: the one the case's tasks go to by default. */
function ResponsiblePanel({
  open,
  caseId,
  current,
  team,
  onClose,
  onSaved,
}: {
  open: boolean;
  caseId: string;
  current: string | null;
  team: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("product");
  const [chosen, setChosen] = useState(current ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    try {
      const result = await updateCase(caseId, { responsible_id: chosen || null });
      if (result.ok) onSaved();
      else setProblem(t("task-error-failed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      closeLabel={t("task-panel-close")}
      title={t("case-tasks-responsible")}
      description={t("case-tasks-responsible-panel")}
      icon={<NiUsers size="medium" />}
      busy={busy}
      actions={
        <>
          <Button variant="contained" disabled={busy} onClick={() => void save()}>
            {t("case-tasks-responsible-save")}
          </Button>
          <Button variant="text" color="grey" disabled={busy} onClick={onClose}>
            {t("task-cancel")}
          </Button>
        </>
      }
    >
      {problem ? (
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {problem}
        </Alert>
      ) : null}
      <FormControl fullWidth>
        <InputLabel id="case-responsible">{t("case-tasks-responsible")}</InputLabel>
        <Select
          labelId="case-responsible"
          label={t("case-tasks-responsible")}
          value={chosen}
          onChange={(event) => setChosen(String(event.target.value))}
        >
          <MenuItem value="">{t("task-nobody")}</MenuItem>
          {team.map((member) => (
            <MenuItem key={member.id} value={member.id}>
              {member.name}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    </SidePanel>
  );
}
