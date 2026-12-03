"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  MenuItem,
  Select,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";

import Board, { type BoardCard, type BoardColumn } from "@/components/product/board";
import EmptyState from "@/components/product/empty-state";
import ListBar from "@/components/product/list-bar";
import PageHeader from "@/components/product/page-header";
import SidePanel from "@/components/product/side-panel";
import TaskCardContent, { initialsOf } from "@/components/tasks/task-card-content";
import TaskPanel from "@/components/tasks/task-panel";
import IllustrationConfigure from "@/icons/illustrations/illustration-configure";
import NiListCheck from "@/icons/nexture/ni-list-check";
import NiUsers from "@/icons/nexture/ni-users";
import { moveTask, readTasksDone, saveTaskColumns } from "@/lib/tasks/actions";
import {
  readTaskCards,
  TASK_STAGES,
  type TaskCard,
  type TaskColumn,
  type TaskStage,
  type TaskView,
} from "@/lib/tasks/tasks";

type LoadPerson = {
  id: string;
  name: string;
  function: string;
  late: number;
  week: number;
  later: number;
  total: number;
};

export type TasksState =
  | {
      kind: "ready";
      view: TaskView;
      owner: string | null;
      how: "board" | "load";
      opened: string | null;
      columns: TaskColumn[];
      open: TaskCard[];
      openTotal: number;
      done: TaskCard[];
      doneTotal: number;
      views: Record<TaskView, number>;
      people: { id: string; name: string; function: string }[];
      me: string;
      today: string;
      canEditColumns: boolean;
      writable: boolean;
      load: { people: LoadPerson[]; nobody: Omit<LoadPerson, "id" | "name" | "function"> | null } | null;
    }
  | { kind: "no-firm" }
  | { kind: "unavailable" }
  | { kind: "error" };

const VIEW_KEY: Record<TaskView, string> = {
  all: "tasks-view-all",
  mine: "tasks-view-mine",
  late: "tasks-view-late",
  week: "tasks-view-week",
  one: "tasks-view-one",
};

const STAGE_KEY: Record<TaskStage, string> = {
  todo: "tasks-stage-todo",
  doing: "tasks-stage-doing",
  review: "tasks-stage-review",
  done: "tasks-stage-done",
};

function address(view: TaskView, owner: string | null, how: "board" | "load"): string {
  const query = new URLSearchParams();
  if (view !== "all") query.set("ver", view);
  if (owner) query.set("pessoa", owner);
  if (how === "load") query.set("como", "carga");
  const text = query.toString();
  return text ? `/tarefas?${text}` : "/tarefas";
}

/**
 * The firm's tasks (migration 0320, item I of M7, the owner's canvas of 2026-12-03): what each person of the firm has
 * to do, where it came from and until when, on a board whose columns are the firm's; ONE's own work on it says what
 * ONE does and moves by itself. A person comes here to see their own day ("Minhas"), to move what they are doing, and,
 * who runs the firm, to see who carries too much ("Carga do time"). The tasks of a case are also on the case.
 */
export default function TasksView({ state }: { state: TasksState }) {
  const t = useTranslations("product");
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  const ready = state.kind === "ready" ? state : null;
  const [search, setSearch] = useState("");
  const [panel, setPanel] = useState<{ taskId: string | null } | null>(ready?.opened ? { taskId: ready.opened } : null);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const stageOf = useMemo(
    () => new Map((ready?.columns ?? []).map((column) => [column.id, column.stage])),
    [ready?.columns],
  );
  const words = search.trim().toLocaleLowerCase("pt-BR");
  const matches = (task: TaskCard) =>
    !words ||
    [task.title, task.caseLabel, task.ownerName, task.conversationLabel, task.opportunityLabel, task.popName]
      .filter(Boolean)
      .some((value) => String(value).toLocaleLowerCase("pt-BR").includes(words));
  const cards: TaskCard[] = ready ? [...ready.open, ...ready.done].filter(matches) : [];
  const byId = new Map(cards.map((card) => [card.id, card]));

  const doneColumns = (ready?.columns ?? []).filter((column) => column.stage === "done");
  const boardColumns: BoardColumn[] = (ready?.columns ?? []).map((column) => ({
    id: column.id,
    name: column.name,
    tone: column.stage === "done" ? "done" : "neutral",
    count:
      column.stage === "done" && column.id === doneColumns[0]?.id
        ? ready?.doneTotal
        : cards.filter((card) => card.columnId === column.id).length,
    footer:
      column.stage === "done" &&
      column.id === doneColumns[0]?.id &&
      (ready?.doneTotal ?? 0) > (ready?.done.length ?? 0) ? (
        <Button variant="text" size="small" className="-ml-2" onClick={() => setDoneOpen(true)}>
          {t("tasks-done-all", { count: ready?.doneTotal ?? 0 })}
        </Button>
      ) : column.stage === "todo" &&
        column.id === (ready?.columns ?? []).find((item) => item.stage === "todo")?.id &&
        ready?.writable ? (
        <Button variant="text" size="small" className="-ml-2" onClick={() => setPanel({ taskId: null })}>
          {t("tasks-add")}
        </Button>
      ) : undefined,
  }));
  const boardCards: BoardCard[] = cards.map((card) => ({
    id: card.id,
    columnId: card.columnId,
    label: card.title,
    movable: !card.byOne && Boolean(ready?.writable),
    tint: card.byOne ? "one" : null,
  }));

  const onMove = async ({
    cardId,
    columnId,
    beforeId,
  }: {
    cardId: string;
    columnId: string;
    beforeId: string | null;
  }) => {
    const result = await moveTask({ taskId: cardId, columnId, beforeId });
    if (!result.ok) {
      setProblem(t(result.code === "one_moves" ? "task-error-one-moves" : "task-error-failed"));
      return false;
    }
    setProblem(null);
    refresh();
    return true;
  };

  if (!ready) {
    return (
      <Box className="flex flex-col gap-6">
        <PageHeader
          title={t("tasks-title")}
          crumbs={[{ label: t("approvals-home"), href: "/inicio" }, { label: t("tasks-title") }]}
        />
        {state.kind === "error" ? (
          <Alert
            severity="error"
            className="neutral bg-background-paper/60!"
            action={
              <Button color="inherit" size="small" onClick={refresh}>
                {t("approvals-retry")}
              </Button>
            }
          >
            {t("tasks-load-error")}
          </Alert>
        ) : state.kind === "no-firm" ? (
          <EmptyState
            icon={<NiUsers size="large" />}
            title={t("cases-no-firm-title")}
            description={t("cases-no-firm-body")}
            action={{ label: t("cases-no-firm-action"), href: "/admin" }}
          />
        ) : (
          <Alert severity="info" className="neutral bg-background-paper/60!">
            {t("settings-unavailable")}
          </Alert>
        )}
      </Box>
    );
  }

  const ownerName = ready.owner ? (ready.people.find((person) => person.id === ready.owner)?.name ?? null) : null;
  const nothingAtAll = ready.views.all === 0 && ready.doneTotal === 0;

  return (
    <Box className="flex flex-col gap-6">
      <PageHeader
        title={t("tasks-title")}
        crumbs={[{ label: t("approvals-home"), href: "/inicio" }, { label: t("tasks-title") }]}
        description={t("tasks-description")}
        action={
          <Box className="flex flex-wrap items-center gap-2">
            <ToggleButtonGroup
              size="small"
              exclusive
              value={ready.how}
              aria-label={t("tasks-how")}
              onChange={(_, value) => {
                if (value === "board" || value === "load") router.push(address(ready.view, ready.owner, value));
              }}
            >
              <ToggleButton value="board">{t("tasks-how-board")}</ToggleButton>
              <ToggleButton value="load">{t("tasks-how-load")}</ToggleButton>
            </ToggleButtonGroup>
            <Button component={Link} href="/tarefas/pops" variant="outlined" color="grey">
              {t("tasks-pops")}
            </Button>
            {ready.writable ? (
              <Button variant="contained" onClick={() => setPanel({ taskId: null })}>
                {t("tasks-new")}
              </Button>
            ) : null}
          </Box>
        }
      />

      {notice ? (
        <Alert
          severity="success"
          role="status"
          className="neutral bg-background-paper/60!"
          onClose={() => setNotice(null)}
        >
          {notice}
        </Alert>
      ) : null}
      {problem ? (
        <Alert severity="error" className="neutral bg-background-paper/60!" onClose={() => setProblem(null)}>
          {problem}
        </Alert>
      ) : null}

      {ready.how === "load" ? (
        <LoadCard state={ready} />
      ) : nothingAtAll ? (
        <EmptyState
          illustration={<IllustrationConfigure />}
          title={t("tasks-empty-title")}
          description={t("tasks-empty-body")}
          action={ready.writable ? { label: t("tasks-new"), onClick: () => setPanel({ taskId: null }) } : undefined}
          secondaryAction={{ label: t("tasks-pops"), href: "/tarefas/pops" }}
        />
      ) : (
        <>
          <ListBar
            label={t("tasks-list-label")}
            viewsTitle={t("list-views-title")}
            views={(Object.keys(VIEW_KEY) as TaskView[]).map((key) => ({
              key,
              label: t(VIEW_KEY[key]),
              count: String(ready.views[key]),
              group: t("list-views-title"),
            }))}
            view={ready.view}
            onView={(key) => router.push(address(key as TaskView, ready.owner, "board"))}
            search={{
              label: t("tasks-search"),
              placeholder: t("list-bar-search"),
              value: search,
              onChange: setSearch,
            }}
            more={
              ready.canEditColumns
                ? {
                    label: t("list-bar-more"),
                    actions: [{ key: "columns", label: t("tasks-columns"), onClick: () => setColumnsOpen(true) }],
                  }
                : undefined
            }
            chips={
              ownerName
                ? [
                    {
                      key: "owner",
                      label: t("tasks-chip-owner", { name: ownerName }),
                      onRemove: () => router.push(address(ready.view, null, "board")),
                    },
                  ]
                : undefined
            }
          />
          {ready.openTotal > ready.open.length ? (
            <Typography variant="body2" className="text-text-secondary">
              {t("tasks-shown-of", { shown: ready.open.length, total: ready.openTotal })}
            </Typography>
          ) : null}
          <Board
            label={t("tasks-board-label")}
            columns={boardColumns}
            cards={boardCards}
            onMove={ready.writable ? onMove : undefined}
            cardActions={(card) => [
              { key: "open", label: t("tasks-open"), onClick: () => setPanel({ taskId: card.id }) },
            ]}
            renderCard={(card) => {
              const task = byId.get(card.id);
              return task ? (
                <TaskCardContent
                  task={task}
                  stage={stageOf.get(task.columnId) ?? null}
                  today={ready.today}
                  onOpen={() => setPanel({ taskId: task.id })}
                />
              ) : null;
            }}
          />
        </>
      )}

      <TaskPanel
        open={panel !== null}
        taskId={panel?.taskId ?? null}
        people={ready.people}
        columns={ready.columns}
        me={ready.me}
        writable={ready.writable}
        onClose={() => {
          setPanel(null);
          if (ready.opened) router.replace(address(ready.view, ready.owner, ready.how));
        }}
        onChanged={(said) => {
          if (said) setNotice(said);
          refresh();
        }}
      />
      {ready.canEditColumns ? (
        <ColumnsPanel
          open={columnsOpen}
          columns={ready.columns}
          onClose={() => setColumnsOpen(false)}
          onSaved={() => {
            setColumnsOpen(false);
            setNotice(t("tasks-columns-saved"));
            refresh();
          }}
        />
      ) : null}
      <DonePanel
        open={doneOpen}
        view={ready.view}
        owner={ready.owner}
        first={ready.done}
        total={ready.doneTotal}
        onClose={() => setDoneOpen(false)}
        onOpen={(taskId) => {
          setDoneOpen(false);
          setPanel({ taskId });
        }}
      />
    </Box>
  );
}

/** The load of the team: each person's open tasks, late, due this week and later, each row opening their board. */
function LoadCard({ state }: { state: Extract<TasksState, { kind: "ready" }> }) {
  const t = useTranslations("product");
  const rows = state.load?.people ?? [];
  const nobody = state.load?.nobody ?? null;
  const widest = Math.max(1, ...rows.map((row) => row.total), nobody?.total ?? 0);
  if (!state.load) {
    return (
      <Alert severity="error" className="neutral bg-background-paper/60!">
        {t("tasks-load-team-error")}
      </Alert>
    );
  }
  const line = (
    key: string,
    name: string,
    detail: string,
    counts: { late: number; week: number; later: number; total: number },
    href: string,
  ) => (
    <Box
      key={key}
      component={Link}
      href={href}
      className="border-grey-100 hover:bg-grey-50 grid grid-cols-[minmax(0,14rem)_1fr_auto] items-center gap-4 border-t py-3 no-underline first:border-t-0"
    >
      <Box className="flex min-w-0 items-center gap-3">
        <Box
          aria-hidden
          className="bg-primary-light/15 text-primary flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
        >
          {initialsOf(name)}
        </Box>
        <Box className="min-w-0">
          <Typography variant="subtitle2" className="text-text-primary mb-0 truncate">
            {name}
          </Typography>
          <Typography variant="body2" className="text-text-secondary">
            {detail}
          </Typography>
        </Box>
      </Box>
      <Box
        className="bg-grey-100 flex h-3 overflow-hidden rounded-full"
        role="img"
        aria-label={t("tasks-load-aria", { late: counts.late, week: counts.week, later: counts.later })}
      >
        <Box className="bg-accent-3" style={{ width: `${(counts.late / widest) * 100}%` }} />
        <Box className="bg-accent-4" style={{ width: `${(counts.week / widest) * 100}%` }} />
        <Box className="bg-grey-300" style={{ width: `${(counts.later / widest) * 100}%` }} />
      </Box>
      <Typography variant="body2" className="text-text-primary text-right font-semibold whitespace-nowrap">
        {t("tasks-load-total", { total: counts.total, late: counts.late })}
      </Typography>
    </Box>
  );
  return (
    <Card component="section" aria-labelledby="tasks-load-title">
      <CardContent className="flex flex-col gap-3">
        <Box className="flex flex-wrap items-center gap-4">
          <Typography id="tasks-load-title" variant="h5" component="h2" className="mb-0 flex-1">
            {t("tasks-load-title")}
          </Typography>
          <Box className="text-text-secondary flex flex-wrap gap-4 text-sm">
            <Box component="span" className="flex items-center gap-1.5">
              <Box component="span" className="bg-accent-3 inline-block h-2.5 w-2.5 rounded-sm" />
              {t("tasks-load-late")}
            </Box>
            <Box component="span" className="flex items-center gap-1.5">
              <Box component="span" className="bg-accent-4 inline-block h-2.5 w-2.5 rounded-sm" />
              {t("tasks-load-week")}
            </Box>
            <Box component="span" className="flex items-center gap-1.5">
              <Box component="span" className="bg-grey-300 inline-block h-2.5 w-2.5 rounded-sm" />
              {t("tasks-load-later")}
            </Box>
          </Box>
        </Box>
        <Box>
          {rows.map((row) =>
            line(row.id, row.name, t(`team-function-${row.function}`), row, `/tarefas?pessoa=${row.id}`),
          )}
          {nobody && nobody.total > 0
            ? line("nobody", t("task-nobody"), t("tasks-load-nobody-detail"), nobody, "/tarefas")
            : null}
        </Box>
        <Typography variant="body2" className="text-text-secondary">
          {t("tasks-load-one")}
        </Typography>
      </CardContent>
    </Card>
  );
}

/** Who decides for the firm writes the board's columns: their names, order and stage. */
function ColumnsPanel({
  open,
  columns,
  onClose,
  onSaved,
}: {
  open: boolean;
  columns: TaskColumn[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("product");
  const [rows, setRows] = useState(
    columns.map((column) => ({ id: column.id as string | null, name: column.name, stage: column.stage })),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    try {
      const result = await saveTaskColumns({ columns: rows });
      if (result.ok) onSaved();
      else
        setProblem(
          t(
            result.code === "column_has_tasks"
              ? "tasks-columns-error-tasks"
              : result.code === "stages_missing"
                ? "tasks-columns-error-stages"
                : result.code === "not_allowed"
                  ? "task-error-not-allowed"
                  : "tasks-columns-error",
          ),
        );
    } finally {
      setBusy(false);
    }
  };
  const moveRow = (index: number, by: number) => {
    const next = [...rows];
    const [item] = next.splice(index, 1);
    if (!item) return;
    next.splice(Math.min(Math.max(index + by, 0), next.length), 0, item);
    setRows(next);
  };
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      closeLabel={t("task-panel-close")}
      title={t("tasks-columns")}
      description={t("tasks-columns-description")}
      icon={<NiListCheck size="medium" />}
      busy={busy}
      actions={
        <>
          <Button variant="contained" disabled={busy} onClick={() => void save()}>
            {t("tasks-columns-save")}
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
      {rows.map((row, index) => (
        <Box key={row.id ?? `new-${index}`} className="flex flex-wrap items-center gap-2">
          <TextField
            size="small"
            label={t("tasks-columns-name", { position: index + 1 })}
            value={row.name}
            onChange={(event) =>
              setRows(rows.map((item, at) => (at === index ? { ...item, name: event.target.value } : item)))
            }
            slotProps={{ htmlInput: { maxLength: 40 } }}
            className="min-w-40 flex-1"
          />
          <Select
            size="small"
            value={row.stage}
            aria-label={t("tasks-columns-stage", { position: index + 1 })}
            onChange={(event) =>
              setRows(
                rows.map((item, at) => (at === index ? { ...item, stage: event.target.value as TaskStage } : item)),
              )
            }
          >
            {TASK_STAGES.map((stage) => (
              <MenuItem key={stage} value={stage}>
                {t(STAGE_KEY[stage])}
              </MenuItem>
            ))}
          </Select>
          <Button size="small" color="grey" disabled={index === 0} onClick={() => moveRow(index, -1)}>
            {t("tasks-columns-up")}
          </Button>
          <Button size="small" color="grey" disabled={index === rows.length - 1} onClick={() => moveRow(index, 1)}>
            {t("tasks-columns-down")}
          </Button>
          <Button
            size="small"
            color="grey"
            disabled={rows.length <= 2}
            onClick={() => setRows(rows.filter((_, at) => at !== index))}
          >
            {t("tasks-columns-remove")}
          </Button>
        </Box>
      ))}
      {rows.length < 8 ? (
        <Box>
          <Button variant="text" onClick={() => setRows([...rows, { id: null, name: "", stage: "doing" }])}>
            {t("tasks-columns-add")}
          </Button>
        </Box>
      ) : null}
    </SidePanel>
  );
}

/** The tasks done, the latest first, fifty at a time. */
function DonePanel({
  open,
  view,
  owner,
  first,
  total,
  onClose,
  onOpen,
}: {
  open: boolean;
  view: TaskView;
  owner: string | null;
  first: TaskCard[];
  total: number;
  onClose: () => void;
  onOpen: (taskId: string) => void;
}) {
  const t = useTranslations("product");
  const [rows, setRows] = useState<TaskCard[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const shown = rows ?? first;
  const more = async (from: TaskCard[]) => {
    setBusy(true);
    setFailed(false);
    const last = from[from.length - 1];
    const read = await readTasksDone({
      view,
      ownerId: owner,
      after: last?.doneAt ? { at: last.doneAt, id: last.id } : null,
    }).catch(() => null);
    setBusy(false);
    if (!read) {
      setFailed(true);
      return;
    }
    setRows([...from, ...readTaskCards(read)]);
  };
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      closeLabel={t("task-panel-close")}
      title={t("tasks-done-title")}
      description={t("tasks-done-count", { shown: shown.length, total })}
      icon={<NiListCheck size="medium" />}
      tone="secondary"
      actions={
        <Button variant="text" color="grey" onClick={onClose}>
          {t("task-panel-close")}
        </Button>
      }
    >
      {shown.map((task) => (
        <Box key={task.id} className="border-grey-100 flex items-center gap-2 border-b pb-2">
          <Box className="min-w-0 flex-1">
            <Button variant="text" className="-ml-2 justify-start text-left" onClick={() => onOpen(task.id)}>
              {task.title}
            </Button>
            <Typography variant="body2" className="text-text-secondary">
              {task.byOne ? t("task-one-done") : (task.ownerName ?? t("task-nobody"))}
            </Typography>
          </Box>
        </Box>
      ))}
      {failed ? (
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {t("tasks-load-error")}
        </Alert>
      ) : null}
      {shown.length < total ? (
        <Box>
          <Button variant="outlined" color="grey" disabled={busy} onClick={() => void more(shown)}>
            {t("tasks-done-more")}
          </Button>
        </Box>
      ) : null}
    </SidePanel>
  );
}
