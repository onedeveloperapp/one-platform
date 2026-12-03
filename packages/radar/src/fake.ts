import {
  type BarAnswer,
  type BarCount,
  type BarSource,
  type PopulationAnswer,
  type PopulationSource,
  type TownPopulation,
  UFS,
} from "@flyee/radar/types";

/** The bar's table in memory, deterministic: what a test or a machine with no network reads. */
export class FakeBarSource implements BarSource {
  private readonly counts: BarCount[];
  private readonly down: boolean;

  constructor(counts: readonly BarCount[], options: { down?: boolean } = {}) {
    this.counts = [...counts];
    this.down = options.down === true;
  }

  async lawyersByState(): Promise<BarAnswer> {
    if (this.down) return { kind: "unavailable", detail: "down" };
    const byState = new Map(this.counts.map((count) => [count.uf, count]));
    // As the real table: every state or nothing.
    if (UFS.some((uf) => !byState.has(uf))) return { kind: "unavailable", detail: "layout_changed" };
    return { kind: "read", counts: UFS.map((uf) => ({ ...(byState.get(uf) as BarCount) })) };
  }
}

/** The IBGE's estimate in memory, deterministic. */
export class FakePopulationSource implements PopulationSource {
  private readonly year: number;
  private readonly towns: TownPopulation[];
  private readonly down: boolean;

  constructor(year: number, towns: readonly TownPopulation[], options: { down?: boolean } = {}) {
    this.year = year;
    this.towns = [...towns];
    this.down = options.down === true;
  }

  async latestEstimate(): Promise<PopulationAnswer> {
    if (this.down) return { kind: "unavailable", detail: "down" };
    if (this.towns.length === 0) return { kind: "unavailable", detail: "layout_changed" };
    return { kind: "read", year: this.year, towns: this.towns.map((town) => ({ ...town })) };
  }
}
