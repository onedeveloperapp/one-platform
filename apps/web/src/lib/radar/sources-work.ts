import "server-only";

import { todayInBrasilia } from "@/lib/deadlines/deadlines";
import type { Sweep, SweepReport } from "@/lib/jobs/schedule";
import {
  type BarSource,
  FakeBarSource,
  FakePopulationSource,
  IbgePopulationSource,
  OabBarSource,
  type PopulationSource,
  UFS,
} from "@flyee/radar";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The backend's half of the Radar's public sources (migration 0319, M7 item M): the bar's table of lawyers per
 * seccional once a day, after the bar's own update at 00:01 in Brasília, and the IBGE's estimate of each
 * municipality's population once a month. What is owed is the database's answer (`radar_sources_due`), so a source
 * out of reach is read again at the next round. Counts only, never a person.
 */

const FAKE = () => process.env.RADAR_FAKE === "1" && process.env.VERCEL_ENV !== "production";

/** The bar's page, or the fake where `RADAR_FAKE=1` and never in production. */
function barSource(): BarSource {
  if (FAKE()) {
    return new FakeBarSource(
      UFS.map((uf, index) => ({
        uf,
        lawyers: 1000 * (index + 1),
        interns: 10,
        supplementary: 100,
        foreignConsultants: 0,
        total: 1000 * (index + 1) + 110,
      })),
    );
  }
  return new OabBarSource();
}

/** The IBGE, or the fake where `RADAR_FAKE=1` and never in production. */
function populationSource(): PopulationSource {
  if (FAKE()) {
    return new FakePopulationSource(
      new Date().getUTCFullYear(),
      Array.from({ length: 5000 }, (_, index) => ({
        ibgeCode: 5200001 + index,
        uf: "GO" as const,
        municipality: `Município ${index + 1}`,
        population: 1000 + index,
      })),
    );
  }
  return new IbgePopulationSource();
}

type Recorded = { ok?: boolean; kept?: number; code?: string } | null;

/** What a recording came to, for the clock's log: how many it kept, or why not. */
const outcome = (data: unknown, failed: boolean): number | string =>
  failed
    ? "record_failed"
    : (data as Recorded)?.ok
      ? Number((data as Recorded)?.kept ?? 0)
      : String((data as Recorded)?.code ?? "refused");

/** One round: each source owed a reading is read and recorded. Throws only when the database could not be asked. */
export async function readRadarSources(
  service: SupabaseClient,
  sources: { bar: BarSource; population: PopulationSource } = { bar: barSource(), population: populationSource() },
): Promise<SweepReport> {
  const { data: due, error } = await service.rpc("radar_sources_due");
  if (error) throw new Error("radar_sources_due_failed");
  const owed = (due ?? {}) as { bar?: unknown; population?: unknown };
  const report: SweepReport = {};

  if (owed.bar === true) {
    const answer = await sources.bar.lawyersByState();
    if (answer.kind === "read") {
      const { data, error: failed } = await service.rpc("record_radar_bar_counts", {
        target_day: todayInBrasilia(),
        target_rows: answer.counts.map((count) => ({
          uf: count.uf,
          lawyers: count.lawyers,
          interns: count.interns,
          supplementary: count.supplementary,
          foreign_consultants: count.foreignConsultants,
          total: count.total,
        })),
      });
      report.bar = outcome(data, Boolean(failed));
    } else {
      report.bar = answer.detail;
    }
  }

  if (owed.population === true) {
    const answer = await sources.population.latestEstimate();
    if (answer.kind === "read") {
      const { data, error: failed } = await service.rpc("record_radar_population", {
        target_year: answer.year,
        target_rows: answer.towns.map((town) => ({
          ibge_code: String(town.ibgeCode),
          uf: town.uf,
          municipality: town.municipality,
          population: town.population,
        })),
      });
      report.population = outcome(data, Boolean(failed));
    } else {
      report.population = answer.detail;
    }
  }

  return report;
}

export const radarSweeps: Sweep[] = [
  {
    // Asked every hour and read only when owed, so a page out of reach is tried again within the hour: the clock's
    // only, since it reads pages outside ONE.
    key: "radar-sources",
    when: { hourly: 40 },
    run: async (service) => readRadarSources(service),
  },
];
