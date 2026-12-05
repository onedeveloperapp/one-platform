"use client";

import type { CaseState } from "../case-types";
import { useTranslations } from "next-intl";

import { Typography } from "@mui/material";

import MeetingLines, { hasMeetings } from "@/components/meetings/meeting-lines";
import CollapsibleCard from "@/components/product/collapsible-card";
import { caseHolder, firstNameOf } from "@/lib/cases/cases";
import { opensOnArrival } from "@/lib/cases/sections";

type Ready = Extract<CaseState, { kind: "ready" }>;

/**
 * "Reunião com o advogado" on the case (0350, M7's round 4, item F, the canvas the owner agreed with on 2026-12-04):
 * the client asked to talk with a lawyer, in the conversation. A meeting held asks how the case goes on ("Como o caso
 * segue?"), a time the client asked another person to agree on asks it, a meeting set and the times waiting for the
 * client's choice are said, and a case paused until the meeting says so with "Desfazer a pausa". The card is there
 * only while one of them is: the case's story keeps the meetings past.
 */
export default function MeetingCard({
  state,
  writable,
  onChanged,
}: {
  state: Ready;
  writable: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations("product");
  const meetings = state.meetings;

  if (meetings === null) {
    return (
      <CollapsibleCard id="case-meeting" title={t("meeting-section-title")} defaultOpen={false}>
        <Typography variant="body2" className="text-text-secondary">
          {t("meeting-section-error")}
        </Typography>
      </CollapsibleCard>
    );
  }
  if (!hasMeetings(meetings)) return null;

  const holder = caseHolder(state.parties, state.today);
  const client = firstNameOf(holder?.person.full_name ?? "") || t("meeting-client-unnamed");
  const lawyers = state.team
    .filter((member) => member.firmFunction === "socio" || member.firmFunction === "advogado")
    .map((member) => ({ id: member.userId, name: member.name }));
  const decide = meetings.undecided.length > 0;
  const book = meetings.open?.status === "to_person";

  return (
    <CollapsibleCard
      id="case-meeting"
      title={t("meeting-section-title")}
      description={t("meeting-section-hint")}
      ask={
        decide
          ? { tone: "firm", label: t("case-meeting-ask-decide") }
          : book
            ? { tone: "firm", label: t("case-meeting-ask-book") }
            : meetings.open?.status === "offered"
              ? { tone: "client", label: t("case-meeting-ask-choose") }
              : null
      }
      defaultOpen={opensOnArrival(state.case.status, "meeting", decide || book || meetings.paused.length > 0)}
    >
      <MeetingLines meetings={meetings} client={client} lawyers={lawyers} writable={writable} onChanged={onChanged} />
    </CollapsibleCard>
  );
}
