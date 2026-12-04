"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Box, Button, Chip, MenuItem, TextField, Typography } from "@mui/material";

import QuickActions from "@/components/product/quick-actions";
import SectionTitle from "@/components/product/section-title";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import StatusChip from "@/components/product/status-chip";
import { useUnsavedGuard } from "@/components/product/unsaved-guard";
import NiChartFunnel from "@/icons/nexture/ni-chart-funnel";
import NiPlus from "@/icons/nexture/ni-plus";
import { saveFunnelStages } from "@/lib/funnel/actions";
import type { Funnel } from "@/lib/funnel/funnel";

type Row = { id: string | null; key: string | null; name: string; rule: string; local: string };

/** The line of each of ONE's own stages (the module's and the area scripts'), by its key. */
const RULE_KEY: Record<string, string> = {
  novo_contato: "funil-stage-rule-novo-contato",
  em_triagem: "funil-stage-rule-em-triagem",
  qualificado: "funil-stage-rule-qualificado",
  triagem: "funil-stage-rule-triagem",
  com_pessoa: "funil-stage-rule-com-pessoa",
  proposta: "funil-stage-rule-proposta",
};

/**
 * An area's stages in a panel at the side (the canvas's "Etapas da área"): ONE's stages (the module's, or the area
 * script's) stand where they are, named and with the line of when a card enters them, never edited here (a script
 * changes with a new version of it); the firm's own stages are named, given their line, ordered among them, taken out
 * (a stage with cards asks where they go) and added; under them the two every board has and the reasons a card is
 * lost for, the platform's and the firm's. An area with no script opens on the stages ONE proposed, saved as they are
 * or changed first. Only who decides for the firm changes them; the module's are read only.
 */
export default function FunnelStagesPanel({
  funnel,
  onClose,
  onSaved,
}: {
  funnel: Funnel;
  onClose: () => void;
  onSaved: (said: string) => void;
}) {
  const t = useTranslations("product");
  const area = funnel.area;
  const isModule = area?.kind === "module";
  const editable = funnel.may.stages && !isModule;
  const [rows, setRows] = useState<Row[]>(() =>
    funnel.stages.map((stage) => ({
      id: stage.id,
      key: stage.key,
      name: stage.name,
      rule: stage.rule ?? "",
      local: stage.id,
    })),
  );
  const [reasons, setReasons] = useState<string[]>(() => funnel.firmReasons.map((reason) => reason.name));
  const [reasonDraft, setReasonDraft] = useState("");
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<{ stageId: string; cards: number } | null>(null);
  const [problem, setProblem] = useState<{ text: string; local?: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const guard = useUnsavedGuard({ rows, reasons }, onClose, { busy, active: editable });

  if (!area) return null;

  const change = (local: string, patch: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.local === local ? { ...row, ...patch } : row)));
  const shift = (local: string, by: -1 | 1) =>
    setRows((current) => {
      const at = current.findIndex((row) => row.local === local);
      const to = at + by;
      if (at < 0 || to < 0 || to >= current.length) return current;
      const next = [...current];
      [next[at], next[to]] = [next[to], next[at]];
      return next;
    });
  const remove = (local: string) => setRows((current) => current.filter((row) => row.local !== local));
  const add = () =>
    setRows((current) => [
      ...current,
      { id: null, key: null, name: "", rule: "", local: `new-${Date.now()}-${current.length}` },
    ]);
  const addReason = () => {
    const reason = reasonDraft.trim().replace(/\s+/g, " ");
    if (reason.length < 2) return;
    const lower = reason.toLowerCase();
    if (![...funnel.reasons, ...reasons].some((item) => item.toLowerCase() === lower)) {
      setReasons((current) => [...current, reason.slice(0, 60)]);
    }
    setReasonDraft("");
  };

  const kept = rows.filter((row) => row.id).map((row) => row.id as string);
  const removed = funnel.stages.filter((stage) => !kept.includes(stage.id));

  const save = async () => {
    if (busy || !editable) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await saveFunnelStages(
        area.id,
        rows.map((row) => (row.key ? { id: row.id } : { id: row.id, name: row.name, rule: row.rule })),
        moves,
        reasons,
      );
      if (result.ok) {
        onSaved(t("funil-stages-saved", { area: area.name }));
        return;
      }
      if (result.code === "stage_has_cards" && result.stageId) {
        setAsking({ stageId: result.stageId, cards: result.cards ?? 0 });
        return;
      }
      const at = typeof result.position === "number" ? rows[result.position - 1] : undefined;
      setProblem({
        text:
          result.code === "invalid_data" && result.field === "name"
            ? t("funil-stages-error-name")
            : result.code === "invalid_data" && result.field === "rule"
              ? t("funil-stages-error-rule")
              : result.code === "invalid_data" && result.field === "reasons"
                ? t("funil-stages-error-reasons")
                : result.code === "not_allowed"
                  ? t("funil-failed-not-allowed")
                  : t("funil-failed"),
        local: at?.local,
        field: result.field,
      });
    } finally {
      setBusy(false);
    }
  };

  const askingName = asking ? (funnel.stages.find((stage) => stage.id === asking.stageId)?.name ?? "") : "";

  return (
    <>
      <SidePanel
        open
        onClose={guard.close}
        closeLabel={t("funil-close")}
        title={t("funil-stages-title", { area: area.name })}
        description={area.proposed && editable ? t("funil-stages-proposed") : undefined}
        icon={<NiChartFunnel size="medium" />}
        tone="primary"
        busy={busy}
        onSubmit={editable ? () => void save() : undefined}
        actions={
          editable ? (
            <Box className="flex w-full justify-end gap-2">
              <Button variant="text" color="grey" onClick={guard.close} disabled={busy}>
                {t("funil-cancel")}
              </Button>
              <Button variant="contained" type="submit" disabled={busy || (asking !== null && !moves[asking.stageId])}>
                {area.proposed ? t("funil-stages-save-proposed") : t("funil-stages-save")}
              </Button>
            </Box>
          ) : undefined
        }
      >
        <Box className="flex flex-col gap-5">
          {isModule ? (
            <StateLine tone="info">{t("funil-stages-module")}</StateLine>
          ) : (
            <StateLine
              tone="info"
              action={
                <Button component={Link} href="/settings/autonomia" size="small" variant="text">
                  {t("funil-stages-mode-change")}
                </Button>
              }
            >
              {funnel.mode === "auto" ? t("funil-board-auto") : t("funil-board-approval")}
            </StateLine>
          )}
          {!editable && !isModule ? (
            <Typography variant="body2" className="text-text-secondary">
              {t("funil-stages-who")}
            </Typography>
          ) : null}

          <Box component="ol" className="m-0 flex list-none flex-col gap-3 p-0">
            {rows.map((row, index) => (
              <Box
                component="li"
                key={row.local}
                className="border-divider flex flex-col gap-2 rounded-xl border border-solid p-3"
              >
                {row.key || !editable ? (
                  <Box className="flex items-start justify-between gap-2">
                    <Box className="flex min-w-0 flex-col gap-0.5">
                      <Box className="flex flex-wrap items-center gap-2">
                        <Typography variant="subtitle2">{row.name}</Typography>
                        {row.key ? (
                          <StatusChip
                            label={isModule ? t("funil-stages-of-module") : t("funil-stages-of-script")}
                            tone="neutral"
                          />
                        ) : null}
                      </Box>
                      <Typography variant="body2" className="text-text-secondary">
                        {row.key ? (RULE_KEY[row.key] ? t(RULE_KEY[row.key]) : "") : row.rule}
                      </Typography>
                    </Box>
                    {editable ? (
                      <QuickActions
                        label={t("funil-stage-more", { name: row.name })}
                        actions={[
                          {
                            key: "up",
                            label: t("funil-stage-up"),
                            onClick: () => shift(row.local, -1),
                            disabled: index === 0,
                          },
                          {
                            key: "down",
                            label: t("funil-stage-down"),
                            onClick: () => shift(row.local, 1),
                            disabled: index === rows.length - 1,
                          },
                        ]}
                      />
                    ) : null}
                  </Box>
                ) : (
                  <Box className="flex items-start gap-2">
                    <Box className="flex min-w-0 flex-1 flex-col gap-2">
                      <TextField
                        size="small"
                        label={t("funil-stage-name")}
                        value={row.name}
                        disabled={busy}
                        onChange={(event) => change(row.local, { name: event.target.value.slice(0, 40) })}
                        error={problem?.local === row.local && problem.field === "name"}
                        helperText={problem?.local === row.local && problem.field === "name" ? problem.text : undefined}
                      />
                      <TextField
                        size="small"
                        multiline
                        minRows={2}
                        label={t("funil-stage-rule")}
                        placeholder={t("funil-stage-rule-placeholder")}
                        value={row.rule}
                        disabled={busy}
                        onChange={(event) => change(row.local, { rule: event.target.value.slice(0, 300) })}
                        error={problem?.local === row.local && problem.field === "rule"}
                        helperText={
                          problem?.local === row.local && problem.field === "rule"
                            ? problem.text
                            : t("funil-stage-rule-help")
                        }
                      />
                    </Box>
                    <QuickActions
                      label={t("funil-stage-more", { name: row.name || t("funil-stage-new") })}
                      actions={[
                        {
                          key: "up",
                          label: t("funil-stage-up"),
                          onClick: () => shift(row.local, -1),
                          disabled: index === 0,
                        },
                        {
                          key: "down",
                          label: t("funil-stage-down"),
                          onClick: () => shift(row.local, 1),
                          disabled: index === rows.length - 1,
                        },
                        {
                          key: "remove",
                          label: t("funil-stage-remove"),
                          onClick: () => remove(row.local),
                          disabled: rows.length <= 1,
                        },
                      ]}
                    />
                  </Box>
                )}
              </Box>
            ))}
          </Box>
          {editable ? (
            <Box>
              <Button
                size="small"
                variant="text"
                className="-ml-2"
                startIcon={<NiPlus size="small" />}
                disabled={busy || rows.length >= 12}
                onClick={add}
              >
                {t("funil-stage-add")}
              </Button>
            </Box>
          ) : null}

          {asking ? (
            <StateLine tone="attention">
              <Box className="flex flex-col gap-2">
                <span>{t("funil-stages-move-ask", { count: asking.cards, stage: askingName })}</span>
                <TextField
                  select
                  size="small"
                  label={t("funil-stages-move-to")}
                  value={moves[asking.stageId] ?? ""}
                  onChange={(event) => setMoves((current) => ({ ...current, [asking.stageId]: event.target.value }))}
                >
                  {rows
                    .filter((row) => row.id)
                    .map((row) => (
                      <MenuItem key={row.local} value={row.id as string}>
                        {row.name}
                      </MenuItem>
                    ))}
                </TextField>
              </Box>
            </StateLine>
          ) : removed.length > 0 ? (
            <Typography variant="body2" className="text-text-secondary">
              {t("funil-stages-removed", { names: removed.map((stage) => stage.name).join(", ") })}
            </Typography>
          ) : null}

          <Box className="flex flex-col gap-2">
            <Box className="border-divider flex flex-col gap-0.5 rounded-xl border border-dashed p-3">
              <Typography variant="subtitle2">{t("funil-column-won")}</Typography>
              <Typography variant="body2" className="text-text-secondary">
                {t("funil-stages-won")}
              </Typography>
            </Box>
            <Box className="border-divider flex flex-col gap-2 rounded-xl border border-dashed p-3">
              <Box className="flex flex-col gap-0.5">
                <Typography variant="subtitle2">{t("funil-column-lost")}</Typography>
                <Typography variant="body2" className="text-text-secondary">
                  {isModule ? t("funil-stages-lost-module") : t("funil-stages-lost")}
                </Typography>
              </Box>
              {!isModule ? (
                <>
                  <SectionTitle
                    id="funnel-stages-reasons"
                    title={t("funil-stages-reasons")}
                    variant="subtitle2"
                    as="h3"
                  />
                  <Box className="flex flex-wrap gap-1">
                    {funnel.reasons.map((reason) => (
                      <Chip key={reason} label={reason} size="small" variant="outlined" />
                    ))}
                    {reasons.map((reason) => (
                      <Chip
                        key={reason}
                        label={reason}
                        size="small"
                        color="primary"
                        variant="outlined"
                        onDelete={
                          editable && !busy
                            ? () => setReasons((current) => current.filter((item) => item !== reason))
                            : undefined
                        }
                      />
                    ))}
                  </Box>
                  {editable ? (
                    <Box className="flex items-start gap-2">
                      <TextField
                        size="small"
                        label={t("funil-stages-reason-new")}
                        value={reasonDraft}
                        disabled={busy || reasons.length >= 20}
                        onChange={(event) => setReasonDraft(event.target.value.slice(0, 60))}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            addReason();
                          }
                        }}
                        className="flex-1"
                      />
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={busy || reasonDraft.trim().length < 2}
                        onClick={addReason}
                      >
                        {t("funil-stages-reason-add")}
                      </Button>
                    </Box>
                  ) : null}
                </>
              ) : null}
            </Box>
          </Box>

          {problem && !problem.local ? (
            <Alert severity="error" className="neutral bg-background-paper/60!">
              {problem.text}
            </Alert>
          ) : null}
        </Box>
      </SidePanel>
      {guard.dialog}
    </>
  );
}
