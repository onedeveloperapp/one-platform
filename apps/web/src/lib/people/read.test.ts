import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { loadPerson, overdueOf } from "@/lib/people/read";
import type { SupabaseClient } from "@supabase/supabase-js";

// Every person and number here is invented.

describe("a person's page as the database says it (0330)", () => {
  it("reads the oldest bill past due by its case and its day, and nothing that is not one", () => {
    expect(overdueOf({ case_id: "c2", case_seq: 12, due_on: "2026-11-25" })).toEqual({
      caseId: "c2",
      caseSeq: 12,
      dueOn: "2026-11-25",
    });
    expect(overdueOf(null)).toBeNull();
    expect(overdueOf({ case_id: "c2", case_seq: 0, due_on: "2026-11-25" })).toBeNull();
    expect(overdueOf({ case_id: "c2", case_seq: 12, due_on: "25/11/2026" })).toBeNull();
  });

  it("says the client's state and whether the reader reads the books", async () => {
    const supabase = {
      rpc: vi.fn(async () => ({
        data: {
          ok: true,
          person: { id: "p1", full_name: "Bruno Teste" },
          client_state: "inadimplente",
          overdue: { case_id: "c2", case_seq: 12, due_on: "2026-11-25" },
          may: { data: true, marketing: true, finance: false },
        },
        error: null,
      })),
    } as unknown as SupabaseClient;
    const page = await loadPerson(supabase, "firm", "p1");
    expect(page).toMatchObject({
      clientState: "inadimplente",
      overdue: { caseSeq: 12, dueOn: "2026-11-25" },
      may: { data: true, marketing: true, finance: false },
    });
  });

  it("reads no state of a word the database does not say", async () => {
    const supabase = {
      rpc: vi.fn(async () => ({ data: { ok: true, person: {}, client_state: "em_risco" }, error: null })),
    } as unknown as SupabaseClient;
    expect(await loadPerson(supabase, "firm", "p1")).toMatchObject({ clientState: null, overdue: null });
  });
});
