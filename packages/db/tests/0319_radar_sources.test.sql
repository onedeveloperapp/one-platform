begin;
create extension if not exists pgtap;
select plan(14);

-- ============================================================
-- As fontes públicas do Radar (0319). The backend keeps the bar's table of a
-- day, all 27 states or nothing, and the IBGE's estimate of a year, never a
-- reading cut halfway; a day read again is written over. Ana, of Lima, and
-- Edu, of Rocha, read the same platform's numbers, and neither writes them.
--
-- Every person, firm, name and number here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3190000-0000-4000-8000-000000000001', 'ana@lima-radar.invalid', 'Ana Lima'),
  ('a3190000-0000-4000-8000-000000000009', 'edu@rocha-radar.invalid', 'Edu Rocha')
) as u (id, email, name);

insert into public.organizations (id, name, slug, created_by) values
  ('b3190000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-radar', 'a3190000-0000-4000-8000-000000000001'),
  ('b3190000-0000-4000-8000-00000000000b', 'Rocha Advogados', 'rocha-radar', 'a3190000-0000-4000-8000-000000000009');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3190000-0000-4000-8000-00000000000a', 'a3190000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3190000-0000-4000-8000-00000000000b', 'a3190000-0000-4000-8000-000000000009', 'owner', 'socio');

-- What a hosted database already read is set aside for this test alone: the transaction gives it back at the end.
delete from public.radar_bar_counts;
delete from public.radar_population;

create temp table res (key text primary key, value jsonb) on commit drop;
grant select, insert on res to anon, authenticated, service_role;

create function pg_temp.states(lawyers integer) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('uf', uf, 'lawyers', lawyers + n, 'interns', 10, 'supplementary', 100,
                                      'foreign_consultants', 0, 'total', lawyers + n + 110) order by uf)
  from unnest(array['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE',
                    'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO']) with ordinality as s (uf, n)
$$;
create function pg_temp.towns(how_many integer) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('ibge_code', 5200000 + n, 'uf', 'GO', 'municipality', 'Município ' || n,
                                      'population', 1000 + n))
  from generate_series(1, how_many) as n
$$;
create function pg_temp.sp_today() returns date language sql as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- The backend.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into res values
  ('due-before', public.radar_sources_due()),
  ('bar', public.record_radar_bar_counts(pg_temp.sp_today() - 1, pg_temp.states(1000))),
  ('bar-again', public.record_radar_bar_counts(pg_temp.sp_today() - 1, pg_temp.states(2000))),
  ('bar-short', public.record_radar_bar_counts(pg_temp.sp_today(),
     (select jsonb_agg(e) from jsonb_array_elements(pg_temp.states(1000)) e where e ->> 'uf' <> 'TO'))),
  ('bar-future', public.record_radar_bar_counts(pg_temp.sp_today() + 1, pg_temp.states(1000))),
  ('bar-today', public.record_radar_bar_counts(pg_temp.sp_today(), pg_temp.states(3000))),
  ('towns-short', public.record_radar_population(2026, pg_temp.towns(4999))),
  ('towns-twice', public.record_radar_population(2026, pg_temp.towns(5000) || pg_temp.towns(1))),
  ('towns', public.record_radar_population(2026, pg_temp.towns(5000)));
-- A stable function reads as its statement began: what is due after the readings is asked apart.
insert into res values ('due-after', public.radar_sources_due());
reset role;
select set_config('request.jwt.claims', '', true);

-- 1. Nothing read, both sources are owed a reading.
select is((select value from res where key = 'due-before'),
  '{"bar": true, "population": true, "population_year": null}'::jsonb, 'nothing read yet, both sources are due');

-- 2. A day of the bar's table, all its states, and the same day read again written over.
select is((select value from res where key = 'bar'), '{"ok": true, "kept": 27}'::jsonb, 'the 27 states of a day are kept');
select is((select value from res where key = 'bar-again'), '{"ok": true, "kept": 27}'::jsonb, 'the day read again is kept again');
select is(
  (select b.lawyers from public.radar_bar_counts b where b.uf = 'AC' and b.counted_on = pg_temp.sp_today() - 1),
  2001,
  'a day read again holds the latest reading'
);

-- 3. A table with a state missing, or of a day still to come, is no reading.
select is((select value -> 'code' from res where key = 'bar-short'), '"invalid_data"'::jsonb, 'a table without every state is refused');
select is((select value -> 'code' from res where key = 'bar-future'), '"invalid_data"'::jsonb, 'a day still to come is refused');

-- 4. The IBGE's year whole or nothing, and never a municipality twice.
select is((select value -> 'code' from res where key = 'towns-short'), '"invalid_data"'::jsonb, 'a reading cut halfway never stands for the year');
select is((select value -> 'code' from res where key = 'towns-twice'), '"invalid_data"'::jsonb, 'a municipality twice in one reading is refused');
select is((select value from res where key = 'towns'), '{"ok": true, "kept": 5000}'::jsonb, 'the year of 5,000 municipalities is kept');

-- 5. Read today, neither is owed a reading.
select is((select value from res where key = 'due-after'),
  '{"bar": false, "population": false, "population_year": 2026}'::jsonb, 'once read, nothing is due');

-- 6. Each firm reads the platform's numbers, and nobody but the backend writes them.
select set_config('request.jwt.claims', '{"sub":"a3190000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((select count(*)::integer from public.radar_bar_counts), 54, 'a person of one firm reads the bar''s counts');
select set_config('request.jwt.claims', '{"sub":"a3190000-0000-4000-8000-000000000009","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::integer from public.radar_population where year = 2026), 5000, 'a person of another firm reads the same population');
select throws_ok(
  $$ select public.record_radar_bar_counts(current_date, '[]'::jsonb) $$,
  '42501', null, 'a person never records the bar''s counts'
);
select throws_ok(
  $$ insert into public.radar_population (ibge_code, year, uf, municipality, population) values (5208707, 2026, 'GO', 'Goiânia', 1) $$,
  '42501', null, 'a person never writes a population'
);
reset role;

select * from finish();
rollback;
