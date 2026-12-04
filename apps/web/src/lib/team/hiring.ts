import { isTeamBond, type TeamBond } from "@/lib/team/people";
import { protectedCriterion, type ProtectedFactor } from "@flyee/rules/hiring";

/**
 * Equipe's vacancies (migration 0324): what `firm_vacancies` and `candidate_detail` answer, the board's columns, the
 * check of a vacancy's criteria by the rule vaga-v1 and what ONE read of a résumé (`vaga.curriculo.leitura`): each
 * criterion met, not met or not informed, with its excerpt; never a score nor an order. Pure.
 */

export const HIRING_TASK = "vaga.curriculo.leitura";

export const CANDIDATE_STAGES = [
  "inscritos",
  "triagem",
  "entrevista_rh",
  "teste",
  "entrevista_gestor",
  "proposta",
  "contratado",
] as const;
export type CandidateStage = (typeof CANDIDATE_STAGES)[number];
export const isCandidateStage = (value: unknown): value is CandidateStage =>
  typeof value === "string" && (CANDIDATE_STAGES as readonly string[]).includes(value);

export const CANDIDATE_SOURCES = ["site", "whatsapp", "indicacao", "manual", "banco"] as const;
export type CandidateSource = (typeof CANDIDATE_SOURCES)[number];

export type MarkState = "met" | "unmet" | "unknown";
const isMarkState = (value: unknown): value is MarkState => value === "met" || value === "unmet" || value === "unknown";

export type Criterion = { id: string; position: number; text: string };

export type CandidateCard = {
  id: string;
  name: string;
  source: CandidateSource;
  stage: CandidateStage;
  createdAt: string;
  reading: "waiting" | "read" | "failed" | "none";
  notFollowed: boolean;
  bank: boolean;
  marks: { position: number; state: MarkState }[];
};

export type Vacancy = {
  id: string;
  title: string;
  bond: TeamBond | null;
  costCenterId: string | null;
  costCenter: string | null;
  about: string | null;
  status: "draft" | "open" | "closed";
  /** The public link's token, while the vacancy is open. */
  token: string | null;
  openedAt: string | null;
  closedAt: string | null;
  criteria: Criterion[];
  interviewers: string[];
  candidates: CandidateCard[];
};

export type HiringData = {
  manages: boolean;
  vacancies: Vacancy[];
  /** The talent bank, for who manages the selection; null for an interviewer. */
  bank: { id: string; name: string; agreedAt: string | null; vacancy: string | null }[] | null;
  people: { id: string; name: string }[];
};

export type CandidateDetail = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  source: CandidateSource;
  stage: CandidateStage;
  createdAt: string;
  resumeFileId: string | null;
  reading: CandidateCard["reading"];
  bankAgreedAt: string | null;
  bankLeftAt: string | null;
  notFollowed: boolean;
  vacancy: string | null;
  marks: {
    id: string;
    position: number;
    criterion: string;
    state: MarkState;
    excerpt: string | null;
    byOne: boolean;
    correctedReason: string | null;
    correctedBy: string | null;
  }[];
  comments: { id: string; body: string; at: string; author: string | null }[];
  events: { kind: string; data: Record<string, unknown>; at: string; actor: string | null }[];
};

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const number = (value: unknown): number | null => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const sourceOf = (value: unknown): CandidateSource =>
  (CANDIDATE_SOURCES as readonly unknown[]).includes(value) ? (value as CandidateSource) : "manual";
const readingOf = (value: unknown): CandidateCard["reading"] =>
  value === "read" || value === "failed" || value === "none" ? value : "waiting";

function criteriaOf(value: unknown): Criterion[] {
  return list(value).flatMap((item) => {
    const row = record(item);
    const id = text(row?.id);
    const position = number(row?.position);
    const words = text(row?.text);
    return id && position !== null && words ? [{ id, position, text: words }] : [];
  });
}

function cardOf(value: unknown): CandidateCard | null {
  const row = record(value);
  const id = text(row?.id);
  const name = text(row?.name);
  if (!row || !id || !name || !isCandidateStage(row.stage)) return null;
  return {
    id,
    name,
    source: sourceOf(row.source),
    stage: row.stage,
    createdAt: text(row.created_at) ?? "",
    reading: readingOf(row.reading),
    notFollowed: row.not_followed === true,
    bank: row.bank === true,
    marks: list(row.marks).flatMap((item) => {
      const mark = record(item);
      const position = number(mark?.position);
      return mark && position !== null && isMarkState(mark.state) ? [{ position, state: mark.state }] : [];
    }),
  };
}

/** The answer of `firm_vacancies`, or null when it says nothing (not of the firm) or cannot be read. */
export function readHiring(value: unknown): HiringData | null {
  const row = record(value);
  if (!row || !Array.isArray(row.vacancies)) return null;
  return {
    manages: row.manages === true,
    vacancies: row.vacancies.flatMap((item) => {
      const v = record(item);
      const id = text(v?.id);
      const title = text(v?.title);
      if (!v || !id || !title) return [];
      return [
        {
          id,
          title,
          bond: isTeamBond(v.bond) ? v.bond : null,
          costCenterId: text(v.cost_center_id),
          costCenter: text(v.cost_center),
          about: text(v.about),
          status: v.status === "open" || v.status === "closed" ? v.status : "draft",
          token: text(v.token),
          openedAt: text(v.opened_at),
          closedAt: text(v.closed_at),
          criteria: criteriaOf(v.criteria),
          interviewers: list(v.interviewers).filter((user): user is string => typeof user === "string"),
          candidates: list(v.candidates)
            .map(cardOf)
            .filter((card): card is CandidateCard => card !== null),
        },
      ];
    }),
    bank: Array.isArray(row.bank)
      ? row.bank.flatMap((item) => {
          const person = record(item);
          const id = text(person?.id);
          const name = text(person?.name);
          return person && id && name
            ? [{ id, name, agreedAt: text(person.agreed_at), vacancy: text(person.vacancy) }]
            : [];
        })
      : null,
    people: list(row.people).flatMap((item) => {
      const person = record(item);
      const id = text(person?.id);
      const name = text(person?.name);
      return id && name ? [{ id, name }] : [];
    }),
  };
}

/** The answer of `candidate_detail`, or null. */
export function readCandidate(value: unknown): CandidateDetail | null {
  const row = record(value);
  const id = text(row?.id);
  const name = text(row?.name);
  if (!row || !id || !name || !isCandidateStage(row.stage)) return null;
  return {
    id,
    name,
    email: text(row.email),
    phone: text(row.phone),
    source: sourceOf(row.source),
    stage: row.stage,
    createdAt: text(row.created_at) ?? "",
    resumeFileId: text(row.resume_file_id),
    reading: readingOf(row.reading),
    bankAgreedAt: text(row.bank_agreed_at),
    bankLeftAt: text(row.bank_left_at),
    notFollowed: row.not_followed === true,
    vacancy: text(row.vacancy),
    marks: list(row.marks).flatMap((item) => {
      const mark = record(item);
      const markId = text(mark?.id);
      const position = number(mark?.position);
      const criterion = text(mark?.criterion);
      return mark && markId && position !== null && criterion && isMarkState(mark.state)
        ? [
            {
              id: markId,
              position,
              criterion,
              state: mark.state,
              excerpt: text(mark.excerpt),
              byOne: mark.by_one !== false,
              correctedReason: text(mark.corrected_reason),
              correctedBy: text(mark.corrected_by),
            },
          ]
        : [];
    }),
    comments: list(row.comments).flatMap((item) => {
      const comment = record(item);
      const commentId = text(comment?.id);
      const body = text(comment?.body);
      return comment && commentId && body
        ? [{ id: commentId, body, at: text(comment.at) ?? "", author: text(comment.author) }]
        : [];
    }),
    events: list(row.events).flatMap((item) => {
      const event = record(item);
      const kind = text(event?.kind);
      return event && kind
        ? [{ kind, data: record(event.data) ?? {}, at: text(event.at) ?? "", actor: text(event.actor) }]
        : [];
    }),
  };
}

/** The phone a screen shows: its middle hidden, as the CPF is in a list ("(11) 9****-5678"). */
export function maskedPhone(phone: string | null): string | null {
  if (!phone) return null;
  const local = phone.startsWith("55") && phone.length >= 12 ? phone.slice(2) : phone;
  if (local.length < 10) return null;
  return `(${local.slice(0, 2)}) ${local.slice(2, 3)}****-${local.slice(-4)}`;
}

/** Each criterion a vacancy may not ask (vaga-v1), by its place in the list, with the reason and the words. */
export function criteriaProblems(
  criteria: readonly string[],
): { index: number; factor: ProtectedFactor; words: string }[] {
  return criteria.flatMap((criterion, index) => {
    const found = protectedCriterion(criterion);
    return found ? [{ index, factor: found.factor, words: found.words }] : [];
  });
}

/** What ONE read of a résumé, as the database keeps it: one mark per criterion of the vacancy, by its number. */
export function readResumeOutput(
  raw: unknown,
  criteria: readonly Criterion[],
): { criterionId: string; state: MarkState; excerpt: string }[] {
  const answer = record(raw) ?? {};
  const byPosition = new Map(criteria.map((criterion) => [criterion.position, criterion.id]));
  const seen = new Set<string>();
  const STATE: Record<string, MarkState> = { atendido: "met", nao_atendido: "unmet", nao_informado: "unknown" };
  return list(answer.criterios).flatMap((item) => {
    const row = record(item);
    const position = number(row?.numero);
    const criterionId = position !== null ? byPosition.get(position) : undefined;
    const state = typeof row?.estado === "string" ? STATE[row.estado] : undefined;
    if (!row || !criterionId || !state || seen.has(criterionId)) return [];
    seen.add(criterionId);
    const excerpt =
      state === "unknown"
        ? ""
        : (typeof row.trecho === "string" ? row.trecho : "").replace(/\s+/g, " ").trim().slice(0, 400);
    return [{ criterionId, state, excerpt }];
  });
}

/** The briefing of a résumé's reading: the vacancy's criteria by their numbers, never anybody's data. */
export const resumeBriefing = (criteria: readonly Criterion[]): string =>
  ["Critérios da vaga:", ...criteria.map((criterion) => `${criterion.position}. ${criterion.text}`)].join("\n");
