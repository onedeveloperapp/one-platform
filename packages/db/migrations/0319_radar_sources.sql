-- ============================================================
-- 0319 · As fontes públicas do Radar: os advogados por seccional e a população dos municípios
--
-- M7, item M, of the plan (the owner, 2026-12-02 and 03): the Radar starts in
-- ONE, from counts only. Two public sources need nobody's authorization:
--
--   radar_bar_counts   the bar's own table of lawyers per seccional, which
--                      the Conselho Federal publishes and updates every day
--                      at 00:01 (oab.org.br, "Quadro da Advocacia"): the
--                      lawyers, the interns, the supplementary registrations
--                      and the foreign consultants of each state, kept per
--                      day, so the Radar says how the bar grows;
--   radar_population   the IBGE's estimate of the resident population of
--                      each municipality (table 6579 of its aggregates API),
--                      kept per year, by the 7-digit code `court_comarcas`
--                      already uses: what the Radar divides by to say a
--                      number per inhabitant.
--
-- Both are the platform's, never a firm's, and hold no person: any signed-in
-- person reads them, and only the backend writes them, through the two
-- functions below, the clock's sweeps calling them (`lib/radar/sources-work.ts`).
-- What the demand by area and region will come from (the DataJud, the CNJ's
-- statistics panel) waits for the opinion: the DataJud's terms of use (v1.2,
-- 3.3 and 3.8) keep its public API to non-commercial ends.
-- ============================================================

create table public.radar_bar_counts (
  uf text not null,
  counted_on date not null,
  lawyers integer not null,
  interns integer not null,
  supplementary integer not null,
  foreign_consultants integer not null,
  -- The table's own TOTAL column, as it adds them (it leaves the foreign consultants out).
  total integer not null,
  read_at timestamptz not null default now(),
  primary key (uf, counted_on),
  constraint radar_bar_counts_uf_check check (uf in (
    'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR',
    'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'
  )),
  constraint radar_bar_counts_values_check check (
    lawyers >= 0 and interns >= 0 and supplementary >= 0 and foreign_consultants >= 0 and total >= 0
  )
);

create table public.radar_population (
  ibge_code integer not null,
  year integer not null,
  uf text not null,
  municipality text not null,
  population integer not null,
  read_at timestamptz not null default now(),
  primary key (ibge_code, year),
  constraint radar_population_ibge_check check (ibge_code between 1000000 and 9999999),
  constraint radar_population_year_check check (year between 2000 and 2100),
  constraint radar_population_uf_check check (uf in (
    'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR',
    'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'
  )),
  constraint radar_population_name_check check (char_length(municipality) between 2 and 120),
  constraint radar_population_value_check check (population > 0)
);

create index radar_population_year_idx on public.radar_population (year, uf);

alter table public.radar_bar_counts enable row level security;
alter table public.radar_population enable row level security;
create policy "radar_bar_counts_select_signed_in" on public.radar_bar_counts for select to authenticated using (true);
create policy "radar_population_select_signed_in" on public.radar_population for select to authenticated using (true);
revoke all on table public.radar_bar_counts from public, anon, authenticated;
revoke all on table public.radar_population from public, anon, authenticated;
grant select on table public.radar_bar_counts to authenticated;
grant select on table public.radar_population to authenticated;

/**
 * The bar's table of one day, as the backend read it (service role only): `target_rows` is a list of
 * `{uf, lawyers, interns, supplementary, foreign_consultants, total}`, one per state, all 27 of them or nothing. A day
 * read again is written over. Answers how many states it kept.
 */
create or replace function public.record_radar_bar_counts(target_day date, target_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  kept integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if target_day is null or target_day > (now() at time zone 'America/Sao_Paulo')::date or target_day < date '2020-01-01'
     or jsonb_typeof(target_rows) is distinct from 'array' then
    return jsonb_build_object('ok', false, 'code', 'invalid_data');
  end if;
  if jsonb_array_length(target_rows) <> 27
     or (select count(distinct r ->> 'uf') from jsonb_array_elements(target_rows) r) <> 27
     or exists (select 1 from jsonb_array_elements(target_rows) r
                where coalesce(r ->> 'lawyers', '') !~ '^\d{1,9}$' or coalesce(r ->> 'interns', '') !~ '^\d{1,9}$'
                   or coalesce(r ->> 'supplementary', '') !~ '^\d{1,9}$'
                   or coalesce(r ->> 'foreign_consultants', '') !~ '^\d{1,9}$' or coalesce(r ->> 'total', '') !~ '^\d{1,9}$') then
    return jsonb_build_object('ok', false, 'code', 'invalid_data');
  end if;
  begin
    insert into public.radar_bar_counts as b (uf, counted_on, lawyers, interns, supplementary, foreign_consultants, total)
    select r ->> 'uf', target_day, (r ->> 'lawyers')::integer, (r ->> 'interns')::integer, (r ->> 'supplementary')::integer,
           (r ->> 'foreign_consultants')::integer, (r ->> 'total')::integer
    from jsonb_array_elements(target_rows) r
    on conflict (uf, counted_on) do update
      set lawyers = excluded.lawyers, interns = excluded.interns, supplementary = excluded.supplementary,
          foreign_consultants = excluded.foreign_consultants, total = excluded.total, read_at = now();
    get diagnostics kept = row_count;
  exception when check_violation then
    return jsonb_build_object('ok', false, 'code', 'invalid_data');
  end;
  return jsonb_build_object('ok', true, 'kept', kept);
end;
$$;

revoke all on function public.record_radar_bar_counts(date, jsonb) from public, anon, authenticated;
grant execute on function public.record_radar_bar_counts(date, jsonb) to service_role;

/**
 * The IBGE's estimate of one year, as the backend read it (service role only): `target_rows` is a list of
 * `{ibge_code, uf, municipality, population}`, one per municipality, at least 5,000 of them, so a reading cut halfway
 * never stands for the year. The year read again is written over. Answers how many municipalities it kept.
 */
create or replace function public.record_radar_population(target_year integer, target_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  kept integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if target_year is null or target_year not between 2000 and extract(year from now())::integer
     or jsonb_typeof(target_rows) is distinct from 'array' then
    return jsonb_build_object('ok', false, 'code', 'invalid_data');
  end if;
  if jsonb_array_length(target_rows) < 5000
     or exists (select 1 from jsonb_array_elements(target_rows) r
                where coalesce(r ->> 'ibge_code', '') !~ '^\d{7}$' or coalesce(r ->> 'population', '') !~ '^\d{1,9}$'
                   or nullif(btrim(coalesce(r ->> 'municipality', '')), '') is null) then
    return jsonb_build_object('ok', false, 'code', 'invalid_data');
  end if;
  begin
    insert into public.radar_population as p (ibge_code, year, uf, municipality, population)
    select (r ->> 'ibge_code')::integer, target_year, r ->> 'uf', btrim(r ->> 'municipality'), (r ->> 'population')::integer
    from jsonb_array_elements(target_rows) r
    on conflict (ibge_code, year) do update
      set uf = excluded.uf, municipality = excluded.municipality, population = excluded.population, read_at = now();
    get diagnostics kept = row_count;
  exception when check_violation or cardinality_violation then
    -- A municipality twice in one reading is no reading.
    return jsonb_build_object('ok', false, 'code', 'invalid_data');
  end;
  return jsonb_build_object('ok', true, 'kept', kept);
end;
$$;

revoke all on function public.record_radar_population(integer, jsonb) from public, anon, authenticated;
grant execute on function public.record_radar_population(integer, jsonb) to service_role;

/**
 * What the Radar's sources owe a reading now (service role only): the bar's table once a day, after the bar's own
 * update at 00:01 in Brasília, and the IBGE's estimate when the last reading is a month old. Recomputed from the data.
 */
create or replace function public.radar_sources_due()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'bar', not exists (
      select 1 from public.radar_bar_counts b where b.counted_on = (now() at time zone 'America/Sao_Paulo')::date),
    'population', coalesce((select max(p.read_at) from public.radar_population p) < now() - interval '30 days', true),
    'population_year', (select max(p.year) from public.radar_population p)
  )
  where auth.role() = 'service_role';
$$;

revoke all on function public.radar_sources_due() from public, anon, authenticated;
grant execute on function public.radar_sources_due() to service_role;
