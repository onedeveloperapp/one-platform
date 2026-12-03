begin;
create extension if not exists pgtap;
select plan(13);

-- ============================================================
-- O estado do cliente (0318). At Lima, Ana's lawsuit is in court and she owes
-- nothing: active. Bruno owes a fee past due: in default, while a payment of
-- part of it leaves it owed, and paid in full he is active again. Carla's
-- case closed, its bill paid, a success fee ONE wrote from a release left
-- open and a bill written off: a former client. Davi has a case going with
-- no signature and a bill past due: no client, no state. Elisa signed the
-- power of attorney and owes a bill due today: active. Fábio and Gabi are
-- adults of one lawsuit, Fábio added first: the bill past due is his. Hugo
-- answers for his daughter Iris in a lawsuit that ended with a bill past due:
-- he is in default and she is a former client. Joana's only case is a test
-- one, and Lima has real cases: no client. Kátia is Rocha's, in default
-- there, and Lima's reading never names her.
--
-- Every person, firm, name and number here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3180000-0000-4000-8000-000000000001', 'ana@lima-estado.invalid', 'Ana Lima'),
  ('a3180000-0000-4000-8000-000000000009', 'edu@rocha-estado.invalid', 'Edu Rocha')
) as u (id, email, name);

insert into public.organizations (id, name, slug, created_by) values
  ('b3180000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-estado', 'a3180000-0000-4000-8000-000000000001'),
  ('b3180000-0000-4000-8000-00000000000b', 'Rocha Advogados', 'rocha-estado', 'a3180000-0000-4000-8000-000000000009');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3180000-0000-4000-8000-00000000000a', 'a3180000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3180000-0000-4000-8000-00000000000b', 'a3180000-0000-4000-8000-000000000009', 'owner', 'socio');

insert into public.people (id, org_id, full_name, birth_date) values
  ('d3180000-0000-4000-8000-000000000001', 'b3180000-0000-4000-8000-00000000000a', 'Ana Ativa Teste', '1985-01-10'),
  ('d3180000-0000-4000-8000-000000000002', 'b3180000-0000-4000-8000-00000000000a', 'Bruno Devedor Teste', '1980-02-11'),
  ('d3180000-0000-4000-8000-000000000003', 'b3180000-0000-4000-8000-00000000000a', 'Carla Antiga Teste', '1975-03-12'),
  ('d3180000-0000-4000-8000-000000000004', 'b3180000-0000-4000-8000-00000000000a', 'Davi Contato Teste', '1990-04-13'),
  ('d3180000-0000-4000-8000-000000000005', 'b3180000-0000-4000-8000-00000000000a', 'Elisa Assinou Teste', '1992-05-14'),
  ('d3180000-0000-4000-8000-000000000006', 'b3180000-0000-4000-8000-00000000000a', 'Fábio Titular Teste', '1970-06-15'),
  ('d3180000-0000-4000-8000-000000000007', 'b3180000-0000-4000-8000-00000000000a', 'Gabi Coautora Teste', '1972-07-16'),
  ('d3180000-0000-4000-8000-000000000008', 'b3180000-0000-4000-8000-00000000000a', 'Hugo Responsável Teste', '1982-08-17'),
  ('d3180000-0000-4000-8000-000000000009', 'b3180000-0000-4000-8000-00000000000a', 'Iris Menor Teste', '2018-09-18'),
  ('d3180000-0000-4000-8000-000000000010', 'b3180000-0000-4000-8000-00000000000a', 'Joana do Teste', '1988-10-19'),
  ('d3180000-0000-4000-8000-000000000011', 'b3180000-0000-4000-8000-00000000000b', 'Kátia Rocha Teste', '1986-11-20');

insert into public.cases (id, org_id, seq, module, incident, status, closed_at, is_test) values
  ('c3180000-0000-4000-8000-000000000001', 'b3180000-0000-4000-8000-00000000000a', 1, 'direito-do-passageiro', 'delay', 'filed', null, false),
  ('c3180000-0000-4000-8000-000000000002', 'b3180000-0000-4000-8000-00000000000a', 2, 'direito-do-passageiro', 'delay', 'filed', null, false),
  ('c3180000-0000-4000-8000-000000000003', 'b3180000-0000-4000-8000-00000000000a', 3, 'direito-do-passageiro', 'delay', 'closed', now(), false),
  ('c3180000-0000-4000-8000-000000000004', 'b3180000-0000-4000-8000-00000000000a', 4, 'direito-do-passageiro', 'delay', 'documents', null, false),
  ('c3180000-0000-4000-8000-000000000005', 'b3180000-0000-4000-8000-00000000000a', 5, 'direito-do-passageiro', 'delay', 'drafting', null, false),
  ('c3180000-0000-4000-8000-000000000006', 'b3180000-0000-4000-8000-00000000000a', 6, 'direito-do-passageiro', 'cancellation', 'filed', null, false),
  ('c3180000-0000-4000-8000-000000000007', 'b3180000-0000-4000-8000-00000000000a', 7, 'direito-do-passageiro', 'cancellation', 'closed', now(), false),
  ('c3180000-0000-4000-8000-000000000008', 'b3180000-0000-4000-8000-00000000000a', 8, 'direito-do-passageiro', 'delay', 'filed', null, true),
  ('c3180000-0000-4000-8000-000000000009', 'b3180000-0000-4000-8000-00000000000b', 1, 'direito-do-passageiro', 'delay', 'filed', null, false);

insert into public.case_parties (id, org_id, case_id, person_id, role, guardian_id, created_at) values
  ('e3180000-0000-4000-8000-000000000001', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000001', 'd3180000-0000-4000-8000-000000000001', 'claimant', null, now()),
  ('e3180000-0000-4000-8000-000000000002', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000002', 'd3180000-0000-4000-8000-000000000002', 'claimant', null, now()),
  ('e3180000-0000-4000-8000-000000000003', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000003', 'd3180000-0000-4000-8000-000000000003', 'claimant', null, now()),
  ('e3180000-0000-4000-8000-000000000004', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000004', 'd3180000-0000-4000-8000-000000000004', 'claimant', null, now()),
  ('e3180000-0000-4000-8000-000000000005', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000005', 'd3180000-0000-4000-8000-000000000005', 'claimant', null, now()),
  ('e3180000-0000-4000-8000-000000000006', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000006', 'd3180000-0000-4000-8000-000000000006', 'claimant', null, now() - interval '1 hour'),
  ('e3180000-0000-4000-8000-000000000007', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000006', 'd3180000-0000-4000-8000-000000000007', 'claimant', null, now()),
  ('e3180000-0000-4000-8000-000000000008', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000007', 'd3180000-0000-4000-8000-000000000008', 'guardian', null, now()),
  ('e3180000-0000-4000-8000-000000000009', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000007', 'd3180000-0000-4000-8000-000000000009', 'claimant', 'e3180000-0000-4000-8000-000000000008', now() - interval '1 hour'),
  ('e3180000-0000-4000-8000-000000000010', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000008', 'd3180000-0000-4000-8000-000000000010', 'claimant', null, now()),
  ('e3180000-0000-4000-8000-000000000011', 'b3180000-0000-4000-8000-00000000000b', 'c3180000-0000-4000-8000-000000000009', 'd3180000-0000-4000-8000-000000000011', 'claimant', null, now());

insert into public.proceedings (id, org_id, case_id, kind, court, status, cnj, filed_at) values
  ('f3180000-0000-4000-8000-000000000001', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000001', 'juizado', 'TJGO', 'filed', '31800012620998090100', '2026-09-01'),
  ('f3180000-0000-4000-8000-000000000002', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000002', 'juizado', 'TJGO', 'filed', '31800021120998090100', '2026-09-02'),
  ('f3180000-0000-4000-8000-000000000003', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000003', 'juizado', 'TJGO', 'closed', '31800039320998090100', '2026-05-03'),
  ('f3180000-0000-4000-8000-000000000006', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000006', 'juizado', 'TJGO', 'filed', '31800047820998090100', '2026-09-06'),
  ('f3180000-0000-4000-8000-000000000007', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000007', 'comum', 'TJGO', 'closed', '31800056320998090100', '2026-04-07'),
  ('f3180000-0000-4000-8000-000000000008', 'b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000008', 'juizado', 'TJGO', 'filed', '31800064820998090100', '2026-09-08'),
  ('f3180000-0000-4000-8000-000000000009', 'b3180000-0000-4000-8000-00000000000b', 'c3180000-0000-4000-8000-000000000009', 'juizado', 'TJGO', 'filed', '31800073320998090100', '2026-09-09');

-- Elisa's power of attorney, standing signed as a document of her case.
insert into public.files (id, org_id, purpose, storage_path, name, declared_mime, declared_bytes, status, sha256, bytes, detected_mime, expires_at, confirmed_at) values
  ('a8318000-0000-4000-8000-000000000005', 'b3180000-0000-4000-8000-00000000000a', 'client',
   'org/b3180000-0000-4000-8000-00000000000a/client/a8318000-0000-4000-8000-000000000005',
   'procuracao.pdf', 'application/pdf', 100, 'stored', repeat('e', 64), 100, 'application/pdf', now() + interval '1 hour', now());
insert into public.case_documents (org_id, case_id, party_id, file_id, kind, source, status) values
  ('b3180000-0000-4000-8000-00000000000a', 'c3180000-0000-4000-8000-000000000005', 'e3180000-0000-4000-8000-000000000005',
   'a8318000-0000-4000-8000-000000000005', 'power_of_attorney', 'firm', 'received');

create function pg_temp.sp_today() returns date language sql as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

insert into public.finance_bills (id, org_id, direction, status, counterparty, description, case_id, cents, paid_cents, paid_on,
                                  due_on, competence_on, source, closed_reason) values
  -- Bruno's fee, ten days late.
  ('a9318000-0000-4000-8000-000000000002', 'b3180000-0000-4000-8000-00000000000a', 'receive', 'open', 'Bruno Devedor Teste',
   'Parcela dos honorários', 'c3180000-0000-4000-8000-000000000002', 50000, 0, null, pg_temp.sp_today() - 10, pg_temp.sp_today() - 10, 'fees', null),
  -- Carla's: one paid, the success fee of a release the firm received, one written off.
  ('a9318000-0000-4000-8000-000000000031', 'b3180000-0000-4000-8000-00000000000a', 'receive', 'paid', 'Carla Antiga Teste',
   'Entrada dos honorários', 'c3180000-0000-4000-8000-000000000003', 30000, 30000, pg_temp.sp_today() - 40, pg_temp.sp_today() - 40, pg_temp.sp_today() - 40, 'fees', null),
  ('a9318000-0000-4000-8000-000000000032', 'b3180000-0000-4000-8000-00000000000a', 'receive', 'open', 'Carla Antiga Teste',
   'Honorários de êxito', 'c3180000-0000-4000-8000-000000000003', 90000, 0, null, pg_temp.sp_today() - 20, pg_temp.sp_today() - 20, 'success', null),
  ('a9318000-0000-4000-8000-000000000033', 'b3180000-0000-4000-8000-00000000000a', 'receive', 'written_off', 'Carla Antiga Teste',
   'Reembolso: custas', 'c3180000-0000-4000-8000-000000000003', 5000, 0, null, pg_temp.sp_today() - 90, pg_temp.sp_today() - 90, 'cost', 'Cliente não pagou.'),
  -- Davi's case has a bill past due, and he never signed.
  ('a9318000-0000-4000-8000-000000000004', 'b3180000-0000-4000-8000-00000000000a', 'receive', 'open', 'Davi Contato Teste',
   'Entrada dos honorários', 'c3180000-0000-4000-8000-000000000004', 20000, 0, null, pg_temp.sp_today() - 5, pg_temp.sp_today() - 5, 'manual', null),
  -- Elisa's is due today: not late yet.
  ('a9318000-0000-4000-8000-000000000005', 'b3180000-0000-4000-8000-00000000000a', 'receive', 'open', 'Elisa Assinou Teste',
   'Entrada dos honorários', 'c3180000-0000-4000-8000-000000000005', 20000, 0, null, pg_temp.sp_today(), pg_temp.sp_today(), 'fees', null),
  -- The lawsuit of Fábio and Gabi, and the one of Hugo and Iris.
  ('a9318000-0000-4000-8000-000000000006', 'b3180000-0000-4000-8000-00000000000a', 'receive', 'open', 'Fábio Titular Teste',
   'Parcela dos honorários', 'c3180000-0000-4000-8000-000000000006', 40000, 0, null, pg_temp.sp_today() - 3, pg_temp.sp_today() - 3, 'fees', null),
  ('a9318000-0000-4000-8000-000000000007', 'b3180000-0000-4000-8000-00000000000a', 'receive', 'open', 'Iris Menor Teste',
   'Parcela dos honorários', 'c3180000-0000-4000-8000-000000000007', 40000, 0, null, pg_temp.sp_today() - 1, pg_temp.sp_today() - 1, 'fees', null),
  -- A bill to pay of Ana's case is the firm's own, never hers.
  ('a9318000-0000-4000-8000-000000000001', 'b3180000-0000-4000-8000-00000000000a', 'pay', 'open', 'Cartório Teste',
   'Custas', 'c3180000-0000-4000-8000-000000000001', 10000, 0, null, pg_temp.sp_today() - 30, pg_temp.sp_today() - 30, 'manual', null),
  -- Kátia's, at Rocha.
  ('a9318000-0000-4000-8000-000000000011', 'b3180000-0000-4000-8000-00000000000b', 'receive', 'open', 'Kátia Rocha Teste',
   'Parcela dos honorários', 'c3180000-0000-4000-8000-000000000009', 40000, 0, null, pg_temp.sp_today() - 2, pg_temp.sp_today() - 2, 'fees', null);

-- 1. Lima's clients, each in their state; Davi, Joana and Kátia are none of them.
select results_eq(
  $$ select p.full_name, s.state from public.people_client_states('b3180000-0000-4000-8000-00000000000a') s
     join public.people p on p.id = s.person_id order by p.full_name $$,
  $$ values ('Ana Ativa Teste', 'ativo'), ('Bruno Devedor Teste', 'inadimplente'), ('Carla Antiga Teste', 'ex_cliente'),
            ('Elisa Assinou Teste', 'ativo'), ('Fábio Titular Teste', 'inadimplente'), ('Gabi Coautora Teste', 'ativo'),
            ('Hugo Responsável Teste', 'inadimplente'), ('Iris Menor Teste', 'ex_cliente') $$,
  'each client of the firm is active, in default or a former client, the bills of a case being of whom answers for it'
);

-- 2. Who has not signed nor gone to court is no client, a bill past due on the case or not.
select is(public.client_state('d3180000-0000-4000-8000-000000000004'), null, 'a person with no signature and no lawsuit has no state');

-- 3. A test case counts for nothing once the firm has real cases, as the funnel reads it.
select is(public.client_state('d3180000-0000-4000-8000-000000000010'), null, 'a test lawsuit makes nobody a client of a firm with real cases');

-- 4. Each firm reads its own: Kátia is in default at Rocha, and Lima's reading never names her.
select is(public.client_state('d3180000-0000-4000-8000-000000000011'), 'inadimplente', 'a person is read in their own firm');
select is_empty(
  $$ select * from public.people_client_states('b3180000-0000-4000-8000-00000000000a', array['d3180000-0000-4000-8000-000000000011'::uuid]) $$,
  'a firm reads nothing of another firm''s person, even named'
);

-- 5. Asked for one person, the case's holder is still read among all its parties.
select is(public.client_state('d3180000-0000-4000-8000-000000000007'), 'ativo', 'a co-claimant who does not answer for the case is not in default for its bill');
select is(public.client_state('d3180000-0000-4000-8000-000000000006'), 'inadimplente', 'who answers for the case owes its bill');

-- 6. The state is the funnel's own clients, no more and no fewer.
select is(
  (select count(*)::integer from public.people_funnel('b3180000-0000-4000-8000-00000000000a') f
   left join public.people_client_states('b3180000-0000-4000-8000-00000000000a') s on s.person_id = f.person_id
   where (f.point = 'cliente') <> (s.state is not null)),
  0,
  'every client of the funnel has a state, and nobody else has one'
);

-- 7. Part of the bill paid, the rest is still late; paid in full, Bruno is active again.
update public.finance_bills set paid_cents = 20000 where id = 'a9318000-0000-4000-8000-000000000002';
select is(public.client_state('d3180000-0000-4000-8000-000000000002'), 'inadimplente', 'a bill paid in part is still owed');
update public.finance_bills set status = 'paid', paid_cents = 50000, paid_on = pg_temp.sp_today()
where id = 'a9318000-0000-4000-8000-000000000002';
select is(public.client_state('d3180000-0000-4000-8000-000000000002'), 'ativo', 'the bill paid, the client is active again');

-- 8. A person not of any firm has no state.
select is(public.client_state('d3180000-0000-4000-8000-0000000000ff'), null, 'nobody, no state');

-- 9. Both are internal.
select ok(
  not has_function_privilege('authenticated', 'public.client_state(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.client_state(uuid)', 'execute'),
  'client_state is internal'
);
select ok(
  not has_function_privilege('authenticated', 'public.people_client_states(uuid, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.people_client_states(uuid, uuid[])', 'execute'),
  'people_client_states is internal'
);

select * from finish();
rollback;
