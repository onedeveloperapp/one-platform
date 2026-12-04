"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Typography,
} from "@mui/material";

import DocumentSlot, { type SlotState } from "@/components/cases/document-slot";
import ConfirmActionDialog from "@/components/product/confirm-action-dialog";
import EmptyState from "@/components/product/empty-state";
import ListBar from "@/components/product/list-bar";
import PageHeader from "@/components/product/page-header";
import QuickActions from "@/components/product/quick-actions";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import StatusChip from "@/components/product/status-chip";
import { TILE_TONE, type TileTone } from "@/components/product/tile-tone";
import { useUnsavedGuard } from "@/components/product/unsaved-guard";
import IllustrationConfigure from "@/icons/illustrations/illustration-configure";
import NiCalendarClock from "@/icons/nexture/ni-calendar-clock";
import NiDocumentFull from "@/icons/nexture/ni-document-full";
import NiFolder from "@/icons/nexture/ni-folder";
import NiListCheck from "@/icons/nexture/ni-list-check";
import NiPlus from "@/icons/nexture/ni-plus";
import NiUsers from "@/icons/nexture/ni-users";
import { mimeOf, uploadToSignedUrl } from "@/lib/files/browser-upload";
import { archivePop, savePop } from "@/lib/tasks/actions";
import { readPopDocument, startPopUpload } from "@/lib/tasks/pop-document-actions";
import {
  FIRM_FUNCTIONS,
  type FirmFunction,
  type Pop,
  type PopStep,
  type PopTrigger,
  type PopWho,
} from "@/lib/tasks/tasks";

export type PopsState =
  | {
      kind: "ready";
      pops: Pop[];
      acts: { slug: string; name: string }[];
      people: { id: string; name: string }[];
      canEdit: boolean;
    }
  | { kind: "no-firm" }
  | { kind: "unavailable" }
  | { kind: "error" };

const TRIGGER_KEY: Record<PopTrigger, string> = {
  deadline: "pops-trigger-deadline",
  case_opened: "pops-trigger-case-opened",
  admission: "pops-trigger-admission",
  exit: "pops-trigger-exit",
  manual: "pops-trigger-manual",
};
/** Whether a POP's tasks may fall before its day: a deadline's end, an admission or an exit ahead; never a case
 * already opened nor a POP applied by hand, which start now. */
const countsBack = (trigger: PopTrigger) => trigger === "deadline" || trigger === "admission" || trigger === "exit";
const WHO_KEY: Record<PopWho, string> = {
  responsible: "pops-who-responsible",
  case_lawyer: "pops-who-case-lawyer",
  function: "pops-who-function",
  person: "pops-who-person",
  applier: "pops-who-applier",
  one: "pops-who-one",
};
const ERROR_KEY: Record<string, string> = {
  pop_in_force: "pops-error-in-force",
  invalid_step: "pops-error-step",
  invalid_steps: "pops-error-step",
  invalid_person: "pops-error-person",
  invalid_data: "pops-error-data",
  not_allowed: "task-error-not-allowed",
  not_allowed_in_support_session: "task-error-support",
};

type Draft = {
  popId: string | null;
  name: string;
  trigger: PopTrigger;
  acts: string[];
  steps: StepDraft[];
};
type StepDraft = {
  title: string;
  direction: "+" | "-";
  days: string;
  business: boolean;
  who: PopWho;
  fn: FirmFunction;
  user: string;
  checklist: string;
  after: string;
};

function stepDraft(step?: PopStep): StepDraft {
  const match = /^D([+-])(\d{1,3})(u?)$/.exec(step?.offset ?? "");
  return {
    title: step?.title ?? "",
    direction: match?.[1] === "-" ? "-" : "+",
    days: match?.[2] ?? "1",
    business: step ? match?.[3] === "u" : true,
    who: step?.who ?? "responsible",
    fn: step?.function ?? "advogado",
    user: step?.user ?? "",
    checklist: (step?.checklist ?? []).join("\n"),
    after: step?.after ? String(step.after) : "",
  };
}

function stepOf(draft: StepDraft): PopStep {
  return {
    title: draft.title.trim(),
    offset: `D${draft.direction}${Math.min(Math.max(Number.parseInt(draft.days || "0", 10) || 0, 0), 365)}${draft.business ? "u" : ""}`,
    who: draft.who,
    function: draft.who === "function" ? draft.fn : null,
    user: draft.who === "person" ? draft.user || null : null,
    one_work: draft.who === "one" ? "piece" : null,
    checklist: draft.checklist
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
    after: draft.after ? Number(draft.after) : null,
  };
}

/**
 * The firm's procedures (migration 0320): what pulls each POP first, one tile per event, with the POP in force for it
 * or none; then the list, and the editor of a POP in a wide panel at the side, each task with when it falls (D+N after
 * the event, D-N before its end, working days on the court's calendar) and who does it. A person comes here to say how
 * the firm works once, so ONE proposes it every time the event comes.
 */
export default function PopsView({ state }: { state: PopsState }) {
  const t = useTranslations("product");
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  const ready = state.kind === "ready" ? state : null;
  const [view, setView] = useState<"use" | "archived">("use");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [archiving, setArchiving] = useState<Pop | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const crumbs = [
    { label: t("approvals-home"), href: "/inicio" },
    { label: t("tasks-title"), href: "/tarefas" },
    { label: t("pops-title") },
  ];

  if (!ready) {
    return (
      <Box className="flex flex-col gap-6">
        <PageHeader title={t("pops-title")} crumbs={crumbs} />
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
            {t("pops-load-error")}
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

  const inUse = ready.pops.filter((pop) => !pop.archivedAt);
  const archived = ready.pops.filter((pop) => pop.archivedAt);
  const words = search.trim().toLocaleLowerCase("pt-BR");
  const listed = (view === "use" ? inUse : archived).filter(
    (pop) => !words || pop.name.toLocaleLowerCase("pt-BR").includes(words),
  );
  const actName = (slug: string) => ready.acts.find((act) => act.slug === slug)?.name ?? slug;
  const startNew = () => setDraft({ popId: null, name: "", trigger: "deadline", acts: [], steps: [stepDraft()] });
  const edit = (pop: Pop) =>
    setDraft({ popId: pop.id, name: pop.name, trigger: pop.trigger, acts: pop.acts, steps: pop.steps.map(stepDraft) });

  const tile = (
    key: string,
    tone: TileTone,
    icon: React.ReactNode,
    title: string,
    who: string,
    lines: { left: string; right: React.ReactNode }[],
  ) => (
    <Card key={key} component="section" aria-labelledby={`pops-tile-${key}`} className="h-full">
      <CardContent className="flex flex-col gap-2">
        <Box className="flex items-center gap-3">
          <Box
            aria-hidden
            className={`flex h-9 w-9 items-center justify-center rounded-xl ${TILE_TONE[tone].bg} ${TILE_TONE[tone].text}`}
          >
            {icon}
          </Box>
          <Typography id={`pops-tile-${key}`} variant="subtitle2" component="h3" className="mb-0 flex-1">
            {title}
          </Typography>
          <Typography variant="body2" className="text-text-secondary">
            {who}
          </Typography>
        </Box>
        {lines.map((line) => (
          <Box key={line.left} className="border-grey-100 flex justify-between gap-3 border-t pt-1.5">
            <Typography variant="body2">{line.left}</Typography>
            <Typography variant="body2" className="text-text-secondary text-right">
              {line.right}
            </Typography>
          </Box>
        ))}
      </CardContent>
    </Card>
  );

  const byAct = ready.acts.map((act) => ({
    act,
    pop: inUse.find((pop) => pop.trigger === "deadline" && pop.acts.includes(act.slug)) ?? null,
  }));
  const actsWithPop = byAct.filter((item) => item.pop);
  const single = (trigger: PopTrigger) => inUse.find((pop) => pop.trigger === trigger) ?? null;

  return (
    <Box className="flex flex-col gap-6">
      <PageHeader
        title={t("pops-title")}
        crumbs={crumbs}
        description={t("pops-description")}
        action={
          ready.canEdit && ready.pops.length > 0 ? (
            <Button variant="contained" onClick={startNew}>
              {t("pops-new")}
            </Button>
          ) : undefined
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

      <Box component="section" aria-labelledby="pops-pull" className="flex flex-col gap-3">
        <Typography id="pops-pull" variant="h5" component="h2" className="mb-0">
          {t("pops-pull-title")}
        </Typography>
        <Box className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(18rem, 1fr))" }}>
          {tile(
            "deadline",
            "accent-3",
            <NiCalendarClock size="medium" />,
            t("pops-trigger-deadline"),
            t("pops-pull-deadline-who"),
            actsWithPop.length > 0
              ? [
                  ...actsWithPop.slice(0, 5).map((item) => ({ left: item.act.name, right: item.pop?.name ?? "" })),
                  ...(byAct.length > actsWithPop.length
                    ? [
                        {
                          left: t("pops-pull-acts-without", { count: byAct.length - actsWithPop.length }),
                          right: <StatusChip tone="neutral" label={t("pops-none")} />,
                        },
                      ]
                    : []),
                ]
              : [{ left: t("pops-pull-no-deadline"), right: <StatusChip tone="neutral" label={t("pops-none")} /> }],
          )}
          {tile(
            "case",
            "secondary",
            <NiFolder size="medium" />,
            t("pops-trigger-case-opened"),
            t("pops-pull-case-who"),
            [
              {
                left: t("pops-pull-every-case"),
                right: single("case_opened")?.name ?? <StatusChip tone="neutral" label={t("pops-none")} />,
              },
            ],
          )}
          {tile("team", "accent-1", <NiUsers size="medium" />, t("pops-pull-team"), t("pops-pull-team-who"), [
            {
              left: t("pops-trigger-admission"),
              right: single("admission")?.name ?? <StatusChip tone="neutral" label={t("pops-none")} />,
            },
            {
              left: t("pops-trigger-exit"),
              right: single("exit")?.name ?? <StatusChip tone="neutral" label={t("pops-none")} />,
            },
          ])}
          {tile("hand", "primary", <NiPlus size="medium" />, t("pops-trigger-manual"), t("pops-pull-hand-who"), [
            { left: t("pops-pull-any"), right: t("pops-pull-apply") },
          ])}
        </Box>
      </Box>

      {ready.pops.length === 0 ? (
        <EmptyState
          illustration={<IllustrationConfigure />}
          title={t("pops-empty-title")}
          description={t("pops-empty-body")}
          action={ready.canEdit ? { label: t("pops-new"), onClick: startNew } : undefined}
        />
      ) : (
        <>
          <ListBar
            label={t("pops-list-label")}
            viewsTitle={t("list-views-title")}
            views={[
              { key: "use", label: t("pops-view-use"), count: String(inUse.length), group: t("list-views-title") },
              {
                key: "archived",
                label: t("pops-view-archived"),
                count: String(archived.length),
                group: t("list-views-title"),
              },
            ]}
            view={view}
            onView={(key) => setView(key === "archived" ? "archived" : "use")}
            search={{ label: t("pops-search"), placeholder: t("list-bar-search"), value: search, onChange: setSearch }}
          />
          <Card component="section" aria-label={t("pops-list-label")}>
            <CardContent className="flex flex-col">
              {listed.length === 0 ? (
                <Typography variant="body2" className="text-text-secondary py-4">
                  {t("pops-list-none")}
                </Typography>
              ) : (
                listed.map((pop) => (
                  <Box key={pop.id} className="border-grey-100 flex items-center gap-3 border-t py-3 first:border-t-0">
                    <Box className="min-w-0 flex-1">
                      <Button
                        variant="text"
                        className="-ml-2 justify-start text-left font-semibold"
                        onClick={() => edit(pop)}
                        disabled={Boolean(pop.archivedAt)}
                      >
                        {pop.name}
                      </Button>
                      <Typography variant="body2" className="text-text-secondary">
                        {[
                          pop.trigger === "deadline" ? pop.acts.map(actName).join(", ") : t(TRIGGER_KEY[pop.trigger]),
                          t("pops-tasks-count", { count: pop.steps.length }),
                          pop.cases > 0 ? t("pops-used-in", { count: pop.cases }) : null,
                          pop.archivedAt && pop.archiveReason
                            ? t("pops-archived-why", { reason: pop.archiveReason })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Typography>
                    </Box>
                    {ready.canEdit && !pop.archivedAt ? (
                      <QuickActions
                        label={t("pops-actions", { name: pop.name })}
                        actions={[
                          { key: "edit", label: t("pops-edit"), onClick: () => edit(pop) },
                          {
                            key: "archive",
                            label: pop.runs > 0 ? t("pops-archive") : t("pops-delete"),
                            onClick: () => setArchiving(pop),
                          },
                        ]}
                      />
                    ) : null}
                  </Box>
                ))
              )}
            </CardContent>
          </Card>
        </>
      )}

      {draft ? (
        <PopPanel
          draft={draft}
          acts={ready.acts}
          people={ready.people}
          editable={ready.canEdit}
          onChange={setDraft}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDraft(null);
            setNotice(t("pops-saved"));
            refresh();
          }}
        />
      ) : null}

      {archiving ? (
        <ConfirmActionDialog
          title={
            archiving.runs > 0
              ? t("pops-archive-title", { name: archiving.name })
              : t("pops-delete-title", { name: archiving.name })
          }
          consequences={[archiving.runs > 0 ? t("pops-archive-consequence") : t("pops-delete-consequence")]}
          stays={[t("pops-archive-stays")]}
          staysTitle={t("pops-archive-stays-title")}
          requireReason={archiving.runs > 0}
          reasonLabel={t("pops-archive-reason")}
          reasonMinLength={3}
          confirmLabel={archiving.runs > 0 ? t("pops-archive") : t("pops-delete")}
          onClose={() => setArchiving(null)}
          cancelLabel={t("task-cancel")}
          busyLabel={t("cases-working")}
          reasonHelp={t("pops-archive-reason-help")}
          onConfirm={async (reason) => {
            const result = await archivePop({ popId: archiving.id, reason: reason || null });
            if (!result.ok) return t(ERROR_KEY[result.code] ?? "task-error-failed");
            setArchiving(null);
            setNotice(result.code === "archived" ? t("pops-archived") : t("pops-deleted"));
            refresh();
            return null;
          }}
        />
      ) : null}
    </Box>
  );
}

/** Why ONE could not read the firm's written procedure, as its slot says it; the POP stays to be written by hand. */
const POP_READ_FAILED: Record<string, string> = {
  not_allowed: "pops-doc-failed-not-allowed",
  type_not_allowed: "pops-doc-failed-type",
  unsupported_type: "pops-doc-failed-type",
  too_large: "pops-doc-failed-large",
  unreadable: "pops-doc-failed-unreadable",
};

/** The editor of a POP: its name, what pulls it, and its tasks, each with when and who. */
function PopPanel({
  draft,
  acts,
  people,
  editable,
  onChange,
  onClose,
  onSaved,
}: {
  draft: Draft;
  acts: { slug: string; name: string }[];
  people: { id: string; name: string }[];
  editable: boolean;
  onChange: (draft: Draft) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("product");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [slot, setSlot] = useState<SlotState>({ kind: "empty" });
  const [fileName, setFileName] = useState<string | null>(null);
  // Closing a POP with unsaved steps (typed, or read by ONE from a document) asks first: an Escape in a step's
  // person field had closed the whole panel and lost a POP read from the firm's procedure (2026-12-04).
  const guard = useUnsavedGuard(draft, onClose, { busy, active: editable });
  const close = guard.close;
  // A new POP starts from the firm's own written procedure, when it has one: ONE drafts it, the person checks it.
  const readDocument = async (file: File) => {
    setFileName(file.name);
    setSlot({ kind: "reading" });
    const mime = mimeOf(file);
    const started = await startPopUpload({ name: file.name, mime, bytes: file.size });
    if (!started.ok)
      return setSlot({ kind: "failed", sentence: t(POP_READ_FAILED[started.code] ?? "pops-doc-failed") });
    const uploaded = await uploadToSignedUrl({
      storagePath: started.storagePath,
      uploadToken: started.uploadToken,
      file,
      contentType: mime,
    });
    if (!uploaded) return setSlot({ kind: "failed", sentence: t("pops-doc-failed") });
    const answer = await readPopDocument({ fileId: started.fileId });
    if (!answer.ok) return setSlot({ kind: "failed", sentence: t(POP_READ_FAILED[answer.code] ?? "pops-doc-failed") });
    const read = answer.read;
    if (!read.isProcedure || read.steps.length === 0) {
      return setSlot({ kind: "read", tone: "attention", sentence: t("pops-doc-not-procedure") });
    }
    onChange({
      ...draft,
      name: draft.name.trim() ? draft.name : read.name,
      trigger: read.trigger,
      acts: read.trigger === "deadline" ? draft.acts : [],
      steps: read.steps.map(stepDraft),
    });
    setSlot({
      kind: "read",
      tone: read.note || read.trigger === "deadline" ? "attention" : "positive",
      sentence: [
        t("pops-doc-read", { count: read.steps.length }),
        read.trigger === "deadline" ? t("pops-doc-acts") : null,
        read.note || null,
      ]
        .filter(Boolean)
        .join(" "),
    });
  };
  const setStep = (index: number, patch: Partial<StepDraft>) =>
    onChange({ ...draft, steps: draft.steps.map((step, at) => (at === index ? { ...step, ...patch } : step)) });
  const moveStep = (index: number, by: number) => {
    const steps = [...draft.steps];
    const [item] = steps.splice(index, 1);
    if (!item) return;
    steps.splice(Math.min(Math.max(index + by, 0), steps.length), 0, item);
    onChange({ ...draft, steps: steps.map((step) => ({ ...step, after: "" })) });
  };
  const save = async () => {
    setBusy(true);
    try {
      const result = await savePop({
        popId: draft.popId,
        name: draft.name,
        trigger: draft.trigger,
        acts: draft.trigger === "deadline" ? draft.acts : [],
        steps: draft.steps.map(stepOf),
      });
      if (result.ok) onSaved();
      else setProblem(t(ERROR_KEY[result.code] ?? "task-error-failed"));
    } finally {
      setBusy(false);
    }
  };
  const whoOptions: PopWho[] =
    draft.trigger === "deadline"
      ? ["responsible", "case_lawyer", "function", "person", "applier", "one"]
      : ["responsible", "function", "person", "applier"];
  return (
    <SidePanel
      open
      wide
      onClose={close}
      closeLabel={t("task-panel-close")}
      title={draft.popId ? draft.name || t("pops-panel-title") : t("pops-new")}
      description={draft.popId ? t("pops-panel-changes") : t("pops-panel-new")}
      icon={<NiListCheck size="medium" />}
      busy={busy}
      actions={
        <>
          <Button variant="contained" disabled={busy || !editable} onClick={() => void save()}>
            {t("pops-save")}
          </Button>
          <Button variant="text" color="grey" disabled={busy} onClick={close}>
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
      {!draft.popId && editable ? (
        <Box component="ul" className="m-0 flex list-none flex-col gap-2 p-0">
          <DocumentSlot
            id="pops-document"
            icon={<NiDocumentFull size="medium" className={TILE_TONE.primary.text} />}
            title={t("pops-doc-slot")}
            hint={t("pops-doc-slot-hint")}
            state={slot}
            fileName={fileName}
            primary={slot.kind === "empty"}
            disabled={busy}
            labels={{
              send: t("prefill-send"),
              again: t("prefill-again"),
              sending: t("prefill-sending"),
              reading: t("prefill-reading"),
              read: t("prefill-read"),
              failed: t("prefill-failed"),
            }}
            onFile={(picked) => void readDocument(picked)}
          />
          {slot.kind === "empty" ? <StateLine tone="info">{t("pops-doc-or-hand")}</StateLine> : null}
        </Box>
      ) : null}
      <TextField
        label={t("pops-field-name")}
        value={draft.name}
        onChange={(event) => onChange({ ...draft, name: event.target.value })}
        slotProps={{ htmlInput: { maxLength: 80 } }}
        fullWidth
        disabled={!editable}
      />
      <FormControl fullWidth disabled={!editable}>
        <InputLabel id="pops-trigger">{t("pops-field-trigger")}</InputLabel>
        <Select
          labelId="pops-trigger"
          label={t("pops-field-trigger")}
          value={draft.trigger}
          onChange={(event) =>
            onChange({
              ...draft,
              trigger: event.target.value as PopTrigger,
              steps: draft.steps.map((step) => {
                const trigger = event.target.value as PopTrigger;
                const who = trigger !== "deadline" && (step.who === "one" || step.who === "case_lawyer");
                const back = !countsBack(trigger) && step.direction === "-";
                return who || back
                  ? {
                      ...step,
                      ...(who ? { who: "responsible" as const } : {}),
                      ...(back ? { direction: "+" as const } : {}),
                    }
                  : step;
              }),
            })
          }
        >
          {(Object.keys(TRIGGER_KEY) as PopTrigger[]).map((trigger) => (
            <MenuItem key={trigger} value={trigger}>
              {t(TRIGGER_KEY[trigger])}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      {draft.trigger === "deadline" ? (
        <Autocomplete
          multiple
          options={acts}
          value={acts.filter((act) => draft.acts.includes(act.slug))}
          onChange={(_, value) => onChange({ ...draft, acts: value.map((act) => act.slug) })}
          getOptionLabel={(option) => option.name}
          isOptionEqualToValue={(a, b) => a.slug === b.slug}
          disabled={!editable}
          renderInput={(params) => (
            <TextField {...params} label={t("pops-field-acts")} helperText={t("pops-field-acts-help")} />
          )}
        />
      ) : null}

      <Typography variant="subtitle2" component="h3" className="mb-0">
        {t("pops-steps-title")}
      </Typography>
      <Typography variant="body2" className="text-text-secondary">
        {draft.trigger === "deadline"
          ? t("pops-steps-help-deadline")
          : countsBack(draft.trigger)
            ? t("pops-steps-help-event")
            : t("pops-steps-help-now")}
      </Typography>
      {draft.steps.map((step, index) => (
        <Box key={index} className="border-grey-100 flex flex-col gap-3 rounded-xl border p-3">
          <Box className="flex items-center gap-2">
            <Box className="bg-primary text-text-contrast flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold">
              {index + 1}
            </Box>
            <TextField
              size="small"
              label={t("pops-step-title")}
              value={step.title}
              onChange={(event) => setStep(index, { title: event.target.value })}
              slotProps={{ htmlInput: { maxLength: 160 } }}
              className="flex-1"
              disabled={!editable}
            />
          </Box>
          <Box className="grid items-center gap-2 sm:grid-cols-[9rem_6rem_auto]">
            <Select
              size="small"
              value={step.direction}
              aria-label={t("pops-step-direction", { step: index + 1 })}
              onChange={(event) => setStep(index, { direction: event.target.value === "-" ? "-" : "+" })}
              disabled={!editable}
            >
              <MenuItem value="+">{t("pops-step-after")}</MenuItem>
              {/* A case opened or a POP applied by hand has no day ahead to count back from. */}
              {countsBack(draft.trigger) || step.direction === "-" ? (
                <MenuItem value="-">{t("pops-step-before")}</MenuItem>
              ) : null}
            </Select>
            <TextField
              size="small"
              type="number"
              label={t("pops-step-days")}
              value={step.days}
              onChange={(event) => setStep(index, { days: event.target.value.replace(/\D/g, "").slice(0, 3) })}
              slotProps={{ htmlInput: { min: 0, max: 365 } }}
              disabled={!editable}
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={step.business}
                  onChange={(event) => setStep(index, { business: event.target.checked })}
                />
              }
              label={t("pops-step-business")}
              disabled={!editable}
            />
          </Box>
          <Box className="grid gap-2 sm:grid-cols-2">
            <Select
              size="small"
              value={step.who}
              aria-label={t("pops-step-who", { step: index + 1 })}
              onChange={(event) => setStep(index, { who: event.target.value as PopWho })}
              disabled={!editable}
            >
              {whoOptions.map((who) => (
                <MenuItem key={who} value={who}>
                  {t(WHO_KEY[who])}
                </MenuItem>
              ))}
            </Select>
            {step.who === "function" ? (
              <Select
                size="small"
                value={step.fn}
                aria-label={t("pops-step-function", { step: index + 1 })}
                onChange={(event) => setStep(index, { fn: event.target.value as FirmFunction })}
                disabled={!editable}
              >
                {FIRM_FUNCTIONS.map((fn) => (
                  <MenuItem key={fn} value={fn}>
                    {t(`team-function-${fn}`)}
                  </MenuItem>
                ))}
              </Select>
            ) : step.who === "person" ? (
              <Select
                size="small"
                value={step.user}
                displayEmpty
                aria-label={t("pops-step-person", { step: index + 1 })}
                onChange={(event) => setStep(index, { user: String(event.target.value) })}
                disabled={!editable}
              >
                <MenuItem value="">{t("pops-step-choose-person")}</MenuItem>
                {people.map((person) => (
                  <MenuItem key={person.id} value={person.id}>
                    {person.name}
                  </MenuItem>
                ))}
              </Select>
            ) : step.who === "one" ? (
              <Typography variant="body2" className="text-text-secondary self-center">
                {t("pops-step-one-help")}
              </Typography>
            ) : (
              <Box />
            )}
          </Box>
          <TextField
            size="small"
            label={t("pops-step-checklist")}
            helperText={t("task-field-checklist-help")}
            value={step.checklist}
            onChange={(event) => setStep(index, { checklist: event.target.value })}
            multiline
            minRows={1}
            disabled={!editable}
          />
          {index > 0 ? (
            <Select
              size="small"
              value={step.after}
              displayEmpty
              aria-label={t("pops-step-after-task", { step: index + 1 })}
              onChange={(event) => setStep(index, { after: String(event.target.value) })}
              disabled={!editable}
            >
              <MenuItem value="">{t("pops-step-no-wait")}</MenuItem>
              {draft.steps.slice(0, index).map((previous, at) => (
                <MenuItem key={at} value={String(at + 1)}>
                  {t("pops-step-waits", { step: at + 1, title: previous.title || t("pops-step-untitled") })}
                </MenuItem>
              ))}
            </Select>
          ) : null}
          {editable ? (
            <Box className="flex gap-1">
              <Button size="small" color="grey" disabled={index === 0} onClick={() => moveStep(index, -1)}>
                {t("tasks-columns-up")}
              </Button>
              <Button
                size="small"
                color="grey"
                disabled={index === draft.steps.length - 1}
                onClick={() => moveStep(index, 1)}
              >
                {t("tasks-columns-down")}
              </Button>
              <Button
                size="small"
                color="grey"
                disabled={draft.steps.length <= 1}
                onClick={() =>
                  onChange({
                    ...draft,
                    steps: draft.steps.filter((_, at) => at !== index).map((item) => ({ ...item, after: "" })),
                  })
                }
              >
                {t("pops-step-remove")}
              </Button>
            </Box>
          ) : null}
        </Box>
      ))}
      {editable && draft.steps.length < 30 ? (
        <Box>
          <Button variant="text" onClick={() => onChange({ ...draft, steps: [...draft.steps, stepDraft()] })}>
            {t("pops-step-add")}
          </Button>
        </Box>
      ) : null}
      {guard.dialog}
    </SidePanel>
  );
}
