"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Typography,
} from "@mui/material";

import FactGrid from "@/components/product/fact-grid";
import QuickActions from "@/components/product/quick-actions";
import SectionTitle from "@/components/product/section-title";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import { TaskOriginLine } from "@/components/tasks/task-card-content";
import NiCross from "@/icons/nexture/ni-cross";
import NiListCheck from "@/icons/nexture/ni-list-check";
import {
  addTaskComment,
  deleteTask,
  markTaskDone,
  readTaskDetail,
  saveChecklistItem,
  saveTask,
  type TaskResult,
} from "@/lib/tasks/actions";
import { mentionsIn, readTaskCard, type TaskCard, type TaskColumn } from "@/lib/tasks/tasks";
import { formatDayBr } from "@flyee/rules/person";

export type TaskPerson = { id: string; name: string };

/** Where a new task comes from, given by the screen that opens the panel. */
export type TaskOriginInput =
  | { origin: "internal" }
  | { origin: "case"; caseId: string; label: string }
  | { origin: "conversation"; conversationId: string; label: string }
  | { origin: "opportunity"; opportunityId: string; label: string };

type Detail = {
  card: TaskCard;
  notes: string | null;
  createdAt: string | null;
  createdByName: string | null;
  deadline: { title: string; act_name: string | null; due_on: string | null; court: string | null } | null;
  waitsForTitle: string | null;
  checklist: { id: string; text: string; done_at: string | null }[];
  comments: { id: string; body: string; created_at: string; author_name: string | null }[];
  events: { at: string; kind: string; data: Record<string, unknown>; actor_name: string | null }[];
  canDelete: boolean;
};

function readDetail(row: Record<string, unknown> | null): Detail | null {
  if (!row) return null;
  const card = readTaskCard(row);
  if (!card) return null;
  return {
    card,
    notes: typeof row.notes === "string" ? row.notes : null,
    createdAt: typeof row.created_at === "string" ? row.created_at : null,
    createdByName: typeof row.created_by_name === "string" ? row.created_by_name : null,
    deadline: (row.deadline as Detail["deadline"]) ?? null,
    waitsForTitle: typeof row.waits_for_title === "string" ? row.waits_for_title : null,
    checklist: Array.isArray(row.checklist) ? (row.checklist as Detail["checklist"]) : [],
    comments: Array.isArray(row.comments) ? (row.comments as Detail["comments"]) : [],
    events: Array.isArray(row.events) ? (row.events as Detail["events"]) : [],
    canDelete: row.can_delete === true,
  };
}

const ERROR_KEY: Record<string, string> = {
  invalid_data: "task-error-invalid",
  one_moves: "task-error-one-moves",
  not_allowed: "task-error-not-allowed",
  not_allowed_in_support_session: "task-error-support",
  too_many: "task-error-too-many",
};
const errorKey = (code: string) => ERROR_KEY[code] ?? "task-error-failed";

function stamp(iso: string | null): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(at);
}

/**
 * A task in a panel at the side (migration 0320): a new one, or one opened, its title and notes, whose it is, its day,
 * its column, where it came from, its checklist, its comments naming colleagues (told by the bell) and its history.
 * What is changed is saved as it is changed; nothing typed is lost to a refresh behind it. ONE's own task is read
 * only, but for its notes. Shared by the board, the case and the attendance screen.
 */
export default function TaskPanel({
  open,
  taskId,
  create,
  people,
  columns,
  me,
  writable,
  onClose,
  onChanged,
}: {
  open: boolean;
  /** The task opened; none for a new one. */
  taskId: string | null;
  /** Where a new task comes from. */
  create?: TaskOriginInput;
  people: TaskPerson[];
  columns: TaskColumn[];
  me: string;
  writable: boolean;
  onClose: () => void;
  /** Something was saved: the screen reads itself again. */
  onChanged: (said?: string) => void;
}) {
  const t = useTranslations("product");
  const isNew = !taskId;
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [owner, setOwner] = useState<string>(me);
  const [due, setDue] = useState("");
  const [lines, setLines] = useState("");
  const [newItem, setNewItem] = useState("");
  const [comment, setComment] = useState("");
  const [tell, setTell] = useState<TaskPerson[]>([]);

  const load = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setFailed(false);
    const read = readDetail(await readTaskDetail(taskId).catch(() => null));
    setLoading(false);
    if (!read) {
      setFailed(true);
      return;
    }
    setDetail(read);
    setTitle(read.card.title);
    setNotes(read.notes ?? "");
    setOwner(read.card.ownerId ?? "");
    setDue(read.card.dueOn ?? "");
  }, [taskId]);

  useEffect(() => {
    if (!open) return;
    setProblem(null);
    if (taskId) void load();
    else {
      setDetail(null);
      setTitle("");
      setNotes("");
      setOwner(me);
      setDue("");
      setLines("");
    }
  }, [open, taskId, load, me]);

  const after = async (result: TaskResult, said?: string) => {
    if (!result.ok) {
      setProblem(t(errorKey(result.code)));
      return false;
    }
    setProblem(null);
    onChanged(said);
    if (taskId) await load();
    return true;
  };

  const saveField = async (fields: Parameters<typeof saveTask>[0]) => {
    if (!taskId || !writable) return;
    setBusy(true);
    try {
      await after(await saveTask({ taskId, caseId: detail?.card.caseId ?? null, ...fields }), t("task-saved"));
    } finally {
      setBusy(false);
    }
  };

  const createTask = async () => {
    if (!writable || busy) return;
    if (title.trim().length < 2) {
      setProblem(t("task-error-title"));
      return;
    }
    setBusy(true);
    try {
      const origin = create ?? { origin: "internal" as const };
      const result = await saveTask({
        title: title.trim(),
        notes: notes.trim() || null,
        ownerId: owner || null,
        dueOn: due || null,
        origin: origin.origin,
        caseId: origin.origin === "case" ? origin.caseId : null,
        conversationId: origin.origin === "conversation" ? origin.conversationId : null,
        opportunityId: origin.origin === "opportunity" ? origin.opportunityId : null,
        opportunityLabel: origin.origin === "opportunity" ? origin.label : null,
        checklist: lines
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
      });
      if (result.ok) {
        onChanged(t("task-created"));
        onClose();
      } else setProblem(t(errorKey(result.code)));
    } finally {
      setBusy(false);
    }
  };

  const toggleDone = async () => {
    if (!detail || !writable) return;
    setBusy(true);
    try {
      const done = !detail.card.doneAt;
      await after(
        await markTaskDone({ taskId: detail.card.id, done, caseId: detail.card.caseId }),
        done ? t("task-done-said") : t("task-reopened-said"),
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!detail || !writable) return;
    setBusy(true);
    try {
      const result = await deleteTask({ taskId: detail.card.id, caseId: detail.card.caseId });
      if (result.ok) {
        onChanged(t("task-deleted"));
        onClose();
      } else setProblem(t(errorKey(result.code)));
    } finally {
      setBusy(false);
    }
  };

  const tickItem = async (itemId: string, done: boolean) => {
    if (!detail || !writable) return;
    setBusy(true);
    try {
      await after(await saveChecklistItem({ taskId: detail.card.id, itemId, done }));
    } finally {
      setBusy(false);
    }
  };

  const addItem = async () => {
    if (!detail || !writable || !newItem.trim()) return;
    setBusy(true);
    try {
      if (await after(await saveChecklistItem({ taskId: detail.card.id, text: newItem.trim() }))) setNewItem("");
    } finally {
      setBusy(false);
    }
  };

  const removeItem = async (itemId: string) => {
    if (!detail || !writable) return;
    setBusy(true);
    try {
      await after(await saveChecklistItem({ taskId: detail.card.id, itemId, remove: true }));
    } finally {
      setBusy(false);
    }
  };

  const sendComment = async () => {
    if (!detail || !writable || !comment.trim()) return;
    setBusy(true);
    try {
      const named = new Set([...tell.map((person) => person.id), ...mentionsIn(comment, people)]);
      named.delete(me);
      const result = await addTaskComment({ taskId: detail.card.id, body: comment.trim(), mentions: [...named] });
      if (await after(result, t("task-commented"))) {
        setComment("");
        setTell([]);
      }
    } finally {
      setBusy(false);
    }
  };

  const card = detail?.card ?? null;
  const byOne = card?.byOne === true;
  const editable = writable && !byOne;
  const column = card ? columns.find((item) => item.id === card.columnId) : null;
  const others = people.filter((person) => person.id !== me);

  const eventText = (event: Detail["events"][number]): string => {
    const who = event.actor_name ?? t("task-history-one");
    switch (event.kind) {
      case "created":
        return typeof event.data.pop === "string"
          ? t("task-history-created-pop", { pop: event.data.pop, who })
          : t("task-history-created", { who });
      case "owner": {
        const from = people.find((person) => person.id === event.data.from)?.name ?? t("task-nobody");
        const to = people.find((person) => person.id === event.data.to)?.name ?? t("task-nobody");
        return t("task-history-owner", { from, to, who });
      }
      case "done":
        return t("task-history-done", { who });
      case "reopened":
        return t("task-history-reopened", { who });
      case "moved":
        return t("task-history-moved", { column: String(event.data.column ?? ""), who });
      case "due":
        return t("task-history-due", { who });
      case "one":
        return event.data.stage === "done" ? t("task-history-one-done") : t("task-history-one-moved");
      default:
        return t("task-history-edited", { who });
    }
  };

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      closeLabel={t("task-panel-close")}
      title={isNew ? t("task-new-title") : (card?.title ?? t("task-panel-title"))}
      description={
        isNew
          ? create && create.origin !== "internal"
            ? t("task-new-of", { what: create.label })
            : t("task-new-internal")
          : card?.popName && card.stepPosition !== null && card.steps !== null
            ? t("task-panel-pop", { pop: card.popName, step: card.stepPosition, steps: card.steps })
            : undefined
      }
      icon={<NiListCheck size="medium" />}
      tone="primary"
      busy={busy}
      actions={
        isNew ? (
          <>
            <Button variant="contained" disabled={busy || !writable} onClick={() => void createTask()}>
              {t("task-create")}
            </Button>
            <Button variant="text" color="grey" disabled={busy} onClick={onClose}>
              {t("task-cancel")}
            </Button>
          </>
        ) : (
          <>
            {card && !byOne ? (
              <Button variant="contained" disabled={busy || !writable} onClick={() => void toggleDone()}>
                {card.doneAt ? t("task-reopen") : t("task-mark-done")}
              </Button>
            ) : null}
            <Button variant="text" color="grey" disabled={busy} onClick={onClose}>
              {t("task-panel-close")}
            </Button>
          </>
        )
      }
    >
      {problem ? (
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {problem}
        </Alert>
      ) : null}

      {!isNew && loading && !detail ? (
        <Box className="flex justify-center py-10">
          <CircularProgress size={28} aria-label={t("task-loading")} />
        </Box>
      ) : null}
      {!isNew && failed ? (
        <Alert
          severity="error"
          className="neutral bg-background-paper/60!"
          action={
            <Button color="inherit" size="small" onClick={() => void load()}>
              {t("approvals-retry")}
            </Button>
          }
        >
          {t("task-load-error")}
        </Alert>
      ) : null}

      {isNew ? (
        <>
          <TextField
            label={t("task-field-title")}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            slotProps={{ htmlInput: { maxLength: 160 } }}
            required
            fullWidth
          />
          <Box className="grid gap-3 sm:grid-cols-2">
            <FormControl fullWidth>
              <InputLabel id="task-new-owner">{t("task-field-owner")}</InputLabel>
              <Select
                labelId="task-new-owner"
                label={t("task-field-owner")}
                value={owner}
                onChange={(event) => setOwner(String(event.target.value))}
              >
                <MenuItem value="">{t("task-nobody")}</MenuItem>
                {people.map((person) => (
                  <MenuItem key={person.id} value={person.id}>
                    {person.id === me ? t("task-me", { name: person.name }) : person.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              type="date"
              label={t("task-field-due")}
              value={due}
              onChange={(event) => setDue(event.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              fullWidth
            />
          </Box>
          <TextField
            label={t("task-field-notes")}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            multiline
            minRows={2}
            fullWidth
          />
          <TextField
            label={t("task-field-checklist")}
            helperText={t("task-field-checklist-help")}
            value={lines}
            onChange={(event) => setLines(event.target.value)}
            multiline
            minRows={2}
            fullWidth
          />
        </>
      ) : null}

      {card ? (
        <>
          {byOne ? (
            <StateLine tone={card.doneAt ? "done" : "waiting"}>
              {card.doneAt ? t("task-one-done-line") : t("task-one-line")}
            </StateLine>
          ) : null}
          {card.waitsFor && card.waitsOpen && detail?.waitsForTitle && !card.doneAt ? (
            <StateLine tone="waiting">{t("task-waits-for", { title: detail.waitsForTitle })}</StateLine>
          ) : null}

          {editable ? (
            <TextField
              label={t("task-field-title")}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => {
                if (title.trim() && title.trim() !== card.title) void saveField({ title: title.trim() });
              }}
              slotProps={{ htmlInput: { maxLength: 160 } }}
              fullWidth
            />
          ) : null}

          <Box className="grid gap-3 sm:grid-cols-2">
            {editable ? (
              <>
                <FormControl fullWidth>
                  <InputLabel id="task-column">{t("task-field-column")}</InputLabel>
                  <Select
                    labelId="task-column"
                    label={t("task-field-column")}
                    value={card.columnId}
                    onChange={(event) => void saveField({ columnId: String(event.target.value) })}
                  >
                    {columns.map((item) => (
                      <MenuItem key={item.id} value={item.id}>
                        {item.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <FormControl fullWidth>
                  <InputLabel id="task-owner">{t("task-field-owner")}</InputLabel>
                  <Select
                    labelId="task-owner"
                    label={t("task-field-owner")}
                    value={owner}
                    onChange={(event) => {
                      const next = String(event.target.value);
                      setOwner(next);
                      void saveField({ ownerId: next || null });
                    }}
                  >
                    <MenuItem value="">{t("task-nobody")}</MenuItem>
                    {people.map((person) => (
                      <MenuItem key={person.id} value={person.id}>
                        {person.id === me ? t("task-me", { name: person.name }) : person.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <TextField
                  type="date"
                  label={t("task-field-due")}
                  value={due}
                  onChange={(event) => {
                    setDue(event.target.value);
                    void saveField({ dueOn: event.target.value || null });
                  }}
                  helperText={
                    card.offsetCode && card.popName
                      ? t("task-due-from-pop", { code: card.offsetCode, pop: card.popName })
                      : undefined
                  }
                  slotProps={{ inputLabel: { shrink: true } }}
                  fullWidth
                />
              </>
            ) : null}
          </Box>

          <FactGrid
            facts={[
              { key: "origin", label: t("task-fact-origin"), value: <TaskOriginLine task={card} /> },
              {
                key: "open",
                label: t("task-fact-place"),
                value:
                  card.origin === "case" && card.caseId ? (
                    <Link href={`/casos/${card.caseId}`} className="text-primary font-semibold">
                      {t("task-open-case")}
                    </Link>
                  ) : card.origin === "conversation" && card.conversationId ? (
                    <Link href={`/atendimento?c=${card.conversationId}`} className="text-primary font-semibold">
                      {t("task-open-conversation")}
                    </Link>
                  ) : undefined,
              },
              {
                key: "deadline",
                label: t("task-fact-deadline"),
                value: detail?.deadline
                  ? t("task-deadline-line", {
                      act: detail.deadline.act_name ?? detail.deadline.title,
                      day: formatDayBr(detail.deadline.due_on ?? "") ?? "",
                    })
                  : undefined,
              },
              ...(!editable
                ? [
                    {
                      key: "owner",
                      label: t("task-field-owner"),
                      value: byOne ? t("task-history-one") : (card.ownerName ?? t("task-nobody")),
                    },
                    { key: "column", label: t("task-field-column"), value: column?.name },
                    {
                      key: "due",
                      label: t("task-field-due"),
                      value: card.dueOn ? (formatDayBr(card.dueOn) ?? card.dueOn) : undefined,
                    },
                  ]
                : []),
            ]}
          />

          <TextField
            label={t("task-field-notes")}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            onBlur={() => {
              if ((notes.trim() || null) !== (detail?.notes ?? null)) void saveField({ notes: notes.trim() || null });
            }}
            disabled={!writable}
            multiline
            minRows={2}
            fullWidth
          />

          <Box component="section" aria-labelledby="task-checklist" className="flex flex-col gap-1">
            <SectionTitle
              id="task-checklist"
              title={t("task-checklist-title")}
              as="h3"
              variant="subtitle2"
              chip={
                detail && detail.checklist.length > 0 ? (
                  <Typography component="span" variant="body2" className="text-text-secondary">
                    {t("task-checklist-count", {
                      done: detail.checklist.filter((item) => item.done_at).length,
                      total: detail.checklist.length,
                    })}
                  </Typography>
                ) : undefined
              }
            />
            {(detail?.checklist ?? []).map((item) => (
              <Box key={item.id} className="flex items-center gap-1">
                <Checkbox
                  size="small"
                  checked={Boolean(item.done_at)}
                  disabled={busy || !writable}
                  onChange={(event) => void tickItem(item.id, event.target.checked)}
                  slotProps={{ input: { "aria-label": item.text } }}
                />
                <Typography
                  variant="body1"
                  className={`flex-1 ${item.done_at ? "text-text-secondary line-through" : ""}`}
                >
                  {item.text}
                </Typography>
                {writable ? (
                  <IconButton
                    size="small"
                    aria-label={t("task-checklist-remove", { item: item.text })}
                    disabled={busy}
                    onClick={() => void removeItem(item.id)}
                  >
                    <NiCross size="small" />
                  </IconButton>
                ) : null}
              </Box>
            ))}
            {writable ? (
              <Box className="flex items-center gap-2">
                <TextField
                  size="small"
                  label={t("task-checklist-new")}
                  value={newItem}
                  onChange={(event) => setNewItem(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void addItem();
                    }
                  }}
                  slotProps={{ htmlInput: { maxLength: 200 } }}
                  className="flex-1"
                />
                <Button
                  variant="outlined"
                  color="grey"
                  size="small"
                  disabled={busy || !newItem.trim()}
                  onClick={() => void addItem()}
                >
                  {t("task-checklist-add")}
                </Button>
              </Box>
            ) : null}
          </Box>

          <Box component="section" aria-labelledby="task-comments" className="flex flex-col gap-2">
            <SectionTitle id="task-comments" title={t("task-comments-title")} as="h3" variant="subtitle2" />
            {(detail?.comments ?? []).map((item) => (
              <Box key={item.id} className="flex flex-col">
                <Typography variant="body2" className="text-text-secondary">
                  {t("task-comment-by", { name: item.author_name ?? t("task-someone"), when: stamp(item.created_at) })}
                </Typography>
                <Typography variant="body1" className="whitespace-pre-line">
                  {item.body}
                </Typography>
              </Box>
            ))}
            {writable ? (
              <>
                <TextField
                  label={t("task-comment-field")}
                  helperText={t("task-comment-help")}
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  multiline
                  minRows={2}
                  slotProps={{ htmlInput: { maxLength: 2000 } }}
                  fullWidth
                />
                <Autocomplete
                  multiple
                  size="small"
                  options={others}
                  value={tell}
                  onChange={(_, value) => setTell(value)}
                  getOptionLabel={(option) => option.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  renderInput={(params) => <TextField {...params} label={t("task-comment-tell")} />}
                />
                <Box>
                  <Button
                    variant="outlined"
                    color="grey"
                    disabled={busy || !comment.trim()}
                    onClick={() => void sendComment()}
                  >
                    {t("task-comment-send")}
                  </Button>
                </Box>
              </>
            ) : null}
          </Box>

          <Box component="section" aria-labelledby="task-history" className="flex flex-col gap-1">
            <SectionTitle id="task-history" title={t("task-history-title")} as="h3" variant="subtitle2" />
            {(detail?.events ?? []).map((event, index) => (
              <Typography key={`${event.at}:${index}`} variant="body2" className="text-text-secondary">
                {t("task-history-line", { when: stamp(event.at), what: eventText(event) })}
              </Typography>
            ))}
          </Box>

          {detail?.canDelete && writable ? (
            <Box className="flex justify-end">
              <QuickActions
                label={t("task-more-actions")}
                actions={[{ key: "delete", label: t("task-delete"), onClick: () => void remove() }]}
              />
            </Box>
          ) : null}
        </>
      ) : null}
    </SidePanel>
  );
}
