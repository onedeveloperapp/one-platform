begin;
create extension if not exists pgtap;
select plan(14);

-- ============================================================
-- Pessoas diz o estado de cada cliente (0330). At Lima, Ana's lawsuit is in
-- court and she owes nothing; Bruno owes two bills of his case 2, one ten
-- days late and one three; Carla's case closed with nothing owed; Davi has a
-- case going and never signed. The list says each client's state, filters
-- by it and counts it; Bruno's page says the oldest bill late and its case,
-- never the amount; the partner reads the books and the attendant does not.
-- Rocha's Kátia, in default there, is never named at Lima.
--
-- Every person, firm, name and number here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3300000-0000-4000-8000-000000000001', 'ana@lima-pessoas.invalid', 'Ana Lima'),
  ('a3300000-0000-4000-8000-000000000002', 'duda@lima-pessoas.invalid', 'Duda Lima'),
  ('a3300000-0000-4000-8000-000000000009', 'edu@rocha-pessoas.invalid', 'Edu Rocha')
) as u (id, email, name);

insert into public.organizations (id, name, slug, created_by) values
  ('b3300000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-pessoas', 'a3300000-0000-4000-8000-000000000001'),
  ('b3300000-0000-4000-8000-00000000000b', 'Rocha Advogados', 'rocha-pessoas', 'a3300000-0000-4000-8000-000000000009');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3300000-0000-4000-8000-00000000000a', 'a3300000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3300000-0000-4000-8000-00000000000a', 'a3300000-0000-4000-8000-000000000002', 'member', 'atendimento'),
  ('b3300000-0000-4000-8000-00000000000b', 'a3300000-0000-4000-8000-000000000009', 'owner', 'socio');

insert into public.people (id, org_id, full_name, birth_date) values
  ('d3300000-0000-4000-8000-000000000001', 'b3300000-0000-4000-8000-00000000000a', 'Ana Ativa Teste', '1985-01-10'),
  ('d3300000-0000-4000-8000-000000000002', 'b3300000-0000-4000-8000-00000000000a', 'Bruno Devedor Teste', '1980-02-11'),
  ('d3300000-0000-4000-8000-000000000003', 'b3300000-0000-4000-8000-00000000000a', 'Carla Antiga Teste', '1975-03-12'),
  ('d3300000-0000-4000-8000-000000000004', 'b3300000-0000-4000-8000-00000000000a', 'Davi Contato Teste', '1990-04-13'),
  ('d3300000-0000-4000-8000-000000000011', 'b3300000-0000-4000-8000-00000000000b', 'Kátia Rocha Teste', '1986-11-20');

insert into public.cases (id, org_id, seq, module, incident, status, closed_at) values
  ('c3300000-0000-4000-8000-000000000001', 'b3300000-0000-4000-8000-00000000000a', 1, 'direito-do-passageiro', 'delay', 'filed', null),
  ('c3300000-0000-4000-8000-000000000002', 'b3300000-0000-4000-8000-00000000000a', 2, 'direito-do-passageiro', 'delay', 'filed', null),
  ('c3300000-0000-4000-8000-000000000003', 'b3300000-0000-4000-8000-00000000000a', 3, 'direito-do-passageiro', 'delay', 'closed', now()),
  ('c3300000-0000-4000-8000-000000000004', 'b3300000-0000-4000-8000-00000000000a', 4, 'direito-do-passageiro', 'delay', 'documents', null),
  ('c3300000-0000-4000-8000-000000000011', 'b3300000-0000-4000-8000-00000000000b', 1, 'direito-do-passageiro', 'delay', 'filed', null);

insert into public.case_parties (id, org_id, case_id, person_id, role) values
  ('e3300000-0000-4000-8000-000000000001', 'b3300000-0000-4000-8000-00000000000a', 'c3300000-0000-4000-8000-000000000001', 'd3300000-0000-4000-8000-000000000001', 'claimant'),
  ('e3300000-0000-4000-8000-000000000002', 'b3300000-0000-4000-8000-00000000000a', 'c3300000-0000-4000-8000-000000000002', 'd3300000-0000-4000-8000-000000000002', 'claimant'),
  ('e3300000-0000-4000-8000-000000000003', 'b3300000-0000-4000-8000-00000000000a', 'c3300000-0000-4000-8000-000000000003', 'd3300000-0000-4000-8000-000000000003', 'claimant'),
  ('e3300000-0000-4000-8000-000000000004', 'b3300000-0000-4000-8000-00000000000a', 'c3300000-0000-4000-8000-000000000004', 'd3300000-0000-4000-8000-000000000004', 'claimant'),
  ('e3300000-0000-4000-8000-000000000011', 'b3300000-0000-4000-8000-00000000000b', 'c3300000-0000-4000-8000-000000000011', 'd3300000-0000-4000-8000-000000000011', 'claimant');

insert into public.proceedings (id, org_id, case_id, kind, court, status, cnj, filed_at) values
  ('f3300000-0000-4000-8000-000000000001', 'b3300000-0000-4000-8000-00000000000a', 'c3300000-0000-4000-8000-000000000001', 'juizado', 'TJGO', 'filed', '31800012620998090100', '2026-09-01'),
  ('f3300000-0000-4000-8000-000000000002', 'b3300000-0000-4000-8000-00000000000a', 'c3300000-0000-4000-8000-000000000002', 'juizado', 'TJGO', 'filed', '31800021120998090100', '2026-09-02'),
  ('f3300000-0000-4000-8000-000000000003', 'b3300000-0000-4000-8000-00000000000a', 'c3300000-0000-4000-8000-000000000003', 'juizado', 'TJGO', 'closed', '31800039320998090100', '2026-05-03'),
  ('f3300000-0000-4000-8000-000000000011', 'b3300000-0000-4000-8000-00000000000b', 'c3300000-0000-4000-8000-000000000011', 'juizado', 'TJGO', 'filed', '31800073320998090100', '2026-09-09');

create function pg_temp.sp_today() returns date language sql as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

insert into public.finance_bills (org_id, direction, status, counterparty, description, case_id, cents, due_on, competence_on, source) values
  ('b3300000-0000-4000-8000-00000000000a', 'receive', 'open', 'Bruno Devedor Teste', 'Parcela dos honorários',
   'c3300000-0000-4000-8000-000000000002', 40000, pg_temp.sp_today() - 3, pg_temp.sp_today() - 3, 'fees'),
  ('b3300000-0000-4000-8000-00000000000a', 'receive', 'open', 'Bruno Devedor Teste', 'Entrada dos honorários',
   'c3300000-0000-4000-8000-000000000002', 50000, pg_temp.sp_today() - 10, pg_temp.sp_today() - 10, 'fees'),
  ('b3300000-0000-4000-8000-00000000000b', 'receive', 'open', 'Kátia Rocha Teste', 'Parcela dos honorários',
   'c3300000-0000-4000-8000-000000000011', 40000, pg_temp.sp_today() - 2, pg_temp.sp_today() - 2, 'fees');

create temp table res (key text primary key, value jsonb) on commit drop;
grant select, insert on res to authenticated;

-- Ana, a partner of Lima, with the second factor.
select set_config('request.jwt.claims', '{"sub":"a3300000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into res values
  ('all', public.firm_people('b3300000-0000-4000-8000-00000000000a')),
  ('in-default', public.firm_people('b3300000-0000-4000-8000-00000000000a', 'inadimplentes')),
  ('active', public.firm_people('b3300000-0000-4000-8000-00000000000a', 'clientes-ativos')),
  ('former', public.firm_people('b3300000-0000-4000-8000-00000000000a', 'ex-clientes')),
  ('bruno', public.firm_person('b3300000-0000-4000-8000-00000000000a', 'd3300000-0000-4000-8000-000000000002')),
  ('ana', public.firm_person('b3300000-0000-4000-8000-00000000000a', 'd3300000-0000-4000-8000-000000000001')),
  ('davi', public.firm_person('b3300000-0000-4000-8000-00000000000a', 'd3300000-0000-4000-8000-000000000004'));
-- Duda, of the attendance, who does not read the books.
select set_config('request.jwt.claims', '{"sub":"a3300000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
insert into res values
  ('bruno-by-duda', public.firm_person('b3300000-0000-4000-8000-00000000000a', 'd3300000-0000-4000-8000-000000000002')),
  ('kátia-at-lima', public.firm_people('b3300000-0000-4000-8000-00000000000a', 'todos', 'Kátia'));
reset role;

-- 1. The list counts each state, and each view holds its clients.
select is(
  (select value -> 'counts' from res where key = 'all') - 'todos' - 'ativos' - 'sem-caso-ativo' - 'sem-marketing'
    - 'leads' - 'clientes' - 'nao-qualificados' - 'contatos',
  '{"clientes-ativos": 1, "inadimplentes": 1, "ex-clientes": 1}'::jsonb,
  'the list counts the clients active, in default and former'
);
select is(
  (select jsonb_agg(r ->> 'name') from res, jsonb_array_elements(value -> 'rows') r where key = 'in-default'),
  '["Bruno Devedor Teste"]'::jsonb, 'the view of clients in default holds Bruno'
);
select is(
  (select jsonb_agg(r ->> 'name') from res, jsonb_array_elements(value -> 'rows') r where key = 'active'),
  '["Ana Ativa Teste"]'::jsonb, 'the view of active clients holds Ana'
);
select is(
  (select jsonb_agg(r ->> 'name') from res, jsonb_array_elements(value -> 'rows') r where key = 'former'),
  '["Carla Antiga Teste"]'::jsonb, 'the view of former clients holds Carla'
);

-- 2. Each row says the state of a client, and nothing of who is none.
select is(
  (select jsonb_object_agg(r ->> 'name', r -> 'client_state') from res, jsonb_array_elements(value -> 'rows') r where key = 'all'),
  '{"Ana Ativa Teste": "ativo", "Bruno Devedor Teste": "inadimplente", "Carla Antiga Teste": "ex_cliente", "Davi Contato Teste": null}'::jsonb,
  'each row says its client''s state, and a lead has none'
);

-- 3. A person's page: the state, and for one in default the oldest bill late and its case, never the amount.
select is((select value -> 'client_state' from res where key = 'bruno'), '"inadimplente"'::jsonb, 'Bruno''s page says he is in default');
select is(
  (select (value -> 'overdue') - 'case_id' from res where key = 'bruno'),
  jsonb_build_object('case_seq', 2, 'due_on', pg_temp.sp_today() - 10),
  'the oldest bill late, by its case and its day'
);
select ok(
  (select value -> 'overdue' from res where key = 'bruno')::text !~ '50000|40000|cents',
  'the page never says the amount'
);
select ok(
  (select value -> 'client_state' = '"ativo"' and value -> 'overdue' = 'null'::jsonb from res where key = 'ana'),
  'an active client has no bill late'
);
select ok(
  (select value -> 'client_state' = 'null'::jsonb and value -> 'overdue' = 'null'::jsonb from res where key = 'davi'),
  'a lead has no state, a bill late on the case or not'
);

-- 4. The way to the books only for who reads them; the state for everybody of the firm.
select is((select value #> '{may,finance}' from res where key = 'bruno'), 'true'::jsonb, 'the partner reads the books');
select is((select value #> '{may,finance}' from res where key = 'bruno-by-duda'), 'false'::jsonb, 'the attendant does not');
select is((select value -> 'client_state' from res where key = 'bruno-by-duda'), '"inadimplente"'::jsonb,
  'the attendant reads the state, as the owner decided');

-- 5. Another firm's person is never named.
select is((select (value -> 'total')::integer from res where key = 'kátia-at-lima'), 0, 'Lima never finds Rocha''s Kátia');

select * from finish();
rollback;
