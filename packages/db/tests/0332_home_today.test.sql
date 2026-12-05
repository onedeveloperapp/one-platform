begin;
create extension if not exists pgtap;
select plan(34);

-- ============================================================
-- The Hoje on the home (0332): the numbers of a period beside the same span before, who waits for a person of the
-- firm, the week's deadlines and publications, what ONE did one act at a time, what waits for a decision in Equipe,
-- and the first receivables past their day. Each firm reads its own and never another firm's.
--
-- Every person, firm, number and name here is invented; the lawsuit numbers are of the year 2099.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3320000-0000-4000-8000-000000000001', 'ana@lima-hoje.invalid', 'Ana Lima'),
  ('a3320000-0000-4000-8000-000000000002', 'rui@lima-hoje.invalid', 'Rui Costa'),
  ('a3320000-0000-4000-8000-000000000003', 'caio@prado-hoje.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by, finance_opened_on) values
  ('b3320000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-hoje', 'a3320000-0000-4000-8000-000000000001', current_date - 365),
  ('b3320000-0000-4000-8000-00000000000b', 'Prado Advogados', 'prado-hoje', 'a3320000-0000-4000-8000-000000000003', current_date - 365);
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3320000-0000-4000-8000-00000000000a', 'a3320000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3320000-0000-4000-8000-00000000000a', 'a3320000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3320000-0000-4000-8000-00000000000b', 'a3320000-0000-4000-8000-000000000003', 'owner', 'socio');

-- ---------- The conversations: each firm's number of the official API ----------

insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3320000-0000-4000-8000-00000000000a', 'b3320000-0000-4000-8000-00000000000a', 'whatsapp', 'sessao-332-a', 'WhatsApp A', 'connected'),
  ('d3320000-0000-4000-8000-00000000000b', 'b3320000-0000-4000-8000-00000000000b', 'whatsapp', 'sessao-332-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3320000-0000-4000-8000-00000000000a', 'b3320000-0000-4000-8000-00000000000a', 'd3320000-0000-4000-8000-00000000000a', 'meta', 'numero-332-a', 'conta-332-a', '5562900003321'),
  ('f3320000-0000-4000-8000-00000000000b', 'b3320000-0000-4000-8000-00000000000b', 'd3320000-0000-4000-8000-00000000000b', 'meta', 'numero-332-b', 'conta-332-b', '5562900003322');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name)
select ('c3320000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       case when n = 4 then 'b3320000-0000-4000-8000-00000000000b' else 'b3320000-0000-4000-8000-00000000000a' end::uuid,
       case when n = 4 then 'f3320000-0000-4000-8000-00000000000b' else 'f3320000-0000-4000-8000-00000000000a' end::uuid,
       '55629999933' || lpad(n::text, 2, '0'), 'Contato ' || n
from generate_series(1, 4) as n;

create function pg_temp.conv(n integer) returns uuid language sql as
$$ select ('c3320000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid; $$;
-- A moment of the story: two hours ago, and so many seconds.
create function pg_temp.t(seconds integer) returns timestamptz language sql as
$$ select now() - interval '2 hours' + make_interval(secs => seconds); $$;
-- A message of the conversation: the client's (in), ONE's (out with nobody) or a person's (out by who).
create function pg_temp.said(n integer, dir text, at timestamptz, who uuid default null) returns void language plpgsql as $$
declare
  c public.wa_conversations%rowtype;
begin
  select * into c from public.wa_conversations where id = pg_temp.conv(n);
  insert into public.wa_messages (org_id, conversation_id, number_id, direction, origin, kind, body, status, sent_by,
                                  wa_timestamp, created_at)
  values (c.org_id, c.id, c.number_id, dir, 'cloud', 'text', 'texto',
          case when dir = 'in' then 'received' else 'queued' end, who, at, at);
end;
$$;
-- ONE calls a person, as call_person does.
create function pg_temp.called(n integer, at timestamptz) returns void language plpgsql as $$
begin
  update public.wa_conversations set agent = 'person', called_reason = 'O cliente pediu uma pessoa.', called_at = at
  where id = pg_temp.conv(n);
  insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, created_at)
  select org_id, id, 'person_called', 'system', at from public.wa_conversations where id = pg_temp.conv(n);
end;
$$;

-- 1: the client writes and ONE answers in 30 seconds. 2: ONE calls a person, who answers in 300 seconds. 3: ONE calls
-- a person, nobody answers yet. 4: Prado's client, answered by ONE.
select pg_temp.said(1, 'in', pg_temp.t(0));
select pg_temp.said(1, 'out', pg_temp.t(30));
select pg_temp.called(2, pg_temp.t(100));
select pg_temp.said(2, 'out', pg_temp.t(400), 'a3320000-0000-4000-8000-000000000001');
select pg_temp.called(3, pg_temp.t(200));
select pg_temp.said(4, 'in', pg_temp.t(0));
select pg_temp.said(4, 'out', pg_temp.t(10));
-- 5: Lima's client writes, and ONE's answer waits for a person's "Enviar".
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name) values
  ('c3320000-0000-4000-8000-000000000005', 'b3320000-0000-4000-8000-00000000000a', 'f3320000-0000-4000-8000-00000000000a',
   '5562999993305', 'Contato 5');
select pg_temp.said(5, 'in', pg_temp.t(500));
insert into public.ai_runs (id, org_id, task, prompt_version_id, provider, model, input_hash, status, output, finished_at,
                            subject_type, subject_id)
select 'e3320000-0000-4000-8000-0000000000f5', 'b3320000-0000-4000-8000-00000000000a', 'atendimento.conversa', v.id,
       v.provider, v.model, repeat('a', 64), 'succeeded', '{"resposta": "Bom dia"}'::jsonb, now(), 'wa_conversation',
       'c3320000-0000-4000-8000-000000000005'
from public.prompt_versions v where v.task = 'atendimento.conversa' and v.is_active;
insert into public.approvals (org_id, run_id, task, approver_functions) values
  ('b3320000-0000-4000-8000-00000000000a', 'e3320000-0000-4000-8000-0000000000f5', 'atendimento.conversa',
   array['socio']::public.firm_function[]);

-- ---------- The people, the cases and what the courts published ----------

insert into public.cases (id, org_id, seq, module, incident, origin) values
  ('c3320000-0000-4000-8000-0000000000aa', 'b3320000-0000-4000-8000-00000000000a', 1, 'direito-do-passageiro', 'delay', 'ads'),
  ('c3320000-0000-4000-8000-0000000000bb', 'b3320000-0000-4000-8000-00000000000b', 1, 'direito-do-passageiro', 'delay', 'referral');
-- Created two hours ago: inside the test's one transaction, now() is the end of the span, which leaves it out.
insert into public.people (id, org_id, full_name, created_at) values
  -- A lead of an ad, somebody Lima only knows, and Prado's lead.
  ('e3320000-0000-4000-8000-000000000001', 'b3320000-0000-4000-8000-00000000000a', 'Maria Teste Souza',
   now() - interval '2 hours'),
  ('e3320000-0000-4000-8000-000000000002', 'b3320000-0000-4000-8000-00000000000a', 'Paulo Teste Mendes',
   now() - interval '2 hours'),
  ('e3320000-0000-4000-8000-000000000003', 'b3320000-0000-4000-8000-00000000000b', 'Lucas Teste Prado',
   now() - interval '2 hours');
insert into public.case_parties (org_id, case_id, person_id, role) values
  ('b3320000-0000-4000-8000-00000000000a', 'c3320000-0000-4000-8000-0000000000aa', 'e3320000-0000-4000-8000-000000000001', 'claimant'),
  ('b3320000-0000-4000-8000-00000000000b', 'c3320000-0000-4000-8000-0000000000bb', 'e3320000-0000-4000-8000-000000000003', 'claimant');
-- ONE opened Lima's case at the passenger's yes, an hour ago.
insert into public.case_events (org_id, case_id, at, kind, actor_type, data) values
  ('b3320000-0000-4000-8000-00000000000a', 'c3320000-0000-4000-8000-0000000000aa', now() - interval '1 hour', 'created',
   'system', '{"from": "conversation"}');

insert into public.proceedings (id, org_id, case_id, kind, court, status, cnj, filed_at) values
  ('f3320000-0000-4000-8000-0000000000aa', 'b3320000-0000-4000-8000-00000000000a', 'c3320000-0000-4000-8000-0000000000aa',
   'comum', 'TJGO', 'filed', '10003324720998090100', '2099-09-01'),
  ('f3320000-0000-4000-8000-0000000000bb', 'b3320000-0000-4000-8000-00000000000b', 'c3320000-0000-4000-8000-0000000000bb',
   'comum', 'TJGO', 'filed', '10003333220998090100', '2099-09-01');
-- Each firm has a publication ONE triaged today, which waits for the lawyer's awareness.
insert into public.publications (id, org_id, hash, court, cnj, available_on, kind, body, case_id, category, ai_applied,
                                 triaged_at, ack_owed) values
  ('e3320000-0000-4000-8000-0000000000aa', 'b3320000-0000-4000-8000-00000000000a', 'hashdohoje0001abcdefghijklmno', 'TJGO',
   '10003324720998090100', current_date, 'Intimação', 'Texto de teste.', 'c3320000-0000-4000-8000-0000000000aa', 'decisao',
   true, now() - interval '3 hours', true),
  ('e3320000-0000-4000-8000-0000000000bb', 'b3320000-0000-4000-8000-00000000000b', 'hashdohoje0002abcdefghijklmno', 'TJGO',
   '10003333220998090100', current_date, 'Intimação', 'Texto de teste.', 'c3320000-0000-4000-8000-0000000000bb', 'decisao',
   true, now() - interval '3 hours', true);
-- A deadline of each firm two days ahead, and one of Lima's a month ahead.
insert into public.deadlines (id, org_id, cnj, court, case_id, proceeding_id, publication_id, title, act, trigger, trigger_on, days,
                              counting, due_on, status, confirmed_at, confirmed_by) values
  ('d3320000-0000-4000-8000-000000000001', 'b3320000-0000-4000-8000-00000000000a', '10003324720998090100', 'TJGO',
   'c3320000-0000-4000-8000-0000000000aa', 'f3320000-0000-4000-8000-0000000000aa', 'e3320000-0000-4000-8000-0000000000aa',
   'Réplica à contestação', 'replica', 'publication', current_date, 15, 'business', current_date + 2, 'confirmed', now(),
   'a3320000-0000-4000-8000-000000000001'),
  ('d3320000-0000-4000-8000-000000000002', 'b3320000-0000-4000-8000-00000000000a', '10003324720998090100', 'TJGO',
   'c3320000-0000-4000-8000-0000000000aa', 'f3320000-0000-4000-8000-0000000000aa', 'e3320000-0000-4000-8000-0000000000aa',
   'Recurso inominado', 'recurso_inominado', 'publication', current_date, 15, 'business', current_date + 30, 'confirmed', now(),
   'a3320000-0000-4000-8000-000000000001'),
  ('d3320000-0000-4000-8000-000000000003', 'b3320000-0000-4000-8000-00000000000b', '10003333220998090100', 'TJGO',
   'c3320000-0000-4000-8000-0000000000bb', 'f3320000-0000-4000-8000-0000000000bb', 'e3320000-0000-4000-8000-0000000000bb',
   'Réplica à contestação', 'replica', 'publication', current_date, 15, 'business', current_date + 2, 'confirmed', now(),
   'a3320000-0000-4000-8000-000000000003');

-- ---------- Equipe and the books ----------

-- Lima's open vacancy with a candidate nobody moved for five days, and one added today; a payroll of two months ago
-- still open, and the one of this month. Prado's open vacancy with a candidate as old.
insert into public.vacancies (id, org_id, title, status, public_token, rule_version, opened_at, created_by) values
  ('f3320000-0000-4000-8000-0000000000c1', 'b3320000-0000-4000-8000-00000000000a', 'Vaga de estágio', 'open',
   'tokendohojedelimaabcdefgh', 'v1', now() - interval '10 days', 'a3320000-0000-4000-8000-000000000001'),
  ('f3320000-0000-4000-8000-0000000000c2', 'b3320000-0000-4000-8000-00000000000b', 'Vaga de estágio', 'open',
   'tokendohojedepradoabcdefg', 'v1', now() - interval '10 days', 'a3320000-0000-4000-8000-000000000003');
insert into public.candidates (id, org_id, vacancy_id, name, source, created_at) values
  ('f3320000-0000-4000-8000-0000000000d1', 'b3320000-0000-4000-8000-00000000000a', 'f3320000-0000-4000-8000-0000000000c1',
   'Pessoa de Teste Um', 'manual', now() - interval '5 days'),
  ('f3320000-0000-4000-8000-0000000000d2', 'b3320000-0000-4000-8000-00000000000a', 'f3320000-0000-4000-8000-0000000000c1',
   'Pessoa de Teste Dois', 'manual', now()),
  ('f3320000-0000-4000-8000-0000000000d3', 'b3320000-0000-4000-8000-00000000000b', 'f3320000-0000-4000-8000-0000000000c2',
   'Pessoa de Teste Tres', 'manual', now() - interval '5 days');
insert into public.payroll_months (org_id, month) values
  ('b3320000-0000-4000-8000-00000000000a', (date_trunc('month', current_date) - interval '2 months')::date),
  ('b3320000-0000-4000-8000-00000000000a', date_trunc('month', current_date)::date),
  ('b3320000-0000-4000-8000-00000000000b', (date_trunc('month', current_date) - interval '2 months')::date);

-- Lima's receivables: the oldest twenty days past its day, another ten, a third five, and one ahead.
insert into public.finance_bills (org_id, direction, status, counterparty, description, case_id, cents, paid_cents, due_on,
                                  competence_on) values
  ('b3320000-0000-4000-8000-00000000000a', 'receive', 'open', 'Maria Teste Souza', 'Honorários', 'c3320000-0000-4000-8000-0000000000aa',
   320000, 20000, current_date - 20, current_date - 20),
  ('b3320000-0000-4000-8000-00000000000a', 'receive', 'open', 'Paulo Teste Mendes', 'Consulta', null,
   45000, 0, current_date - 10, current_date - 10),
  ('b3320000-0000-4000-8000-00000000000a', 'receive', 'open', 'Paulo Teste Mendes', 'Consulta', null,
   45000, 0, current_date - 5, current_date - 5),
  ('b3320000-0000-4000-8000-00000000000a', 'receive', 'open', 'Maria Teste Souza', 'Honorários', null,
   45000, 0, current_date + 5, current_date + 5),
  ('b3320000-0000-4000-8000-00000000000b', 'receive', 'open', 'Lucas Teste Prado', 'Honorários', null,
   99000, 0, current_date - 30, current_date - 30);

-- ---------- As Ana, a partner of Lima ----------

select set_config('request.jwt.claims', '{"sub":"a3320000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;

create temp table numbers on commit drop as
select public.firm_home_numbers('b3320000-0000-4000-8000-00000000000a', now() - interval '1 day', now(), 1) as n;

select is((select (n #>> '{conversations,now}')::integer from numbers), 2,
  'the conversations answered count each conversation once, ONE''s and the team''s, never another firm''s');
select is((select (n #>> '{conversations,before}')::integer from numbers), 0,
  'the same span the day before had none');
select is((select (n #>> '{one_seconds,now}')::integer from numbers), 30, 'ONE answered in 30 seconds');
select is((select (n #>> '{team_seconds,now}')::integer from numbers), 300,
  'the team answered 300 seconds after ONE called a person');
select is((select n #> '{team_seconds,before}' from numbers), 'null'::jsonb, 'a span with no answer has no median');
select is((select (n ->> 'team_waiting')::integer from numbers), 2,
  'two conversations wait for the team now: one a person was called to, one whose answer of ONE waits for Enviar');
select is((select (n #>> '{leads,now}')::integer from numbers), 1,
  'the new leads count who got in touch, never somebody the firm only knows');
select is((select (n #>> '{leads,channels,ads}')::integer from numbers), 1, 'the lead came by an ad');

select throws_ok(
  $$ select public.firm_home_numbers('b3320000-0000-4000-8000-00000000000a', now(), now() - interval '1 day', 1) $$,
  '22023', 'invalid_period', 'a period that ends before it starts is refused');
select throws_ok(
  $$ select public.firm_home_numbers('b3320000-0000-4000-8000-00000000000a', now() - interval '60 days', now(), 60) $$,
  '22023', 'invalid_period', 'a period of more than 46 days is refused');

select is((select (public.firm_team_waits('b3320000-0000-4000-8000-00000000000a') ->> 'total')::integer), 2,
  'the conversation nobody answered after ONE called a person waits for the team, and the one whose answer waits');
select is(
  (select public.firm_team_waits('b3320000-0000-4000-8000-00000000000a') -> 'items' -> 0 ->> 'contact'),
  'Contato 3', 'with its contact');
select is(
  (select public.firm_team_waits('b3320000-0000-4000-8000-00000000000a') -> 'items' -> 0 ->> 'reason'),
  'O cliente pediu uma pessoa.', 'and why ONE called a person');
select is(
  (select (public.firm_team_waits('b3320000-0000-4000-8000-00000000000a') -> 'items' -> 0 ->> 'late')::boolean),
  true, 'late after the setting''s minutes');
select is(
  (select public.firm_team_waits('b3320000-0000-4000-8000-00000000000a') -> 'items' -> 1 ->> 'conversation_id'),
  'c3320000-0000-4000-8000-000000000005', 'the answer of ONE that waits for Enviar comes after, by its moment');
select is(
  (select (public.firm_team_waits('b3320000-0000-4000-8000-00000000000a') -> 'items' -> 1 ->> 'approval')::boolean),
  true, 'and says so');

select is((select (public.firm_home_week('b3320000-0000-4000-8000-00000000000a') #>> '{deadlines,total}')::integer), 1,
  'the week holds the deadline two days ahead, not the one a month ahead nor another firm''s');
select is((select public.firm_home_week('b3320000-0000-4000-8000-00000000000a') #>> '{deadlines,first,0,title}'),
  'Réplica à contestação', 'named');
select is((select (public.firm_home_week('b3320000-0000-4000-8000-00000000000a') #>> '{publications,read}')::integer), 1,
  'ONE read one publication of the firm this week');
select is((select (public.firm_home_week('b3320000-0000-4000-8000-00000000000a') #>> '{publications,owed}')::integer), 1,
  'which waits for a lawyer''s awareness');
select is((select (public.firm_home_week('b3320000-0000-4000-8000-00000000000a') #>> '{publications,owed_mine}')::integer), 1,
  'and, addressed to no lawyer, waits for the partner who reads');

select is(
  (select public.firm_one_timeline('b3320000-0000-4000-8000-00000000000a', now() - interval '1 day', now()) #>> '{items,0,kind}'),
  'caso_aberto_conversa', 'what ONE did comes one act at a time, with its kind');
select is(
  (select (public.firm_one_timeline('b3320000-0000-4000-8000-00000000000a', now() - interval '1 day', now()) #>> '{items,0,seq}')::integer),
  1, 'and its case');
select is(
  (select (public.firm_one_timeline('b3320000-0000-4000-8000-00000000000a', now() - interval '1 day', now()) #>> '{kinds,caso_aberto_conversa}')::integer),
  1, 'every act of the span is counted by its kind');

select is(
  (select public.firm_team_attention('b3320000-0000-4000-8000-00000000000a') -> 'vacancies'),
  jsonb_build_array(jsonb_build_object(
    'vacancy_id', 'f3320000-0000-4000-8000-0000000000c1', 'title', 'Vaga de estágio', 'waiting', 1,
    'since', (select created_at from public.candidates where id = 'f3320000-0000-4000-8000-0000000000d1'))),
  'a candidate nobody moved for days waits for a decision; one added today does not yet');
select is(
  (select public.firm_team_attention('b3320000-0000-4000-8000-00000000000a') -> 'payroll'),
  jsonb_build_array(to_char(date_trunc('month', current_date) - interval '2 months', 'YYYY-MM')),
  'a payroll month that ended and is still open waits to be closed; this month''s does not');

select is(
  (select (public.firm_finance_attention('b3320000-0000-4000-8000-00000000000a') #>> '{bills,receive_late_oldest}')::date),
  current_date - 20, 'the day of the oldest receivable past its day');
select is(
  (select jsonb_array_length(public.firm_finance_attention('b3320000-0000-4000-8000-00000000000a') #> '{bills,receive_late_first}')),
  2, 'the first two of them');
select is(
  (select (public.firm_finance_attention('b3320000-0000-4000-8000-00000000000a') #>> '{bills,receive_late_first,0,cents}')::bigint),
  300000::bigint, 'each with what is still open of it');

-- ---------- As Caio, of Prado ----------

select set_config('request.jwt.claims', '{"sub":"a3320000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
select throws_ok(
  $$ select public.firm_home_numbers('b3320000-0000-4000-8000-00000000000a', now() - interval '1 day', now(), 1) $$,
  '42501', 'not_authorized', 'another firm''s person reads none of Lima''s numbers');

select throws_ok(
  $$ select public.firm_team_waits('b3320000-0000-4000-8000-00000000000a') $$,
  '42501', 'not_authorized', 'nor who waits for Lima''s team');
select throws_ok(
  $$ select public.firm_home_week('b3320000-0000-4000-8000-00000000000a') $$,
  '42501', 'not_authorized', 'nor Lima''s week');
select throws_ok(
  $$ select public.firm_one_timeline('b3320000-0000-4000-8000-00000000000a', now() - interval '1 day', now()) $$,
  '42501', 'not_authorized', 'nor what ONE did for Lima');
select throws_ok(
  $$ select public.firm_team_attention('b3320000-0000-4000-8000-00000000000a') $$,
  '42501', 'not_authorized', 'nor what waits in Lima''s Equipe');

select * from finish();
rollback;
