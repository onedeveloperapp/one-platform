"use server";

import { runFirmTask } from "@/lib/ai/executor";
import { attachmentOf } from "@/lib/cases/document-prefill-work";
import { supabaseFileStore } from "@/lib/files/store";
import { discardUpload, finishUpload, startUpload } from "@/lib/files/uploads";
import { getMemberContext } from "@/lib/member/context";
import { POP_READING_TASK, type PopRead, readPopOutput } from "@/lib/tasks/pop-reading";
import { docxText } from "@/lib/team/docx-text";
import { createServiceClient } from "@flyee/auth/service";

/**
 * A POP drafted from the firm's own written procedure (migration 0325): who writes the firm's POPs sends the
 * document (a PDF or a Word file, as a library's model is sent, purpose `model_source`), ONE reads it (a shadow
 * task) into a draft of the POP, and the document is taken back at once: nothing of it is kept but the POP the person
 * checks and saves.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type StartedPopUpload =
  | { ok: true; fileId: string; storagePath: string; uploadToken: string }
  | { ok: false; code: string };

export async function startPopUpload(input: { name: string; mime: string; bytes: number }): Promise<StartedPopUpload> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  const { data: pops } = await context.supabase.rpc("firm_pops", { target_org: context.firm.id });
  if ((pops as { can_edit?: boolean } | null)?.can_edit !== true) return { ok: false, code: "not_allowed" };
  const started = await startUpload(context, {
    purpose: "model_source",
    name: String(input?.name ?? "").slice(0, 200) || "procedimento",
    mime: String(input?.mime ?? ""),
    bytes: Number(input?.bytes ?? 0),
  });
  return started.ok
    ? { ok: true, fileId: started.fileId, storagePath: started.storagePath, uploadToken: started.uploadToken }
    : { ok: false, code: started.code };
}

export type PopReadAnswer = { ok: true; read: PopRead } | { ok: false; code: string };

export async function readPopDocument(input: { fileId: string }): Promise<PopReadAnswer> {
  const context = await getMemberContext();
  if (!context?.firm || !UUID.test(String(input?.fileId ?? ""))) return { ok: false, code: "not_found" };
  const fileId = input.fileId;
  const finished = await finishUpload(context, fileId);
  if (!finished.ok) return { ok: false, code: finished.code };
  try {
    const service = createServiceClient();
    const { data: file } = await service
      .from("files")
      .select("storage_path, detected_mime, sha256, purpose, status")
      .eq("id", fileId)
      .eq("org_id", context.firm.id)
      .maybeSingle();
    if (!file || file.status !== "stored" || file.purpose !== "model_source") return { ok: false, code: "not_found" };
    const bytes = await supabaseFileStore(service).get(String(file.storage_path));
    if (!bytes) return { ok: false, code: "not_found" };
    const mime = String(file.detected_mime ?? "").toLowerCase();
    let message: NonNullable<Parameters<typeof runFirmTask>[0]["messages"]>[number];
    if (mime === DOCX) {
      const text = docxText(bytes);
      if (!text) return { ok: false, code: "unreadable" };
      message = { role: "user", content: `Procedimento do escritório:\n${text}` };
    } else {
      const attachment = await attachmentOf(bytes, mime);
      if ("code" in attachment) return { ok: false, code: attachment.code };
      message = { role: "user", content: "Leia o procedimento anexo.", attachments: [attachment] };
    }
    const result = await runFirmTask({
      orgId: context.firm.id,
      task: POP_READING_TASK,
      // Hashed for the record: the file's own hash, never its bytes nor its name.
      input: { sha256: file.sha256 ?? null },
      messages: [message],
      requestedBy: context.userId,
      subject: { type: "file", id: fileId },
    });
    if (result.kind === "replayed") return { ok: false, code: "read_running" };
    if (result.kind !== "finished") return { ok: false, code: result.code };
    return { ok: true, read: readPopOutput(result.output) };
  } catch {
    return { ok: false, code: "failed" };
  } finally {
    // The procedure is read, never kept.
    await discardUpload(context, fileId, "model_source").catch(() => undefined);
  }
}
