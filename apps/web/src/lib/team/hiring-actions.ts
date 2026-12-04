"use server";

import { revalidatePath } from "next/cache";
import { randomBytes } from "node:crypto";

import { FIRM_FILES_BUCKET } from "@/lib/files/store";
import { downloadUrl, finishUpload } from "@/lib/files/uploads";
import { soon } from "@/lib/jobs/soon";
import { getMemberContext } from "@/lib/member/context";
import { memberUrl } from "@/lib/messages/format";
import {
  type CandidateDetail,
  type CandidateStage,
  criteriaProblems,
  isCandidateStage,
  readCandidate,
} from "@/lib/team/hiring";
import { readResumes } from "@/lib/team/hiring-work";
import { isTeamBond, type TeamBond } from "@/lib/team/people";
import { createServiceClient } from "@flyee/auth/service";
import { HIRING_RULE_VERSION } from "@flyee/rules/hiring";

/**
 * Equipe's vacancies (migration 0324): who manages the selection writes, publishes and closes a vacancy and adds a
 * candidate; whoever sees the vacancy moves a candidate, corrects a mark with the reason and writes after an
 * interview. The criteria are checked by the rule vaga-v1 here and again by the database. Every rule is the
 * database's.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export type HiringResult = { ok: true; code: string } | { ok: false; code: string; field?: string };

function answerOf(
  data: unknown,
  error: { code?: string; message?: string } | null,
): HiringResult & { data?: Record<string, unknown> } {
  if (error) return { ok: false, code: error.code === "42501" ? "not_allowed" : "failed" };
  const answer = (data ?? {}) as Record<string, unknown>;
  if (answer.ok !== true) {
    return {
      ok: false,
      code: String(answer.code ?? "failed"),
      ...(typeof answer.field === "string" ? { field: answer.field } : {}),
    };
  }
  return { ok: true, code: String(answer.code ?? "done"), data: answer };
}

const refresh = () => revalidatePath("/equipe/vagas");

export async function saveVacancy(input: {
  vacancyId?: string | null;
  title: string;
  bond: TeamBond | null;
  costCenterId: string | null;
  about: string;
  criteria: string[];
  interviewers: string[];
}): Promise<HiringResult & { id?: string }> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_allowed" };
  if (input.vacancyId && !isId(input.vacancyId)) return { ok: false, code: "not_found" };
  if (input.bond !== null && !isTeamBond(input.bond)) return { ok: false, code: "invalid_data", field: "bond" };
  if (input.costCenterId && !isId(input.costCenterId))
    return { ok: false, code: "invalid_data", field: "cost_center_id" };
  if (!input.interviewers.every(isId)) return { ok: false, code: "invalid_data", field: "interviewers" };
  const { data, error } = await context.supabase.rpc("save_vacancy", {
    target_org: context.firm.id,
    target_vacancy: input.vacancyId ?? null,
    fields: {
      title: input.title,
      bond: input.bond,
      cost_center_id: input.costCenterId,
      about: input.about,
      criteria: input.criteria.map((criterion) => criterion.trim()).filter(Boolean),
      interviewers: input.interviewers,
    },
  });
  const result = answerOf(data, error);
  if (!result.ok) return result;
  refresh();
  return { ok: true, code: result.code, id: typeof result.data?.id === "string" ? result.data.id : undefined };
}

/** Publishes a draft: its criteria pass the rule here and again in the database; its link is minted here. */
export async function publishVacancy(input: { vacancyId: string }): Promise<HiringResult & { link?: string }> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(input?.vacancyId)) return { ok: false, code: "not_found" };
  const { data: criteria } = await context.supabase
    .from("vacancy_criteria")
    .select("text, position")
    .eq("vacancy_id", input.vacancyId)
    .order("position");
  if (criteriaProblems((criteria ?? []).map((row) => String(row.text))).length > 0) {
    return { ok: false, code: "protected_criterion" };
  }
  const token = randomBytes(24).toString("base64url");
  const { data, error } = await context.supabase.rpc("publish_vacancy", {
    target_vacancy: input.vacancyId,
    target_token: token,
    target_rule: HIRING_RULE_VERSION,
  });
  const result = answerOf(data, error);
  if (!result.ok) return result;
  refresh();
  return { ok: true, code: result.code, link: memberUrl(`/vaga/${token}`) };
}

export async function closeVacancy(input: {
  vacancyId: string;
}): Promise<HiringResult & { removed?: number; kept?: number }> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(input?.vacancyId)) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("close_vacancy", { target_vacancy: input.vacancyId });
  const result = answerOf(data, error);
  if (!result.ok) return result;
  refresh();
  return {
    ok: true,
    code: result.code,
    removed: Number(result.data?.removed ?? 0),
    kept: Number(result.data?.kept ?? 0),
  };
}

export type StartedHiringUpload =
  | { ok: true; fileId: string; storagePath: string; uploadToken: string }
  | { ok: false; code: string };

/** A résumé a person sent the firm by hand, reserved by who manages the selection. */
export async function startHiringUpload(input: {
  name: string;
  mime: string;
  bytes: number;
}): Promise<StartedHiringUpload> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_allowed" };
  const { data, error } = await context.supabase.rpc("reserve_hiring_upload", {
    target_org: context.firm.id,
    target_name: String(input?.name ?? "").slice(0, 200) || "curriculo",
    target_mime: String(input?.mime ?? ""),
    target_bytes: Number(input?.bytes ?? 0),
  });
  if (error) return { ok: false, code: "failed" };
  const reserved = (data ?? {}) as { ok?: boolean; code?: string; file_id?: string; storage_path?: string };
  if (reserved.ok !== true || !reserved.file_id || !reserved.storage_path)
    return { ok: false, code: String(reserved.code ?? "failed") };
  let service: ReturnType<typeof createServiceClient>;
  try {
    service = createServiceClient();
  } catch {
    return { ok: false, code: "backend_not_configured" };
  }
  const { data: signed, error: signError } = await service.storage
    .from(FIRM_FILES_BUCKET)
    .createSignedUploadUrl(reserved.storage_path);
  if (signError || !signed) return { ok: false, code: "storage_unavailable" };
  return { ok: true, fileId: reserved.file_id, storagePath: reserved.storage_path, uploadToken: signed.token };
}

/** A candidate by hand (sent by somebody, by hand, or from the talent bank); ONE reads the résumé right after. */
export async function addCandidate(input: {
  vacancyId: string;
  source: "indicacao" | "manual" | "banco";
  name?: string;
  email?: string;
  phone?: string;
  fileId?: string | null;
  bankCandidateId?: string | null;
}): Promise<HiringResult> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(input?.vacancyId)) return { ok: false, code: "not_found" };
  if (input.fileId) {
    if (!isId(input.fileId)) return { ok: false, code: "invalid_data", field: "file" };
    const finished = await finishUpload(context, input.fileId);
    if (!finished.ok) return { ok: false, code: finished.code };
  }
  const { data, error } = await context.supabase.rpc("add_candidate", {
    target_vacancy: input.vacancyId,
    fields: {
      source: input.source,
      name: input.name ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      candidate_id: input.bankCandidateId ?? null,
    },
    target_file: input.fileId ?? null,
  });
  const result = answerOf(data, error);
  if (!result.ok) return result;
  refresh();
  try {
    const service = createServiceClient();
    soon("resume-reading", () => readResumes(service, Date.now() + 60_000));
  } catch {
    // The sweep reads it.
  }
  return { ok: true, code: result.code };
}

/** A person moves a candidate: to a column, before a card, or out of the selection. */
export async function moveCandidate(input: {
  candidateId: string;
  stage?: CandidateStage;
  beforeId?: string | null;
  notFollowed?: boolean;
}): Promise<HiringResult> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(input?.candidateId)) return { ok: false, code: "not_found" };
  if (input.stage !== undefined && !isCandidateStage(input.stage))
    return { ok: false, code: "invalid_data", field: "stage" };
  if (input.beforeId && !isId(input.beforeId)) return { ok: false, code: "invalid_data", field: "before" };
  const { data, error } = await context.supabase.rpc("move_candidate", {
    target_candidate: input.candidateId,
    target_stage: input.stage ?? null,
    target_before: input.beforeId ?? null,
    target_not_followed: input.notFollowed === true,
  });
  const result = answerOf(data, error);
  if (result.ok) refresh();
  return result.ok ? { ok: true, code: result.code } : result;
}

export async function correctCandidateMark(input: {
  markId: string;
  state: "met" | "unmet" | "unknown";
  reason: string;
}): Promise<HiringResult> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(input?.markId)) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("correct_candidate_mark", {
    target_mark: input.markId,
    target_state: input.state,
    target_reason: input.reason,
  });
  const result = answerOf(data, error);
  if (result.ok) refresh();
  return result.ok ? { ok: true, code: result.code } : result;
}

export async function commentCandidate(input: { candidateId: string; body: string }): Promise<HiringResult> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(input?.candidateId)) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("comment_candidate", {
    target_candidate: input.candidateId,
    target_body: input.body,
  });
  const result = answerOf(data, error);
  return result.ok ? { ok: true, code: result.code } : result;
}

export async function leaveTalentBank(input: { candidateId: string }): Promise<HiringResult> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(input?.candidateId)) return { ok: false, code: "not_found" };
  const { data, error } = await context.supabase.rpc("leave_talent_bank", { target_candidate: input.candidateId });
  const result = answerOf(data, error);
  if (result.ok) refresh();
  return result.ok ? { ok: true, code: result.code } : result;
}

/** One candidate, for whoever sees their vacancy. */
export async function readCandidateDetail(candidateId: string): Promise<CandidateDetail | null> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(candidateId)) return null;
  const { data, error } = await context.supabase.rpc("candidate_detail", { target_candidate: candidateId });
  return error ? null : readCandidate(data);
}

/** The link that opens a résumé: only who sees its candidate reads its row. */
export async function openResume(fileId: string): Promise<{ ok: true; url: string } | { ok: false }> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(fileId)) return { ok: false };
  const link = await downloadUrl(context, fileId);
  return link.ok ? { ok: true, url: link.url } : { ok: false };
}
