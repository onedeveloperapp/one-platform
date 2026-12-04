"use server";

import { revalidatePath } from "next/cache";

import { runFirmTask } from "@/lib/ai/executor";
import { attachmentOf, IMAGE_MIMES } from "@/lib/cases/document-prefill-work";
import { FIRM_FILES_BUCKET, supabaseFileStore } from "@/lib/files/store";
import { downloadUrl, finishUpload } from "@/lib/files/uploads";
import { getMemberContext } from "@/lib/member/context";
import { monthOf, PAYROLL_TASK, type PayrollRead, type PayrollValue, readPayrollOutput } from "@/lib/team/payroll";
import { createServiceClient } from "@flyee/auth/service";

/**
 * The month's payroll (migration 0323): who operates the books sends the accountant's report, ONE reads it (a shadow
 * task) and its lines become the open month's, matched to the Time by the database; a person types what ONE did not
 * read, answers a name the Time lacks, and closes the month, which writes its bills to pay. Every rule is the
 * database's.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export type PayrollResult = { ok: true; code: string } | { ok: false; code: string; field?: string };

function answerOf(
  data: unknown,
  error: { code?: string; message?: string } | null,
): PayrollResult & { data?: Record<string, unknown> } {
  if (error) {
    const message = error.message ?? "";
    if (message.includes("payroll_reading_empty")) return { ok: false, code: "nothing_read" };
    return { ok: false, code: error.code === "42501" ? "not_allowed" : "failed" };
  }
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

const refresh = () => {
  revalidatePath("/equipe/folha");
  revalidatePath("/financeiro/contas");
};

export type StartedPayrollUpload =
  | { ok: true; fileId: string; storagePath: string; uploadToken: string }
  | { ok: false; code: string };

export async function startPayrollUpload(input: {
  name: string;
  mime: string;
  bytes: number;
}): Promise<StartedPayrollUpload> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_allowed" };
  const { data, error } = await context.supabase.rpc("reserve_payroll_upload", {
    target_org: context.firm.id,
    target_name: String(input?.name ?? "").slice(0, 200) || "folha",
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

export type PayrollReadAnswer =
  | { ok: true; lines: number; unmatched: number; note: string; otherMonth: string | null }
  | { ok: false; code: string };

/**
 * The accountant's report of a month, read by ONE and kept as the open month's lines: the file measured now, within
 * the readings of a day; a report of another month is said so, and kept for the month the person chose. A value ONE
 * could not read stays empty for a person to type.
 */
export async function readPayrollReport(input: { fileId: string; month: string }): Promise<PayrollReadAnswer> {
  const context = await getMemberContext();
  const month = monthOf(input?.month);
  if (!context?.firm || !isId(input?.fileId) || !month) return { ok: false, code: "not_found" };

  const finished = await finishUpload(context, input.fileId);
  if (!finished.ok) return { ok: false, code: finished.code };

  const { data: allowed, error } = await context.supabase.rpc("payroll_reading_allowed", {
    target_org: context.firm.id,
  });
  if (error) return { ok: false, code: "failed" };
  const gate = (allowed ?? {}) as { ok?: boolean; code?: string };
  if (gate.ok !== true) return { ok: false, code: String(gate.code ?? "failed") };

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
  if (!file || file.status !== "stored" || file.purpose !== "payroll") return { ok: false, code: "not_found" };
  const mime = String(file.detected_mime ?? "").toLowerCase();
  if (!IMAGE_MIMES.includes(mime) && mime !== "application/pdf") return { ok: false, code: "unsupported_type" };
  const bytes = await supabaseFileStore(service).get(String(file.storage_path));
  if (!bytes) return { ok: false, code: "not_found" };
  const attachment = await attachmentOf(bytes, mime);
  if ("code" in attachment) return { ok: false, code: attachment.code };

  const result = await runFirmTask({
    orgId: context.firm.id,
    task: PAYROLL_TASK,
    // What is hashed for the record: the month and the file's own hash, never its bytes nor its name.
    input: { month, sha256: file.sha256 ?? null },
    messages: [
      {
        role: "user",
        content: `O relatório é da folha de ${month.slice(5, 7)}/${month.slice(0, 4)}.`,
        attachments: [attachment],
      },
    ],
    requestedBy: context.userId,
    subject: { type: "file", id: input.fileId },
  });
  if (result.kind === "replayed") return { ok: false, code: "read_running" };
  if (result.kind !== "finished") return { ok: false, code: result.code };
  const read: PayrollRead = readPayrollOutput(result.output);
  if (!read.isPayroll) return { ok: false, code: "not_payroll" };
  if (read.lines.length === 0) return { ok: false, code: "nothing_read" };

  const { data, error: recordError } = await context.supabase.rpc("record_payroll_reading", {
    target_org: context.firm.id,
    target_month: month,
    target_file: input.fileId,
    target_lines: read.lines.map((line) => ({
      name: line.name,
      cpf: line.cpf,
      gross_cents: line.cents.gross,
      charges_cents: line.cents.charges,
      benefits_cents: line.cents.benefits,
      net_cents: line.cents.net,
    })),
  });
  const recorded = answerOf(data, recordError);
  if (!recorded.ok) return recorded;
  refresh();
  return {
    ok: true,
    lines: Number(recorded.data?.lines ?? 0),
    unmatched: Number(recorded.data?.unmatched ?? 0),
    note: read.note,
    otherMonth: read.month && read.month !== month ? read.month : null,
  };
}

/** A line of an open month: values typed, the person of the Time, set aside, or the name included in the Time. */
export async function savePayrollLine(input: {
  lineId: string;
  cents?: Partial<Record<PayrollValue, number>>;
  personId?: string | null;
  setAside?: boolean;
  include?: { bond: "empregado" | "estagiario" };
}): Promise<PayrollResult> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(input?.lineId)) return { ok: false, code: "not_found" };
  const fields: Record<string, unknown> = {};
  for (const [value, amount] of Object.entries(input.cents ?? {})) {
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 0) {
      return { ok: false, code: "invalid_data", field: `${value}_cents` };
    }
    fields[`${value}_cents`] = amount;
  }
  if (input.personId !== undefined) {
    if (input.personId !== null && !isId(input.personId))
      return { ok: false, code: "invalid_data", field: "team_person_id" };
    fields.team_person_id = input.personId;
  }
  if (input.setAside !== undefined) fields.set_aside = input.setAside;
  if (input.include) {
    fields.include = true;
    fields.bond = input.include.bond;
  }
  const { data, error } = await context.supabase.rpc("save_payroll_line", { target_line: input.lineId, fields });
  const result = answerOf(data, error);
  if (result.ok) refresh();
  return result.ok ? { ok: true, code: result.code } : result;
}

export type CloseResult = { ok: true; bills: number; totalCents: number } | { ok: false; code: string; field?: string };

/** Closes a month's payroll: its bills to pay are written to the books, and the month does not change again. */
export async function closePayroll(input: { month: string; payOn: string }): Promise<CloseResult> {
  const context = await getMemberContext();
  const month = monthOf(input?.month);
  if (!context?.firm || !month) return { ok: false, code: "not_found" };
  if (!DAY.test(String(input.payOn ?? ""))) return { ok: false, code: "invalid_data", field: "pay_on" };
  const { data, error } = await context.supabase.rpc("close_payroll", {
    target_org: context.firm.id,
    target_month: month,
    target_pay_on: input.payOn,
  });
  const result = answerOf(data, error);
  if (!result.ok) return result;
  refresh();
  revalidatePath("/inicio");
  return { ok: true, bills: Number(result.data?.bills ?? 0), totalCents: Number(result.data?.total_cents ?? 0) };
}

/** The link that opens the accountant's report of a month: only who reads the books sees its row (0323). */
export async function openPayrollReport(fileId: string): Promise<{ ok: true; url: string } | { ok: false }> {
  const context = await getMemberContext();
  if (!context?.firm || !isId(fileId)) return { ok: false };
  const link = await downloadUrl(context, fileId);
  return link.ok ? { ok: true, url: link.url } : { ok: false };
}
