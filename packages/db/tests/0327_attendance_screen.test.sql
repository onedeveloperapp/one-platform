begin;
create extension if not exists pgtap;
select plan(44);

-- ============================================================
-- ONE's own attendance screen (0327). Who takes a conversation holds it; it is passed to a colleague with a note;
-- given back to ONE, nobody holds it. Notes of the team call colleagues of the firm only. Quick replies are the
-- firm's, one word each. The list's tabs (Com o ONE, Esperando você, the ones passed to who reads first), its long
-- wait, "Só as minhas", its filters by person and area and its search in the messages; each row's holder, wait, area
-- and ad; the mark the screen follows; the contact's card. Firm B reads none of firm A's.
--
-- Every person, firm, number and name here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3270000-0000-4000-8000-000000000001', 'ana@souza-tela.invalid', 'Ana Souza'),
  ('a3270000-0000-4000-8000-000000000002', 'bia@souza-tela.invalid', 'Bia Lopes'),
  ('a3270000-0000-4000-8000-000000000003', 'caio@rocha-tela.invalid', 'Caio Rocha')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3270000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-tela', 'a3270000-0000-4000-8000-000000000001'),
  ('b3270000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-tela', 'a3270000-0000-4000-8000-000000000003');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3270000-0000-4000-8000-00000000000a', 'a3270000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3270000-0000-4000-8000-00000000000a', 'a3270000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3270000-0000-4000-8000-00000000000b', 'a3270000-0000-4000-8000-000000000003', 'owner', 'socio');
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3270000-0000-4000-8000-00000000000a', 'b3270000-0000-4000-8000-00000000000a', 'whatsapp', 'sessao-327-a', 'WhatsApp A', 'connected'),
  ('d3270000-0000-4000-8000-00000000000b', 'b3270000-0000-4000-8000-00000000000b', 'whatsapp', 'sessao-327-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number, verified_name) values
  ('f3270000-0000-4000-8000-00000000000a', 'b3270000-0000-4000-8000-00000000000a', 'd3270000-0000-4000-8000-00000000000a', 'meta', 'numero-327-a', 'conta-327-a', '5562900003271', 'Souza Advogados'),
  ('f3270000-0000-4000-8000-00000000000b', 'b3270000-0000-4000-8000-00000000000b', 'd3270000-0000-4000-8000-00000000000b', 'meta', 'numero-327-b', 'conta-327-b', '5562900003272', 'Rocha Advocacia');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name, ad_referral, ad_referral_at)
select ('c3270000-0000-4000-8000-00000000000' || n)::uuid, 'b3270000-0000-4000-8000-00000000000a', 'f3270000-0000-4000-8000-00000000000a',
       '556299992270' || n, 'Contato ' || n,
       case when n = 1 then '{"source_type": "ad", "headline": "Seus direitos no trabalho"}'::jsonb end,
       case when n = 1 then now() - interval '3 hours' end
from generate_series(1, 6) as n;
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name) values
  ('c3270000-0000-4000-8000-00000000000b', 'b3270000-0000-4000-8000-00000000000b', 'f3270000-0000-4000-8000-00000000000b', '5562999922709', 'Contato B');
insert into public.firm_areas (id, org_id, law_area, name, source) values
  ('a8327000-0000-4000-8000-00000000000a', 'b3270000-0000-4000-8000-00000000000a', 'trabalhista', 'Trabalhista', 'person');
-- ONE routed conversation 1 to the firm's labour area.
insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, data) values
  ('b3270000-0000-4000-8000-00000000000a', 'c3270000-0000-4000-8000-000000000001', 'routed', 'system', '{"way": "area", "area": "Trabalhista"}');

-- The client of conversation 2: a case in court, Bia its lawyer.
insert into public.people (id, org_id, full_name, birth_date, phone, city, uf) values
  ('d3270000-0000-4000-8000-000000000002', 'b3270000-0000-4000-8000-00000000000a', 'Lúcia Teste Andrade', '1985-01-10', '5562999922702', 'Goiânia', 'GO');
insert into public.cases (id, org_id, seq, module, incident, status, is_test, responsible_id, origin) values
  ('c3271000-0000-4000-8000-000000000002', 'b3270000-0000-4000-8000-00000000000a', 41, 'direito-do-passageiro', 'delay', 'filed', false,
   'a3270000-0000-4000-8000-000000000002', 'ads');
insert into public.case_parties (org_id, case_id, person_id, role) values
  ('b3270000-0000-4000-8000-00000000000a', 'c3271000-0000-4000-8000-000000000002', 'd3270000-0000-4000-8000-000000000002', 'claimant');
insert into public.proceedings (org_id, case_id, kind, court, status, cnj, filed_at) values
  ('b3270000-0000-4000-8000-00000000000a', 'c3271000-0000-4000-8000-000000000002', 'juizado', 'TJGO', 'filed', '31800012620998090100', '2026-09-01');

create function pg_temp.conv(n text) returns uuid language sql as
$$ select ('c3270000-0000-4000-8000-00000000000' || n)::uuid; $$;
create function pg_temp.ana() returns uuid language sql as $$ select 'a3270000-0000-4000-8000-000000000001'::uuid; $$;
create function pg_temp.bia() returns uuid language sql as $$ select 'a3270000-0000-4000-8000-000000000002'::uuid; $$;
create function pg_temp.caio() returns uuid language sql as $$ select 'a3270000-0000-4000-8000-000000000003'::uuid; $$;
create function pg_temp.firm() returns uuid language sql as $$ select 'b3270000-0000-4000-8000-00000000000a'::uuid; $$;
create function pg_temp.sign_in(who uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated')::text, true); $$;
create function pg_temp.said(n text, dir text, at timestamptz, who uuid default null) returns uuid language plpgsql as $$
declare
  c public.wa_conversations%rowtype;
  made uuid;
begin
  select * into c from public.wa_conversations where id = pg_temp.conv(n);
  insert into public.wa_messages (org_id, conversation_id, number_id, direction, origin, kind, body, status, sent_by,
                                  wa_timestamp, created_at)
  values (c.org_id, c.id, c.number_id, dir, 'cloud', 'text',
          case when dir = 'in' then 'Meu contrato acabou e não recebi as verbas' else 'Vou conferir e te aviso hoje.' end,
          case when dir = 'in' then 'received' else 'queued' end, who, at, at)
  returning id into made;
  update public.wa_conversations set
    last_message_at = at, last_message_direction = dir,
    last_inbound_at = case when dir = 'in' then at else last_inbound_at end,
    unread_count = case when dir = 'in' then unread_count + 1 else 0 end
  where id = c.id;
  return made;
end;
$$;
-- What a member gets back from a function of the screen, as jsonb.
create function pg_temp.as_member(who uuid, query text) returns jsonb language plpgsql as $$
declare
  answer jsonb;
begin
  perform pg_temp.sign_in(who);
  set local role authenticated;
  execute query into answer;
  reset role;
  return answer;
end;
$$;

-- The story: 1 wrote three hours ago; 2 ten minutes ago; 3 five minutes ago and Ana answered; ONE called a person
-- to 4; 5 wrote a minute ago and ONE holds it; 6 wrote two minutes ago and ONE's answer waits for "Enviar".
select pg_temp.said('1', 'in', now() - interval '3 hours');
select pg_temp.said('2', 'in', now() - interval '10 minutes');
select pg_temp.said('3', 'in', now() - interval '5 minutes');
select pg_temp.said('5', 'in', now() - interval '1 minute');
select pg_temp.said('6', 'in', now() - interval '2 minutes');
update public.wa_conversations set agent = 'person', called_reason = 'O cliente pediu uma pessoa.', called_at = now()
where id = pg_temp.conv('4');
insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type)
values (pg_temp.firm(), pg_temp.conv('4'), 'person_called', 'system');
insert into public.ai_runs (id, org_id, task, prompt_version_id, provider, model, input_hash, status, output, finished_at,
                            subject_type, subject_id)
select 'e3270000-0000-4000-8000-000000000006', pg_temp.firm(), 'atendimento.conversa', v.id, v.provider, v.model,
       repeat('a', 64), 'succeeded', '{"resposta": "Bom dia"}'::jsonb, now(), 'wa_conversation', pg_temp.conv('6')::text
from public.prompt_versions v where v.task = 'atendimento.conversa' and v.is_active;
insert into public.approvals (org_id, run_id, task, approver_functions) values
  (pg_temp.firm(), 'e3270000-0000-4000-8000-000000000006', 'atendimento.conversa', array['socio']::public.firm_function[]);

-- ---------- Who holds a conversation ----------

select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.take_conversation('c3270000-0000-4000-8000-000000000001') $$) ->> 'code',
  'taken', 'Ana takes a conversation from ONE'
);
select is(
  (select array[agent, assigned_to::text, assigned_by::text] from public.wa_conversations where id = pg_temp.conv('1')),
  array['person', pg_temp.ana()::text, pg_temp.ana()::text], 'and holds it'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.take_conversation('c3270000-0000-4000-8000-000000000001') $$) ->> 'code',
  'taken', 'Bia takes it from Ana'
);
select is(
  (select array[(select assigned_to::text from public.wa_conversations where id = pg_temp.conv('1')), e.data ->> 'from']
   from public.wa_conversation_events e
   where e.conversation_id = pg_temp.conv('1') and e.kind = 'taken_over' and e.actor_id = pg_temp.bia()),
  array[pg_temp.bia()::text, pg_temp.ana()::text], 'holds it, and the record says from whom'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.pass_conversation('c3270000-0000-4000-8000-000000000002',
    'a3270000-0000-4000-8000-000000000002', 'Ela perdeu uma reunião por causa do atraso.') $$) ->> 'code',
  'passed', 'Ana passes a conversation to Bia'
);
select is(
  (select array[c.agent, c.assigned_to::text, c.assigned_by::text, e.data ->> 'note', e.data ->> 'to']
   from public.wa_conversations c
   join public.wa_conversation_events e on e.conversation_id = c.id and e.kind = 'passed'
   where c.id = pg_temp.conv('2')),
  array['person', pg_temp.bia()::text, pg_temp.ana()::text, 'Ela perdeu uma reunião por causa do atraso.', pg_temp.bia()::text],
  'it leaves ONE and is Bia''s, with the note on the record'
);
select is(
  (select count(*)::integer from public.audit_events where action = 'conversation.passed' and entity_id = pg_temp.conv('2')::text),
  1, 'on the audit too'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.pass_conversation('c3270000-0000-4000-8000-000000000002',
    'a3270000-0000-4000-8000-000000000003') $$) ->> 'code',
  'person_not_found', 'never to somebody of another firm'
);
select is(
  pg_temp.as_member(pg_temp.caio(), $$ select public.pass_conversation('c3270000-0000-4000-8000-000000000002',
    'a3270000-0000-4000-8000-000000000003') $$) ->> 'code',
  'not_found', 'nor by somebody of another firm'
);

-- Ana answers 3 herself: her message takes it, as before, and she holds it.
select pg_temp.said('3', 'out', now() - interval '4 minutes', pg_temp.ana());
select is(
  (select array[agent, assigned_to::text] from public.wa_conversations where id = pg_temp.conv('3')),
  array['person', pg_temp.ana()::text], 'who writes in a conversation of ONE holds it'
);
select is(
  (select array[agent, coalesce(assigned_to::text, 'nobody')] from public.wa_conversations where id = pg_temp.conv('4')),
  array['person', 'nobody'], 'ONE''s call leaves it with the team, held by nobody'
);

-- ---------- Notes and quick replies ----------

select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.add_conversation_note('c3270000-0000-4000-8000-000000000002',
    '@Bia ela contou por telefone que perdeu uma reunião.',
    array['a3270000-0000-4000-8000-000000000002', 'a3270000-0000-4000-8000-000000000001']::uuid[]) $$) -> 'mentions',
  jsonb_build_array(pg_temp.bia()), 'a note calls Bia, never its own author'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select to_jsonb(count(*)) from public.wa_conversation_notes
    where conversation_id = 'c3270000-0000-4000-8000-000000000002' $$),
  '1'::jsonb, 'Bia reads it'
);
select is(
  pg_temp.as_member(pg_temp.caio(), $$ select to_jsonb(count(*)) from public.wa_conversation_notes $$),
  '0'::jsonb, 'firm B reads none'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.add_conversation_note('c3270000-0000-4000-8000-000000000002', 'Ver isso.',
    array['a3270000-0000-4000-8000-000000000003']::uuid[]) $$) ->> 'code',
  'person_not_found', 'a note calls nobody of another firm'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.add_conversation_note('c3270000-0000-4000-8000-000000000002', '   ') $$) ->> 'code',
  'empty', 'and says something'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.save_quick_reply('b3270000-0000-4000-8000-00000000000a', null, '/documentos',
    'Para seguir, preciso da foto do documento de identidade.') $$) ->> 'code',
  'saved', 'a quick reply of the firm, its slash dropped'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.save_quick_reply('b3270000-0000-4000-8000-00000000000a', null, 'documentos',
    'Outro texto.') $$) ->> 'code',
  'shortcut_taken', 'one word for one reply'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.save_quick_reply('b3270000-0000-4000-8000-00000000000a', null, 'Doc legível',
    'Outro texto.') $$) ->> 'code',
  'invalid_shortcut', 'a word with no space nor capital'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.archive_quick_reply('b3270000-0000-4000-8000-00000000000a',
    (select id from public.wa_quick_replies where shortcut = 'documentos')) $$) ->> 'code',
  'archived', 'taken out'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.save_quick_reply('b3270000-0000-4000-8000-00000000000a', null, 'documentos',
    'Para seguir, preciso do cartão de embarque.') $$) ->> 'code',
  'saved', 'its word is free again'
);
select is(
  pg_temp.as_member(pg_temp.caio(), $$ select to_jsonb(count(*)) from public.wa_quick_replies $$),
  '0'::jsonb, 'firm B reads none of firm A''s replies'
);

-- ---------- The list ----------

select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a') -> 'counts' $$)
    - array['esperando', 'fechando', 'chamou', 'resposta', 'com-pessoa', 'nao-lidas', 'falhou', 'pararam'],
  '{"todas": 6, "com-one": 1, "esperando-voce": 4, "longa-espera": 1, "minhas": 1}'::jsonb,
  'the tabs and the long wait, counted, and what Ana holds'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a', 'esperando-voce') -> 'ids' $$),
  jsonb_build_array(pg_temp.conv('1'), pg_temp.conv('2'), pg_temp.conv('6'), pg_temp.conv('4')),
  'what asks the team, the longest wait first'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a', 'esperando-voce') -> 'ids' $$),
  jsonb_build_array(pg_temp.conv('1'), pg_temp.conv('2'), pg_temp.conv('6'), pg_temp.conv('4')),
  'Bia''s own first: both hers wait the longest too'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a', 'com-one') -> 'ids' $$),
  jsonb_build_array(pg_temp.conv('5')), 'with ONE: what it answers alone, not the answer that waits'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a', 'minhas') -> 'ids' $$),
  jsonb_build_array(pg_temp.conv('2'), pg_temp.conv('1')), 'only mine, the latest message first'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a', 'longa-espera') -> 'ids' $$),
  jsonb_build_array(pg_temp.conv('1')), 'the long wait: two hours or more'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a', 'todas', null, null, null, 60,
    'a3270000-0000-4000-8000-000000000002') -> 'ids' $$),
  jsonb_build_array(pg_temp.conv('2'), pg_temp.conv('1')), 'by who holds it'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a', 'todas', null, null, null, 60,
    null, 'a8327000-0000-4000-8000-00000000000a') -> 'ids' $$),
  jsonb_build_array(pg_temp.conv('1')), 'by area'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a', 'todas', 'não recebi as verbas')
    -> 'total' $$),
  '5'::jsonb, 'the search reads the messages'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a', 'esperando') -> 'total' $$),
  '4'::jsonb, 'the views of before still answer'
);

select is(
  pg_temp.as_member(pg_temp.ana(), $$ select jsonb_agg(r - array['wait_since', 'id'])
    from jsonb_array_elements(public.firm_inbox_rows('b3270000-0000-4000-8000-00000000000a',
      array['c3270000-0000-4000-8000-000000000001', 'c3270000-0000-4000-8000-000000000004',
            'c3270000-0000-4000-8000-00000000000b']::uuid[])) r $$),
  jsonb_build_array(
    jsonb_build_object('agent', 'person', 'assigned_to', pg_temp.bia(), 'assigned_name', 'Bia Lopes', 'called', false,
      'wait_side', 'team', 'long_wait', true, 'area_id', 'a8327000-0000-4000-8000-00000000000a', 'area_name', 'Trabalhista',
      'from_ad', true, 'meeting_owed', false, 'last_by', 'client', 'last_by_name', null),
    jsonb_build_object('agent', 'person', 'assigned_to', null, 'assigned_name', null, 'called', true,
      'wait_side', 'team', 'long_wait', false, 'area_id', null, 'area_name', null,
      'from_ad', false, 'meeting_owed', false, 'last_by', null, 'last_by_name', null)),
  'each row says who holds it, its wait, its area and its ad; never a row of firm B'
);

create temporary table marks (key text primary key, value jsonb);
insert into marks values ('before', pg_temp.as_member(pg_temp.ana(),
  $$ select to_jsonb(public.firm_inbox_pulse('b3270000-0000-4000-8000-00000000000a')) $$));
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select to_jsonb(public.firm_inbox_pulse('b3270000-0000-4000-8000-00000000000a')) $$),
  (select value from marks where key = 'before'),
  'the mark the screen follows stays while nothing changes'
);
select pg_temp.said('5', 'in', now());
select isnt(
  pg_temp.as_member(pg_temp.ana(), $$ select to_jsonb(public.firm_inbox_pulse('b3270000-0000-4000-8000-00000000000a')) $$),
  (select value from marks where key = 'before'),
  'and moves when a message comes'
);

-- ---------- The contact's card ----------

select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.conversation_contact('c3270000-0000-4000-8000-000000000002')
    - array['area', 'cases'] $$),
  jsonb_build_object(
    'ok', true,
    'person', jsonb_build_object('id', 'd3270000-0000-4000-8000-000000000002', 'name', 'Lúcia Teste Andrade',
      'city', 'Goiânia', 'uf', 'GO'),
    'state', 'ativo',
    'funnel', 'cliente',
    'channel', jsonb_build_object('provider', 'meta', 'phone', '5562900003271', 'name', 'Souza Advogados'),
    'origin', jsonb_build_object('kind', 'ads'),
    'case', jsonb_build_object('id', 'c3271000-0000-4000-8000-000000000002', 'seq', 41, 'status', 'filed',
      'module', 'direito-do-passageiro', 'incident', 'delay', 'is_test', false, 'area', 'Direito do Passageiro'),
    'lawyer', jsonb_build_object('id', pg_temp.bia(), 'name', 'Bia Lopes')),
  'the card: the person, an active client of the firm''s funnel, the channel, the origin, the case and its lawyer'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.conversation_contact('c3270000-0000-4000-8000-000000000001') -> 'area' $$),
  jsonb_build_object('id', 'a8327000-0000-4000-8000-00000000000a', 'name', 'Trabalhista'),
  'the area ONE routed the conversation to'
);
select is(
  pg_temp.as_member(pg_temp.caio(), $$ select public.conversation_contact('c3270000-0000-4000-8000-000000000002') $$) ->> 'code',
  'not_found', 'firm B reads no card of firm A'
);

-- ---------- Given back ----------

select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.set_conversation_agent('c3270000-0000-4000-8000-000000000002', 'one') $$) ->> 'code',
  'changed', 'Bia gives a conversation back to ONE'
);
select is(
  (select array[agent, coalesce(assigned_to::text, 'nobody')] from public.wa_conversations where id = pg_temp.conv('2')),
  array['one', 'nobody'], 'and nobody holds it'
);

select throws_ok(
  $$ select pg_temp.as_member('a3270000-0000-4000-8000-000000000003', 'select public.firm_inbox(''b3270000-0000-4000-8000-00000000000a'')') $$,
  '42501', 'not_authorized', 'firm B reads no list of firm A'
);
select ok(
  not has_function_privilege('authenticated', 'public.wa_open_waits(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.wa_conversation_area(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.firm_inbox(uuid, text, text, text, text, integer, uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.conversation_contact(uuid)', 'execute'),
  'what the screen reads is for the firm''s members'
);

-- ---------- A reminder of the firm's bills is found only by who reads the books (0321) ----------

insert into public.finance_bills (id, org_id, direction, status, counterparty, description, cents, paid_cents, due_on, competence_on)
values ('b3271000-0000-4000-8000-00000000000a', pg_temp.firm(), 'receive', 'open', 'Contato 6', 'Parcela dos honorários',
        85000, 0, current_date, current_date);
insert into public.wa_messages (id, org_id, conversation_id, number_id, direction, origin, kind, body, status, created_at)
values ('e3271000-0000-4000-8000-00000000000a', pg_temp.firm(), pg_temp.conv('6'), 'f3270000-0000-4000-8000-00000000000a',
        'out', 'cloud', 'template', 'A parcela de R$ 850,00 vence hoje. Pix: chave-teste-327', 'queued', now());
insert into public.bill_reminders (org_id, bill_id, step, status, message_id)
values (pg_temp.firm(), 'b3271000-0000-4000-8000-00000000000a', 'due', 'sent', 'e3271000-0000-4000-8000-00000000000a');
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a', 'todas', 'chave-teste-327')
    -> 'ids' $$),
  jsonb_build_array(pg_temp.conv('6')), 'a partner finds a conversation by what a reminder of the bills said'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.firm_inbox('b3270000-0000-4000-8000-00000000000a', 'todas', 'chave-teste-327')
    -> 'total' $$),
  '0'::jsonb, 'who does not read the books does not'
);

select * from finish();
rollback;
