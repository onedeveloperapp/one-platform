"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Autocomplete, Box, Button, TextField, Typography } from "@mui/material";

import FactGrid from "@/components/product/fact-grid";
import SecondFactorPrompt from "@/components/product/second-factor-prompt";
import SectionTitle from "@/components/product/section-title";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import NiBell from "@/icons/nexture/ni-bell";
import type { FinanceBill } from "@/lib/finance/bills";
import { setBillReminder } from "@/lib/finance/reminder-actions";
import { REMINDER_STEPS, skipReasonKey, stepStates } from "@/lib/finance/reminders";
import { searchPeople } from "@/lib/people/search-actions";
import { formatDayBr } from "@flyee/rules/person";

const ERROR_KEY: Record<string, string> = {
  not_allowed: "bill-reminder-error-not-allowed",
  second_factor: "payment-info-error-second-factor",
  support_visit: "payment-info-error-support",
  invalid_data: "bill-reminder-error-invalid",
};

const day = (value: string) => formatDayBr(value.slice(0, 10)) ?? value.slice(0, 10);

/**
 * A bill's reminders of payment (migration 0321), in a panel at the side: whom it reminds (its case's client, or a
 * person chosen), how it is paid (the firm's Pix, or a link of this bill), each step of its ladder with what came of it,
 * and the way to say it is not to be reminded, with why. Who operates the books changes it, with the second factor.
 */
export default function ReminderPanel({
  bill,
  today,
  writes,
  factor,
  money,
  onClose,
  onSaved,
}: {
  bill: FinanceBill;
  today: string;
  writes: boolean;
  factor: "ok" | "challenge" | "missing";
  money: (cents: number) => string;
  onClose: () => void;
  onSaved: (said: string) => void;
}) {
  const t = useTranslations("product");
  const [confirmed, setConfirmed] = useState(factor === "ok");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [link, setLink] = useState(bill.reminder?.payLink ?? "");
  const [reason, setReason] = useState("");
  const [found, setFound] = useState<{ id: string; name: string }[]>([]);
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  const states = stepStates(bill, today);
  const remindedName = bill.reminder?.personName ?? (bill.caseId ? bill.counterparty : null);

  const run = async (fields: Parameters<typeof setBillReminder>[1], said: string) => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await setBillReminder(bill.id, fields);
      if (result.ok) return onSaved(said);
      if (result.code === "second_factor") setConfirmed(false);
      setProblem(t(ERROR_KEY[result.code] ?? "bill-reminder-error-failed"));
    } catch {
      setProblem(t("bill-reminder-error-failed"));
    } finally {
      setBusy(false);
    }
  };

  const lookFor = async (typed: string) => {
    if (typed.trim().length < 2) return setFound([]);
    const answer = await searchPeople(typed).catch(() => ({ ok: false as const }));
    if (!answer.ok) return;
    setFound(
      (answer.found?.people ?? []).map((item: { id: string; name: string }) => ({ id: item.id, name: item.name })),
    );
  };

  const stepWords = (step: (typeof REMINDER_STEPS)[number]) => {
    const state = states[step];
    switch (state.kind) {
      case "sent":
        return { tone: "done" as const, text: t(`bill-reminder-step-${step}-sent`, { day: day(state.at) }) };
      case "told":
        return { tone: "done" as const, text: t("bill-reminder-step-after-told", { day: day(state.at) }) };
      case "skipped":
        return {
          tone: "attention" as const,
          text: t(`bill-reminder-step-${step}-skipped`, { reason: t(skipReasonKey(state.reason)) }),
        };
      case "coming":
        return { tone: "waiting" as const, text: t(`bill-reminder-step-${step}-coming`, { day: day(state.day) }) };
      default:
        return { tone: "info" as const, text: t(`bill-reminder-step-${step}-none`) };
    }
  };

  return (
    <SidePanel
      onClose={onClose}
      closeLabel={t("bill-reminder-close")}
      icon={<NiBell size="medium" />}
      tone="accent-1"
      busy={busy}
      title={t("bill-reminder-title")}
      description={[bill.counterparty, bill.description].filter(Boolean).join(" · ")}
      actions={
        <Button variant="text" color="grey" disabled={busy} onClick={onClose}>
          {t("bill-reminder-close")}
        </Button>
      }
    >
      {writes && !confirmed ? (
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
      <FactGrid
        facts={[
          { key: "value", label: t("bill-reminder-value"), value: money(bill.cents - bill.paidCents) },
          { key: "due", label: t("bill-reminder-due"), value: day(bill.dueOn) },
          {
            key: "case",
            label: t("bill-reminder-case"),
            value: bill.caseId ? (
              <Link href={`/casos/${bill.caseId}`} className="text-primary font-semibold">
                {t("bill-reminder-open-case")}
              </Link>
            ) : undefined,
          },
          {
            key: "who",
            label: t("bill-reminder-who"),
            value: remindedName ?? undefined,
            owed: remindedName ? undefined : <Typography variant="body2">{t("bill-reminder-who-none")}</Typography>,
          },
          {
            key: "how",
            label: t("bill-reminder-how"),
            value: bill.reminder?.payLink ? t("bill-reminder-how-link") : t("bill-reminder-how-firm"),
          },
        ]}
      />

      <Box component="section" aria-labelledby="bill-reminder-steps" className="flex flex-col gap-1">
        <SectionTitle
          id="bill-reminder-steps"
          title={t("bill-reminder-steps")}
          description={t("bill-reminder-steps-info")}
          as="h3"
          variant="subtitle2"
        />
        {bill.reminder?.offReason ? (
          <StateLine tone="info">{t("bill-reminder-off-line", { reason: bill.reminder.offReason })}</StateLine>
        ) : (
          REMINDER_STEPS.map((step) => {
            const words = stepWords(step);
            return (
              <StateLine key={step} tone={words.tone}>
                {words.text}
              </StateLine>
            );
          })
        )}
      </Box>

      {writes && bill.status === "open" ? (
        <>
          <Box component="section" aria-labelledby="bill-reminder-client" className="flex flex-col gap-2">
            <SectionTitle id="bill-reminder-client" title={t("bill-reminder-client")} as="h3" variant="subtitle2" />
            <Autocomplete
              options={found}
              value={person}
              onChange={(_, value) => setPerson(value)}
              onInputChange={(_, typed) => void lookFor(typed)}
              getOptionLabel={(option) => option.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              filterOptions={(options) => options}
              noOptionsText={t("bill-reminder-client-none")}
              renderInput={(params) => <TextField {...params} label={t("bill-reminder-client-search")} />}
            />
            <Box className="flex gap-2">
              <Button
                variant="outlined"
                color="grey"
                disabled={busy || !confirmed || !person}
                onClick={() => person && void run({ personId: person.id }, t("bill-reminder-client-saved"))}
              >
                {t("bill-reminder-client-save")}
              </Button>
              {bill.reminder?.personId ? (
                <Button
                  variant="text"
                  color="grey"
                  disabled={busy || !confirmed}
                  onClick={() => void run({ personId: null }, t("bill-reminder-client-saved"))}
                >
                  {t("bill-reminder-client-back")}
                </Button>
              ) : null}
            </Box>
          </Box>

          <Box component="section" aria-labelledby="bill-reminder-link" className="flex flex-col gap-2">
            <SectionTitle id="bill-reminder-link" title={t("bill-reminder-link")} as="h3" variant="subtitle2" />
            <TextField
              label={t("bill-reminder-link-field")}
              helperText={t("bill-reminder-link-help")}
              value={link}
              onChange={(event) => setLink(event.target.value)}
              placeholder="https://"
              slotProps={{ htmlInput: { maxLength: 300 } }}
              fullWidth
            />
            <Box>
              <Button
                variant="outlined"
                color="grey"
                disabled={busy || !confirmed || link.trim() === (bill.reminder?.payLink ?? "")}
                onClick={() => void run({ payLink: link.trim() || null }, t("bill-reminder-link-saved"))}
              >
                {t("bill-reminder-link-save")}
              </Button>
            </Box>
          </Box>

          <Box component="section" aria-labelledby="bill-reminder-off" className="flex flex-col gap-2">
            <SectionTitle id="bill-reminder-off" title={t("bill-reminder-off")} as="h3" variant="subtitle2" />
            {bill.reminder?.offReason ? (
              <Box>
                <Button
                  variant="outlined"
                  color="grey"
                  disabled={busy || !confirmed}
                  onClick={() => void run({ remind: true }, t("bill-reminder-on-saved"))}
                >
                  {t("bill-reminder-on")}
                </Button>
              </Box>
            ) : (
              <>
                <TextField
                  label={t("bill-reminder-off-reason")}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  slotProps={{ htmlInput: { maxLength: 300 } }}
                  fullWidth
                />
                <Box>
                  <Button
                    variant="outlined"
                    color="grey"
                    disabled={busy || !confirmed || reason.trim().length < 3}
                    onClick={() => void run({ remind: false, reason: reason.trim() }, t("bill-reminder-off-saved"))}
                  >
                    {t("bill-reminder-off-save")}
                  </Button>
                </Box>
              </>
            )}
          </Box>
        </>
      ) : null}
    </SidePanel>
  );
}
