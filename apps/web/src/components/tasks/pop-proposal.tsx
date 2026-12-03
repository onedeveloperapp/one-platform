"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Box, Button, Typography } from "@mui/material";

import QuickActions from "@/components/product/quick-actions";
import NiExclamationSquare from "@/icons/nexture/ni-exclamation-square";
import { applyPop, declineDeadlinePop } from "@/lib/tasks/actions";
import type { PopProposal } from "@/lib/tasks/proposals";
import { formatDayBr } from "@flyee/rules/person";

/** A POP's offset in words: "D+1 útil", "D-2 úteis", "D+3". */
export function useOffsetWords() {
  const t = useTranslations("product");
  return (code: string): string => {
    const match = /^D([+-])(\d{1,3})(u?)$/.exec(code);
    if (!match) return code;
    const days = Number(match[2]);
    return match[3]
      ? t(match[1] === "-" ? "pop-offset-before-business" : "pop-offset-after-business", { days })
      : t(match[1] === "-" ? "pop-offset-before" : "pop-offset-after", { days });
  };
}

/**
 * What ONE proposes on a confirmed deadline (migration 0320): the POP of the deadline's act, each task with when it
 * falls (counted on the court's calendar) and who does it, and the person's answer: apply it, or say the deadline takes
 * no POP. ONE chose the POP by the deadline's act and may err: said beside it. It leaves the deadline once answered.
 */
export default function PopProposalBlock({
  proposal,
  caseId,
  mayWork,
  onChanged,
}: {
  proposal: PopProposal;
  caseId: string | null;
  mayWork: boolean;
  onChanged: (said?: string) => void;
}) {
  const t = useTranslations("product");
  const words = useOffsetWords();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const day = (value: string | null) => (value ? (formatDayBr(value)?.slice(0, 5) ?? value) : "");

  const answer = async (apply: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      const result = apply
        ? await applyPop({ popId: proposal.pop.id, deadlineId: proposal.deadlineId, caseId })
        : await declineDeadlinePop({ deadlineId: proposal.deadlineId, caseId });
      if (result.ok)
        onChanged(apply ? t("pop-proposal-applied", { pop: proposal.pop.name }) : t("pop-proposal-declined"));
      else
        setProblem(
          t(
            result.code === "already_answered"
              ? "pop-proposal-error-answered"
              : result.code === "proposal_gone"
                ? "pop-proposal-error-gone"
                : result.code === "not_allowed_in_support_session"
                  ? "task-error-support"
                  : "task-error-failed",
          ),
        );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box
      component="section"
      aria-label={t("pop-proposal-label", { pop: proposal.pop.name })}
      className="border-accent-3/30 bg-accent-3-light/5 flex flex-col gap-2 rounded-xl border p-3"
    >
      <Box className="flex flex-wrap items-center gap-2">
        <Box component="span" aria-hidden className="text-accent-3 flex">
          <NiExclamationSquare size="medium" />
        </Box>
        <Typography variant="body1" className="min-w-0 flex-1">
          {proposal.firstDay && proposal.lastDay
            ? t("pop-proposal-line", {
                pop: proposal.pop.name,
                count: proposal.tasks.length,
                first: day(proposal.firstDay),
                last: day(proposal.lastDay),
              })
            : t("pop-proposal-line-plain", { pop: proposal.pop.name, count: proposal.tasks.length })}
        </Typography>
        {mayWork ? (
          <>
            <Button variant="contained" size="small" disabled={busy} onClick={() => void answer(true)}>
              {t("pop-proposal-apply")}
            </Button>
            <QuickActions
              label={t("pop-proposal-more")}
              actions={[
                { key: "decline", label: t("pop-proposal-decline"), onClick: () => void answer(false), disabled: busy },
              ]}
            />
          </>
        ) : null}
      </Box>
      <Box component="table" className="w-full border-collapse text-sm">
        <Box component="thead">
          <Box component="tr" className="text-text-secondary text-left text-xs">
            <Box component="th" className="py-1 pr-2 font-semibold">
              {t("pop-proposal-col-task")}
            </Box>
            <Box component="th" className="py-1 pr-2 font-semibold">
              {t("pop-proposal-col-when")}
            </Box>
            <Box component="th" className="py-1 font-semibold">
              {t("pop-proposal-col-who")}
            </Box>
          </Box>
        </Box>
        <Box component="tbody">
          {proposal.tasks.map((task, index) => (
            <Box component="tr" key={index} className="border-grey-100 border-t align-top">
              <Box component="td" className="py-1.5 pr-2">
                {task.title}
              </Box>
              <Box component="td" className="py-1.5 pr-2 whitespace-nowrap">
                {task.day ? `${words(task.offset)} · ${day(task.day)}` : words(task.offset)}
                {task.afterEnd ? (
                  <Typography component="span" variant="body2" className="text-accent-3 block">
                    {t("pop-proposal-after-end")}
                  </Typography>
                ) : null}
                {task.moved ? (
                  <Typography component="span" variant="body2" className="text-text-secondary block">
                    {t("pop-proposal-moved")}
                  </Typography>
                ) : null}
              </Box>
              <Box component="td" className="py-1.5">
                {task.byOne ? t("pop-proposal-one") : (task.ownerName ?? t("task-nobody"))}
              </Box>
            </Box>
          ))}
        </Box>
      </Box>
      <Typography variant="body2" className="text-text-secondary">
        {t("pop-proposal-note")}
      </Typography>
      {problem ? (
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {problem}
        </Alert>
      ) : null}
    </Box>
  );
}
