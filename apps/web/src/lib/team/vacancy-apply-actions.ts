"use server";

import { FIRM_FILES_BUCKET, supabaseFileStore } from "@/lib/files/store";
import { soon } from "@/lib/jobs/soon";
import { createAnonClient } from "@/lib/public-content";
import { readResumes } from "@/lib/team/hiring-work";
import { isSupportVisit } from "@/lib/whatsapp/session";
import { createServiceClient } from "@flyee/auth/service";
import { measureFile } from "@flyee/documents/measure";

/**
 * Applying by a vacancy's public link (migration 0324): whoever applies has no account, the token in the address is
 * the vacancy's. The résumé goes straight to storage under a reservation the database made for the vacancy's firm,
 * the backend measures it, and the application is kept by the database, which checks everything again; ONE reads the
 * résumé right after the answer.
 */

const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ApplyResult = { ok: true } | { ok: false; code: string; field?: string };

function backend() {
  try {
    return createServiceClient();
  } catch {
    return null;
  }
}

export type StartedApplication =
  | { ok: true; fileId: string; storagePath: string; uploadToken: string }
  | { ok: false; code: string };

export async function startApplicationUpload(
  token: string,
  input: { name: string; mime: string; bytes: number },
): Promise<StartedApplication> {
  if (!TOKEN.test(String(token ?? ""))) return { ok: false, code: "not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed" };
  const anon = createAnonClient();
  const service = backend();
  if (!anon || !service) return { ok: false, code: "unavailable" };
  const { data, error } = await anon.rpc("vacancy_apply_reserve", {
    target_token: token,
    target_name: String(input?.name ?? "").slice(0, 200) || "curriculo",
    target_mime: String(input?.mime ?? ""),
    target_bytes: Number(input?.bytes ?? 0),
  });
  if (error) return { ok: false, code: "failed" };
  const reserved = (data ?? {}) as { ok?: boolean; code?: string; file_id?: string; storage_path?: string };
  if (reserved.ok !== true || !reserved.file_id || !reserved.storage_path) {
    return { ok: false, code: String(reserved.code ?? "failed") };
  }
  const { data: signed, error: signError } = await service.storage
    .from(FIRM_FILES_BUCKET)
    .createSignedUploadUrl(reserved.storage_path);
  if (signError || !signed) return { ok: false, code: "storage_unavailable" };
  return { ok: true, fileId: reserved.file_id, storagePath: reserved.storage_path, uploadToken: signed.token };
}

export async function sendApplication(
  token: string,
  input: { fileId: string; name: string; email: string; phone: string; bank: boolean; bankText: string },
): Promise<ApplyResult> {
  if (!TOKEN.test(String(token ?? "")) || !UUID.test(String(input?.fileId ?? "")))
    return { ok: false, code: "not_found" };
  if (await isSupportVisit()) return { ok: false, code: "not_allowed" };
  const anon = createAnonClient();
  const service = backend();
  if (!anon || !service) return { ok: false, code: "unavailable" };

  // The résumé this request reserved: a file of the hiring, reserved by nobody's account and not measured yet.
  const { data: file } = await service
    .from("files")
    .select("id, storage_path, status, purpose, uploaded_by")
    .eq("id", input.fileId)
    .maybeSingle();
  if (!file || file.purpose !== "hiring" || file.uploaded_by !== null) return { ok: false, code: "not_found" };
  if (file.status === "reserved") {
    const store = supabaseFileStore(service);
    const bytes = await store.get(String(file.storage_path));
    if (!bytes) return { ok: false, code: "not_uploaded" };
    const confirmed = await store.confirm(input.fileId, await measureFile(bytes));
    if (!confirmed.ok) {
      await store.remove([String(file.storage_path)]).catch(() => undefined);
      return { ok: false, code: confirmed.reason ?? confirmed.code };
    }
  } else if (file.status !== "stored") {
    return { ok: false, code: "rejected" };
  }

  const { data, error } = await anon.rpc("vacancy_apply", {
    target_token: token,
    fields: {
      name: input.name,
      email: input.email,
      phone: input.phone,
      bank: input.bank === true,
      bank_text: input.bank ? input.bankText : null,
    },
    target_file: input.fileId,
  });
  if (error) return { ok: false, code: "failed" };
  const answer = (data ?? {}) as { ok?: boolean; code?: string; field?: string };
  if (answer.ok !== true) {
    return { ok: false, code: String(answer.code ?? "failed"), ...(answer.field ? { field: answer.field } : {}) };
  }
  soon("resume-reading", () => readResumes(service, Date.now() + 60_000));
  return { ok: true };
}
