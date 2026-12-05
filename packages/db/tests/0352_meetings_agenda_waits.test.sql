begin;
create extension if not exists pgtap;
select plan(31);

-- ============================================================
-- The meetings with a lawyer on the Agenda and in what waits for a person of the firm (0352). The Agenda reads each
-- meeting with a time, set or held, never one cancelled, with the lawyer as its person while of the firm. A meeting
-- held that nobody decided by the end of the day after it (Brasília) makes its conversation wait for a person: the
-- bell's and the Hoje's list says it with the meeting and its case, and "Esperando você" counts it. Before that end it
-- waits on the case's card alone, and once decided it waits nowhere. Firm B reads nothing of firm A's.
--
-- Every person, firm, number and lawsuit here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3520000-0000-4000-8000-000000000001', 'ana@souza-agenda-reuniao.invalid', 'Ana Souza'),
  ('a3520000-0000-4000-8000-000000000002', 'caio@rocha-agenda-reuniao.invalid', 'Caio Rocha'),
  ('a3520000-0000-4000-8000-000000000004', 'davi@souza-agenda-reuniao.invalid', 'Davi Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3520000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-agenda-reuniao', 'a3520000-0000-4000-8000-000000000001'),
  ('b3520000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-agenda-reuniao', 'a3520000-0000-4000-8000-000000000002');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3520000-0000-4000-8000-00000000000a', 'a3520000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3520000-0000-4000-8000-00000000000a', 'a3520000-0000-4000-8000-000000000004', 'member', 'advogado'),
  ('b3520000-0000-4000-8000-00000000000b', 'a3520000-0000-4000-8000-000000000002', 'owner', 'socio');
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3520000-0000-4000-8000-00000000000a', 'b3520000-0000-4000-8000-00000000000a', 'whatsapp', 'waba-352-a', 'WhatsApp A', 'connected'),
  ('d3520000-0000-4000-8000-00000000000b', 'b3520000-0000-4000-8000-00000000000b', 'whatsapp', 'waba-352-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3520000-0000-4000-8000-00000000000a', 'b3520000-0000-4000-8000-00000000000a', 'd3520000-0000-4000-8000-00000000000a', 'simulator', 'pn-352-a', 'waba-352-a', '5562900003521'),
  ('f3520000-0000-4000-8000-00000000000b', 'b3520000-0000-4000-8000-00000000000b', 'd3520000-0000-4000-8000-00000000000b', 'simulator', 'pn-352-b', 'waba-352-b', '5562900003522');
-- Lúcia's, Pedro's and Rui's conversations at firm A, Lúcia's at firm B; nobody wrote anything yet.
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name, saved_name) values
  ('c3520000-0000-4000-8000-00000000000a', 'b3520000-0000-4000-8000-00000000000a', 'f3520000-0000-4000-8000-00000000000a', '5562999993521', 'Lu', 'Lúcia Andrade'),
  ('c3520000-0000-4000-8000-00000000000c', 'b3520000-0000-4000-8000-00000000000a', 'f3520000-0000-4000-8000-00000000000a', '5562999993522', 'Pedro', null),
  ('c3520000-0000-4000-8000-00000000000d', 'b3520000-0000-4000-8000-00000000000a', 'f3520000-0000-4000-8000-00000000000a', '5562999993523', 'Rui', null),
  ('c3520000-0000-4000-8000-00000000000b', 'b3520000-0000-4000-8000-00000000000b', 'f3520000-0000-4000-8000-00000000000b', '5562999993521', 'Lúcia', null);

create temporary table res (name text primary key, payload jsonb);
grant select, insert, update on res to anon, authenticated, service_role;

create function pg_temp.sign_in(who uuid, level text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', level)::text, true); $$;
create function pg_temp.got(name text, field text) returns text language sql as
$$ select payload ->> got.field from res where res.name = got.name; $$;
-- The meetings of the agenda of a firm, from five days ago to five days ahead (Brasília).
create function pg_temp.agenda(org uuid, module text default null) returns jsonb language sql as $$
  select public.agenda_items(org, (now() at time zone 'America/Sao_Paulo')::date - 5,
                             (now() at time zone 'America/Sao_Paulo')::date + 5, module) -> 'meetings';
$$;
create function pg_temp.agenda_meeting(org uuid, meeting uuid) returns jsonb language sql as $$
  select item from jsonb_array_elements(pg_temp.agenda(org)) item where item ->> 'id' = meeting::text;
$$;

-- Lúcia's case at firm A.
select pg_temp.sign_in('a3520000-0000-4000-8000-000000000001');
set local role authenticated;
insert into res values ('case', public.create_case('b3520000-0000-4000-8000-00000000000a', 'delay', 'G3', date '2026-01-20',
  '{"full_name": "LUCIA TESTE ANDRADE", "birth_date": "1985-04-02", "phone": "5562999993521"}'::jsonb));
reset role;

-- Firm A: Lúcia's meeting held three days ago that nobody decided (it paused her case), her next one, the one she
-- called off, Pedro's held a minute ago, and Rui's held and decided, set by a person with a lawyer of another firm.
-- Firm B: Lúcia's meeting held three days ago, not decided.
insert into public.client_meetings (id, org_id, conversation_id, case_id, lawyer_id, status, blocks, starts_at, ends_at,
                                    mode, booked_by_one, outcome, decided_at, cancelled_at, cancel_reason) values
  ('e3520000-0000-4000-8000-0000000000a1', 'b3520000-0000-4000-8000-00000000000a', 'c3520000-0000-4000-8000-00000000000a',
   pg_temp.got('case', 'case_id')::uuid, 'a3520000-0000-4000-8000-000000000004', 'scheduled', true,
   now() - interval '3 days', now() - interval '3 days' + interval '30 minutes', 'office', true, null, null, null, null),
  ('e3520000-0000-4000-8000-0000000000a2', 'b3520000-0000-4000-8000-00000000000a', 'c3520000-0000-4000-8000-00000000000a',
   pg_temp.got('case', 'case_id')::uuid, 'a3520000-0000-4000-8000-000000000004', 'scheduled', false,
   now() + interval '2 days', now() + interval '2 days 30 minutes', 'video', true, null, null, null, null),
  ('e3520000-0000-4000-8000-0000000000a3', 'b3520000-0000-4000-8000-00000000000a', 'c3520000-0000-4000-8000-00000000000a',
   pg_temp.got('case', 'case_id')::uuid, 'a3520000-0000-4000-8000-000000000004', 'cancelled', false,
   now() + interval '1 day', now() + interval '1 day 30 minutes', 'call', true, null, null, now(), 'client'),
  ('e3520000-0000-4000-8000-0000000000a4', 'b3520000-0000-4000-8000-00000000000a', 'c3520000-0000-4000-8000-00000000000c',
   null, 'a3520000-0000-4000-8000-000000000004', 'scheduled', false,
   now() - interval '1 minute', now() + interval '29 minutes', 'call', true, null, null, null, null),
  ('e3520000-0000-4000-8000-0000000000a5', 'b3520000-0000-4000-8000-00000000000a', 'c3520000-0000-4000-8000-00000000000d',
   null, 'a3520000-0000-4000-8000-000000000002', 'done', false,
   now() - interval '4 days', now() - interval '4 days' + interval '30 minutes', 'call', false, 'seguir', now() - interval '3 days', null, null),
  ('e3520000-0000-4000-8000-0000000000b1', 'b3520000-0000-4000-8000-00000000000b', 'c3520000-0000-4000-8000-00000000000b',
   null, 'a3520000-0000-4000-8000-000000000002', 'scheduled', false,
   now() - interval '3 days', now() - interval '3 days' + interval '30 minutes', 'call', true, null, null, null, null);

-- ---------- The Agenda ----------

select is(jsonb_array_length(pg_temp.agenda('b3520000-0000-4000-8000-00000000000a')), 4,
  'firm A''s agenda has its four meetings with a time, set or held');
select ok(pg_temp.agenda_meeting('b3520000-0000-4000-8000-00000000000a', 'e3520000-0000-4000-8000-0000000000a3') is null,
  'and never the one the client called off');
select is(
  (select item ->> 'contact' || ':' || (item ->> 'blocks') || ':' || (item ->> 'by_one') || ':' || (item ->> 'mode') || ':' || (item ->> 'status')
   from pg_temp.agenda_meeting('b3520000-0000-4000-8000-00000000000a', 'e3520000-0000-4000-8000-0000000000a1') item),
  'Lúcia Andrade:true:true:office:scheduled',
  'each with the client as the firm saved them, whether it paused the case, whether ONE set it, how and where it stands');
select is(
  pg_temp.agenda_meeting('b3520000-0000-4000-8000-00000000000a', 'e3520000-0000-4000-8000-0000000000a1') -> 'people',
  '["a3520000-0000-4000-8000-000000000004"]'::jsonb, 'with the lawyer as its person');
select is(
  (pg_temp.agenda_meeting('b3520000-0000-4000-8000-00000000000a', 'e3520000-0000-4000-8000-0000000000a1') ->> 'case_seq')::integer,
  (select seq from public.cases where id = pg_temp.got('case', 'case_id')::uuid), 'and its case');
select is(
  (select item ->> 'status' || ':' || (item ->> 'outcome') from pg_temp.agenda_meeting('b3520000-0000-4000-8000-00000000000a', 'e3520000-0000-4000-8000-0000000000a5') item),
  'done:seguir', 'a meeting held and decided says how it was decided');
select is(
  pg_temp.agenda_meeting('b3520000-0000-4000-8000-00000000000a', 'e3520000-0000-4000-8000-0000000000a5') -> 'people',
  '[]'::jsonb, 'and a lawyer who is not of the firm is nobody''s calendar there');
select is(pg_temp.agenda_meeting('b3520000-0000-4000-8000-00000000000a', 'e3520000-0000-4000-8000-0000000000a4') ->> 'case_id',
  null, 'a meeting with no case is on the agenda too');
select is(jsonb_array_length(pg_temp.agenda('b3520000-0000-4000-8000-00000000000a', 'previdenciario')), 0,
  'under another module, none: a meeting is of its case''s module');
select is(
  (select jsonb_agg(item ->> 'id') from jsonb_array_elements(pg_temp.agenda('b3520000-0000-4000-8000-00000000000b')) item),
  '["e3520000-0000-4000-8000-0000000000b1"]'::jsonb, 'firm B''s agenda has its own meeting alone');

select pg_temp.sign_in('a3520000-0000-4000-8000-000000000004');
set local role authenticated;
select is(
  jsonb_array_length(public.firm_agenda('b3520000-0000-4000-8000-00000000000a', (now() at time zone 'America/Sao_Paulo')::date - 5,
    (now() at time zone 'America/Sao_Paulo')::date + 5) -> 'meetings'),
  4, 'a member reads them through the firm''s agenda');
reset role;
select pg_temp.sign_in('a3520000-0000-4000-8000-000000000002');
set local role authenticated;
select throws_ok(
  $$ select public.firm_agenda('b3520000-0000-4000-8000-00000000000a', current_date - 5, current_date + 5) $$,
  '42501', null, 'and firm B''s partner reads nothing of firm A''s agenda');
reset role;

-- ---------- What waits for a person of the firm ----------

select ok(not has_function_privilege('authenticated', 'public.wa_team_owes(uuid)', 'execute'),
  'the rule of who waits is internal');
select is(
  (select jsonb_agg(o.conversation_id) from public.wa_team_owes('b3520000-0000-4000-8000-00000000000a') o),
  '["c3520000-0000-4000-8000-00000000000a"]'::jsonb,
  'firm A waits on Lúcia''s conversation alone: Pedro''s meeting ended a minute ago, Rui''s was decided');
select is(
  (select o.meeting_id from public.wa_team_owes('b3520000-0000-4000-8000-00000000000a') o),
  'e3520000-0000-4000-8000-0000000000a1'::uuid, 'with the meeting nobody decided');
select is(
  (select o.case_id from public.wa_team_owes('b3520000-0000-4000-8000-00000000000a') o),
  pg_temp.got('case', 'case_id')::uuid, 'and its case');
select is(
  (select o.since from public.wa_team_owes('b3520000-0000-4000-8000-00000000000a') o),
  (select ((starts_at at time zone 'America/Sao_Paulo')::date + 2)::timestamp at time zone 'America/Sao_Paulo'
   from public.client_meetings where id = 'e3520000-0000-4000-8000-0000000000a1'),
  'since the end of the day after the meeting, in Brasília');
select is(
  (select coalesce(o.opened_by, '-') || ':' || o.approval from public.wa_team_owes('b3520000-0000-4000-8000-00000000000a') o),
  '-:false', 'no wait of a message nor an answer of ONE opened it');
select is(
  (select jsonb_agg(o.meeting_id) from public.wa_team_owes('b3520000-0000-4000-8000-00000000000b') o),
  '["e3520000-0000-4000-8000-0000000000b1"]'::jsonb, 'firm B waits on its own meeting alone');

select pg_temp.sign_in('a3520000-0000-4000-8000-000000000004');
set local role authenticated;
insert into res values ('waits', public.firm_team_waits('b3520000-0000-4000-8000-00000000000a'));
insert into res values ('inbox', public.firm_inbox('b3520000-0000-4000-8000-00000000000a', 'esperando-voce'));
insert into res values ('rows', public.firm_inbox_rows('b3520000-0000-4000-8000-00000000000a',
  array['c3520000-0000-4000-8000-00000000000a', 'c3520000-0000-4000-8000-00000000000c']::uuid[]));
insert into res values ('card', public.firm_case_meeting('b3520000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')::uuid));
insert into res values ('pulse1', to_jsonb(public.firm_inbox_pulse('b3520000-0000-4000-8000-00000000000a', 'c3520000-0000-4000-8000-00000000000a')));
insert into res values ('case_pulse1', public.case_pulse(pg_temp.got('case', 'case_id')::uuid));
reset role;
select is((select payload ->> 'total' from res where name = 'waits')::integer, 1, 'the bell''s and the Hoje''s list counts it');
select is(
  (select payload #>> '{items,0,meeting_id}' || ':' || (payload #>> '{items,0,case_id}') || ':' || (payload #>> '{items,0,contact}')
   from res where name = 'waits'),
  'e3520000-0000-4000-8000-0000000000a1:' || pg_temp.got('case', 'case_id') || ':Lúcia Andrade',
  'with the meeting, its case and the client');
select is((select payload #>> '{items,0,case_seq}' from res where name = 'waits')::integer,
  (select seq from public.cases where id = pg_temp.got('case', 'case_id')::uuid), 'and the case''s number');
select is((select payload #>> '{counts,esperando-voce}' from res where name = 'inbox')::integer, 1,
  '"Esperando você" counts it in the same count');
select is(
  (select string_agg((item ->> 'meeting_owed'), ',' order by item ->> 'id') from res, jsonb_array_elements(payload) item where name = 'rows'),
  'true,false', 'and its row says the meeting is why it waits, Pedro''s not');
select is(pg_temp.got('card', 'waits_from')::timestamptz,
  (select public.client_meeting_due(starts_at) from public.client_meetings where id = 'e3520000-0000-4000-8000-0000000000a1'),
  'the case''s card says the same moment, by the same rule');
select is(public.client_meeting_due('2099-03-05 02:30:00+00'), '2099-03-06 03:00:00+00'::timestamptz,
  'a meeting at 23:30 in Brasília is owed when the next day ends there, never by the day in UTC');

select pg_temp.sign_in('a3520000-0000-4000-8000-000000000002');
set local role authenticated;
select throws_ok($$ select public.firm_team_waits('b3520000-0000-4000-8000-00000000000a') $$, '42501', null,
  'firm B''s partner reads nothing of what waits at firm A');
reset role;

-- Once the lawyer chose how the case goes on, nothing waits.
update public.client_meetings set status = 'done', outcome = 'seguir', decided_at = now()
where id = 'e3520000-0000-4000-8000-0000000000a1';
select is((select count(*) from public.wa_team_owes('b3520000-0000-4000-8000-00000000000a'))::integer, 0,
  'a meeting decided waits for nobody');
select pg_temp.sign_in('a3520000-0000-4000-8000-000000000004');
set local role authenticated;
select isnt(public.firm_inbox_pulse('b3520000-0000-4000-8000-00000000000a', 'c3520000-0000-4000-8000-00000000000a'),
  (select payload #>> '{}' from res where name = 'pulse1'), 'the attendance screen''s mark moved with the decision');
select isnt(public.case_pulse(pg_temp.got('case', 'case_id')::uuid) ->> 'stamp',
  (select payload ->> 'stamp' from res where name = 'case_pulse1'), 'and the case''s mark too');
reset role;
select is((select count(*) from public.wa_team_owes('b3520000-0000-4000-8000-00000000000b'))::integer, 1,
  'and firm B''s still waits');

select * from finish();
rollback;
