import { describe, expect, it } from "vitest";

import { versionBelow, versionParts } from "@/lib/filing-ways/versions";

describe("the versions of the lawyer's extension (0317)", () => {
  it("reads a version as three numbers, and nothing else as one", () => {
    expect(versionParts("0.6.0")).toEqual([0, 6, 0]);
    expect(versionParts(" 1.12.3 ")).toEqual([1, 12, 3]);
    expect(versionParts("0.6")).toBeNull();
    expect(versionParts("0.6.0-beta")).toBeNull();
    expect(versionParts(null)).toBeNull();
  });

  it("compares number by number, never as text", () => {
    expect(versionBelow("0.5.0", "0.6.0")).toBe(true);
    expect(versionBelow("0.6.0", "0.6.0")).toBe(false);
    expect(versionBelow("0.10.0", "0.6.0")).toBe(false);
    expect(versionBelow("0.9.9", "0.10.0")).toBe(true);
    expect(versionBelow("1.0.0", "0.10.0")).toBe(false);
  });

  it("takes an extension that says no version as below any, and nothing as below when there is no least one", () => {
    expect(versionBelow(null, "0.6.0")).toBe(true);
    expect(versionBelow("sem versão", "0.6.0")).toBe(true);
    expect(versionBelow(null, null)).toBe(false);
    expect(versionBelow("0.1.0", "não é versão")).toBe(false);
  });
});
