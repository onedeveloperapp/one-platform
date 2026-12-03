import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { readRadarSources } from "@/lib/radar/sources-work";
import { FakeBarSource, FakePopulationSource, UFS } from "@flyee/radar";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Every number here is invented. */
const BAR = UFS.map((uf, index) => ({
  uf,
  lawyers: 100 + index,
  interns: 1,
  supplementary: 2,
  foreignConsultants: 0,
  total: 103 + index,
}));
const TOWNS = [{ ibgeCode: 5208707, uf: "GO" as const, municipality: "Cidade Inventada", population: 4321 }];

/** A database that answers what is owed and records whatever it is given. */
function database(due: Record<string, unknown> | null, options: { dueFails?: boolean } = {}) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const rpc = vi.fn(async (name: string, args: Record<string, unknown> = {}) => {
    calls.push({ name, args });
    if (name === "radar_sources_due")
      return options.dueFails ? { data: null, error: { message: "x" } } : { data: due, error: null };
    if (name === "record_radar_bar_counts") return { data: { ok: true, kept: 27 }, error: null };
    if (name === "record_radar_population")
      return { data: { ok: true, kept: (args.target_rows as unknown[]).length }, error: null };
    return { data: null, error: { message: "unknown" } };
  });
  return { service: { rpc } as unknown as SupabaseClient, calls };
}

const sources = (options: { down?: boolean } = {}) => ({
  bar: new FakeBarSource(BAR, options),
  population: new FakePopulationSource(2026, TOWNS, options),
});

describe("the Radar's public sources, read by the backend", () => {
  it("reads and records each source the database says is owed, in the database's words", async () => {
    const { service, calls } = database({ bar: true, population: true, population_year: null });
    const report = await readRadarSources(service, sources());
    expect(report).toEqual({ bar: 27, population: 1 });
    const bar = calls.find((call) => call.name === "record_radar_bar_counts");
    expect(bar?.args.target_day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((bar?.args.target_rows as Record<string, unknown>[])[0]).toEqual({
      uf: "AC",
      lawyers: 100,
      interns: 1,
      supplementary: 2,
      foreign_consultants: 0,
      total: 103,
    });
    expect(calls.find((call) => call.name === "record_radar_population")?.args).toEqual({
      target_year: 2026,
      target_rows: [{ ibge_code: "5208707", uf: "GO", municipality: "Cidade Inventada", population: 4321 }],
    });
  });

  it("reads nothing the database does not owe", async () => {
    const { service, calls } = database({ bar: false, population: false, population_year: 2026 });
    expect(await readRadarSources(service, sources())).toEqual({});
    expect(calls.map((call) => call.name)).toEqual(["radar_sources_due"]);
  });

  it("says a source out of reach and records nothing of it, for the next round to try again", async () => {
    const { service, calls } = database({ bar: true, population: true, population_year: null });
    expect(await readRadarSources(service, sources({ down: true }))).toEqual({ bar: "down", population: "down" });
    expect(calls.map((call) => call.name)).toEqual(["radar_sources_due"]);
  });

  it("throws only when the database could not be asked", async () => {
    const { service } = database(null, { dueFails: true });
    await expect(readRadarSources(service, sources())).rejects.toThrow("radar_sources_due_failed");
  });
});
