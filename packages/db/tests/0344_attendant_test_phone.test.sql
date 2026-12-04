begin;
create extension if not exists pgtap;
select plan(10);

-- ============================================================
-- The Atendente page's test phone (0344). An answer of a run of the test phone never waits in the approvals'
-- queue; any other answer still does. Who manages firm A's attendant lists the open cases the phone may play a
-- client of and reads what that client's link shows; a lawyer who manages nothing does not, nor firm B, and a case
-- of another firm gives nothing.
--
-- Every person, firm and case here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3440000-0000-4000-8000-000000000001', 'ana@souza-teste.invalid', 'Ana Souza'),
  ('a3440000-0000-4000-8000-000000000002', 'caio@souza-teste.invalid', 'Caio Rocha'),
  ('a3440000-0000-4000-8000-000000000003', 'beto@rocha-teste.invalid', 'Beto Lima')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3440000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-teste', 'a3440000-0000-4000-8000-000000000001'),
  ('b3440000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-teste', 'a3440000-0000-4000-8000-000000000003');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3440000-0000-4000-8000-00000000000a', 'a3440000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3440000-0000-4000-8000-00000000000a', 'a3440000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3440000-0000-4000-8000-00000000000b', 'a3440000-0000-4000-8000-000000000003', 'owner', 'socio');

create temporary table res (name text primary key, payload jsonb);
grant select, insert on res to anon, authenticated, service_role;

create function pg_temp.sign_in(who uuid, level text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', level)::text, true); $$;
create function pg_temp.got(name text, field text) returns text language sql as
$$ select payload ->> got.field from res where res.name = got.name; $$;

-- ---------- An answer of a test asks nobody ----------

insert into public.ai_runs (id, org_id, task, prompt_version_id, provider, model, input_hash, status, output, finished_at, subject_type, subject_id)
select run.run_id, 'b3440000-0000-4000-8000-00000000000a', 'atendimento.conversa', version.id, version.provider, version.model,
       repeat('a', 64), 'succeeded', '{"resposta": "teste"}'::jsonb, now(), run.subject_type, run.subject_id
from (values
  ('e3440000-0000-4000-8000-000000000001'::uuid, 'attendant_test', 'b3440000-0000-4000-8000-00000000000a'),
  ('e3440000-0000-4000-8000-000000000002'::uuid, 'wa_conversation', 'c3440000-0000-4000-8000-00000000000a')
) as run (run_id, subject_type, subject_id)
cross join (select id, provider, model from public.prompt_versions where task = 'atendimento.conversa' and is_active) as version;
insert into public.approvals (org_id, run_id, task, approver_functions) values
  ('b3440000-0000-4000-8000-00000000000a', 'e3440000-0000-4000-8000-000000000001', 'atendimento.conversa', array['socio']::public.firm_function[]),
  ('b3440000-0000-4000-8000-00000000000a', 'e3440000-0000-4000-8000-000000000002', 'atendimento.conversa', array['socio']::public.firm_function[]);

select is((select status from public.approvals where run_id = 'e3440000-0000-4000-8000-000000000001'), 'withdrawn',
  'an answer of the test phone never waits in the queue');
select is((select status from public.approvals where run_id = 'e3440000-0000-4000-8000-000000000002'), 'pending',
  'an answer to a real conversation still does');

-- ---------- The client the phone plays ----------

select pg_temp.sign_in('a3440000-0000-4000-8000-000000000001');
set local role authenticated;
insert into res values ('case', public.create_case('b3440000-0000-4000-8000-00000000000a', 'delay', 'G3', date '2026-01-20',
  '{"full_name": "LUCIA TESTE ANDRADE", "birth_date": "1985-04-02", "phone": "5562999993441"}'::jsonb));

select is(
  (select array[t.seq::text, t.client] from public.attendant_test_cases('b3440000-0000-4000-8000-00000000000a') t
   where t.case_id = pg_temp.got('case', 'case_id')::uuid),
  array[(select seq::text from public.cases where id = pg_temp.got('case', 'case_id')::uuid), 'LUCIA'],
  'who manages the attendant lists the cases, each with its client''s first name');
insert into res values ('facts', public.attendant_test_case('b3440000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')::uuid));
select is(pg_temp.got('facts', 'cliente'), 'LUCIA', 'and reads the client of one');
select ok((select payload -> 'o_que_o_link_mostra' ? 'etapa' from res where name = 'facts'),
  'with what the client''s link shows of the case');

select pg_temp.sign_in('a3440000-0000-4000-8000-000000000001', 'aal1');
select is(
  (select count(*)::integer from public.attendant_test_cases('b3440000-0000-4000-8000-00000000000a')), 1,
  'it reads, and asks no second factor: it writes nothing');

select pg_temp.sign_in('a3440000-0000-4000-8000-000000000002');
select throws_ok(
  $$ select * from public.attendant_test_cases('b3440000-0000-4000-8000-00000000000a') $$,
  '42501', 'not_authorized', 'a lawyer who manages nothing does not play the phone');

-- ---------- Firm B ----------

select pg_temp.sign_in('a3440000-0000-4000-8000-000000000003');
select throws_ok(
  $$ select * from public.attendant_test_cases('b3440000-0000-4000-8000-00000000000a') $$,
  '42501', 'not_authorized', 'firm B lists none of firm A''s cases');
select throws_ok(
  format($$ select public.attendant_test_case('b3440000-0000-4000-8000-00000000000a', %L) $$, pg_temp.got('case', 'case_id')),
  '42501', 'not_authorized', 'nor reads one');
select is(public.attendant_test_case('b3440000-0000-4000-8000-00000000000b', pg_temp.got('case', 'case_id')::uuid), null,
  'and a case of another firm gives nothing through its own');

reset role;
select * from finish();
rollback;
