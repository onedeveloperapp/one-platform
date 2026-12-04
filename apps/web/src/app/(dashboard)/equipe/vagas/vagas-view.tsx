"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useSnackbar } from "notistack";
import { useEffect, useMemo, useState } from "react";

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControlLabel,
  Grid,
  MenuItem,
  TextField,
  Typography,
} from "@mui/material";

import Board, { type BoardCard, type BoardColumn } from "@/components/product/board";
import CardTitle from "@/components/product/card-title";
import ConfirmActionDialog from "@/components/product/confirm-action-dialog";
import EmptyState from "@/components/product/empty-state";
import { PhoneField } from "@/components/product/fields";
import PageHeader from "@/components/product/page-header";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import StatusChip from "@/components/product/status-chip";
import { useUnsavedGuard } from "@/components/product/unsaved-guard";
import EquipeTabs, { type EquipeTab } from "@/components/team/equipe-tabs";
import IllustrationAccounts from "@/icons/illustrations/illustration-accounts";
import NiBriefcase from "@/icons/nexture/ni-briefcase";
import NiUsers from "@/icons/nexture/ni-users";
import { mimeOf, uploadToSignedUrl } from "@/lib/files/browser-upload";
import {
  CANDIDATE_STAGES,
  type CandidateCard,
  type CandidateDetail,
  type CandidateStage,
  criteriaProblems,
  type HiringData,
  maskedPhone,
  type Vacancy,
} from "@/lib/team/hiring";
import {
  addCandidate,
  closeVacancy,
  commentCandidate,
  correctCandidateMark,
  leaveTalentBank,
  moveCandidate,
  openResume,
  publishVacancy,
  readCandidateDetail,
  saveVacancy,
  startHiringUpload,
} from "@/lib/team/hiring-actions";
import { TEAM_BONDS, type TeamBond } from "@/lib/team/people";
import { onlyDigits } from "@flyee/fields";

export type VagasState =
  | {
      kind: "ready";
      data: HiringData;
      chosen: string | null;
      tabs: EquipeTab[];
      costCenters: { id: string; name: string }[];
      me: string;
    }
  | { kind: "no-firm" }
  | { kind: "unavailable" }
  | { kind: "error" };

const day = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(
        new Date(value),
      )
    : "";

const ERROR_KEY: Record<string, string> = {
  not_allowed: "vagas-error-not-allowed",
  support_visit: "vagas-error-support",
  protected_criterion: "vagas-error-protected",
  vacancy_closed: "vagas-error-closed",
  vacancy_not_open: "vagas-error-not-open",
  already_applied: "vagas-error-already",
  not_in_bank: "vagas-error-not-in-bank",
};
const errorText = (t: (key: string) => string, code: string) => t(ERROR_KEY[code] ?? "vagas-error-failed");

/** The words of a field the database refused, by the field it named. */
const FIELD_ERROR_KEY: Record<string, string> = {
  title: "vagas-field-error-title",
  about: "vagas-field-error-about",
  bond: "vagas-field-error-bond",
  cost_center_id: "vagas-field-error-cost_center_id",
  criteria: "vagas-field-error-criteria",
  interviewers: "vagas-field-error-interviewers",
  name: "vagas-field-error-name",
  email: "vagas-field-error-email",
  phone: "vagas-field-error-phone",
  file: "vagas-field-error-file",
  source: "vagas-field-error-source",
  candidate_id: "vagas-field-error-candidate_id",
};
const fieldErrorText = (t: (key: string) => string, field: string) => t(FIELD_ERROR_KEY[field] ?? "vagas-error-failed");

/** The line of each kind of the candidate's history. */
const EVENT_KEY: Record<string, string> = {
  applied: "vagas-event-applied",
  added: "vagas-event-added",
  read: "vagas-event-read",
  moved: "vagas-event-moved",
  mark_corrected: "vagas-event-mark_corrected",
  not_followed: "vagas-event-not_followed",
  bank_left: "vagas-event-bank_left",
  bank_reused: "vagas-event-bank_reused",
  resume: "vagas-event-resume",
};

/** The line of an event: who came by WhatsApp was added by ONE's attendance, with no person to name. */
const eventKey = (event: { kind: string; data: Record<string, unknown> }) =>
  event.kind === "added" && event.data.source === "whatsapp"
    ? "vagas-event-added-whatsapp"
    : (EVENT_KEY[event.kind] ?? "vagas-event-added");

/** The tint of a criterion's mark on a card: met, not met, or not informed; the number is the criterion's. */
const MARK_TONE: Record<"met" | "unmet" | "unknown", string> = {
  met: "bg-success/15 text-success border-success/30",
  unmet: "bg-grey-100 text-text-secondary border-grey-200",
  unknown: "bg-transparent text-text-secondary border-grey-300 border-dashed",
};

/**
 * Equipe, the vacancies (M7 item L, the owner's canvas of 2026-12-03; migration 0324): the vacancy with its
 * criteria, the board of its candidates (the same board as the tasks'), each candidate with each criterion met, not
 * met or not informed by its number, never a score nor an order, the cards in the order they arrived; only a person
 * moves a candidate. Who manages the firm and the partners see every vacancy and the talent bank; an interviewer only
 * the vacancy they interview for.
 */
export default function VagasView({ state }: { state: VagasState }) {
  const t = useTranslations("product");
  const router = useRouter();
  const { enqueueSnackbar } = useSnackbar();
  const [editing, setEditing] = useState<Vacancy | "new" | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState(false);
  const [banking, setBanking] = useState(false);
  const [busy, setBusy] = useState(false);
  const refresh = () => router.refresh();

  const header = (
    <PageHeader
      title={t("equipe-title")}
      crumbs={[
        { label: t("settings-home"), href: "/inicio" },
        { label: t("equipe-title"), href: "/equipe" },
        { label: t("equipe-tab-vagas") },
      ]}
    />
  );
  if (state.kind !== "ready") {
    return (
      <Grid container spacing={5}>
        <Grid size={12}>{header}</Grid>
        <Grid size={12}>
          <Alert
            severity={state.kind === "error" ? "error" : "info"}
            className="neutral bg-background-paper/60!"
            action={
              state.kind === "error" ? (
                <Button color="inherit" size="small" onClick={refresh}>
                  {t("team-retry")}
                </Button>
              ) : undefined
            }
          >
            {state.kind === "error" ? t("vagas-load-error") : t("settings-unavailable")}
          </Alert>
        </Grid>
      </Grid>
    );
  }

  const { data } = state;
  const vacancy = data.vacancies.find((item) => item.id === state.chosen) ?? null;
  const manages = data.manages;

  const pick = (id: string) => router.push(`/equipe/vagas?vaga=${id}`);

  const publish = async (target: Vacancy) => {
    setBusy(true);
    try {
      const result = await publishVacancy({ vacancyId: target.id });
      if (!result.ok) return enqueueSnackbar(errorText(t, result.code), { variant: "error" });
      if (result.link) await navigator.clipboard.writeText(result.link).catch(() => undefined);
      enqueueSnackbar(t("vagas-published"), { variant: "success" });
      refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Grid container spacing={5}>
      <Grid size={12} className="flex flex-col gap-4">
        {header}
        <EquipeTabs tab="vagas" available={state.tabs} />
      </Grid>

      <Grid size={12} className="flex flex-wrap items-center gap-3">
        {data.vacancies.length > 0 ? (
          <TextField
            select
            size="small"
            label={t("vagas-pick")}
            value={vacancy?.id ?? ""}
            onChange={(event) => pick(event.target.value)}
            className="min-w-64"
          >
            {data.vacancies.map((item) => (
              <MenuItem key={item.id} value={item.id}>
                {item.title} · {t(`vagas-status-${item.status}`)}
              </MenuItem>
            ))}
          </TextField>
        ) : null}
        <Box className="grow" />
        {manages && data.bank ? (
          <Button variant="text" color="grey" onClick={() => setBanking(true)}>
            {t("vagas-bank", { count: data.bank.length })}
          </Button>
        ) : null}
        {/* With no vacancy the empty state carries "Nova vaga": one button, not two. */}
        {manages && data.vacancies.length > 0 ? (
          <Button variant="contained" onClick={() => setEditing("new")}>
            {t("vagas-new")}
          </Button>
        ) : null}
      </Grid>

      {!vacancy ? (
        <Grid size={12}>
          <Card>
            <CardContent>
              <EmptyState
                illustration={<IllustrationAccounts />}
                layout="row"
                framed={false}
                title={manages ? t("vagas-empty-title") : t("vagas-empty-interviewer-title")}
                description={manages ? t("vagas-empty-body") : t("vagas-empty-interviewer-body")}
                action={manages ? { label: t("vagas-new"), onClick: () => setEditing("new") } : undefined}
              />
            </CardContent>
          </Card>
        </Grid>
      ) : (
        <>
          <Grid size={12}>
            <Card component="section" aria-labelledby="vaga-title">
              <CardContent className="flex flex-col gap-4">
                <CardTitle
                  id="vaga-title"
                  icon={<NiBriefcase size="medium" />}
                  tone="primary"
                  title={vacancy.title}
                  description={t("vagas-info")}
                  chip={
                    <StatusChip
                      label={t(`vagas-status-${vacancy.status}`)}
                      tone={
                        vacancy.status === "open" ? "positive" : vacancy.status === "draft" ? "attention" : "neutral"
                      }
                    />
                  }
                />
                <Typography variant="body2" className="text-text-secondary">
                  {[
                    vacancy.openedAt ? t("vagas-since", { day: day(vacancy.openedAt) }) : null,
                    vacancy.costCenter,
                    t("vagas-candidates", { count: vacancy.candidates.length }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Typography>
                {vacancy.criteria.length > 0 ? (
                  <Box className="flex flex-wrap items-center gap-2">
                    <Typography variant="body2" className="font-semibold">
                      {t("vagas-criteria")}
                    </Typography>
                    {vacancy.criteria.map((criterion) => (
                      <StatusChip key={criterion.id} label={`${criterion.position} ${criterion.text}`} tone="neutral" />
                    ))}
                  </Box>
                ) : (
                  <StateLine tone="attention">{t("vagas-no-criteria")}</StateLine>
                )}
                {vacancy.status === "draft" && manages ? (
                  <StateLine
                    tone="attention"
                    action={
                      <Button size="small" variant="text" disabled={busy} onClick={() => void publish(vacancy)}>
                        {t("vagas-publish")}
                      </Button>
                    }
                  >
                    {t("vagas-draft-line")}
                  </StateLine>
                ) : null}
                {manages ? (
                  <Box className="flex flex-wrap gap-2">
                    {vacancy.status !== "closed" ? (
                      <Button variant="outlined" color="grey" size="small" onClick={() => setEditing(vacancy)}>
                        {t("vagas-edit")}
                      </Button>
                    ) : null}
                    {vacancy.status === "open" ? (
                      <>
                        {vacancy.token ? (
                          <Button
                            variant="outlined"
                            color="grey"
                            size="small"
                            onClick={async () => {
                              await navigator.clipboard
                                .writeText(`${window.location.origin}/vaga/${vacancy.token}`)
                                .then(() => enqueueSnackbar(t("vagas-link-copied"), { variant: "success" }))
                                .catch(() => enqueueSnackbar(t("vagas-error-failed"), { variant: "error" }));
                            }}
                          >
                            {t("vagas-copy-link")}
                          </Button>
                        ) : null}
                        <Button variant="outlined" color="grey" size="small" onClick={() => setAdding(true)}>
                          {t("vagas-add-candidate")}
                        </Button>
                        <Button variant="text" color="grey" size="small" onClick={() => setClosing(true)}>
                          {t("vagas-close")}
                        </Button>
                      </>
                    ) : null}
                  </Box>
                ) : null}
              </CardContent>
            </Card>
          </Grid>

          <Grid size={12}>
            <CandidateBoard
              vacancy={vacancy}
              onOpen={(id) => setOpened(id)}
              onMoved={(said) => {
                enqueueSnackbar(said, { variant: "success" });
                refresh();
              }}
              onFailed={(code) => enqueueSnackbar(errorText(t, code), { variant: "error" })}
            />
            {/* The legend's chips carry no number: "1, 2, 3" read as three criteria of a vacancy with two. */}
            <Box className="mt-2 flex flex-wrap items-center gap-3">
              <MarkChip position={1} state="met" sample />
              <Typography variant="caption">{t("vagas-legend-met")}</Typography>
              <MarkChip position={2} state="unmet" sample />
              <Typography variant="caption">{t("vagas-legend-unmet")}</Typography>
              <MarkChip position={3} state="unknown" sample />
              <Typography variant="caption">{t("vagas-legend-unknown")}</Typography>
              <Typography variant="caption" className="text-text-secondary">
                {t("vagas-legend-order")}
              </Typography>
            </Box>
          </Grid>
        </>
      )}

      {editing ? (
        <VacancyPanel
          vacancy={editing === "new" ? null : editing}
          people={data.people}
          costCenters={state.costCenters}
          onClose={() => setEditing(null)}
          onSaved={(said, id) => {
            setEditing(null);
            enqueueSnackbar(said, { variant: "success" });
            if (id) router.push(`/equipe/vagas?vaga=${id}`);
            else refresh();
          }}
        />
      ) : null}
      {opened ? (
        <CandidatePanel
          candidateId={opened}
          onClose={() => setOpened(null)}
          onChanged={(said) => {
            enqueueSnackbar(said, { variant: "success" });
            refresh();
          }}
        />
      ) : null}
      {adding && vacancy ? (
        <AddCandidatePanel
          vacancy={vacancy}
          onClose={() => setAdding(false)}
          onAdded={(said) => {
            setAdding(false);
            enqueueSnackbar(said, { variant: "success" });
            refresh();
          }}
        />
      ) : null}
      {closing && vacancy ? (
        <ConfirmActionDialog
          requireReason={false}
          title={t("vagas-close-title", { title: vacancy.title })}
          consequences={[t("vagas-close-does-1"), t("vagas-close-does-2")]}
          staysTitle={t("vagas-close-stays-title")}
          stays={[t("vagas-close-stays")]}
          confirmLabel={t("vagas-close")}
          cancelLabel={t("equipe-cancel")}
          busyLabel={t("equipe-working")}
          onConfirm={async () => {
            const result = await closeVacancy({ vacancyId: vacancy.id });
            if (!result.ok) return errorText(t, result.code);
            enqueueSnackbar(t("vagas-closed", { removed: result.removed ?? 0, kept: result.kept ?? 0 }), {
              variant: "success",
            });
            refresh();
            return null;
          }}
          onClose={() => setClosing(false)}
        />
      ) : null}
      {banking && data.bank ? (
        <BankPanel
          bank={data.bank}
          vacancy={vacancy && vacancy.status === "open" ? vacancy : null}
          onClose={() => setBanking(false)}
          onChanged={(said) => {
            enqueueSnackbar(said, { variant: "success" });
            refresh();
          }}
        />
      ) : null}
    </Grid>
  );
}

/** A criterion's mark on a card: its number, in the tint of its state; the words say the state to assistive technology. */
function MarkChip({
  position,
  state,
  sample = false,
}: {
  position: number;
  state: "met" | "unmet" | "unknown";
  /** The legend's own chip: its colour only, read by the words beside it. */
  sample?: boolean;
}) {
  const t = useTranslations("product");
  if (sample) {
    return (
      <Box
        component="span"
        aria-hidden
        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md border px-1 ${MARK_TONE[state]}`}
      />
    );
  }
  return (
    <Box
      component="span"
      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md border px-1 text-xs font-semibold ${MARK_TONE[state]}`}
      aria-label={t(`vagas-mark-aria-${state}`, { position })}
      title={t(`vagas-mark-aria-${state}`, { position })}
    >
      {position}
    </Box>
  );
}

/** The candidates of a vacancy on the shared board: the columns of the selection, the cards in the order they came. */
function CandidateBoard({
  vacancy,
  onOpen,
  onMoved,
  onFailed,
}: {
  vacancy: Vacancy;
  onOpen: (id: string) => void;
  onMoved: (said: string) => void;
  onFailed: (code: string) => void;
}) {
  const t = useTranslations("product");
  const byId = useMemo(() => new Map(vacancy.candidates.map((candidate) => [candidate.id, candidate])), [vacancy]);
  const columns: BoardColumn[] = CANDIDATE_STAGES.map((stage) => ({
    id: stage,
    name: t(`vagas-stage-${stage}`),
    tone: stage === "contratado" ? "won" : "neutral",
    count: vacancy.candidates.filter((candidate) => candidate.stage === stage).length,
  }));
  const cards: BoardCard[] = vacancy.candidates.map((candidate) => ({
    id: candidate.id,
    columnId: candidate.stage,
    label: candidate.name,
    movable: vacancy.status === "open",
  }));
  return (
    <Board
      label={t("vagas-board", { title: vacancy.title })}
      columns={columns}
      cards={cards}
      disabled={vacancy.status !== "open"}
      onMove={async (move) => {
        const result = await moveCandidate({
          candidateId: move.cardId,
          stage: move.columnId as CandidateStage,
          beforeId: move.beforeId,
        });
        if (!result.ok) {
          onFailed(result.code);
          return false;
        }
        onMoved(
          t("vagas-moved", { name: byId.get(move.cardId)?.name ?? "", stage: t(`vagas-stage-${move.columnId}`) }),
        );
        return true;
      }}
      cardActions={(card) => [{ key: "open", label: t("vagas-open-candidate"), onClick: () => onOpen(card.id) }]}
      renderCard={(card) => {
        const candidate = byId.get(card.id) as CandidateCard;
        const notFollowed = candidate.notFollowed ? t("vagas-not-followed") : null;
        return (
          <Box
            component="button"
            type="button"
            onClick={() => onOpen(candidate.id)}
            className={`flex w-full cursor-pointer flex-col gap-1 border-0 bg-transparent p-0 text-left ${candidate.notFollowed ? "opacity-60" : ""}`}
          >
            <Typography variant="subtitle2" component="span">
              {candidate.name}
            </Typography>
            <Typography variant="caption" className="text-text-secondary">
              {[t(`vagas-source-${candidate.source}`), day(candidate.createdAt), notFollowed]
                .filter(Boolean)
                .join(" · ")}
            </Typography>
            {candidate.reading === "waiting" ? (
              <Typography variant="caption" className="text-accent-4">
                {t("vagas-reading")}
              </Typography>
            ) : candidate.reading === "failed" ? (
              <Typography variant="caption" className="text-text-secondary">
                {t("vagas-reading-failed")}
              </Typography>
            ) : candidate.marks.length > 0 ? (
              <Box className="flex flex-wrap gap-1">
                {candidate.marks.map((mark) => (
                  <MarkChip key={mark.position} position={mark.position} state={mark.state} />
                ))}
              </Box>
            ) : null}
          </Box>
        );
      }}
    />
  );
}

/** A vacancy in the side panel: its words, its criteria checked by the rule as they are typed, who interviews. */
function VacancyPanel({
  vacancy,
  people,
  costCenters,
  onClose,
  onSaved,
}: {
  vacancy: Vacancy | null;
  people: { id: string; name: string }[];
  costCenters: { id: string; name: string }[];
  onClose: () => void;
  onSaved: (said: string, id?: string) => void;
}) {
  const t = useTranslations("product");
  const [title, setTitle] = useState(vacancy?.title ?? "");
  const [bond, setBond] = useState<TeamBond | "">(vacancy?.bond ?? "");
  const [costCenterId, setCostCenterId] = useState(vacancy?.costCenterId ?? "");
  const [about, setAbout] = useState(vacancy?.about ?? "");
  const [criteria, setCriteria] = useState<string[]>(
    vacancy ? vacancy.criteria.map((criterion) => criterion.text) : [""],
  );
  const [interviewers, setInterviewers] = useState<string[]>(vacancy?.interviewers ?? []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const locked = vacancy !== null && vacancy.status !== "draft";
  const flagged = criteriaProblems(criteria);
  const guard = useUnsavedGuard({ title, bond, costCenterId, about, criteria, interviewers }, onClose, { busy });

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await saveVacancy({
        vacancyId: vacancy?.id ?? null,
        title: title.trim(),
        bond: bond || null,
        costCenterId: costCenterId || null,
        about: about.trim(),
        criteria,
        interviewers,
      });
      if (!result.ok) {
        setProblem(result.field ? fieldErrorText(t, result.field) : errorText(t, result.code));
        return;
      }
      onSaved(t("vagas-saved"), result.id);
    } catch {
      setProblem(t("vagas-error-failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SidePanel
      onClose={guard.close}
      closeLabel={t("equipe-close")}
      icon={<NiBriefcase size="medium" />}
      tone="primary"
      busy={busy}
      wide
      title={vacancy ? t("vagas-edit-title") : t("vagas-new")}
      description={t("vagas-panel-info")}
      onSubmit={() => {
        if (!busy && title.trim().length >= 2) void save();
      }}
      actions={
        <>
          <Button type="submit" variant="contained" disabled={busy || title.trim().length < 2}>
            {busy ? t("equipe-working") : t("equipe-save")}
          </Button>
          <Button variant="text" color="grey" onClick={guard.close} disabled={busy}>
            {t("equipe-cancel")}
          </Button>
        </>
      }
    >
      <Box className="flex flex-col gap-5">
        {problem ? (
          <Alert severity="error" className="neutral bg-background-paper/60!">
            {problem}
          </Alert>
        ) : null}
        <TextField
          label={t("vagas-field-title")}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 120 } }}
          required
        />
        <Box className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            select
            label={t("equipe-field-bond")}
            value={bond}
            onChange={(event) => setBond(event.target.value as TeamBond)}
          >
            <MenuItem value="">{t("vagas-field-bond-none")}</MenuItem>
            {TEAM_BONDS.map((option) => (
              <MenuItem key={option} value={option}>
                {t(`equipe-bond-${option}`)}
              </MenuItem>
            ))}
          </TextField>
          {costCenters.length > 0 ? (
            <TextField
              select
              label={t("equipe-field-center")}
              value={costCenterId}
              onChange={(event) => setCostCenterId(event.target.value)}
            >
              <MenuItem value="">{t("equipe-field-center-none")}</MenuItem>
              {costCenters.map((center) => (
                <MenuItem key={center.id} value={center.id}>
                  {center.name}
                </MenuItem>
              ))}
            </TextField>
          ) : null}
        </Box>
        <TextField
          label={t("vagas-field-about")}
          value={about}
          onChange={(event) => setAbout(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 2000 } }}
          multiline
          minRows={3}
        />
        <Box className="flex flex-col gap-2">
          <Typography variant="subtitle2" component="h3">
            {t("vagas-field-criteria")}
          </Typography>
          {locked ? <StateLine tone="info">{t("vagas-criteria-locked")}</StateLine> : null}
          {criteria.map((criterion, index) => {
            const found = flagged.find((item) => item.index === index);
            return (
              <Box key={index} className="flex flex-col gap-1">
                <Box className="flex items-center gap-2">
                  <Typography variant="body2" className="w-5 font-semibold">
                    {index + 1}
                  </Typography>
                  <TextField
                    size="small"
                    fullWidth
                    value={criterion}
                    disabled={locked}
                    onChange={(event) =>
                      setCriteria((current) => current.map((item, at) => (at === index ? event.target.value : item)))
                    }
                    slotProps={{
                      htmlInput: { maxLength: 160, "aria-label": t("vagas-criterion-aria", { position: index + 1 }) },
                    }}
                  />
                  {!locked ? (
                    <Button
                      variant="text"
                      color="grey"
                      size="small"
                      onClick={() => setCriteria((current) => current.filter((_, at) => at !== index))}
                    >
                      {t("vagas-criterion-remove")}
                    </Button>
                  ) : null}
                </Box>
                {found ? <StateLine tone="attention">{t(`vagas-protected-${found.factor}`)}</StateLine> : null}
              </Box>
            );
          })}
          {!locked && criteria.length < 12 ? (
            <Box>
              <Button variant="text" size="small" onClick={() => setCriteria((current) => [...current, ""])}>
                {t("vagas-criterion-add")}
              </Button>
            </Box>
          ) : null}
          {flagged.length > 0 ? <StateLine tone="attention">{t("vagas-protected-publish")}</StateLine> : null}
          <StateLine tone="info">{t("vagas-rule-note")}</StateLine>
        </Box>
        {people.length > 0 ? (
          <Box className="flex flex-col gap-1">
            <Typography variant="subtitle2" component="h3">
              {t("vagas-field-interviewers")}
            </Typography>
            {people.map((person) => (
              <FormControlLabel
                key={person.id}
                control={
                  <Checkbox
                    checked={interviewers.includes(person.id)}
                    onChange={(event) =>
                      setInterviewers((current) =>
                        event.target.checked ? [...current, person.id] : current.filter((id) => id !== person.id),
                      )
                    }
                  />
                }
                label={person.name}
              />
            ))}
          </Box>
        ) : null}
      </Box>
      {guard.dialog}
    </SidePanel>
  );
}

/** One candidate: contact, where they came from, the résumé, the talent bank, each criterion with its excerpt. */
function CandidatePanel({
  candidateId,
  onClose,
  onChanged,
}: {
  candidateId: string;
  onClose: () => void;
  onChanged: (said: string) => void;
}) {
  const t = useTranslations("product");
  const { enqueueSnackbar } = useSnackbar();
  const [detail, setDetail] = useState<CandidateDetail | null | "loading">("loading");
  const [comment, setComment] = useState("");
  const [correcting, setCorrecting] = useState<{
    id: string;
    state: "met" | "unmet" | "unknown";
    reason: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => readCandidateDetail(candidateId).then(setDetail, () => setDetail(null));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidateId]);

  const act = async (run: () => Promise<{ ok: boolean; code: string }>, said: string) => {
    setBusy(true);
    try {
      const result = await run();
      if (!result.ok) return enqueueSnackbar(errorText(t, result.code), { variant: "error" });
      onChanged(said);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const ready = detail !== "loading" && detail !== null ? detail : null;
  const next = ready ? CANDIDATE_STAGES[CANDIDATE_STAGES.indexOf(ready.stage) + 1] : undefined;

  return (
    <SidePanel
      onClose={onClose}
      closeLabel={t("equipe-close")}
      icon={<NiUsers size="medium" />}
      tone="primary"
      busy={busy}
      wide
      title={ready?.name ?? t("vagas-candidate")}
      description={ready ? `${t(`vagas-stage-${ready.stage}`)} · ${ready.vacancy ?? ""}` : undefined}
      actions={
        ready ? (
          <>
            {next && !ready.notFollowed ? (
              <Button
                variant="contained"
                disabled={busy}
                onClick={() =>
                  void act(
                    () => moveCandidate({ candidateId: ready.id, stage: next }),
                    t("vagas-moved", { name: ready.name, stage: t(`vagas-stage-${next}`) }),
                  )
                }
              >
                {t("vagas-move-next", { stage: t(`vagas-stage-${next}`) })}
              </Button>
            ) : null}
            {!ready.notFollowed ? (
              <Button
                variant="text"
                color="grey"
                disabled={busy}
                onClick={() =>
                  void act(
                    () => moveCandidate({ candidateId: ready.id, notFollowed: true }),
                    t("vagas-not-followed-done", { name: ready.name }),
                  )
                }
              >
                {t("vagas-not-follow")}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {detail === "loading" ? (
        <Typography variant="body2">{t("vagas-candidate-loading")}</Typography>
      ) : !ready ? (
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {t("vagas-candidate-error")}
        </Alert>
      ) : (
        <Box className="flex flex-col gap-5">
          <Box className="flex flex-col gap-1">
            <Typography variant="subtitle2" component="h3">
              {t("vagas-contact")}
            </Typography>
            {ready.email ? <Typography variant="body2">{ready.email}</Typography> : null}
            {maskedPhone(ready.phone) ? <Typography variant="body2">{maskedPhone(ready.phone)}</Typography> : null}
            <Typography variant="body2" className="text-text-secondary">
              {t("vagas-came", { source: t(`vagas-source-${ready.source}`), day: day(ready.createdAt) })}
            </Typography>
          </Box>
          {ready.resumeFileId ? (
            <StateLine
              tone="done"
              action={
                <Button
                  size="small"
                  variant="text"
                  onClick={async () => {
                    const link = await openResume(ready.resumeFileId as string);
                    if (link.ok) window.open(link.url, "_blank", "noopener,noreferrer");
                  }}
                >
                  {t("vagas-resume-open")}
                </Button>
              }
            >
              {t("vagas-resume")}
            </StateLine>
          ) : null}
          {ready.bankAgreedAt && !ready.bankLeftAt ? (
            <StateLine tone="done">{t("vagas-bank-agreed", { day: day(ready.bankAgreedAt) })}</StateLine>
          ) : (
            <StateLine tone="info">{t("vagas-bank-not-agreed")}</StateLine>
          )}

          <Box className="flex flex-col gap-2">
            <Typography variant="subtitle2" component="h3">
              {t("vagas-marks-title")}
            </Typography>
            {ready.reading === "waiting" ? <StateLine tone="waiting">{t("vagas-reading")}</StateLine> : null}
            {ready.reading === "failed" ? (
              <StateLine tone="attention">{t("vagas-reading-failed-long")}</StateLine>
            ) : null}
            {ready.marks.map((mark) => (
              <Box key={mark.id} className="flex flex-col gap-1">
                <StateLine
                  tone={mark.state === "met" ? "done" : mark.state === "unmet" ? "info" : "attention"}
                  action={
                    <Button
                      size="small"
                      variant="text"
                      onClick={() => setCorrecting({ id: mark.id, state: mark.state, reason: "" })}
                    >
                      {t("vagas-correct")}
                    </Button>
                  }
                >
                  {`${mark.position} ${mark.criterion}: ${t(`vagas-mark-${mark.state}`)}`}
                </StateLine>
                <Typography variant="body2" className="text-text-secondary pl-8">
                  {mark.state === "unknown" ? t("vagas-ask-in-interview") : mark.excerpt ? `"${mark.excerpt}"` : ""}
                </Typography>
                {!mark.byOne && mark.correctedReason ? (
                  <Typography variant="caption" className="text-text-secondary pl-8">
                    {t("vagas-corrected-by", { who: mark.correctedBy ?? "", reason: mark.correctedReason })}
                  </Typography>
                ) : null}
                {correcting?.id === mark.id ? (
                  <Box className="flex flex-col gap-2 pl-8">
                    <TextField
                      select
                      size="small"
                      label={t("vagas-correct-state")}
                      value={correcting.state}
                      onChange={(event) =>
                        setCorrecting({ ...correcting, state: event.target.value as "met" | "unmet" | "unknown" })
                      }
                    >
                      {(["met", "unmet", "unknown"] as const).map((state) => (
                        <MenuItem key={state} value={state}>
                          {t(`vagas-mark-${state}`)}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField
                      size="small"
                      label={t("vagas-correct-reason")}
                      value={correcting.reason}
                      onChange={(event) => setCorrecting({ ...correcting, reason: event.target.value })}
                      slotProps={{ htmlInput: { maxLength: 300 } }}
                    />
                    <Box>
                      <Button
                        size="small"
                        variant="outlined"
                        color="grey"
                        disabled={busy || correcting.reason.trim().length < 3}
                        onClick={() =>
                          void act(
                            () =>
                              correctCandidateMark({
                                markId: mark.id,
                                state: correcting.state,
                                reason: correcting.reason.trim(),
                              }),
                            t("vagas-corrected"),
                          ).then(() => setCorrecting(null))
                        }
                      >
                        {t("vagas-correct-save")}
                      </Button>
                    </Box>
                  </Box>
                ) : null}
              </Box>
            ))}
            <Typography variant="caption" className="text-text-secondary">
              {t("vagas-no-photo")}
            </Typography>
          </Box>

          <Box className="flex flex-col gap-2">
            <Typography variant="subtitle2" component="h3">
              {t("vagas-comments")}
            </Typography>
            {ready.comments.length === 0 ? (
              <Typography variant="body2" className="text-text-secondary">
                {t("vagas-comments-none")}
              </Typography>
            ) : (
              ready.comments.map((item) => (
                <Box key={item.id} className="flex flex-col">
                  <Typography variant="body2">{item.body}</Typography>
                  <Typography variant="caption" className="text-text-secondary">
                    {[item.author, day(item.at)].filter(Boolean).join(" · ")}
                  </Typography>
                </Box>
              ))
            )}
            <TextField
              size="small"
              label={t("vagas-comment")}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              multiline
              minRows={2}
              slotProps={{ htmlInput: { maxLength: 4000 } }}
            />
            <Box>
              <Button
                size="small"
                variant="outlined"
                color="grey"
                disabled={busy || !comment.trim()}
                onClick={() =>
                  void act(
                    () => commentCandidate({ candidateId: ready.id, body: comment.trim() }),
                    t("vagas-commented"),
                  ).then(() => setComment(""))
                }
              >
                {t("vagas-comment-save")}
              </Button>
            </Box>
          </Box>

          <Box className="flex flex-col gap-1">
            <Typography variant="subtitle2" component="h3">
              {t("vagas-history")}
            </Typography>
            {ready.events.map((event, index) => (
              <Typography key={index} variant="body2" className="text-text-secondary">
                {t(eventKey(event), {
                  who: event.actor ?? "",
                  to: typeof event.data.to === "string" ? t(`vagas-stage-${event.data.to}`) : "",
                  day: day(event.at),
                })}
              </Typography>
            ))}
          </Box>
        </Box>
      )}
    </SidePanel>
  );
}

/** A candidate sent to the firm by hand: who sent them, the contact, the résumé if there is one. */
function AddCandidatePanel({
  vacancy,
  onClose,
  onAdded,
}: {
  vacancy: Vacancy;
  onClose: () => void;
  onAdded: (said: string) => void;
}) {
  const t = useTranslations("product");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [source, setSource] = useState<"indicacao" | "manual">("indicacao");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const add = async () => {
    setBusy(true);
    setProblem(null);
    try {
      let fileId: string | null = null;
      if (file) {
        const mime = mimeOf(file);
        const started = await startHiringUpload({ name: file.name, mime, bytes: file.size });
        if (!started.ok) return setProblem(errorText(t, started.code));
        const uploaded = await uploadToSignedUrl({
          storagePath: started.storagePath,
          uploadToken: started.uploadToken,
          file,
          contentType: mime,
        });
        if (!uploaded) return setProblem(t("vagas-error-upload"));
        fileId = started.fileId;
      }
      const result = await addCandidate({
        vacancyId: vacancy.id,
        source,
        name: name.trim(),
        email: email.trim() || undefined,
        phone: onlyDigits(phone) || undefined,
        fileId,
      });
      if (!result.ok) return setProblem(result.field ? fieldErrorText(t, result.field) : errorText(t, result.code));
      onAdded(t("vagas-added", { name: name.trim() }));
    } catch {
      setProblem(t("vagas-error-failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SidePanel
      onClose={onClose}
      closeLabel={t("equipe-close")}
      icon={<NiUsers size="medium" />}
      tone="primary"
      busy={busy}
      title={t("vagas-add-candidate")}
      onSubmit={() => {
        if (!busy && name.trim().length >= 2) void add();
      }}
      actions={
        <>
          <Button type="submit" variant="contained" disabled={busy || name.trim().length < 2}>
            {busy ? t("equipe-working") : t("vagas-add-save")}
          </Button>
          <Button variant="text" color="grey" onClick={onClose} disabled={busy}>
            {t("equipe-cancel")}
          </Button>
        </>
      }
    >
      <Box className="flex flex-col gap-4">
        {problem ? (
          <Alert severity="error" className="neutral bg-background-paper/60!">
            {problem}
          </Alert>
        ) : null}
        <TextField
          select
          label={t("vagas-field-source")}
          value={source}
          onChange={(event) => setSource(event.target.value as "indicacao" | "manual")}
        >
          <MenuItem value="indicacao">{t("vagas-source-indicacao")}</MenuItem>
          <MenuItem value="manual">{t("vagas-source-manual")}</MenuItem>
        </TextField>
        <TextField
          label={t("vaga-field-name")}
          value={name}
          onChange={(event) => setName(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 120 } }}
          required
        />
        <TextField
          type="email"
          label={t("vaga-field-email")}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 254 } }}
        />
        <PhoneField label={t("vaga-field-phone")} value={phone} onChange={(event) => setPhone(event.target.value)} />
        <Box className="flex flex-wrap items-center gap-3">
          <Button variant="outlined" color="grey" component="label" disabled={busy}>
            {file ? t("vaga-file-again") : t("vaga-file")}
            <input
              type="file"
              hidden
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </Button>
          <Typography variant="body2" className="text-text-secondary break-all">
            {file ? file.name : t("vaga-file-none")}
          </Typography>
        </Box>
        <StateLine tone="info">{t("vagas-add-bank-note")}</StateLine>
      </Box>
    </SidePanel>
  );
}

/** The talent bank: who agreed to stay for other vacancies, brought to the open one, or taken out on their request. */
function BankPanel({
  bank,
  vacancy,
  onClose,
  onChanged,
}: {
  bank: NonNullable<HiringData["bank"]>;
  vacancy: Vacancy | null;
  onClose: () => void;
  onChanged: (said: string) => void;
}) {
  const t = useTranslations("product");
  const { enqueueSnackbar } = useSnackbar();
  const [busy, setBusy] = useState(false);
  const act = async (run: () => Promise<{ ok: boolean; code: string }>, said: string) => {
    setBusy(true);
    try {
      const result = await run();
      if (!result.ok) return enqueueSnackbar(errorText(t, result.code), { variant: "error" });
      onChanged(said);
    } finally {
      setBusy(false);
    }
  };
  return (
    <SidePanel
      onClose={onClose}
      closeLabel={t("equipe-close")}
      icon={<NiUsers size="medium" />}
      tone="accent-1"
      busy={busy}
      title={t("vagas-bank-title")}
      description={t("vagas-bank-info")}
    >
      {bank.length === 0 ? (
        <EmptyState
          titleAs="h3"
          icon={<NiUsers size="large" />}
          title={t("vagas-bank-empty-title")}
          description={t("vagas-bank-empty-body")}
        />
      ) : (
        <Box component="ul" className="m-0 flex list-none flex-col gap-3 p-0">
          {bank.map((person) => (
            <Box component="li" key={person.id} className="flex flex-col gap-1">
              <Typography variant="subtitle2">{person.name}</Typography>
              <Typography variant="caption" className="text-text-secondary">
                {[person.vacancy, t("vagas-bank-since", { day: day(person.agreedAt) })].filter(Boolean).join(" · ")}
              </Typography>
              <Box className="flex flex-wrap gap-2">
                {vacancy ? (
                  <Button
                    size="small"
                    variant="outlined"
                    color="grey"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        () => addCandidate({ vacancyId: vacancy.id, source: "banco", bankCandidateId: person.id }),
                        t("vagas-bank-brought", { name: person.name, title: vacancy.title }),
                      )
                    }
                  >
                    {t("vagas-bank-bring", { title: vacancy.title })}
                  </Button>
                ) : null}
                <Button
                  size="small"
                  variant="text"
                  color="grey"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      () => leaveTalentBank({ candidateId: person.id }),
                      t("vagas-bank-left", { name: person.name }),
                    )
                  }
                >
                  {t("vagas-bank-leave")}
                </Button>
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </SidePanel>
  );
}
