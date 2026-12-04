begin;
create extension if not exists pgtap;
select plan(8);

-- ============================================================
-- A fila das previsões anda sempre (0331). Lima's lawsuit is in court and
-- its forecast has no chance to say (no decision of its kind anywhere):
-- read once as filed, it leaves the head of the line and waits for the
-- day's cadence. Rocha's lawsuit is still planned; once filed, it is read at
-- once, and only once. Written for a database with no market decision, as
-- the suite's embedded one.
--
-- Every person, firm, name and number here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3310000-0000-4000-8000-000000000001', 'ana@lima-fila.invalid', 'Ana Lima'),
  ('a3310000-0000-4000-8000-000000000009', 'edu@rocha-fila.invalid', 'Edu Rocha')
) as u (id, email, name);

insert into public.organizations (id, name, slug, created_by) values
  ('b3310000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-fila', 'a3310000-0000-4000-8000-000000000001'),
  ('b3310000-0000-4000-8000-00000000000b', 'Rocha Advogados', 'rocha-fila', 'a3310000-0000-4000-8000-000000000009');

insert into public.people (id, org_id, full_name) values
  ('d3310000-0000-4000-8000-000000000001', 'b3310000-0000-4000-8000-00000000000a', 'Ana Autora Teste'),
  ('d3310000-0000-4000-8000-000000000002', 'b3310000-0000-4000-8000-00000000000b', 'Beto Autor Teste');
insert into public.cases (id, org_id, seq, module, incident, status, airline_iata) values
  ('c3310000-0000-4000-8000-000000000001', 'b3310000-0000-4000-8000-00000000000a', 1, 'direito-do-passageiro', 'other', 'filed', 'TP'),
  ('c3310000-0000-4000-8000-000000000002', 'b3310000-0000-4000-8000-00000000000b', 1, 'direito-do-passageiro', 'other', 'drafting', 'TP');
insert into public.case_parties (org_id, case_id, person_id, role) values
  ('b3310000-0000-4000-8000-00000000000a', 'c3310000-0000-4000-8000-000000000001', 'd3310000-0000-4000-8000-000000000001', 'claimant'),
  ('b3310000-0000-4000-8000-00000000000b', 'c3310000-0000-4000-8000-000000000002', 'd3310000-0000-4000-8000-000000000002', 'claimant');
insert into public.proceedings (id, org_id, case_id, kind, court, status, cnj, filed_at) values
  ('f3310000-0000-4000-8000-000000000001', 'b3310000-0000-4000-8000-00000000000a', 'c3310000-0000-4000-8000-000000000001',
   'juizado', 'TJGO', 'filed', '31800047820998090100', '2026-09-06'),
  ('f3310000-0000-4000-8000-000000000002', 'b3310000-0000-4000-8000-00000000000b', 'c3310000-0000-4000-8000-000000000002',
   'juizado', 'TJGO', 'planned', null, null);

create temp table res (key text primary key, value integer) on commit drop;
grant select, insert on res to service_role;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into res values ('first', public.refresh_case_forecasts(10));
insert into res values ('again', public.refresh_case_forecasts(10));
reset role;

-- Rocha files its lawsuit.
update public.proceedings set status = 'filed', cnj = '31800056320998090100', filed_at = current_date
where id = 'f3310000-0000-4000-8000-000000000002';

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into res values ('filed', public.refresh_case_forecasts(10));
insert into res values ('filed-again', public.refresh_case_forecasts(10));
reset role;

update public.case_forecasts set refreshed_at = now() - interval '21 hours'
where proceeding_id in ('f3310000-0000-4000-8000-000000000001', 'f3310000-0000-4000-8000-000000000002');

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into res values ('a-day-later', public.refresh_case_forecasts(10));
reset role;

-- 1. Both lawsuits are read the first time; the one filed is marked as tried, with no forecast at distribution.
select is((select value from res where key = 'first'), 2, 'both lawsuits are read the first time');
select ok(
  (select distributed_tried_at is not null and distributed_at is null and chance_percent is null
   from public.case_forecasts where proceeding_id = 'f3310000-0000-4000-8000-000000000001'),
  'a lawsuit filed with no chance to say is marked as tried, with no forecast kept at its distribution'
);

-- 2. Tried, it no longer takes the head of every call.
select is((select value from res where key = 'again'), 0, 'a lawsuit filed with no chance waits for the day''s cadence');

-- 3. A lawsuit just filed is read at once, and only once.
select is((select value from res where key = 'filed'), 1, 'a lawsuit just filed is read at once');
select ok(
  (select distributed_tried_at is not null from public.case_forecasts where proceeding_id = 'f3310000-0000-4000-8000-000000000002'),
  'and marked as tried'
);
select is((select value from res where key = 'filed-again'), 0, 'and not again until the day''s cadence');

-- 4. A day later, both are read again.
select is((select value from res where key = 'a-day-later'), 2, 'a day later both are read again');

-- 5. Still the backend's alone.
select ok(
  not has_function_privilege('authenticated', 'public.refresh_case_forecasts(integer)', 'execute')
  and has_function_privilege('service_role', 'public.refresh_case_forecasts(integer)', 'execute'),
  'only the backend refreshes the forecasts'
);

select * from finish();
rollback;
