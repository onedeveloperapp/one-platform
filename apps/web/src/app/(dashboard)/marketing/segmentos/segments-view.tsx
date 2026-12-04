"use client";

import SegmentsCard from "./segments-card";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Alert, Box, Button } from "@mui/material";

import PageHeader from "@/components/product/page-header";
import type { PeopleNumbers, Segment } from "@/lib/people/people";
import type { MarketingTerm } from "@/lib/people/read";

export type SegmentsState =
  | {
      kind: "ready";
      numbers: PeopleNumbers;
      /** Null for who does not manage the segments, or when they could not be read. */
      segments: Segment[] | null;
      term: MarketingTerm;
      factor: "ok" | "challenge" | "missing";
    }
  | { kind: "no-firm" }
  | { kind: "unavailable" }
  | { kind: "error" };

/**
 * Marketing's segments (0134): the card that was the foot of Pessoas, now a page of Marketing beside the Funil, with
 * the same term, the same people who make them and the same exports.
 */
export default function SegmentsView({ state }: { state: SegmentsState }) {
  const t = useTranslations("product");
  const router = useRouter();
  return (
    <Box className="flex flex-col gap-5">
      <PageHeader
        title={t("segments-page-title")}
        crumbs={[
          { label: t("settings-home"), href: "/inicio" },
          { label: t("funil-crumb-marketing") },
          { label: t("segments-page-title") },
        ]}
      />
      {state.kind === "ready" ? (
        <SegmentsCard segments={state.segments} term={state.term} factor={state.factor} numbers={state.numbers} />
      ) : (
        <Alert
          severity={state.kind === "error" ? "error" : "info"}
          className="neutral bg-background-paper/60!"
          action={
            state.kind === "error" ? (
              <Button color="inherit" size="small" onClick={() => router.refresh()}>
                {t("team-retry")}
              </Button>
            ) : undefined
          }
        >
          {state.kind === "error"
            ? t("segments-load-error")
            : state.kind === "no-firm"
              ? t("cases-no-firm-title")
              : t("settings-unavailable")}
        </Alert>
      )}
    </Box>
  );
}
