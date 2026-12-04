import { isTeamBond, type TeamBond } from "@/lib/team/people";
import { isValidCpf, onlyDigits } from "@flyee/fields";

/**
 * The document of an admission, read by ONE (migration 0322, task `equipe.admissao.leitura`): the contract or the
 * registration form says the name, the CPF, the first day, the job and the bond, kept only as far as the form's checks
 * hold. Never a salary nor anything sensitive: the prompt asks none, and nothing else is kept. The reading decides
 * nothing: who manages the team admits the person.
 */

export const ADMISSION_TASK = "equipe.admissao.leitura";

export type AdmissionRead = {
  /** It is a document of an admission, by the model's word. */
  isAdmission: boolean;
  name: string;
  /** Eleven digits that check, or "". */
  cpf: string;
  /** The first day, within a year either side of today, or "". */
  admittedOn: string;
  jobTitle: string;
  bond: TeamBond | null;
  note: string;
};

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const text = (value: unknown, most: number): string =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, most) : "";

/** A day of the calendar within a year of `today`, or "". */
function dayOf(value: unknown, today: string): string {
  const day = text(value, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return "";
  const base = new Date(`${today}T12:00:00Z`).getTime();
  return Math.abs(date.getTime() - base) <= 400 * 86_400_000 ? day : "";
}

/** The copy rules of the screens: no dash, no exclamation mark. */
const plain = (value: string) => value.replace(/\s*[–—]\s*/g, ", ").replace(/!/g, ".");

/** The answer of the reading, as the panel of the admission takes it. */
export function readAdmissionOutput(raw: unknown, input: { today: string }): AdmissionRead {
  const answer = record(raw);
  const cpf = onlyDigits(text(answer.cpf, 20));
  const name = plain(text(answer.nome, 120));
  const job = plain(text(answer.cargo, 80));
  return {
    isAdmission: answer.e_documento_de_admissao === true,
    name: name.length >= 2 ? name : "",
    cpf: cpf.length === 11 && isValidCpf(cpf) ? cpf : "",
    admittedOn: dayOf(answer.data_admissao, input.today),
    jobTitle: job.length >= 2 ? job : "",
    bond: isTeamBond(answer.vinculo) ? answer.vinculo : null,
    note: plain(text(answer.observacoes, 300)),
  };
}
