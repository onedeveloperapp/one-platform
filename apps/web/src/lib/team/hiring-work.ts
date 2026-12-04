import "server-only";

import { providerReadiness, runFirmTask } from "@/lib/ai/executor";
import { supabaseFileStore } from "@/lib/files/store";
import type { Sweep } from "@/lib/jobs/schedule";
import { soon } from "@/lib/jobs/soon";
import { docxText } from "@/lib/team/docx-text";
import { type Criterion, HIRING_TASK, readResumeOutput, resumeBriefing } from "@/lib/team/hiring";
import { takeBackFile } from "@flyee/documents/files";
import { measureFile } from "@flyee/documents/measure";
import { pdfWithoutImages } from "@flyee/documents/resume";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * ONE's reading of the résumés (migration 0324): the database hands the résumés that wait, a few at a time
 * (`candidate_reading_due`), each is prepared so the AI never sees the person's photo (a PDF with its images blanked,
 * `pdfWithoutImages`; a Word document as its text alone), and the reading's marks are kept
 * (`record_candidate_reading`). A file that cannot be prepared that way is not sent: its candidate waits for a person
 * with "O ONE não leu". Counts only leave this file.
 */

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

type Due = {
  candidate_id: string;
  org_id: string;
  file_id: string;
  storage_path: string;
  mime: string | null;
  sha256: string | null;
  criteria: Criterion[] | null;
};

/** Reads one résumé; true when its reading was kept, false when it failed (the database tries it again, then gives up). */
async function readOne(service: SupabaseClient, due: Due): Promise<"read" | "failed"> {
  const fail = async () => {
    await service.rpc("record_candidate_reading", {
      target_candidate: due.candidate_id,
      target_marks: [],
      target_failed: true,
    });
    return "failed" as const;
  };
  const criteria = (due.criteria ?? []).filter((criterion) => criterion.id && criterion.text);
  if (criteria.length === 0) {
    await service.rpc("record_candidate_reading", {
      target_candidate: due.candidate_id,
      target_marks: [],
      target_failed: false,
    });
    return "read";
  }
  const bytes = await supabaseFileStore(service).get(due.storage_path);
  if (!bytes) return fail();
  const briefing = resumeBriefing(criteria);
  const mime = String(due.mime ?? "").toLowerCase();
  let message: {
    role: "user";
    content: string;
    attachments?: { kind: "document"; mime: string; dataBase64: string }[];
  };
  if (mime === "application/pdf") {
    const blanked = await pdfWithoutImages(bytes);
    if (!blanked.ok) return fail();
    message = {
      role: "user",
      content: briefing,
      attachments: [
        { kind: "document", mime: "application/pdf", dataBase64: Buffer.from(blanked.bytes).toString("base64") },
      ],
    };
  } else if (mime === DOCX) {
    const text = docxText(bytes);
    if (!text) return fail();
    message = { role: "user", content: `${briefing}\n\nCurrículo:\n${text}` };
  } else {
    return fail();
  }
  const result = await runFirmTask({
    orgId: due.org_id,
    task: HIRING_TASK,
    // Hashed for the record: the criteria and the file's own hash, never its bytes nor the person's name.
    input: { criteria: criteria.map((criterion) => criterion.text), sha256: due.sha256 },
    messages: [message],
    subject: { type: "candidate", id: due.candidate_id },
    idempotencyKey: `curriculo:${due.candidate_id}:${due.sha256 ?? due.file_id}`,
  });
  if (result.kind !== "finished") return fail();
  const marks = readResumeOutput(result.output, criteria).map((mark) => ({
    criterion_id: mark.criterionId,
    state: mark.state,
    excerpt: mark.excerpt,
  }));
  const { error } = await service.rpc("record_candidate_reading", {
    target_candidate: due.candidate_id,
    target_marks: marks,
    target_failed: false,
  });
  return error ? "failed" : "read";
}

export type ConversationResume = "attached" | "not_candidate" | "already_has" | "not_a_resume" | "failed";

/**
 * A PDF or a Word document a person sent in the WhatsApp conversation, joined to their candidate's card (migration
 * 0335): the database says whose résumé it is (a candidate of that number on an open vacancy, with none yet), the
 * backend copies its bytes into a file of the hiring, so the résumé follows the hiring's rules and never the
 * conversation's, and the copy joins the card with the same bytes. ONE reads it right after, as any résumé, without
 * the photo. A copy that does not join is taken back at once. Never throws.
 */
export async function attachResumeFromConversation(
  service: SupabaseClient,
  orgId: string,
  conversationId: string,
  mediaFileId: string,
): Promise<ConversationResume> {
  try {
    const { data, error } = await service.rpc("conversation_resume_candidate", {
      target_org: orgId,
      target_conversation: conversationId,
      target_file: mediaFileId,
    });
    if (error) return "failed";
    const found = (data ?? {}) as {
      ok?: boolean;
      code?: string;
      candidate_id?: string;
      name?: string;
      mime?: string;
      storage_path?: string;
    };
    if (found.ok !== true) {
      return found.code === "not_candidate" || found.code === "already_has" || found.code === "not_a_resume"
        ? found.code
        : "failed";
    }
    if (!found.candidate_id || !found.storage_path || !found.mime) return "failed";
    const store = supabaseFileStore(service);
    const bytes = await store.get(found.storage_path);
    if (!bytes || bytes.byteLength === 0) return "failed";
    const reserved = await store.reserve({
      orgId,
      purpose: "hiring",
      name: found.name || "curriculo",
      mime: found.mime,
      bytes: bytes.byteLength,
    });
    if (!reserved.ok)
      return reserved.code === "type_not_allowed" || reserved.code === "too_large" ? "not_a_resume" : "failed";
    let joined: ConversationResume = "failed";
    try {
      await store.put(reserved.storagePath, bytes, found.mime);
      const confirmed = await store.confirm(reserved.fileId, await measureFile(bytes));
      if (!confirmed.ok) {
        joined = "not_a_resume";
      } else {
        const { data: answer, error: joinError } = await service.rpc("candidate_resume_from_conversation", {
          target_org: orgId,
          target_candidate: found.candidate_id,
          target_file: reserved.fileId,
          target_source_file: mediaFileId,
        });
        const code = joinError ? null : ((answer ?? {}) as { code?: string }).code;
        joined = code === "attached" || code === "not_candidate" || code === "already_has" ? code : "failed";
      }
    } catch {
      joined = "failed";
    }
    if (joined !== "attached") {
      await takeBackFile(store, reserved.fileId, reserved.storagePath);
      return joined;
    }
    soon("resume-reading", () => readResumes(service, Date.now() + 60_000));
    return "attached";
  } catch {
    return "failed";
  }
}

/** A round: the résumés that wait, until none waits or the time is up. */
export async function readResumes(service: SupabaseClient, until: number): Promise<Record<string, number>> {
  const readiness = providerReadiness();
  if (!readiness.fake && !Object.values(readiness.configured).some(Boolean)) return { skipped: 1 };
  const counts: Record<string, number> = { read: 0, failed: 0 };
  for (let turn = 0; turn < 5 && Date.now() < until; turn += 1) {
    const { data, error } = await service.rpc("candidate_reading_due", { target_limit: 5 });
    if (error) throw new Error(`candidate_reading_due failed: ${error.code ?? "unknown"}`);
    const due = (data ?? []) as Due[];
    if (due.length === 0) break;
    for (const item of due) {
      if (Date.now() >= until) break;
      counts[await readOne(service, item).catch(() => "failed" as const)] += 1;
    }
  }
  return counts;
}

export const hiringSweeps: Sweep[] = [
  {
    // Who manages the selection waits on it: also while ONE is used, the database claims each résumé.
    key: "resume-readings",
    when: { every: 5 },
    whileUsed: true,
    ai: [HIRING_TASK],
    run: (service, until) => readResumes(service, until),
  },
  {
    // A résumé reserved and never kept with a candidate, taken back a day later (0324).
    key: "hiring-documents",
    when: { daily: { hour: 5, minute: 55 } },
    run: async (service, until) => {
      const { data, error } = await service.rpc("hiring_unused_documents", { target_limit: 200 });
      if (error) throw new Error(`hiring_unused_documents failed: ${error.code ?? "unknown"}`);
      const store = supabaseFileStore(service);
      let taken = 0;
      for (const row of (data ?? []) as { file_id: string; storage_path: string }[]) {
        if (Date.now() >= until) break;
        if (await takeBackFile(store, row.file_id, row.storage_path)) taken += 1;
      }
      return { taken };
    },
  },
];
