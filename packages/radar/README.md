# @flyee/radar

The public counts the Radar reads (M7, item M, of `docs/ONE-PLANO-DESENVOLVIMENTO.md`), each behind an interface with a real source, a fake and one contract test (`src/contract.test.ts`, with the answers recorded on 2026-12-03 under `src/recorded/`). Counts only, never a person.

- `BarSource`, `OabBarSource`: the bar's own table of lawyers per seccional (`oab.org.br/institucionalconselhofederal/quadroadvogados`), updated by the bar every day at 00:01. Read only when its columns are the known ones and all 27 states are in it.
- `PopulationSource`, `IbgePopulationSource`: the IBGE's estimate of the resident population of each municipality (aggregates API, table 6579, the latest year, 5,571 municipalities in 2026), by the 7-digit code `court_comarcas` already uses.

The backend's sweeps (`apps/web/src/lib/radar/sources-work.ts`) read them and record them through `record_radar_bar_counts` and `record_radar_population` (migration 0319). `RADAR_FAKE=1`, never in production, reads the fakes.

What joins later: the demand by area and region. The DataJud's public API is restricted by its terms of use (v1.2, 3.3 and 3.8: non-commercial ends only) and the CNJ statistics panel's files refuse a script, so that source waits for the owner's opinion. The TPU's tree of subjects joins with it.
