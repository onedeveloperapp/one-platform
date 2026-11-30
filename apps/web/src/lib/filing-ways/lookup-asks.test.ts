import { describe, expect, it } from "vitest";

import {
  lookupAskHref,
  lookupAskKey,
  lookupAskParams,
  lookupAskSentence,
  lookupAsksOwedOf,
  type LookupAskStep,
  lookupAskStep,
  lookupAskWhat,
} from "@/lib/filing-ways/lookup-asks";

// Every person here is invented.

const ROW = {
  submission_id: "e3170000-0000-4000-8000-0000000000aa",
  org_id: "b3170000-0000-4000-8000-00000000000a",
  case_id: "c3170000-0000-4000-8000-0000000000aa",
  seq: 19,
  system_key: "pje-tjrj",
  system_name: "PJe do TJRJ",
  user_id: "a3170000-0000-4000-8000-000000000001",
};

describe("a filing waiting a day for a lookup, told to its lawyer (0317)", () => {
  it("reads what the database owes, and leaves out a row missing what a word needs", () => {
    const owed = lookupAsksOwedOf([ROW, { ...ROW, user_id: null }, "nada"]);
    expect(owed).toEqual([
      {
        submissionId: ROW.submission_id,
        caseId: ROW.case_id,
        seq: 19,
        systemKey: "pje-tjrj",
        systemName: "PJe do TJRJ",
        userId: ROW.user_id,
      },
    ]);
    expect(lookupAsksOwedOf(null)).toEqual([]);
  });

  it("asks what the lawyer's extension needs: installed, updated, then its panel opened at the system", () => {
    expect(lookupAskStep({ extension: null, minimum: "0.6.0" })).toBe("install");
    expect(lookupAskStep({ extension: { version: null }, minimum: "0.6.0" })).toBe("update");
    expect(lookupAskStep({ extension: { version: "0.5.0" }, minimum: "0.6.0" })).toBe("update");
    expect(lookupAskStep({ extension: { version: "0.6.0" }, minimum: "0.6.0" })).toBe("panel");
  });

  it("writes the bell and the template's words by the product's rules, once per filing and lawyer", () => {
    const [owed] = lookupAsksOwedOf([ROW]);
    if (!owed) throw new Error("no row");
    for (const step of ["install", "update", "panel"] as LookupAskStep[]) {
      const params = lookupAskParams("Ana Lima", owed, step);
      expect(params[0]).toBe("Ana");
      expect(params[1]).toBe("PJe do TJRJ");
      expect(params[2]).toMatch(/^a ação do caso nº 19 pode ter chegado ao tribunal sem o ONE ler a resposta, e /);
      // The product's copy: no dash, no exclamation mark.
      for (const text of [...params, lookupAskSentence(step)]) expect(text).not.toMatch(/[–—!]/u);
    }
    expect(lookupAskWhat(null)).toBe("A ação");
    expect(lookupAskKey(owed)).toBe(`filing-lookup:${ROW.submission_id}:${ROW.user_id}`);
    expect(lookupAskHref(owed)).toBe(`/casos/${ROW.case_id}#case-filing`);
  });
});
