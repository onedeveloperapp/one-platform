"use server";

import { revalidatePath } from "next/cache";
import { createHash, randomBytes } from "node:crypto";

import { runFirmTask } from "@/lib/ai/executor";
import { attachmentOf, IMAGE_MIMES } from "@/lib/cases/document-prefill-work";
import { todayInBrasilia } from "@/lib/deadlines/deadlines";
import { FIRM_FILES_BUCKET, supabaseFileStore } from "@/lib/files/store";
import { discardUpload, finishUpload } from "@/lib/files/uploads";
import { type FirmFunction, isFirmFunction } from "@/lib/firm/roles";
import { getMemberContext } from "@/lib/member/context";
import { dateLabel, memberUrl } from "@/lib/messages/format";
import { popDays, readPopSteps } from "@/lib/tasks/tasks";
import { ADMISSION_TASK, type AdmissionRead, readAdmissionOutput } from "@/lib/team/admission-reading";
import { isTeamBond, type TeamBond } from "@/lib/team/people";
import { createServiceClient } from "@flyee/auth/service";
import { firmFunctionLabel, sendFirmInvitationEmail } from "@flyee/email";

/**
 * The firm's Time (migration 0322): the admission of a person, with the document ONE reads first, the invitation
 * when they will use ONE and the POP of admission; the change of a person; the exit, with its POP and the access ONE
 * ends on its day. Every rule is the database's; the days of a POP are counted here from the rule (`popTaskDay`) as
 * the tasks of a case are.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export type TeamResult = { ok: true; code: string } | { ok: false; code: string; field?: string };

type Answer = { ok?: boolean; code?: string; field?: string; [key: string]: unknown };

function answerOf(data: unknown, error: { code?: string; message?: string } | null): TeamResult & { data?: Answer } {
  if (error) {
    const message = error.message ?? "";
    if (message.includes("not_allowed_in_support_session")) return { ok: false, code: "support_visit" };
    if (message.includes("second_factor") || message.includes("aal2")) return { ok: false, code: "second_factor" };
    return { ok: false, code: error.code === "42501" ? "not_allowed" : "failed" };
  }
  const answer = (data ?? {}) as Answer;
  if (answer.ok !== true) {
    return {
      ok: false,
      code: String(answer.code ?? "failed"),
      ...(answer.field ? { field: String(answer.field) } : {}),
    };
  }
  return { ok: true, code: String(answer.code ?? "done"), data: answer };
}

function refresh(): void {
  revalidatePath("/equipe");
  revalidatePath("/tarefas");
  revalidatePath("/", "layout");
}

/** The days of a POP's steps for an event of the team, from its day: weekends and national holidays only. */
async function teamPopDays(
  supabase: NonNullable<Awaited<ReturnType<typeof getMemberContext>>>["supabase"],
  orgId: string,
  popId: string,
  on: string,
): Promise<(string | null)[] | null> {
  const { data } = await supabase.from("pops").select("steps").eq("id", popId).eq("org_id", orgId).maybeSingle();
  if (!data) return null;
  const today = todayInBrasilia();
  return popDays(
    readPopSteps((data as { steps?: unknown }).steps),
    { startsOn: on, endsOn: on, notBefore: today },
    null,
  ).map((day) => day.day);
}

// ---------- The document of an admission ----------

export type StartedTeamUpload =
  | { ok: true; fileId: string; storagePath: string; uploadToken: string }
  | { ok: false; code: string };

export async function startTeamUpload(input: {
  name: string;
  mime: string;
  bytes: number;
}): Promise<StartedTeamUpload> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_allowed" };
  const { data, error } = await context.supabase.rpc("reserve_team_upload", {
    target_org: context.firm.id,
    target_name: String(input?.name ?? "").slice(0, 200) || "documento",
    target_mime: String(input?.mime ?? ""),
    target_bytes: Number(input?.bytes ?? 0),
  });
  if (error) return { ok: false, code: error.code === "42501" ? "not_allowed" : "failed" };
  const reserved = (data ?? {}) as { ok?: boolean; code?: string; file_id?: string; storage_path?: string };
  if (reserved.ok !== true || !reserved.file_id || !reserved.storage_path) {
    return { ok: false, code: String(reserved.code ?? "failed") };
  }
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

export type AdmissionAnswer = { ok: true; read: AdmissionRead } | { ok: false; code: string };

/**
 * The document of an admission read by ONE (a shadow task): the file the person sent, measured now, within the
 * team's readings of a day. Nothing is written here: the panel fills its fields, each marked as read, and the person
 * admits.
 */
export async function readAdmissionDocument(input: { fileId: string }): Promise<AdmissionAnswer> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(input?.fileId)) return { ok: false, code: "not_found" };

  const finished = await finishUpload(context, input.fileId);
  if (!finished.ok) return { ok: false, code: finished.code };

  const { data: allowed, error } = await context.supabase.rpc("team_document_reading_allowed", {
    target_org: context.firm.id,
  });
  if (error) return { ok: false, code: "failed" };
  const answer = (allowed ?? {}) as { ok?: boolean; code?: string };
  if (answer.ok !== true) return { ok: false, code: String(answer.code ?? "failed") };

  let service: ReturnType<typeof createServiceClient>;
  try {
    service = createServiceClient();
  } catch {
    return { ok: false, code: "backend_not_configured" };
  }
  const { data: file } = await service
    .from("files")
    .select("id, storage_path, detected_mime, sha256, status, purpose")
    .eq("id", input.fileId)
    .eq("org_id", context.firm.id)
    .maybeSingle();
  if (!file || file.status !== "stored" || file.purpose !== "team") return { ok: false, code: "not_found" };
  const mime = String(file.detected_mime ?? "").toLowerCase();
  if (!IMAGE_MIMES.includes(mime) && mime !== "application/pdf") return { ok: false, code: "unsupported_type" };
  const bytes = await supabaseFileStore(service).get(String(file.storage_path));
  if (!bytes) return { ok: false, code: "not_found" };
  const attachment = await attachmentOf(bytes, mime);
  if ("code" in attachment) return { ok: false, code: attachment.code };

  const result = await runFirmTask({
    orgId: context.firm.id,
    task: ADMISSION_TASK,
    // What is hashed for the record: the file's own hash, never its bytes nor its name.
    input: { sha256: file.sha256 ?? null },
    messages: [
      {
        role: "user",
        content: "Leia o documento da admissão anexo.",
        attachments: [attachment],
      },
    ],
    requestedBy: context.userId,
    subject: { type: "file", id: input.fileId },
  });
  if (result.kind === "finished")
    return { ok: true, read: readAdmissionOutput(result.output, { today: todayInBrasilia() }) };
  if (result.kind === "replayed") return { ok: false, code: "read_running" };
  return { ok: false, code: result.code };
}

/** A document of the team sent and never kept: it goes when the panel is closed or another is sent in its place. */
export async function dropTeamUpload(fileId: string): Promise<void> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(fileId)) return;
  // A document a person of the Time keeps never goes: its column is the backend's to read.
  let service: ReturnType<typeof createServiceClient>;
  try {
    service = createServiceClient();
  } catch {
    return;
  }
  const { data: kept } = await service.from("team_people").select("id").eq("file_id", fileId).maybeSingle();
  if (kept) return;
  await discardUpload(context, fileId, "team").catch(() => undefined);
}

// ---------- The admission ----------

export type AdmitInput = {
  name: string;
  bond: TeamBond;
  jobTitle?: string | null;
  cpf?: string | null;
  costCenterId?: string | null;
  admittedOn?: string | null;
  fileId?: string | null;
  /** The person will use ONE: the invitation goes to the address, with the function. */
  usesOne: boolean;
  email?: string | null;
  firmFunction?: FirmFunction | null;
  /** The POP of admission to apply, when the firm has one and the person keeps it ticked. */
  popId?: string | null;
};

export type AdmitResult =
  | { ok: true; code: string; tasks: number; invited: boolean; emailed: boolean; link: string | null }
  | { ok: false; code: string; field?: string };

export async function admitTeamPerson(input: AdmitInput): Promise<AdmitResult> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_allowed" };
  if (!isTeamBond(input?.bond)) return { ok: false, code: "invalid_data", field: "bond" };
  const admittedOn = input.admittedOn && DAY.test(input.admittedOn) ? input.admittedOn : todayInBrasilia();
  if (input.costCenterId && !isId(input.costCenterId))
    return { ok: false, code: "invalid_data", field: "cost_center_id" };
  if (input.fileId && !isId(input.fileId)) return { ok: false, code: "invalid_data", field: "file_id" };
  if (input.popId && !isId(input.popId)) return { ok: false, code: "pop_not_found" };
  const usesOne = input.usesOne === true;
  if (usesOne && !isFirmFunction(input.firmFunction))
    return { ok: false, code: "invalid_data", field: "firm_function" };

  const email = (input.email ?? "").trim().toLowerCase();
  const token = usesOne ? randomBytes(32).toString("base64url") : null;
  const days = input.popId ? await teamPopDays(context.supabase, context.firm.id, input.popId, admittedOn) : null;
  if (input.popId && !days) return { ok: false, code: "pop_not_found" };

  const { data, error } = await context.supabase.rpc("admit_team_person", {
    target_org: context.firm.id,
    fields: {
      name: input.name,
      bond: input.bond,
      job_title: input.jobTitle ?? null,
      cpf: input.cpf ?? null,
      cost_center_id: input.costCenterId ?? null,
      admitted_on: admittedOn,
      file_id: input.fileId ?? null,
      uses_one: usesOne,
      email: email || null,
      firm_function: usesOne ? input.firmFunction : null,
    },
    target_token_hash: token ? createHash("sha256").update(token, "utf8").digest("hex") : null,
    target_pop: input.popId ?? null,
    target_days: days,
  });
  const result = answerOf(data, error);
  if (!result.ok) return result;
  refresh();
  const tasks = Number(result.data?.tasks ?? 0);
  if (!token) return { ok: true, code: result.code, tasks, invited: false, emailed: false, link: null };

  const link = memberUrl(`/convite/${token}`);
  const expiresAt = typeof result.data?.expires_at === "string" ? result.data.expires_at : null;
  const sent = await sendFirmInvitationEmail(
    email,
    {
      locale: context.locale,
      firmName: context.firm.name,
      inviterName: context.profile.displayName || null,
      functionLabel: firmFunctionLabel(context.locale, input.firmFunction as FirmFunction),
      acceptUrl: link,
      expiresLabel: expiresAt ? dateLabel(expiresAt, context.locale) : "",
    },
    context.email || null,
  ).catch(() => ({ sent: false }));
  return { ok: true, code: result.code, tasks, invited: true, emailed: sent.sent, link: sent.sent ? null : link };
}

// ---------- A person of the Time ----------

export async function saveTeamPerson(input: {
  personId: string;
  name?: string;
  jobTitle?: string | null;
  bond?: TeamBond | null;
  costCenterId?: string | null;
  cpf?: string | null;
  admittedOn?: string | null;
}): Promise<TeamResult> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(input?.personId)) return { ok: false, code: "not_found" };
  const fields: Record<string, unknown> = {};
  if (input.name !== undefined) fields.name = input.name;
  if (input.jobTitle !== undefined) fields.job_title = input.jobTitle;
  if (input.bond !== undefined) {
    if (input.bond !== null && !isTeamBond(input.bond)) return { ok: false, code: "invalid_data", field: "bond" };
    fields.bond = input.bond;
  }
  if (input.costCenterId !== undefined) {
    if (input.costCenterId !== null && !isId(input.costCenterId)) {
      return { ok: false, code: "invalid_data", field: "cost_center_id" };
    }
    fields.cost_center_id = input.costCenterId;
  }
  if (input.cpf !== undefined) fields.cpf = input.cpf;
  if (input.admittedOn !== undefined) {
    if (input.admittedOn !== null && !DAY.test(input.admittedOn)) {
      return { ok: false, code: "invalid_data", field: "admitted_on" };
    }
    fields.admitted_on = input.admittedOn;
  }
  const { data, error } = await context.supabase.rpc("save_team_person", { target_person: input.personId, fields });
  const result = answerOf(data, error);
  if (result.ok) refresh();
  return result.ok ? { ok: true, code: result.code } : result;
}

// ---------- The exit ----------

export type ExitResult =
  | { ok: true; code: string; tasks: number; accessEnded: boolean }
  | { ok: false; code: string; field?: string };

export async function registerTeamExit(input: {
  personId: string;
  leftOn: string;
  reason: string;
  popId?: string | null;
}): Promise<ExitResult> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(input?.personId)) return { ok: false, code: "not_found" };
  if (!DAY.test(String(input.leftOn ?? ""))) return { ok: false, code: "invalid_data", field: "left_on" };
  if (input.popId && !isId(input.popId)) return { ok: false, code: "pop_not_found" };
  const days = input.popId ? await teamPopDays(context.supabase, context.firm.id, input.popId, input.leftOn) : null;
  if (input.popId && !days) return { ok: false, code: "pop_not_found" };
  const { data, error } = await context.supabase.rpc("register_team_exit", {
    target_person: input.personId,
    target_on: input.leftOn,
    target_reason: input.reason,
    target_pop: input.popId ?? null,
    target_days: days,
  });
  const result = answerOf(data, error);
  if (!result.ok) return result;
  refresh();
  return {
    ok: true,
    code: result.code,
    tasks: Number(result.data?.tasks ?? 0),
    accessEnded: result.data?.access_ended === true,
  };
}
