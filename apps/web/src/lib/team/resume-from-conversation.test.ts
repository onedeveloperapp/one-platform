import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/executor", () => ({
  providerReadiness: () => ({ fake: true, configured: {} }),
  runFirmTask: vi.fn(),
}));
vi.mock("@/lib/jobs/soon", () => ({ soon: vi.fn(() => true) }));

import { attachResumeFromConversation } from "@/lib/team/hiring-work";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Every id here is invented. */
const ORG = "b3350000-0000-4000-8000-00000000000a";
const CONVERSATION = "c3350000-0000-4000-8000-000000000001";
const MEDIA = "d3350000-0000-4000-8000-000000000001";
const CANDIDATE = "e3350000-0000-4000-8000-000000000009";
const COPY = "d3350000-0000-4000-8000-000000000012";
const COPY_PATH = `org/${ORG}/hiring/${COPY}`;
const PDF = new TextEncoder().encode(
  "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n",
);

/** A database and a bucket that answer as told and record whatever they are given. */
function backend(answers: { lookup?: unknown; join?: unknown; lookupThrows?: boolean }) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const removed: string[][] = [];
  const uploaded: string[] = [];
  const rpc = vi.fn(async (name: string, args: Record<string, unknown> = {}) => {
    calls.push({ name, args });
    if (name === "conversation_resume_candidate") {
      if (answers.lookupThrows) throw new Error("network");
      return { data: answers.lookup, error: null };
    }
    if (name === "reserve_file") return { data: { ok: true, file_id: COPY, storage_path: COPY_PATH }, error: null };
    if (name === "confirm_file") return { data: { ok: true, code: "stored" }, error: null };
    if (name === "candidate_resume_from_conversation") return { data: answers.join, error: null };
    if (name === "discard_file") return { data: { ok: true, code: "discarded" }, error: null };
    return { data: null, error: { message: "unknown" } };
  });
  const bucket = {
    download: vi.fn(async () => ({ data: new Blob([PDF]), error: null })),
    upload: vi.fn(async (path: string) => {
      uploaded.push(path);
      return { data: {}, error: null };
    }),
    remove: vi.fn(async (paths: string[]) => {
      removed.push(paths);
      return { data: [], error: null };
    }),
  };
  const service = { rpc, storage: { from: () => bucket } } as unknown as SupabaseClient;
  return { service, calls, removed, uploaded };
}

const FOUND = {
  ok: true,
  code: "candidate",
  candidate_id: CANDIDATE,
  name: "curriculo.pdf",
  mime: "application/pdf",
  storage_path: `org/${ORG}/whatsapp/${MEDIA}`,
};

describe("a résumé sent in the WhatsApp conversation", () => {
  it("copies the file into the hiring and joins the copy to the candidate", async () => {
    const { service, calls, removed, uploaded } = backend({ lookup: FOUND, join: { ok: true, code: "attached" } });
    expect(await attachResumeFromConversation(service, ORG, CONVERSATION, MEDIA)).toBe("attached");
    expect(calls.find((call) => call.name === "reserve_file")?.args).toMatchObject({
      target_org: ORG,
      target_purpose: "hiring",
      target_mime: "application/pdf",
      target_bytes: PDF.byteLength,
    });
    expect(uploaded).toEqual([COPY_PATH]);
    expect(calls.find((call) => call.name === "candidate_resume_from_conversation")?.args).toEqual({
      target_org: ORG,
      target_candidate: CANDIDATE,
      target_file: COPY,
      target_source_file: MEDIA,
    });
    expect(calls.some((call) => call.name === "discard_file")).toBe(false);
    expect(removed).toEqual([]);
  });

  it("says why there is no candidate's résumé, and copies nothing", async () => {
    for (const code of ["not_candidate", "already_has", "not_a_resume"] as const) {
      const { service, calls } = backend({ lookup: { ok: false, code } });
      expect(await attachResumeFromConversation(service, ORG, CONVERSATION, MEDIA)).toBe(code);
      expect(calls.map((call) => call.name)).toEqual(["conversation_resume_candidate"]);
    }
  });

  it("takes the copy back when the candidate no longer takes it", async () => {
    const { service, calls, removed } = backend({ lookup: FOUND, join: { ok: false, code: "already_has" } });
    expect(await attachResumeFromConversation(service, ORG, CONVERSATION, MEDIA)).toBe("already_has");
    expect(calls.find((call) => call.name === "discard_file")?.args).toEqual({ target_file: COPY });
    expect(removed).toEqual([[COPY_PATH]]);
  });

  it("never throws", async () => {
    const { service } = backend({ lookupThrows: true });
    expect(await attachResumeFromConversation(service, ORG, CONVERSATION, MEDIA)).toBe("failed");
  });
});
