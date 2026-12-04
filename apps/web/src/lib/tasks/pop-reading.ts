import type { FirmFunction, PopStep, PopTrigger, PopWho } from "@/lib/tasks/tasks";

/**
 * A POP drafted from the firm's own written procedure (migration 0325, task `tarefas.pop.leitura`): its name, what
 * pulls it and its steps in order, each with its day counted from the event and who does it, kept only as far as the
 * POP's own rules hold (a step's day as `D+N`, at most 30 steps of 160 letters, ten checklist items). The reading
 * decides nothing: the person checks the draft and saves it. Pure.
 */

export const POP_READING_TASK = "tarefas.pop.leitura";

export type PopRead = {
  isProcedure: boolean;
  name: string;
  trigger: PopTrigger;
  steps: PopStep[];
  note: string;
};

const TRIGGER: Record<string, PopTrigger> = {
  prazo: "deadline",
  caso_aberto: "case_opened",
  admissao: "admission",
  saida: "exit",
  manual: "manual",
};
const WHO: Record<string, PopWho> = {
  responsavel: "responsible",
  advogado_do_caso: "case_lawyer",
  funcao: "function",
  quem_aplica: "applier",
};
const FUNCTIONS: readonly FirmFunction[] = ["socio", "advogado", "controladoria", "atendimento"];

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
/** A text as the screens write it: one space between words, no dash, no exclamation mark. */
const plain = (value: unknown, most: number): string =>
  (typeof value === "string" ? value : "")
    .replace(/\s+/g, " ")
    .replace(/\s*[–—]\s*/g, ", ")
    .replace(/!/g, ".")
    .trim()
    .slice(0, most)
    .trim();

export function readPopOutput(raw: unknown): PopRead {
  const answer = record(raw);
  const trigger = TRIGGER[typeof answer.gatilho === "string" ? answer.gatilho : ""] ?? "manual";
  const steps = (Array.isArray(answer.passos) ? answer.passos : []).slice(0, 30).flatMap((item): PopStep[] => {
    const step = record(item);
    const title = plain(step.titulo, 160);
    if (title.length < 2) return [];
    const days =
      typeof step.dias === "number" && Number.isFinite(step.dias)
        ? Math.min(Math.max(Math.round(step.dias), 0), 365)
        : 0;
    let who: PopWho = WHO[typeof step.quem === "string" ? step.quem : ""] ?? "responsible";
    // A case's lawyer is of a deadline's POP only; elsewhere the step is of who cares for the case.
    if (who === "case_lawyer" && trigger !== "deadline") who = "responsible";
    const fn = FUNCTIONS.find((value) => value === step.funcao) ?? null;
    if (who === "function" && !fn) who = "responsible";
    return [
      {
        title,
        offset: `D${step.antes === true ? "-" : "+"}${days}${step.uteis === true ? "u" : ""}`,
        who,
        function: who === "function" ? fn : null,
        user: null,
        one_work: null,
        checklist: (Array.isArray(step.checklist) ? step.checklist : [])
          .map((entry) => plain(entry, 200))
          .filter((entry) => entry.length >= 2)
          .slice(0, 10),
        after: null,
      },
    ];
  });
  return {
    isProcedure: answer.e_procedimento === true,
    name: plain(answer.nome, 80),
    trigger,
    steps,
    note: plain(answer.observacoes, 300),
  };
}
