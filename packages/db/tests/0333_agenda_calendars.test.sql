begin;
create extension if not exists pgtap;
select plan(9);

-- ============================================================
-- A Agenda com calendários (0333). Lima has two cases with lawsuits in the
-- TJGO, one at Goiânia's juizado (Projudi) and one at Anápolis's civil court,
-- and five publications in March 2099: one triaged as a deadline, one whose
-- awareness of ONE's triage is owed, one nobody triaged, one cancelled and
-- one read from a lawsuit's past. The TJGO's calendar has a closed day for
-- the whole court, a suspended day, a day of partial business and a holiday
-- of Anápolis only; the TJSP has a closed day. Rocha's lawsuit is in the TJSP.
-- Each firm reads its own publications and the days of its own courts, never
-- what the AI said nor the text; the agenda keeps every key it had; Rocha
-- reads nothing of Lima's.
--
-- Every person, firm, name and number here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3330000-0000-4000-8000-000000000001', 'ana@lima-calendarios.invalid', 'Ana Lima'),
  ('a3330000-0000-4000-8000-000000000002', 'davi@lima-calendarios.invalid', 'Davi Lima'),
  ('a3330000-0000-4000-8000-000000000009', 'edu@rocha-calendarios.invalid', 'Edu Rocha')
) as u (id, email, name);

insert into public.organizations (id, name, slug, created_by) values
  ('b3330000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-calendarios', 'a3330000-0000-4000-8000-000000000001'),
  ('b3330000-0000-4000-8000-00000000000b', 'Rocha Advogados', 'rocha-calendarios', 'a3330000-0000-4000-8000-000000000009');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3330000-0000-4000-8000-00000000000a', 'a3330000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3330000-0000-4000-8000-00000000000a', 'a3330000-0000-4000-8000-000000000002', 'member', 'atendimento'),
  ('b3330000-0000-4000-8000-00000000000b', 'a3330000-0000-4000-8000-000000000009', 'owner', 'socio');

insert into public.cases (id, org_id, seq, module, incident, status) values
  ('c3330000-0000-4000-8000-000000000001', 'b3330000-0000-4000-8000-00000000000a', 1, 'direito-do-passageiro', 'delay', 'filed'),
  ('c3330000-0000-4000-8000-000000000002', 'b3330000-0000-4000-8000-00000000000a', 2, 'direito-do-passageiro', 'delay', 'filed'),
  ('c3330000-0000-4000-8000-000000000009', 'b3330000-0000-4000-8000-00000000000b', 1, 'direito-do-passageiro', 'delay', 'filed');
insert into public.proceedings (id, org_id, case_id, kind, court, comarca, system, status, cnj, filed_at) values
  ('f3330000-0000-4000-8000-000000000001', 'b3330000-0000-4000-8000-00000000000a', 'c3330000-0000-4000-8000-000000000001',
   'juizado', 'TJGO', 'Goiânia', 'projudi', 'filed', '10003012720998090100', '2099-02-01'),
  ('f3330000-0000-4000-8000-000000000002', 'b3330000-0000-4000-8000-00000000000a', 'c3330000-0000-4000-8000-000000000002',
   'comum', 'TJGO', 'Anápolis', 'pje', 'filed', '10003021220998090100', '2099-02-01'),
  ('f3330000-0000-4000-8000-000000000009', 'b3330000-0000-4000-8000-00000000000b', 'c3330000-0000-4000-8000-000000000009',
   'comum', 'TJSP', 'São Paulo', 'esaj', 'filed', '10002348820998260100', '2099-02-01');

insert into public.publications (id, org_id, hash, court, cnj, available_on, kind, document_type, body, case_id,
                                 category, triaged_at, ack_owed, active, cancelled_at, from_history, ai_category)
values
  ('d3330000-0000-4000-8000-000000000001', 'b3330000-0000-4000-8000-00000000000a', 'hash-calendarios-1', 'TJGO',
   '10003012720998090100', '2099-03-03', 'Intimação', 'Despacho', 'Intime-se a parte autora para se manifestar.',
   'c3330000-0000-4000-8000-000000000001', 'prazo', now(), false, true, null, false, 'prazo'),
  ('d3330000-0000-4000-8000-000000000002', 'b3330000-0000-4000-8000-00000000000a', 'hash-calendarios-2', 'TJGO',
   '10003021220998090100', '2099-03-04', 'Intimação', 'Sentença', 'Julgo procedente o pedido.',
   'c3330000-0000-4000-8000-000000000002', 'decisao', now(), true, true, null, false, 'decisao'),
  ('d3330000-0000-4000-8000-000000000003', 'b3330000-0000-4000-8000-00000000000a', 'hash-calendarios-3', 'TJGO',
   '10003047920998090100', '2099-03-05', 'Intimação', null, 'Vista às partes.',
   null, null, null, false, true, null, false, null),
  ('d3330000-0000-4000-8000-000000000004', 'b3330000-0000-4000-8000-00000000000a', 'hash-calendarios-4', 'TJGO',
   '10003012720998090100', '2099-03-06', 'Intimação', null, 'Cancelada pelo tribunal.',
   'c3330000-0000-4000-8000-000000000001', null, null, false, false, now(), false, null),
  ('d3330000-0000-4000-8000-000000000005', 'b3330000-0000-4000-8000-00000000000a', 'hash-calendarios-5', 'TJGO',
   '10003012720998090100', '2099-03-09', 'Intimação', null, 'Lida do passado do processo.',
   'c3330000-0000-4000-8000-000000000001', 'outro', now(), false, true, null, true, null),
  ('d3330000-0000-4000-8000-000000000009', 'b3330000-0000-4000-8000-00000000000b', 'hash-calendarios-9', 'TJSP',
   '10002348820998260100', '2099-03-03', 'Intimação', null, 'Intime-se.',
   'c3330000-0000-4000-8000-000000000009', null, null, false, true, null, false, null);

insert into public.court_calendar_days (court, day, kind, label, proceeding_kinds, systems, comarcas) values
  ('TJGO', '2099-03-10', 'closed', 'Dia sem expediente do teste', '{}', '{}', '{}'),
  ('TJGO', '2099-03-11', 'suspended', 'Suspensão de prazos do teste', '{}', '{}', '{}'),
  ('TJGO', '2099-03-12', 'partial', 'Expediente a partir das 12h do teste', '{}', '{}', '{}'),
  ('TJGO', '2099-03-13', 'closed', 'Aniversário de Anápolis do teste', '{}', '{}', array['Anápolis']),
  ('TJSP', '2099-03-16', 'closed', 'Dia sem expediente paulista do teste', '{}', '{}', '{}');

create function pg_temp.sign_in(person uuid, aal text default 'aal2')
returns void language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', person, 'role', 'authenticated', 'aal', aal)::text, true);
$$;
create temp table res (key text primary key, value jsonb) on commit drop;
grant all on res to authenticated, service_role;
create function pg_temp.as_person(person uuid, name text, call text) returns void language plpgsql as $$
begin
  perform pg_temp.sign_in(person);
  set local role authenticated;
  execute format('insert into res values (%L, (%s))', name, call);
  reset role;
end;
$$;

select pg_temp.as_person('a3330000-0000-4000-8000-000000000002', 'lima',
  $$public.firm_agenda('b3330000-0000-4000-8000-00000000000a', '2099-03-01', '2099-03-31')$$);
select pg_temp.as_person('a3330000-0000-4000-8000-000000000002', 'lima-module',
  $$public.firm_agenda('b3330000-0000-4000-8000-00000000000a', '2099-03-01', '2099-03-31', 'outro-modulo')$$);
select pg_temp.as_person('a3330000-0000-4000-8000-000000000009', 'rocha',
  $$public.firm_agenda('b3330000-0000-4000-8000-00000000000b', '2099-03-01', '2099-03-31')$$);

-- ---------- The publications ----------

select is(
  (select jsonb_agg(p ->> 'id' order by p ->> 'id') from res, jsonb_array_elements(value -> 'publications') p
   where key = 'lima'),
  '["d3330000-0000-4000-8000-000000000001", "d3330000-0000-4000-8000-000000000002", "d3330000-0000-4000-8000-000000000003"]'::jsonb,
  'the firm''s publications of the days are on its agenda, a cancelled one and one of a lawsuit''s past are not'
);
select ok(
  (select p ->> 'category' = 'decisao' and (p -> 'ack_owed') = 'true'::jsonb and p ->> 'available_on' = '2099-03-04'
     and p ->> 'document_type' = 'Sentença' and (p ->> 'case_seq')::int = 2
   from res, jsonb_array_elements(value -> 'publications') p
   where key = 'lima' and p ->> 'id' = 'd3330000-0000-4000-8000-000000000002')
  and (select p -> 'category' = 'null'::jsonb and p -> 'case_id' = 'null'::jsonb
       from res, jsonb_array_elements(value -> 'publications') p
       where key = 'lima' and p ->> 'id' = 'd3330000-0000-4000-8000-000000000003'),
  'a publication says what a person said it is, whether the awareness of ONE''s triage is owed, and its case'
);
select ok(
  not exists (
    select 1 from res, jsonb_array_elements(value -> 'publications') p, jsonb_object_keys(p) k
    where key = 'lima' and (k like 'ai\_%' or k in ('body', 'head', 'tail', 'note'))
  ),
  'what the AI said in shadow and the text of a publication never reach the agenda'
);

-- ---------- The courts' days with no deadline ----------

select is(
  (select jsonb_agg(d ->> 'label' order by d ->> 'day') from res, jsonb_array_elements(value -> 'court_days') d
   where key = 'lima'),
  '["Dia sem expediente do teste", "Suspensão de prazos do teste", "Aniversário de Anápolis do teste"]'::jsonb,
  'the closed and the suspended days of the courts of the firm''s open lawsuits, never a partial day nor another court''s'
);
select ok(
  (select d -> 'comarcas' = '["Anápolis"]'::jsonb and d ->> 'kind' = 'closed' and d ->> 'court' = 'TJGO'
   from res, jsonb_array_elements(value -> 'court_days') d
   where key = 'lima' and d ->> 'day' = '2099-03-13')
  and (select value -> 'court_places' from res where key = 'lima') = '[
    {"court": "TJGO", "kind": "comum", "system": "pje", "comarca": "Anápolis"},
    {"court": "TJGO", "kind": "juizado", "system": "projudi", "comarca": "Goiânia"}
  ]'::jsonb,
  'a court''s day says whom it applies to, beside where the firm''s lawsuits are'
);

-- ---------- Under a module, and what stays ----------

select ok(
  (select jsonb_array_length(value -> 'publications') = 0 and jsonb_array_length(value -> 'court_days') = 0
     and jsonb_array_length(value -> 'court_places') = 0
   from res where key = 'lima-module'),
  'under a module the agenda reads only that module''s publications and courts; one with no case is of none'
);
select ok(
  (select value ?& array['ok', 'deadlines', 'hearings', 'sessions', 'tasks', 'publications', 'court_days',
                         'court_places', 'duration_minutes', 'internal_days', 'me']
   from res where key = 'lima'),
  'every key the agenda answered stays, beside the new ones'
);

-- ---------- The other firm ----------

select ok(
  (select jsonb_array_length(value -> 'publications') = 1
     and (value -> 'publications' -> 0 ->> 'id') = 'd3330000-0000-4000-8000-000000000009'
     and (select jsonb_agg(d ->> 'court') from jsonb_array_elements(value -> 'court_days') d) = '["TJSP"]'::jsonb
   from res where key = 'rocha'),
  'another firm reads its own publications and the days of its own court only'
);
select pg_temp.sign_in('a3330000-0000-4000-8000-000000000009');
set local role authenticated;
select throws_ok(
  $$ select public.firm_agenda('b3330000-0000-4000-8000-00000000000a', '2099-03-01', '2099-03-31') $$,
  '42501', null, 'nobody of another firm reads its agenda');
reset role;

select * from finish();
rollback;
