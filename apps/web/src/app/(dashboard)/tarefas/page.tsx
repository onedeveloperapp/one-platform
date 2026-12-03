import TasksView, { type TasksState } from "./tasks-view";

import { todayInBrasilia } from "@/lib/deadlines/deadlines";
import { getMemberContext } from "@/lib/member/context";
import { isTaskView, readTaskCards, readTaskColumns } from "@/lib/tasks/tasks";
import { isSupportVisit } from "@/lib/whatsapp/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type BoardRead = {
  columns?: unknown;
  open?: unknown;
  open_total?: number;
  done?: unknown;
  done_total?: number;
  views?: Record<string, number>;
  people?: { id: string; name: string; function: string }[];
  me?: string;
  today?: string;
  can_edit_columns?: boolean;
};

type LoadPerson = {
  id: string;
  name: string;
  function: string;
  late: number;
  week: number;
  later: number;
  total: number;
};

/**
 * /tarefas: the firm's board of tasks (migration 0320), read under the person's own session. `?ver=` picks a view
 * (all, mine, late, week, one), `?pessoa=` one person's tasks, `?como=carga` the load of the team instead of the board,
 * and `?tarefa=` opens a task (the bell and the home lead there).
 */
async function loadState(query: Record<string, string | undefined>): Promise<TasksState> {
  const context = await getMemberContext();
  if (!context) return { kind: "unavailable" };
  if (!context.firm) return { kind: "no-firm" };
  const view = isTaskView(query.ver) ? query.ver : "all";
  const owner = query.pessoa && UUID.test(query.pessoa) ? query.pessoa : null;
  const how = query.como === "carga" ? "load" : "board";
  try {
    const [board, load, supportVisit] = await Promise.all([
      context.supabase.rpc("firm_task_board", { target_org: context.firm.id, target_view: view, target_owner: owner }),
      how === "load" ? context.supabase.rpc("firm_task_load", { target_org: context.firm.id }) : Promise.resolve(null),
      isSupportVisit(),
    ]);
    if (board.error || !board.data) return { kind: "error" };
    const read = board.data as BoardRead;
    const loadRead =
      load && !load.error
        ? (load.data as { people?: LoadPerson[]; nobody?: Omit<LoadPerson, "id" | "name" | "function"> } | null)
        : null;
    return {
      kind: "ready",
      view,
      owner,
      how,
      opened: query.tarefa && UUID.test(query.tarefa) ? query.tarefa : null,
      columns: readTaskColumns(read.columns),
      open: readTaskCards(read.open),
      openTotal: read.open_total ?? 0,
      done: readTaskCards(read.done),
      doneTotal: read.done_total ?? 0,
      views: {
        all: read.views?.all ?? 0,
        mine: read.views?.mine ?? 0,
        late: read.views?.late ?? 0,
        week: read.views?.week ?? 0,
        one: read.views?.one ?? 0,
      },
      people: (read.people ?? []).map((person) => ({ id: person.id, name: person.name, function: person.function })),
      me: read.me ?? context.userId,
      today: read.today ?? todayInBrasilia(),
      canEditColumns: read.can_edit_columns === true && !supportVisit,
      writable: !supportVisit,
      load:
        how === "load" ? (loadRead ? { people: loadRead.people ?? [], nobody: loadRead.nobody ?? null } : null) : null,
    };
  } catch {
    return { kind: "error" };
  }
}

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const one = (key: string) => (Array.isArray(query[key]) ? query[key]?.[0] : (query[key] as string | undefined));
  const state = await loadState({ ver: one("ver"), pessoa: one("pessoa"), como: one("como"), tarefa: one("tarefa") });
  return <TasksView state={state} />;
}
