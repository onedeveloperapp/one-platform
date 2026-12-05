"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Box, Button, CircularProgress, Typography } from "@mui/material";

import { type NightSummary, summarizeNight } from "@/lib/home/summary-actions";
import { brasiliaMidnight, brasiliaTime } from "@/lib/home/today";

type Shown = { kind: "closed" } | { kind: "writing" } | { kind: "open"; summary: NightSummary };

const DAY_MS = 86_400_000;

/**
 * "Resumir a noite" in the Hoje's greeting (the canvas the owner approved on 2026-12-04): one press, and ONE writes
 * what happened from 19:00 of the last working day to now around the numbers the system counted
 * (`summarizeNight`, task `inicio.resumo_noite`), said under the button in a region of its own, with where the night
 * started, that the numbers are the system's and that the text may err. Nothing is written until the person asks: a
 * summary costs a run of the model.
 */
export default function NightSummaryBlock({ waiting, late }: { waiting: number; late: number }) {
  const t = useTranslations("product");
  const [shown, setShown] = useState<Shown>({ kind: "closed" });

  const write = async () => {
    setShown({ kind: "writing" });
    const summary = await summarizeNight({ waiting, late }).catch((): NightSummary => ({ ok: false, code: "failed" }));
    setShown({ kind: "open", summary });
  };
  const open = shown.kind === "open";

  return (
    <Box className="flex w-full flex-col items-center gap-4">
      <Button
        variant={open ? "outlined" : "contained"}
        color={open ? "grey" : "primary"}
        size="medium"
        aria-expanded={open}
        aria-controls="night-summary"
        disabled={shown.kind === "writing"}
        startIcon={shown.kind === "writing" ? <CircularProgress size={16} color="inherit" /> : undefined}
        onClick={() => (open ? setShown({ kind: "closed" }) : void write())}
      >
        {shown.kind === "writing" ? t("home-night-writing") : open ? t("home-night-hide") : t("home-night-action")}
      </Button>

      <Box id="night-summary" role="region" aria-live="polite" aria-label={t("home-night-title")} className="w-full">
        {open && shown.summary.ok ? (
          <Box className="border-primary/20 bg-primary-light/5 mx-auto flex max-w-3xl flex-col gap-3 rounded-xl border p-4 text-left sm:p-5">
            <Box className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <Typography variant="subtitle1" component="h3" className="mb-0">
                {t("home-night-title")}
              </Typography>
              <Typography variant="body2" className="text-text-secondary">
                {t("home-night-span", {
                  from: nightFromSaid(t, shown.summary.from, shown.summary.to),
                  to: brasiliaTime(shown.summary.to),
                })}
              </Typography>
            </Box>
            {shown.summary.paragraphs.map((paragraph, index) => (
              <Typography key={index} variant="body1" className="mb-0">
                {paragraph}
              </Typography>
            ))}
            <Typography variant="body2" className="text-text-secondary">
              {t("home-night-foot")}
            </Typography>
          </Box>
        ) : null}
        {open && !shown.summary.ok ? (
          <Alert
            severity={shown.summary.code === "running" ? "info" : "error"}
            className="neutral bg-background-paper/60! mx-auto max-w-3xl text-left"
            action={
              shown.summary.code === "running" ? undefined : (
                <Button color="inherit" size="small" onClick={() => void write()}>
                  {t("today-retry")}
                </Button>
              )
            }
          >
            {shown.summary.code === "running"
              ? t("home-night-running")
              : shown.summary.code === "unreadable"
                ? t("home-night-unreadable")
                : t("home-night-failed")}
          </Alert>
        ) : null}
      </Box>
    </Box>
  );
}

/** Where the night started, as people say it: "19:00 de ontem", "19:00 de sexta-feira", "19:00 de hoje". */
function nightFromSaid(t: ReturnType<typeof useTranslations>, from: string, to: string): string {
  const time = brasiliaTime(from);
  const fromDay = brasiliaMidnight(new Date(from)).getTime();
  const today = brasiliaMidnight(new Date(to)).getTime();
  if (fromDay === today) return t("home-night-from-today", { time });
  if (fromDay === today - DAY_MS) return t("home-night-from-yesterday", { time });
  const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: "America/Sao_Paulo" }).format(
    new Date(from),
  );
  return t("home-night-from-day", { time, weekday });
}
