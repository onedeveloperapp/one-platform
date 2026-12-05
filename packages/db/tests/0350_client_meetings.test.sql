begin;
create extension if not exists pgtap;
select plan(61);

-- ============================================================
-- A meeting with a lawyer, booked in the conversation, and the case's pause (0350, 0351). A lawyer says how they meet
-- (a video meeting needs its room). ONE offers the three first free times of the case's lawyer, the system's, never
-- the AI's, and pauses the case when the client asked to talk before going on; the time chosen is set if still free,
-- else the free times again; another time goes to a person. The pause stops what the case asks of the client and ends
-- at the lawyer's choice after the meeting, or when a person undoes it. The reminder of the day before goes in the
-- conversation while its 24 hours are open, else as the firm's template, else is kept as not sent with why. Firm B
-- reads and changes nothing of firm A's.
--
-- Every person, firm, number and lawsuit here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3500000-0000-4000-8000-000000000001', 'ana@souza-reuniao.invalid', 'Ana Souza'),
  ('a3500000-0000-4000-8000-000000000002', 'caio@rocha-reuniao.invalid', 'Caio Rocha'),
  ('a3500000-0000-4000-8000-000000000003', 'bia@souza-reuniao.invalid', 'Bia Lima'),
  ('a3500000-0000-4000-8000-000000000004', 'davi@souza-reuniao.invalid', 'Davi Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by, office_postal_code, office_street, office_number,
                                  office_district, office_city, office_uf) values
  ('b3500000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-reuniao', 'a3500000-0000-4000-8000-000000000001',
   '74000000', 'Rua das Flores', '100', 'Centro', 'Goiânia', 'GO'),
  ('b3500000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-reuniao', 'a3500000-0000-4000-8000-000000000002',
   null, null, null, null, null, null);
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3500000-0000-4000-8000-00000000000a', 'a3500000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3500000-0000-4000-8000-00000000000a', 'a3500000-0000-4000-8000-000000000003', 'member', 'atendimento'),
  ('b3500000-0000-4000-8000-00000000000a', 'a3500000-0000-4000-8000-000000000004', 'member', 'advogado'),
  ('b3500000-0000-4000-8000-00000000000b', 'a3500000-0000-4000-8000-000000000002', 'owner', 'socio');
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3500000-0000-4000-8000-00000000000a', 'b3500000-0000-4000-8000-00000000000a', 'whatsapp', 'waba-350-a', 'WhatsApp A', 'connected'),
  ('d3500000-0000-4000-8000-00000000000b', 'b3500000-0000-4000-8000-00000000000b', 'whatsapp', 'waba-350-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3500000-0000-4000-8000-00000000000a', 'b3500000-0000-4000-8000-00000000000a', 'd3500000-0000-4000-8000-00000000000a', 'simulator', 'pn-350-a', 'waba-350-a', '5562900003501'),
  ('f3500000-0000-4000-8000-00000000000b', 'b3500000-0000-4000-8000-00000000000b', 'd3500000-0000-4000-8000-00000000000b', 'simulator', 'pn-350-b', 'waba-350-b', '5562900003502');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name, last_inbound_at, last_message_at, last_message_direction) values
  ('c3500000-0000-4000-8000-00000000000a', 'b3500000-0000-4000-8000-00000000000a', 'f3500000-0000-4000-8000-00000000000a', '5562999993501', 'Lúcia', now(), now(), 'in'),
  ('c3500000-0000-4000-8000-00000000000c', 'b3500000-0000-4000-8000-00000000000a', 'f3500000-0000-4000-8000-00000000000a', '5562999993502', 'Pedro', now(), now(), 'in'),
  ('c3500000-0000-4000-8000-00000000000b', 'b3500000-0000-4000-8000-00000000000b', 'f3500000-0000-4000-8000-00000000000b', '5562999993501', 'Lúcia', now(), now(), 'in');
update public.wa_conversations set one_claimed_at = now(), one_claims = 1
where id in ('c3500000-0000-4000-8000-00000000000a', 'c3500000-0000-4000-8000-00000000000b', 'c3500000-0000-4000-8000-00000000000c');
insert into public.wa_messages (id, org_id, conversation_id, number_id, direction, origin, kind, body, status) values
  ('e3500000-0000-4000-8000-0000000000a1', 'b3500000-0000-4000-8000-00000000000a', 'c3500000-0000-4000-8000-00000000000a',
   'f3500000-0000-4000-8000-00000000000a', 'in', 'cloud', 'text', 'Quero falar com o advogado antes de assinar', 'received');
-- The reminder's hours, whatever hour the test runs at.
update public.platform_settings set value = value || '{"send_from_hour": 0, "send_until_hour": 24}'::jsonb where key = 'notices';

create temporary table res (name text primary key, payload jsonb);
grant select, insert, update on res to anon, authenticated, service_role;

create function pg_temp.sign_in(who uuid, level text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', level)::text, true); $$;
create function pg_temp.as_backend() returns void language sql as
$$ select set_config('request.jwt.claims', '{"role":"service_role"}', true); $$;
create function pg_temp.got(name text, field text) returns text language sql as
$$ select payload ->> got.field from res where res.name = got.name; $$;
create function pg_temp.at(name text, path text[]) returns text language sql as
$$ select payload #>> at.path from res where res.name = at.name; $$;
create function pg_temp.meeting(conversation uuid) returns public.client_meetings language sql as
$$ select * from public.client_meetings m where m.conversation_id = conversation order by m.created_at desc, m.id limit 1; $$;

-- Firm A: Lúcia's case, whose lawyer is Davi; an interview of it waits for her answers.
select pg_temp.sign_in('a3500000-0000-4000-8000-000000000001');
set local role authenticated;
insert into res values ('case', public.create_case('b3500000-0000-4000-8000-00000000000a', 'delay', 'G3', date '2026-01-20',
  '{"full_name": "LUCIA TESTE ANDRADE", "birth_date": "1985-04-02", "phone": "5562999993501"}'::jsonb));
reset role;
update public.cases set responsible_id = 'a3500000-0000-4000-8000-000000000004' where id = pg_temp.got('case', 'case_id')::uuid;
insert into public.case_interviews (id, org_id, case_id, person_id, status)
select 'e3500000-0000-4000-8000-0000000000b1', c.org_id, c.id, cp.person_id, 'open'
from public.cases c join public.case_parties cp on cp.case_id = c.id
where c.id = pg_temp.got('case', 'case_id')::uuid limit 1;

-- ---------- How a lawyer meets ----------

select pg_temp.sign_in('a3500000-0000-4000-8000-000000000004');
set local role authenticated;
select is(public.set_meeting_hours('b3500000-0000-4000-8000-00000000000a', 'a3500000-0000-4000-8000-000000000004',
  '{"minutos": 30, "intervalo": 0, "forma": "video", "horarios": [{"dia": 1, "de": "08:00", "ate": "12:00"}]}'::jsonb) ->> 'code',
  'video_link_required', 'a video meeting needs the lawyer''s room');
select is(public.set_meeting_hours('b3500000-0000-4000-8000-00000000000a', 'a3500000-0000-4000-8000-000000000004',
  '{"minutos": 30, "intervalo": 0, "forma": "video", "sala": "javascript:alert(1)", "horarios": []}'::jsonb) ->> 'code',
  'invalid_video_link', 'and a room is an https address');
select is(public.set_meeting_hours('b3500000-0000-4000-8000-00000000000a', 'a3500000-0000-4000-8000-000000000004',
  '{"minutos": 30, "intervalo": 0, "forma": "escritorio", "sala": "https://sala.invalid/davi",
    "horarios": [{"dia": 0, "de": "00:00", "ate": "23:59"}, {"dia": 1, "de": "00:00", "ate": "23:59"},
                 {"dia": 2, "de": "00:00", "ate": "23:59"}, {"dia": 3, "de": "00:00", "ate": "23:59"},
                 {"dia": 4, "de": "00:00", "ate": "23:59"}, {"dia": 5, "de": "00:00", "ate": "23:59"},
                 {"dia": 6, "de": "00:00", "ate": "23:59"}]}'::jsonb) ->> 'code',
  'saved', 'the lawyer says they meet at the office, every day');
reset role;
select is(
  (select meeting_mode || ':' || coalesce(video_link, '-') from public.meeting_settings
   where user_id = 'a3500000-0000-4000-8000-000000000004'),
  'office:-', 'at the office, and no room kept when it is not a video meeting');

-- ---------- ONE offers the free times, and pauses the case ----------

select pg_temp.as_backend();
select ok(
  (select count(*) from public.interviews_open(200) i where i = 'e3500000-0000-4000-8000-0000000000b1') = 1,
  'before the pause, the interview of the case is owed its next question');

select pg_temp.as_backend();
set local role service_role;
insert into res values ('offer', public.one_offer_meeting('c3500000-0000-4000-8000-00000000000a', 1, null, true,
  'antes de assinar a procuração', false));
reset role;
select is(pg_temp.got('offer', 'code'), 'offered', 'ONE offers free times');
select is(pg_temp.at('offer', '{meeting,lawyer_id}'), 'a3500000-0000-4000-8000-000000000004',
  'with the case''s lawyer: the partner has no hours');
select is(jsonb_array_length((select payload #> '{meeting,offered}' from res where name = 'offer')), 3, 'three of them');
select ok(
  (select bool_and((t ->> 'inicio')::timestamptz >= now() + interval '119 minutes'
                   and (t ->> 'fim')::timestamptz = (t ->> 'inicio')::timestamptz + interval '30 minutes')
   from jsonb_array_elements((select payload #> '{meeting,offered}' from res where name = 'offer')) t),
  'each at least the setting''s two hours ahead, of the lawyer''s length');
select is(pg_temp.got('offer', 'paused_now'), 'true', 'the client asked to talk before going on: the case pauses');
select ok(public.case_paused(pg_temp.got('case', 'case_id')::uuid), 'the case is paused');
select is((pg_temp.meeting('c3500000-0000-4000-8000-00000000000a')).asked_message_id,
  'e3500000-0000-4000-8000-0000000000a1'::uuid, 'the ask keeps the client''s message ONE read it in');
select ok(exists (select 1 from public.wa_conversation_events e
                  where e.conversation_id = 'c3500000-0000-4000-8000-00000000000a' and e.kind = 'case_paused'),
  'the conversation says the case paused');
select pg_temp.as_backend();
select ok(
  (select count(*) from public.interviews_open(200) i where i = 'e3500000-0000-4000-8000-0000000000b1') = 0,
  'while it holds, the interview asks nothing (0351)');
select ok(
  (select bool_and(pg_get_functiondef(p.oid) like '%case_paused%' or pg_get_functiondef(p.oid) like '%conversation_paused%')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
   where p.proname in ('case_advance_link_due', 'case_papers_due', 'case_received_owed', 'signature_links_owed',
                       'chat_questions_owed', 'chat_data_checks_owed', 'account_asks_owed', 'interviews_to_start',
                       'interviews_open', 'interview_resumes_owed', 'piece_fact_messages_owed', 'reserve_client_notices')),
  'nor does any other ask of the case: link, papers, signature, chat, data, account, piece, documents');

select pg_temp.as_backend();
set local role service_role;
insert into res values ('open', public.conversation_meeting('c3500000-0000-4000-8000-00000000000a', 1));
insert into res values ('wrong', public.one_book_meeting('c3500000-0000-4000-8000-00000000000a', 1, now() + interval '3 days 7 minutes'));
insert into res values ('book', public.one_book_meeting('c3500000-0000-4000-8000-00000000000a', 1,
  (select (payload #>> '{meeting,offered,0,inicio}')::timestamptz from res where name = 'offer')));
reset role;
select is(pg_temp.at('open', '{open,status}'), 'offered', 'the turn reads the ask that waits for a choice');
select is(pg_temp.at('open', '{paused,0}'), (select c.seq::text from public.cases c where c.id = pg_temp.got('case', 'case_id')::uuid),
  'and the client''s case paused');
select is(pg_temp.got('wrong', 'code'), 'not_offered', 'a time ONE did not offer is never set');
select is(pg_temp.got('book', 'code'), 'booked', 'the time chosen is set');
select is(
  (select m.mode || ' | ' || m.place from public.client_meetings m where m.id = pg_temp.at('book', '{meeting,id}')::uuid),
  'office | Rua das Flores, nº 100, Centro, Goiânia/GO', 'at the office, with its address');
select is(pg_temp.at('book', '{meeting,how}'), 'no escritório, Rua das Flores, nº 100, Centro, Goiânia/GO',
  'as the client is told it');
select is(
  (select p.meeting_id from public.case_pauses p where p.case_id = pg_temp.got('case', 'case_id')::uuid and p.ended_at is null),
  pg_temp.at('book', '{meeting,id}')::uuid, 'the pause holds until that meeting');
select ok(public.lawyer_busy('b3500000-0000-4000-8000-00000000000a', 'a3500000-0000-4000-8000-000000000004',
  pg_temp.at('book', '{meeting,starts_at}')::timestamptz, pg_temp.at('book', '{meeting,starts_at}')::timestamptz + interval '1 minute'),
  'and the lawyer''s Agenda holds it');

-- ---------- Another client: the time taken is offered no more ----------

select pg_temp.as_backend();
set local role service_role;
insert into res values ('pedro', public.one_offer_meeting('c3500000-0000-4000-8000-00000000000c', 1, null, false, null, false));
reset role;
select ok(
  not exists (select 1 from jsonb_array_elements((select payload #> '{meeting,offered}' from res where name = 'pedro')) t
              where (t ->> 'inicio')::timestamptz = pg_temp.at('book', '{meeting,starts_at}')::timestamptz),
  'a client with no case is offered the lawyer''s other times, never the one set');
select is(pg_temp.got('pedro', 'paused_now'), 'false', 'and nothing pauses: there is no case');
-- Somebody else takes Pedro's first time before he chooses.
insert into public.client_meetings (org_id, conversation_id, lawyer_id, status, starts_at, ends_at, mode, reminded_at, reminder)
values ('b3500000-0000-4000-8000-00000000000a', 'c3500000-0000-4000-8000-00000000000a', 'a3500000-0000-4000-8000-000000000004',
        'scheduled', pg_temp.at('pedro', '{meeting,offered,0,inicio}')::timestamptz,
        pg_temp.at('pedro', '{meeting,offered,0,fim}')::timestamptz, 'call', now(), 'text');
select pg_temp.as_backend();
set local role service_role;
insert into res values ('taken', public.one_book_meeting('c3500000-0000-4000-8000-00000000000c', 1,
  pg_temp.at('pedro', '{meeting,offered,0,inicio}')::timestamptz));
insert into res values ('other', public.one_meeting_to_person('c3500000-0000-4000-8000-00000000000c', 1));
reset role;
select is(pg_temp.got('taken', 'taken') || ':' || pg_temp.got('taken', 'code'), 'true:offered',
  'a time taken meanwhile is not set: the free times again');
select ok(
  not exists (select 1 from jsonb_array_elements((select payload #> '{meeting,offered}' from res where name = 'taken')) t
              where (t ->> 'inicio')::timestamptz = pg_temp.at('pedro', '{meeting,offered,0,inicio}')::timestamptz),
  'without the time taken');
select is(pg_temp.got('other', 'code'), 'to_person', '"Outro horário" goes to a person');

-- ---------- Firm B ----------

select pg_temp.sign_in('a3500000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select count(*)::integer from public.client_meetings), 0, 'firm B reads none of firm A''s meetings');
select is((select count(*)::integer from public.case_pauses), 0, 'nor its pauses');
select throws_ok(
  format('select public.decide_client_meeting(%L, %L, %L)', 'b3500000-0000-4000-8000-00000000000a',
         pg_temp.at('book', '{meeting,id}'), 'seguir'),
  '42501', null, 'nor decides one');
select is(public.decide_client_meeting('b3500000-0000-4000-8000-00000000000b', pg_temp.at('book', '{meeting,id}')::uuid,
  'seguir') ->> 'code', 'not_found', 'not even through its own firm');
select throws_ok(
  format('select public.undo_case_pause(%L, %L)', 'b3500000-0000-4000-8000-00000000000b', pg_temp.got('case', 'case_id')),
  'P0002', null, 'nor undoes its pause');
reset role;
select pg_temp.as_backend();
set local role service_role;
select is(public.one_book_meeting('c3500000-0000-4000-8000-00000000000b', 1, pg_temp.at('book', '{meeting,starts_at}')::timestamptz)
  ->> 'code', 'no_offer', 'and its conversation books nothing of firm A''s');
reset role;

-- ---------- After the meeting, the lawyer chooses ----------

select pg_temp.sign_in('a3500000-0000-4000-8000-000000000003');
set local role authenticated;
select is(public.decide_client_meeting('b3500000-0000-4000-8000-00000000000a', pg_temp.at('book', '{meeting,id}')::uuid,
  'seguir') ->> 'code', 'not_yet', 'never before the meeting');
reset role;
update public.client_meetings set starts_at = now() - interval '1 day', ends_at = now() - interval '1 day' + interval '30 minutes'
where id = pg_temp.at('book', '{meeting,id}')::uuid;
select pg_temp.sign_in('a3500000-0000-4000-8000-000000000003');
set local role authenticated;
insert into res values ('card', public.firm_case_meeting('b3500000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')::uuid));
select is(public.decide_client_meeting('b3500000-0000-4000-8000-00000000000a', pg_temp.at('book', '{meeting,id}')::uuid,
  'encerrar', 'curto') ->> 'code', 'reason_required', 'closing the case asks its reason');
insert into res values ('follow', public.decide_client_meeting('b3500000-0000-4000-8000-00000000000a',
  pg_temp.at('book', '{meeting,id}')::uuid, 'seguir'));
reset role;
select is(pg_temp.at('card', '{undecided,0,id}') || ':' || coalesce(pg_temp.at('card', '{next,id}'), 'none'),
  pg_temp.at('book', '{meeting,id}') || ':none',
  'the case''s card shows the meeting held, waiting for how the case goes on');
select is(pg_temp.got('card', 'waits_from')::timestamptz,
  (((now() - interval '1 day') at time zone 'America/Sao_Paulo')::date + 2)::timestamp at time zone 'America/Sao_Paulo',
  'nobody choosing by the end of the day after, it waits for the firm');
select is(pg_temp.got('follow', 'code'), 'decided', 'the case goes on');
select ok(not public.case_paused(pg_temp.got('case', 'case_id')::uuid), 'its pause ended');
select is((select p.end_kind from public.case_pauses p where p.case_id = pg_temp.got('case', 'case_id')::uuid), 'seguir',
  'saying how');
select pg_temp.as_backend();
select ok(
  (select count(*) from public.interviews_open(200) i where i = 'e3500000-0000-4000-8000-0000000000b1') = 1,
  'and what it owed is owed again, as it was');
select ok(exists (select 1 from public.audit_events a where a.action = 'meeting.decided'
                  and a.entity_id = pg_temp.at('book', '{meeting,id}')), 'on the record');

-- ---------- Another time, and the pause undone ----------

select pg_temp.as_backend();
set local role service_role;
insert into res values ('again', public.one_offer_meeting('c3500000-0000-4000-8000-00000000000a', 1, null, true, null, false));
reset role;
update public.client_meetings set status = 'scheduled', starts_at = now() - interval '2 hours',
  ends_at = now() - interval '90 minutes', mode = 'office', offered = '[]'::jsonb
where id = pg_temp.at('again', '{meeting,id}')::uuid;
select pg_temp.sign_in('a3500000-0000-4000-8000-000000000003');
set local role authenticated;
insert into res values ('missed', public.decide_client_meeting('b3500000-0000-4000-8000-00000000000a',
  pg_temp.at('again', '{meeting,id}')::uuid, 'faltou'));
reset role;
select is(pg_temp.got('missed', 'next_code'), 'offered', 'the client did not come: ONE offers new times');
select is(pg_temp.at('missed', '{next,lawyer_id}'), 'a3500000-0000-4000-8000-000000000004', 'with the same lawyer');
select is(
  (select p.meeting_id from public.case_pauses p where p.case_id = pg_temp.got('case', 'case_id')::uuid and p.ended_at is null),
  pg_temp.at('missed', '{next,id}')::uuid, 'and the case stays paused until the new one');
select pg_temp.sign_in('a3500000-0000-4000-8000-000000000003');
set local role authenticated;
insert into res values ('ficha', public.firm_conversation_meetings('b3500000-0000-4000-8000-00000000000a',
  'c3500000-0000-4000-8000-00000000000a'));
insert into res values ('card2', public.firm_case_meeting('b3500000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')::uuid));
reset role;
select is(pg_temp.at('ficha', '{open,status}') || ':' || pg_temp.at('ficha', '{paused,0,seq}'),
  'offered:' || (select c.seq::text from public.cases c where c.id = pg_temp.got('case', 'case_id')::uuid),
  'the contact''s card reads the times offered and the case paused');
select is(pg_temp.at('card2', '{open,status}') || ':' || pg_temp.at('card2', '{paused,0,seq}') || ':' || pg_temp.at('card2', '{last_outcome,outcome}'),
  'offered:' || (select c.seq::text from public.cases c where c.id = pg_temp.got('case', 'case_id')::uuid) || ':faltou',
  'and the case''s card the new ask, the pause and that the client did not come');
select pg_temp.sign_in('a3500000-0000-4000-8000-000000000002');
set local role authenticated;
select throws_ok(
  format('select public.firm_case_meeting(%L, %L)', 'b3500000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')),
  '42501', null, 'firm B reads no case card of firm A''s');
select is(public.firm_conversation_meetings('b3500000-0000-4000-8000-00000000000b', 'c3500000-0000-4000-8000-00000000000a')
  ->> 'code', 'not_found', 'nor its conversation''s meetings through its own firm');
reset role;
-- A ready package of the paused case's lawsuit (0351, `filing_package_hold`): held, so neither ONE nor a batch files it.
insert into public.proceedings (id, org_id, case_id, kind, court, comarca, status)
values ('d3500000-0000-4000-8000-0000000000f1', 'b3500000-0000-4000-8000-00000000000a',
        pg_temp.got('case', 'case_id')::uuid, 'juizado', 'TJGO', 'Goiânia', 'planned');
update public.proceedings set system = 'projudi', system_approved_by = 'a3500000-0000-4000-8000-000000000004',
  system_approved_at = now() where id = 'd3500000-0000-4000-8000-0000000000f1';
select pg_temp.as_backend();
set local role service_role;
insert into res values ('petition', public.reserve_file('b3500000-0000-4000-8000-00000000000a', 'upload', 'inicial.pdf',
  'application/pdf', 300000));
select public.confirm_file(pg_temp.got('petition', 'file_id')::uuid, repeat('e', 64), 300000, 'application/pdf', 8);
reset role;
insert into public.case_documents (id, org_id, case_id, file_id, kind, source, status, decided_at)
values ('d3500000-0000-4000-8000-0000000000f3', 'b3500000-0000-4000-8000-00000000000a',
        pg_temp.got('case', 'case_id')::uuid, pg_temp.got('petition', 'file_id')::uuid, 'petition', 'firm', 'accepted', now());
insert into public.filing_packages (id, org_id, case_id, proceeding_id, court, system, kind, status, petition_document_id,
                                    built_at)
values ('d3500000-0000-4000-8000-0000000000f2', 'b3500000-0000-4000-8000-00000000000a',
        pg_temp.got('case', 'case_id')::uuid, 'd3500000-0000-4000-8000-0000000000f1', 'TJGO', 'projudi', 'juizado',
        'ready', 'd3500000-0000-4000-8000-0000000000f3', now());
select is((select public.filing_package_hold(f) from public.filing_packages f where f.id = 'd3500000-0000-4000-8000-0000000000f2'),
  'case_paused', 'a package of the paused case is held');
select pg_temp.sign_in('a3500000-0000-4000-8000-000000000003');
set local role authenticated;
insert into res values ('undo', public.undo_case_pause('b3500000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')::uuid));
reset role;
select is(pg_temp.got('undo', 'code'), 'undone', 'a person undoes the pause');
select ok(not public.case_paused(pg_temp.got('case', 'case_id')::uuid)
          and not (select m.blocks from public.client_meetings m where m.id = pg_temp.at('missed', '{next,id}')::uuid),
  'the meeting stands, no longer stopping the case');
select isnt((select public.filing_package_hold(f) from public.filing_packages f where f.id = 'd3500000-0000-4000-8000-0000000000f2'),
  'case_paused', 'and the pause holds its package no more');

-- ---------- The reminder of the day before ----------

insert into public.client_meetings (id, org_id, conversation_id, lawyer_id, status, starts_at, ends_at, mode, place, booked_at) values
  ('e3500000-0000-4000-8000-0000000000c1', 'b3500000-0000-4000-8000-00000000000a', 'c3500000-0000-4000-8000-00000000000a',
   'a3500000-0000-4000-8000-000000000004', 'scheduled', now() + interval '5 hours', now() + interval '5 hours 30 minutes',
   'call', null, now() - interval '2 days'),
  ('e3500000-0000-4000-8000-0000000000c2', 'b3500000-0000-4000-8000-00000000000a', 'c3500000-0000-4000-8000-00000000000c',
   'a3500000-0000-4000-8000-000000000004', 'scheduled', now() + interval '20 hours', now() + interval '20 hours 30 minutes',
   'call', null, now() - interval '2 days'),
  ('e3500000-0000-4000-8000-0000000000c3', 'b3500000-0000-4000-8000-00000000000a', 'c3500000-0000-4000-8000-00000000000c',
   'a3500000-0000-4000-8000-000000000004', 'scheduled', now() + interval '3 days', now() + interval '3 days 30 minutes',
   'call', null, now() - interval '2 days'),
  ('e3500000-0000-4000-8000-0000000000c4', 'b3500000-0000-4000-8000-00000000000a', 'c3500000-0000-4000-8000-00000000000a',
   'a3500000-0000-4000-8000-000000000004', 'scheduled', now() + interval '6 hours', now() + interval '6 hours 30 minutes',
   'call', null, now() - interval '1 hour');
-- Pedro's 24 hours are closed, and the firm has no template of the reminder.
update public.wa_conversations set last_inbound_at = now() - interval '2 days' where id = 'c3500000-0000-4000-8000-00000000000c';
select pg_temp.as_backend();
set local role service_role;
insert into res values ('remind', public.reserve_meeting_reminders(50));
reset role;
select is(
  (select m.reminder from public.client_meetings m where m.id = 'e3500000-0000-4000-8000-0000000000c1'), 'text',
  'inside the 24 hours, in the conversation');
select is(
  (select w.body from public.wa_messages w where w.id = (pg_temp.at('remind', '{messages,0}'))::uuid),
  'Oi, Lucia. Lembrete da sua conversa com Davi Prado, '
    || public.notice_moment(now() + interval '5 hours', 'America/Sao_Paulo',
         case when ((now() + interval '5 hours') at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
              then 'hoje, ' else 'amanhã, ' end)
    || ', por ligação neste WhatsApp. Se não puder, responda aqui que eu ofereço outros horários.',
  'naming the lawyer, the moment and how');
select is((select w.reply from public.wa_messages w where w.id = (pg_temp.at('remind', '{messages,0}'))::uuid), false,
  'a notice, answering nobody');
select is(
  (select m.reminder || ':' || m.reminder_reason from public.client_meetings m where m.id = 'e3500000-0000-4000-8000-0000000000c2'),
  'not_sent:no_template', 'outside them, with no approved template: kept as not sent, with why');
select ok((select m.reminded_at is null from public.client_meetings m where m.id = 'e3500000-0000-4000-8000-0000000000c3'),
  'a meeting further ahead waits for its day');
select ok((select m.reminded_at is null from public.client_meetings m where m.id = 'e3500000-0000-4000-8000-0000000000c4'),
  'and one set within the day was just told: no reminder');

-- ---------- The conversation marks the ask ----------

select ok(
  (select (v.output_schema -> 'required') ? 'reuniao' and (v.output_schema #> '{properties,reuniao,enum}') ? 'marcar_e_parar'
   from public.prompt_versions v where v.task = 'atendimento.conversa' and v.is_active),
  'the conversation marks, in each answer, whether the person wants a lawyer and whether it stops the rest');

select * from finish();
rollback;
