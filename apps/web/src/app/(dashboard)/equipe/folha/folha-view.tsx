"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useSnackbar } from "notistack";
import { useState } from "react";

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Grid,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";

import DocumentSlot, { type SlotState } from "@/components/cases/document-slot";
import CardTitle from "@/components/product/card-title";
import EmptyState from "@/components/product/empty-state";
import { CurrencyField } from "@/components/product/fields";
import PageHeader from "@/components/product/page-header";
import QuickActions from "@/components/product/quick-actions";
import SecondFactorPrompt from "@/components/product/second-factor-prompt";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import StatusChip from "@/components/product/status-chip";
import { TILE_TONE } from "@/components/product/tile-tone";
import EquipeTabs, { type EquipeTab } from "@/components/team/equipe-tabs";
import IllustrationDocumentation from "@/icons/illustrations/illustration-documentation";
import NiDocumentFull from "@/icons/nexture/ni-document-full";
import NiMoney from "@/icons/nexture/ni-money";
import NiShieldCross from "@/icons/nexture/ni-shield-cross";
import {
  fifthWorkingDay,
  PAYROLL_VALUES,
  type PayrollLine,
  type PayrollMonth,
  payrollStanding,
  payrollTotals,
  type PayrollValue,
  recentMonths,
} from "@/lib/team/payroll";
import { closePayroll, openPayrollReport, savePayrollLine } from "@/lib/team/payroll-actions";
import { sendPayrollReport } from "@/lib/team/payroll-browser";
import { formatCents, parseCents } from "@flyee/rules/finance";

export type FolhaState =
  | {
      kind: "ready";
      today: string;
      tabs: EquipeTab[];
      payroll: PayrollMonth;
      factor: "ok" | "challenge" | "missing";
      /** The firm's books are not opened yet: no payroll goes to them. */
      booksClosed: boolean;
      /** The person configures the finance, where the books are opened. */
      opensBooks: boolean;
    }
  | { kind: "not-allowed" }
  | { kind: "no-firm" }
  | { kind: "unavailable" }
  | { kind: "error" };

/** "Novembro de 2026", a month as the page names it. */
const monthName = (month: string) => {
  const words = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month.slice(0, 7)}-01T12:00:00Z`),
  );
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const shortDay = (value: string | null) =>
  value ? `${value.slice(8, 10)}/${value.slice(5, 7)}${value.length > 10 ? "" : `/${value.slice(0, 4)}`}` : "";
const dayOfMoment = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(
        new Date(value),
      )
    : "";
const centsText = (cents: number) => formatCents(cents).replace(/^-?R\$\s/, "");

const ERROR_KEY: Record<string, string> = {
  not_allowed: "folha-error-not-allowed",
  second_factor: "folha-error-second-factor",
  support_visit: "folha-error-support",
  month_closed: "folha-error-closed",
  unmatched: "folha-error-unmatched",
  values_missing: "folha-error-values",
  empty: "folha-error-empty",
  no_category: "folha-error-category",
  document_limit: "folha-error-limit",
  not_payroll: "folha-error-not-payroll",
  nothing_read: "folha-error-nothing-read",
  unsupported_type: "folha-error-type",
  type_not_allowed: "folha-error-type",
  too_large: "folha-error-large",
  image_unreadable: "folha-error-image",
  books_closed: "folha-error-books",
};
const errorText = (t: (key: string) => string, code: string) => t(ERROR_KEY[code] ?? "folha-error-failed");

/**
 * Equipe, the month's payroll (M7 item L, the owner's canvas of 2026-12-03; migration 0323), only for who decides for
 * the firm and who reads the books. The accountant's report is sent and ONE reads it; ONE compares it with the Time
 * and asks only what does not match (a name the Time lacks, a value it could not read); each value it read is marked,
 * the report one click away, until the person writes over it. Closing the month writes its bills to pay to the books
 * (competence the month, "Salários e encargos", by cost centre); a closed month does not change. A salary is never on
 * the Time, the chat or anybody's home.
 */
export default function FolhaView({ state }: { state: FolhaState }) {
  const t = useTranslations("product");
  const router = useRouter();
  const { enqueueSnackbar } = useSnackbar();
  const [slot, setSlot] = useState<SlotState>({ kind: "empty" });
  const [fileName, setFileName] = useState<string | null>(null);
  const [editing, setEditing] = useState<PayrollLine | null>(null);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = () => router.refresh();

  const header = (
    <PageHeader
      title={t("equipe-title")}
      crumbs={[
        { label: t("settings-home"), href: "/inicio" },
        { label: t("equipe-title"), href: "/equipe" },
        { label: t("equipe-tab-folha") },
      ]}
    />
  );

  if (state.kind !== "ready") {
    return (
      <Grid container spacing={5}>
        <Grid size={12}>{header}</Grid>
        <Grid size={12}>
          {state.kind === "not-allowed" ? (
            <EmptyState
              icon={<NiShieldCross size="large" />}
              title={t("folha-not-allowed-title")}
              description={t("folha-not-allowed-body")}
              action={{ label: t("folha-not-allowed-action"), href: "/equipe" }}
            />
          ) : state.kind === "error" ? (
            <Alert
              severity="error"
              className="neutral bg-background-paper/60!"
              action={
                <Button color="inherit" size="small" onClick={refresh}>
                  {t("team-retry")}
                </Button>
              }
            >
              {t("folha-load-error")}
            </Alert>
          ) : (
            <Alert severity="info" className="neutral bg-background-paper/60!">
              {t("settings-unavailable")}
            </Alert>
          )}
        </Grid>
      </Grid>
    );
  }

  const payroll = state.payroll;
  const standing = payrollStanding(payroll);
  const writes = payroll.writes;
  const live = payroll.lines.filter((line) => !line.setAside);
  const totals = payrollTotals(payroll.lines);
  const name = monthName(payroll.month);
  const pick = (month: string) => router.push(`/equipe/folha?mes=${month.slice(0, 7)}`);

  const sendReport = async (file: File) => {
    setFileName(file.name);
    setSlot({ kind: "reading" });
    const answer = await sendPayrollReport(file, payroll.month);
    if (!answer.ok) {
      setSlot({ kind: "failed", sentence: errorText(t, answer.code) });
      return;
    }
    setSlot({
      kind: "read",
      tone: answer.unmatched > 0 || answer.note || answer.otherMonth ? "attention" : "positive",
      sentence: [
        t("folha-read", { count: answer.lines }),
        answer.otherMonth ? t("folha-read-other-month", { month: monthName(answer.otherMonth) }) : null,
        answer.note || null,
      ]
        .filter(Boolean)
        .join(" "),
    });
    refresh();
  };

  const act = async (key: string, run: () => Promise<{ ok: boolean; code: string }>, said: string) => {
    setBusy(key);
    try {
      const result = await run();
      if (!result.ok) {
        enqueueSnackbar(errorText(t, result.code), { variant: "error" });
        return;
      }
      enqueueSnackbar(said, { variant: "success" });
      refresh();
    } finally {
      setBusy(null);
    }
  };

  // A line's menu, the same in the table and in the phone's list.
  const lineMenu = (line: PayrollLine) => (
    <QuickActions
      label={t("folha-line-actions", { name: line.person ?? line.reportName })}
      actions={[
        { key: "type", label: t("folha-type"), onClick: () => setEditing(line) },
        line.setAside
          ? {
              key: "back",
              label: t("folha-back"),
              onClick: () =>
                void act(
                  line.id,
                  () => savePayrollLine({ lineId: line.id, setAside: false }),
                  t("folha-back-done", { name: line.reportName }),
                ),
            }
          : {
              key: "aside",
              label: t("folha-set-aside"),
              onClick: () =>
                void act(
                  line.id,
                  () => savePayrollLine({ lineId: line.id, setAside: true }),
                  t("folha-set-aside-done", { name: line.reportName }),
                ),
            },
      ]}
    />
  );

  const openReport = async () => {
    if (!payroll.state?.fileId) return;
    const link = await openPayrollReport(payroll.state.fileId);
    if (link.ok) window.open(link.url, "_blank", "noopener,noreferrer");
    else enqueueSnackbar(t("folha-report-error"), { variant: "error" });
  };

  const chip =
    standing.kind === "closed" ? (
      <StatusChip label={t("folha-state-closed")} tone="positive" />
    ) : standing.kind === "check" ? (
      <StatusChip label={t("folha-state-check")} tone="attention" />
    ) : (
      <StatusChip label={t("folha-state-empty")} tone="neutral" />
    );

  return (
    <Grid container spacing={5}>
      <Grid size={12} className="flex flex-col gap-4">
        {header}
        <EquipeTabs tab="folha" available={state.tabs} />
      </Grid>

      <Grid size={12} className="flex flex-wrap items-center gap-3">
        <TextField
          select
          size="small"
          label={t("folha-month")}
          value={payroll.month}
          onChange={(event) => pick(event.target.value)}
          className="min-w-56"
        >
          {recentMonths(state.today).map((month) => (
            <MenuItem key={month} value={month}>
              {monthName(month)}
            </MenuItem>
          ))}
        </TextField>
      </Grid>

      <Grid size={12}>
        <Card component="section" aria-labelledby="folha-month-title">
          <CardContent className="flex flex-col gap-5">
            <CardTitle
              id="folha-month-title"
              icon={<NiMoney size="medium" />}
              tone="primary"
              title={t("folha-title", { month: name })}
              description={t("folha-title-info")}
              chip={chip}
            />

            {/* What is owed first, one line each with its button. */}
            {standing.kind === "check"
              ? standing.unmatched.map((line) => {
                  const include = () =>
                    void act(
                      line.id,
                      () => savePayrollLine({ lineId: line.id, include: { bond: "empregado" } }),
                      t("folha-included", { name: line.reportName }),
                    );
                  return (
                    <StateLine
                      key={line.id}
                      tone="attention"
                      action={
                        writes ? (
                          // The likely answer in sight, the other three one click away (2026-12-04: the four had all
                          // hidden in the menu, so the line showed no way to answer it).
                          <Box className="flex items-center gap-1">
                            <Button size="small" variant="text" onClick={include} disabled={busy !== null}>
                              {t("folha-include")}
                            </Button>
                            <QuickActions
                              label={t("folha-unmatched-actions", { name: line.reportName })}
                              actions={[
                                {
                                  key: "intern",
                                  label: t("folha-include-intern"),
                                  onClick: () =>
                                    void act(
                                      line.id,
                                      () => savePayrollLine({ lineId: line.id, include: { bond: "estagiario" } }),
                                      t("folha-included", { name: line.reportName }),
                                    ),
                                  disabled: busy !== null,
                                },
                                {
                                  key: "match",
                                  label: t("folha-match"),
                                  onClick: () => setEditing(line),
                                  disabled: busy !== null,
                                },
                                {
                                  key: "aside",
                                  label: t("folha-set-aside"),
                                  onClick: () =>
                                    void act(
                                      line.id,
                                      () => savePayrollLine({ lineId: line.id, setAside: true }),
                                      t("folha-set-aside-done", { name: line.reportName }),
                                    ),
                                  disabled: busy !== null,
                                },
                              ]}
                            />
                          </Box>
                        ) : undefined
                      }
                    >
                      {t("folha-unmatched", { name: line.reportName })}
                    </StateLine>
                  );
                })
              : null}
            {standing.kind === "check"
              ? standing.missingValues.map((line) => (
                  <StateLine
                    key={`missing-${line.id}`}
                    tone="attention"
                    action={
                      writes ? (
                        <Button size="small" variant="text" onClick={() => setEditing(line)}>
                          {t("folha-type")}
                        </Button>
                      ) : undefined
                    }
                  >
                    {t("folha-values-missing", { name: line.person ?? line.reportName })}
                  </StateLine>
                ))
              : null}
            {standing.kind === "check" && standing.read > 0 ? (
              <StateLine
                tone="attention"
                action={
                  payroll.state?.fileId ? (
                    <Button size="small" variant="text" onClick={() => void openReport()}>
                      {t("folha-see-report")}
                    </Button>
                  ) : undefined
                }
              >
                {t("folha-check-read")}
              </StateLine>
            ) : null}

            {/* The accountant's report: sent and read, or the way to send it. */}
            {standing.kind === "closed" ? (
              <StateLine
                tone="done"
                action={
                  <Button size="small" variant="text" component={Link} href="/financeiro/contas?ver=pagar">
                    {t("folha-see-bills")}
                  </Button>
                }
              >
                {t("folha-closed-line", {
                  who: payroll.state?.closedBy ?? "",
                  day: dayOfMoment(payroll.state?.closedAt ?? null),
                  total: formatCents(payroll.state?.totalCents ?? 0),
                  pay: shortDay(payroll.state?.payOn ?? null),
                })}
              </StateLine>
            ) : payroll.state?.readAt ? (
              <StateLine
                tone="done"
                action={
                  payroll.state.fileId && !(standing.kind === "check" && standing.read > 0) ? (
                    <Button size="small" variant="text" onClick={() => void openReport()}>
                      {t("folha-see-report")}
                    </Button>
                  ) : undefined
                }
              >
                {t("folha-report-line", { who: payroll.state.readBy ?? "", day: dayOfMoment(payroll.state.readAt) })}
              </StateLine>
            ) : null}
            {writes && standing.kind !== "closed" ? (
              <Box component="ul" className="m-0 flex list-none flex-col gap-3 p-0">
                <DocumentSlot
                  id="folha-report"
                  icon={<NiDocumentFull size="medium" className={TILE_TONE.primary.text} />}
                  title={t(payroll.state ? "folha-report-again" : "folha-report")}
                  hint={t("folha-report-hint")}
                  state={slot}
                  fileName={fileName}
                  primary={standing.kind === "empty"}
                  disabled={busy !== null}
                  labels={{
                    send: t("prefill-send"),
                    again: t("prefill-again"),
                    sending: t("prefill-sending"),
                    reading: t("prefill-reading"),
                    read: t("prefill-read"),
                    failed: t("prefill-failed"),
                  }}
                  onFile={(picked) => void sendReport(picked)}
                />
              </Box>
            ) : null}

            {standing.kind === "empty" && !writes ? (
              state.booksClosed ? (
                <EmptyState
                  titleAs="h3"
                  illustration={<IllustrationDocumentation />}
                  layout="row"
                  framed={false}
                  title={t("folha-books-closed-title")}
                  description={t(state.opensBooks ? "folha-books-closed-body" : "folha-books-closed-body-ask")}
                  action={
                    state.opensBooks
                      ? { label: t("folha-books-closed-action"), href: "/financeiro/configuracao" }
                      : undefined
                  }
                />
              ) : (
                <EmptyState
                  titleAs="h3"
                  illustration={<IllustrationDocumentation />}
                  layout="row"
                  framed={false}
                  title={t("folha-empty-title")}
                  description={t("folha-empty-body")}
                />
              )
            ) : null}

            {/* The month's people and values. */}
            {payroll.lines.length > 0 ? (
              <Box className="hidden overflow-x-auto lg:block">
                <Table size="small" aria-label={t("folha-title", { month: name })}>
                  <TableHead>
                    <TableRow>
                      <TableCell>{t("folha-col-person")}</TableCell>
                      <TableCell>{t("folha-col-bond")}</TableCell>
                      <TableCell>{t("folha-col-center")}</TableCell>
                      {PAYROLL_VALUES.map((value) => (
                        <TableCell key={value} align="right">
                          {t(`folha-col-${value}`)}
                        </TableCell>
                      ))}
                      {writes && standing.kind === "check" ? <TableCell aria-label={t("folha-col-actions")} /> : null}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {payroll.lines.map((line) => (
                      <TableRow key={line.id} className={line.setAside ? "opacity-60" : undefined}>
                        <TableCell>
                          <Typography variant="body2" className="font-semibold">
                            {line.person ?? line.reportName}
                          </Typography>
                          {line.setAside ? (
                            <Typography variant="caption" className="text-text-secondary">
                              {t("folha-line-aside")}
                            </Typography>
                          ) : line.personId === null ? (
                            <Typography variant="caption" className="text-text-secondary">
                              {t("folha-line-not-in-team")}
                            </Typography>
                          ) : null}
                        </TableCell>
                        <TableCell>{line.bond ? t(`equipe-bond-${line.bond}`) : ""}</TableCell>
                        <TableCell>{line.costCenter ?? ""}</TableCell>
                        {PAYROLL_VALUES.map((value) => (
                          <TableCell key={value} align="right">
                            <Typography variant="body2">
                              {line.cents[value] === null ? "" : formatCents(line.cents[value] ?? 0)}
                            </Typography>
                            {line.read.includes(value) && standing.kind === "check" ? (
                              <Typography variant="caption" className="text-text-secondary">
                                {t("folha-read-mark")}
                              </Typography>
                            ) : null}
                          </TableCell>
                        ))}
                        {writes && standing.kind === "check" ? (
                          <TableCell align="right">{lineMenu(line)}</TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                    <TableRow>
                      <TableCell colSpan={3}>
                        <Typography variant="body2" className="font-semibold">
                          {t("folha-total")}
                        </Typography>
                      </TableCell>
                      {PAYROLL_VALUES.map((value) => (
                        <TableCell key={value} align="right">
                          <Typography variant="body2" className="font-semibold">
                            {formatCents(totals[value])}
                          </Typography>
                        </TableCell>
                      ))}
                      {writes && standing.kind === "check" ? <TableCell /> : null}
                    </TableRow>
                  </TableBody>
                </Table>
              </Box>
            ) : null}

            {/* On a phone, each person a block with the four values under their names: the table cut the net pay
                off the screen with nothing saying it went on (2026-12-04). */}
            {payroll.lines.length > 0 ? (
              <Box
                component="ul"
                className="m-0 flex list-none flex-col p-0 lg:hidden"
                aria-label={t("folha-title", { month: name })}
              >
                {payroll.lines.map((line) => (
                  <Box
                    component="li"
                    key={line.id}
                    className={`border-grey-100 flex flex-col gap-2 border-b py-3 last:border-b-0 ${line.setAside ? "opacity-60" : ""}`}
                  >
                    <Box className="flex items-start justify-between gap-2">
                      <Box className="flex min-w-0 flex-col">
                        <Typography variant="body2" className="font-semibold">
                          {line.person ?? line.reportName}
                        </Typography>
                        <Typography variant="caption" className="text-text-secondary">
                          {line.setAside
                            ? t("folha-line-aside")
                            : line.personId === null
                              ? t("folha-line-not-in-team")
                              : [line.bond ? t(`equipe-bond-${line.bond}`) : null, line.costCenter]
                                  .filter(Boolean)
                                  .join(", ")}
                        </Typography>
                      </Box>
                      {writes && standing.kind === "check" ? lineMenu(line) : null}
                    </Box>
                    <Box className="grid grid-cols-2 gap-x-4 gap-y-1">
                      {PAYROLL_VALUES.map((value) => (
                        <Box key={value} className="flex flex-col">
                          <Typography variant="caption" className="text-text-secondary">
                            {t(`folha-col-${value}`)}
                          </Typography>
                          <Typography variant="body2">
                            {line.cents[value] === null ? "" : formatCents(line.cents[value] ?? 0)}
                            {line.read.includes(value) && standing.kind === "check" ? (
                              <Typography component="span" variant="caption" className="text-text-secondary ml-1">
                                {t("folha-read-mark")}
                              </Typography>
                            ) : null}
                          </Typography>
                        </Box>
                      ))}
                    </Box>
                  </Box>
                ))}
                <Box component="li" className="flex flex-col gap-2 pt-3">
                  <Typography variant="body2" className="font-semibold">
                    {t("folha-total")}
                  </Typography>
                  <Box className="grid grid-cols-2 gap-x-4 gap-y-1">
                    {PAYROLL_VALUES.map((value) => (
                      <Box key={value} className="flex flex-col">
                        <Typography variant="caption" className="text-text-secondary">
                          {t(`folha-col-${value}`)}
                        </Typography>
                        <Typography variant="body2" className="font-semibold">
                          {formatCents(totals[value])}
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                </Box>
              </Box>
            ) : null}

            {payroll.missing.length > 0 && standing.kind !== "empty" ? (
              <Box className="flex flex-col gap-1">
                {payroll.missing.map((person) => (
                  <StateLine key={person.id} tone="info">
                    {person.admittedOn && person.admittedOn > payroll.month
                      ? t("folha-missing-later", { name: person.name, day: shortDay(person.admittedOn) })
                      : t("folha-missing", { name: person.name })}
                  </StateLine>
                ))}
              </Box>
            ) : null}
            {standing.kind !== "empty" ? <StateLine tone="info">{t("folha-who-else")}</StateLine> : null}

            {writes && standing.kind === "check" ? (
              <Box className="flex flex-wrap items-center gap-3">
                <Button
                  variant="contained"
                  disabled={
                    busy !== null ||
                    standing.unmatched.length > 0 ||
                    standing.missingValues.length > 0 ||
                    live.length === 0
                  }
                  onClick={() => setClosing(true)}
                >
                  {t("folha-close", { month: name })}
                </Button>
                {/* A disabled close says what holds it: the lines above, one by one. */}
                {standing.unmatched.length + standing.missingValues.length > 0 ? (
                  <Typography variant="body2" className="text-text-secondary">
                    {t("folha-close-held", { count: standing.unmatched.length + standing.missingValues.length })}
                  </Typography>
                ) : live.length === 0 ? (
                  <Typography variant="body2" className="text-text-secondary">
                    {t("folha-close-nobody")}
                  </Typography>
                ) : null}
              </Box>
            ) : null}
          </CardContent>
        </Card>
      </Grid>

      {payroll.closed.length > 0 ? (
        <Grid size={12}>
          <Card component="section" aria-labelledby="folha-closed-title">
            <CardContent className="flex flex-col gap-3">
              <CardTitle
                id="folha-closed-title"
                icon={<NiMoney size="medium" />}
                tone="accent-1"
                title={t("folha-closed-title")}
              />
              {payroll.closed.map((past) => (
                <StateLine
                  key={past.month}
                  tone="done"
                  action={
                    <Button size="small" variant="text" onClick={() => pick(past.month)}>
                      {t("folha-open-month")}
                    </Button>
                  }
                >
                  {t("folha-closed-item", {
                    month: monthName(past.month),
                    who: past.closedBy ?? "",
                    day: dayOfMoment(past.closedAt),
                    total: formatCents(past.totalCents),
                  })}
                </StateLine>
              ))}
            </CardContent>
          </Card>
        </Grid>
      ) : null}

      {editing ? (
        <LinePanel
          line={editing}
          people={payroll.people}
          factor={state.factor}
          onClose={() => setEditing(null)}
          onSaved={(said) => {
            setEditing(null);
            enqueueSnackbar(said, { variant: "success" });
            refresh();
          }}
        />
      ) : null}
      {closing ? (
        <ClosePanel
          payroll={payroll}
          name={name}
          factor={state.factor}
          onClose={() => setClosing(false)}
          onClosed={(said) => {
            setClosing(false);
            enqueueSnackbar(said, { variant: "success" });
            refresh();
          }}
        />
      ) : null}
    </Grid>
  );
}

/** A line's values typed by a person, and the person of the Time it is of. */
function LinePanel({
  line,
  people,
  factor,
  onClose,
  onSaved,
}: {
  line: PayrollLine;
  people: { id: string; name: string }[];
  factor: "ok" | "challenge" | "missing";
  onClose: () => void;
  onSaved: (said: string) => void;
}) {
  const t = useTranslations("product");
  const [confirmed, setConfirmed] = useState(factor === "ok");
  const [values, setValues] = useState<Record<PayrollValue, string>>(
    () =>
      Object.fromEntries(
        PAYROLL_VALUES.map((value) => [value, line.cents[value] === null ? "" : centsText(line.cents[value] ?? 0)]),
      ) as Record<PayrollValue, string>,
  );
  const [personId, setPersonId] = useState(line.personId ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const cents: Partial<Record<PayrollValue, number>> = {};
      for (const value of PAYROLL_VALUES) {
        const typed = values[value].trim();
        const before = line.cents[value] === null ? "" : centsText(line.cents[value] ?? 0);
        if (typed === before) continue;
        const parsed = parseCents(typed);
        if (parsed === null || parsed < 0) {
          setProblem(t("folha-error-value"));
          return;
        }
        cents[value] = parsed;
      }
      const result = await savePayrollLine({
        lineId: line.id,
        cents,
        ...(personId && personId !== line.personId ? { personId } : {}),
      });
      if (!result.ok) {
        if (result.code === "second_factor") setConfirmed(false);
        setProblem(errorText(t, result.code));
        return;
      }
      onSaved(t("folha-line-saved", { name: line.reportName }));
    } catch {
      setProblem(t("folha-error-failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SidePanel
      onClose={onClose}
      closeLabel={t("equipe-close")}
      icon={<NiMoney size="medium" />}
      tone="primary"
      busy={busy}
      title={t("folha-line-title", { name: line.reportName })}
      onSubmit={() => {
        if (!busy && confirmed) void save();
      }}
      actions={
        <>
          <Button type="submit" variant="contained" disabled={busy || !confirmed}>
            {busy ? t("equipe-working") : t("equipe-save")}
          </Button>
          <Button variant="text" color="grey" onClick={onClose} disabled={busy}>
            {t("equipe-cancel")}
          </Button>
        </>
      }
    >
      <Box className="flex flex-col gap-5">
        {!confirmed ? (
          <SecondFactorPrompt
            state={factor === "missing" ? "missing" : "challenge"}
            onConfirmed={() => setConfirmed(true)}
          />
        ) : null}
        {problem ? (
          <Alert severity="error" className="neutral bg-background-paper/60!">
            {problem}
          </Alert>
        ) : null}
        <TextField
          select
          label={t("folha-line-person")}
          value={personId}
          onChange={(event) => setPersonId(event.target.value)}
          helperText={line.personId ? undefined : t("folha-line-person-help")}
        >
          <MenuItem value="" disabled>
            {t("folha-line-person-none")}
          </MenuItem>
          {people.map((person) => (
            <MenuItem key={person.id} value={person.id}>
              {person.name}
            </MenuItem>
          ))}
        </TextField>
        <Box className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {PAYROLL_VALUES.map((value) => (
            <CurrencyField
              key={value}
              currencySymbol="R$"
              label={t(`folha-col-${value}`)}
              value={values[value]}
              onChange={(event) => setValues((current) => ({ ...current, [value]: event.target.value }))}
              helperText={line.read.includes(value) ? t("fact-read-by-one") : undefined}
            />
          ))}
        </Box>
      </Box>
    </SidePanel>
  );
}

/** Closing the month: the day of pay, what goes to the books by cost centre, and that a closed month does not change. */
function ClosePanel({
  payroll,
  name,
  factor,
  onClose,
  onClosed,
}: {
  payroll: PayrollMonth;
  name: string;
  factor: "ok" | "challenge" | "missing";
  onClose: () => void;
  onClosed: (said: string) => void;
}) {
  const t = useTranslations("product");
  const [confirmed, setConfirmed] = useState(factor === "ok");
  const [payOn, setPayOn] = useState(fifthWorkingDay(payroll.month));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const close = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await closePayroll({ month: payroll.month, payOn });
      if (!result.ok) {
        if (result.code === "second_factor") setConfirmed(false);
        setProblem(result.field === "pay_on" ? t("folha-error-pay-on") : errorText(t, result.code));
        return;
      }
      onClosed(t("folha-closed-done", { month: name, count: result.bills }));
    } catch {
      setProblem(t("folha-error-failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SidePanel
      onClose={onClose}
      closeLabel={t("equipe-close")}
      icon={<NiMoney size="medium" />}
      tone="primary"
      busy={busy}
      title={t("folha-close", { month: name })}
      onSubmit={() => {
        if (!busy && confirmed) void close();
      }}
      actions={
        <>
          <Button type="submit" variant="contained" disabled={busy || !confirmed}>
            {busy ? t("equipe-working") : t("folha-close-save")}
          </Button>
          <Button variant="text" color="grey" onClick={onClose} disabled={busy}>
            {t("equipe-cancel")}
          </Button>
        </>
      }
    >
      <Box className="flex flex-col gap-5">
        {!confirmed ? (
          <SecondFactorPrompt
            state={factor === "missing" ? "missing" : "challenge"}
            onConfirmed={() => setConfirmed(true)}
          />
        ) : null}
        {problem ? (
          <Alert severity="error" className="neutral bg-background-paper/60!">
            {problem}
          </Alert>
        ) : null}
        <TextField
          type="date"
          label={t("folha-pay-on")}
          value={payOn}
          onChange={(event) => setPayOn(event.target.value)}
          helperText={t("folha-pay-on-help")}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <Box className="flex flex-col gap-1">
          <Typography variant="subtitle2" component="h3">
            {t("folha-books-title")}
          </Typography>
          <StateLine tone="info">{t("folha-books-competence", { month: name })}</StateLine>
          <StateLine tone="info">{t("folha-books-line")}</StateLine>
          {payroll.centers.map((center) => (
            <StateLine key={center.center ?? "none"} tone="info">
              {t("folha-books-center", {
                center: center.center ?? t("folha-books-no-center"),
                value: formatCents(center.cents),
              })}
            </StateLine>
          ))}
        </Box>
        <StateLine tone="info">{t("folha-books-paid")}</StateLine>
        <StateLine tone="attention">{t("folha-books-final")}</StateLine>
      </Box>
    </SidePanel>
  );
}
