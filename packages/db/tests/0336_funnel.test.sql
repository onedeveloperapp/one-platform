begin;
create extension if not exists pgtap;
select plan(55);

-- ============================================================
-- The Funil (0336). Firm Lima has the passenger module, the area of
-- Família with its script and the area of Trabalhista with none; Lia is a
-- partner, Rui attends. ONE follows each conversation into its card: Ana
-- was offered the case, Bruno got ONE's alert about his cancelled flight,
-- Caio said no and came back later with another flight, Dora came from an
-- ad and her case opened, Edu is in the triage of a divorce, Fabi asked
-- about her dismissal on a friend's word, Gil wrote nothing of a client.
-- In Trabalhista ONE reads the firm's own stages in the conversation and
-- a person takes back, moves, loses and reopens. Firm Prado has Ana too,
-- with no fee terms, and reaches nothing of Lima.
--
-- Every person, firm, number and fact here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3360000-0000-4000-8000-000000000001', 'lia@lima-funil.invalid', 'Lia Lima'),
  ('a3360000-0000-4000-8000-000000000002', 'rui@lima-funil.invalid', 'Rui Reis'),
  ('a3360000-0000-4000-8000-000000000004', 'caio@prado-funil.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3360000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-funil', 'a3360000-0000-4000-8000-000000000001'),
  ('b3360000-0000-4000-8000-00000000000b', 'Prado Advogados', 'prado-funil', 'a3360000-0000-4000-8000-000000000004');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3360000-0000-4000-8000-00000000000a', 'a3360000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3360000-0000-4000-8000-00000000000a', 'a3360000-0000-4000-8000-000000000002', 'member', 'atendimento'),
  ('b3360000-0000-4000-8000-00000000000b', 'a3360000-0000-4000-8000-000000000004', 'owner', 'socio');

create temp table ids (name text primary key, id uuid);
create temp table res (name text primary key, payload jsonb);
grant select, insert on ids, res to anon, authenticated, service_role;
create function pg_temp.id(key text) returns uuid language sql as $$ select id from ids where name = key $$;
create function pg_temp.got(key text, field text) returns text language sql as $$
  select payload ->> field from res where name = key
$$;
create function pg_temp.stage(area uuid, stage_name text) returns uuid language sql as $$
  select id from public.funnel_stages where area_id = area and name = stage_name and removed_at is null
$$;
create function pg_temp.card(conv uuid) returns public.funnel_cards language sql as $$
  select * from public.funnel_cards where conversation_id = conv order by (outcome is null) desc, created_at desc limit 1
$$;
create function pg_temp.stage_of(conv uuid) returns text language sql as $$
  select s.name from public.funnel_cards f join public.funnel_stages s on s.id = f.stage_id
  where f.conversation_id = conv order by (f.outcome is null) desc, f.created_at desc limit 1
$$;
-- ONE's sweep follows one conversation (as the backend, with the claim it took).
create function pg_temp.follow(conv uuid) returns jsonb language plpgsql as $$
declare
  n integer;
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into public.funnel_follows (conversation_id, org_id)
  select w.id, w.org_id from public.wa_conversations w where w.id = conv
  on conflict (conversation_id) do nothing;
  update public.funnel_follows set claim = claim + 1, claimed_at = now() where conversation_id = conv returning claim into n;
  return public.follow_funnel_conversation(conv, n);
end;
$$;

-- ---------- The firms' areas ----------

insert into public.firm_modules (org_id, module_key) values
  ('b3360000-0000-4000-8000-00000000000a', 'direito-do-passageiro'),
  ('b3360000-0000-4000-8000-00000000000b', 'direito-do-passageiro')
on conflict do nothing;
insert into ids values
  ('module_a', (select id from public.firm_areas where org_id = 'b3360000-0000-4000-8000-00000000000a' and law_area = 'passageiro')),
  ('module_b', (select id from public.firm_areas where org_id = 'b3360000-0000-4000-8000-00000000000b' and law_area = 'passageiro')),
  ('familia', 'e3360000-0000-4000-8000-0000000000a1'),
  ('trabalho', 'e3360000-0000-4000-8000-0000000000a3');
insert into public.firm_areas (id, org_id, law_area, name, source) values
  ('e3360000-0000-4000-8000-0000000000a1', 'b3360000-0000-4000-8000-00000000000a', 'familia', 'Família e sucessões', 'person'),
  ('e3360000-0000-4000-8000-0000000000a3', 'b3360000-0000-4000-8000-00000000000a', 'trabalhista', 'Trabalhista', 'person');

select is(
  (select array_agg(name order by position, created_at) from public.funnel_stages
   where area_id = pg_temp.id('module_a') and removed_at is null),
  array['Novo contato', 'Em triagem', 'Qualificado'],
  'the passenger module gets ONE''s three stages'
);
select is(
  (select array_agg(name || ':' || proposed order by position, created_at) from public.funnel_stages
   where area_id = pg_temp.id('trabalho') and removed_at is null),
  array['Novo contato:false', 'Qualificação:true', 'Reunião marcada:true', 'Proposta enviada:true'],
  'an area with no script starts with the stages ONE proposes'
);

-- Família's script is published: its stages take the place of what ONE proposed.
insert into public.firm_area_scripts (id, org_id, area_id, version, status, script, published_at) values
  ('e3360000-0000-4000-8000-0000000000a2', 'b3360000-0000-4000-8000-00000000000a', 'e3360000-0000-4000-8000-0000000000a1', 1,
   'published', '{"tipos":[{"chave":"divorcio","nome":"Divórcio consensual","documentos":[],"pecas":[]}],"perguntas":[],"etapas":[]}',
   now());
select is(
  (select array_agg(name order by position, created_at) from public.funnel_stages
   where area_id = pg_temp.id('familia') and removed_at is null),
  array['Novo contato', 'Triagem', 'Com uma pessoa', 'Proposta'],
  'an area whose script is published gets the script''s stages in place of the proposals'
);

-- ---------- The conversations ----------

insert into public.connections (id, org_id, provider, external_id, label, status, connected_by, connected_at) values
  ('93360000-0000-4000-8000-00000000000a', 'b3360000-0000-4000-8000-00000000000a', 'whatsapp', 'funil-waba-a', 'WhatsApp',
   'connected', 'a3360000-0000-4000-8000-000000000001', now()),
  ('93360000-0000-4000-8000-00000000000b', 'b3360000-0000-4000-8000-00000000000b', 'whatsapp', 'funil-waba-b', 'WhatsApp',
   'connected', 'a3360000-0000-4000-8000-000000000004', now());
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3360000-0000-4000-8000-00000000000a', 'b3360000-0000-4000-8000-00000000000a', '93360000-0000-4000-8000-00000000000a',
   'meta', 'numero-336-a', 'conta-336-a', '5562900003361'),
  ('f3360000-0000-4000-8000-00000000000b', 'b3360000-0000-4000-8000-00000000000b', '93360000-0000-4000-8000-00000000000b',
   'meta', 'numero-336-b', 'conta-336-b', '5562900003362');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name, intake, ad_referral, created_at,
                                     last_message_at, last_message_direction) values
  ('c3360000-0000-4000-8000-000000000001', 'b3360000-0000-4000-8000-00000000000a', 'f3360000-0000-4000-8000-00000000000a',
   '5562999990011', 'Ana', '{"problema":"cancellation","companhia":"G3","etapa":"oferta","nome":"Ana Alves"}', null,
   now() - interval '1 hour', now() - interval '5 minutes', 'in'),
  ('c3360000-0000-4000-8000-000000000002', 'b3360000-0000-4000-8000-00000000000a', 'f3360000-0000-4000-8000-00000000000a',
   '5562999990012', 'Bruno', '{}', null, now() - interval '1 hour', now() - interval '5 minutes', 'out'),
  ('c3360000-0000-4000-8000-000000000003', 'b3360000-0000-4000-8000-00000000000a', 'f3360000-0000-4000-8000-00000000000a',
   '5562999990013', 'Caio', '{"problema":"delay","etapa":"recusou"}', null, now() - interval '1 hour', now() - interval '5 minutes', 'in'),
  ('c3360000-0000-4000-8000-000000000004', 'b3360000-0000-4000-8000-00000000000a', 'f3360000-0000-4000-8000-00000000000a',
   '5562999990014', 'Dora', '{"problema":"overbooking"}', '{"source_id":"anuncio-336"}', now() - interval '1 hour',
   now() - interval '5 minutes', 'in'),
  ('c3360000-0000-4000-8000-000000000005', 'b3360000-0000-4000-8000-00000000000a', 'f3360000-0000-4000-8000-00000000000a',
   '5562999990015', 'Edu', '{}', null, now() - interval '1 hour', now() - interval '5 minutes', 'in'),
  ('c3360000-0000-4000-8000-000000000006', 'b3360000-0000-4000-8000-00000000000a', 'f3360000-0000-4000-8000-00000000000a',
   '5562999990016', 'Fabi', '{"indicado_por":"Gil Gomes"}', null, now() - interval '1 hour', now() - interval '5 minutes', 'in'),
  ('c3360000-0000-4000-8000-000000000007', 'b3360000-0000-4000-8000-00000000000a', 'f3360000-0000-4000-8000-00000000000a',
   '5562999990017', 'Gil', '{}', null, now() - interval '1 hour', now() - interval '5 minutes', 'in'),
  ('c3360000-0000-4000-8000-000000000008', 'b3360000-0000-4000-8000-00000000000b', 'f3360000-0000-4000-8000-00000000000b',
   '5562999990011', 'Ana', '{"problema":"cancellation","companhia":"G3","etapa":"oferta"}', null, now() - interval '1 hour',
   now() - interval '5 minutes', 'in');
update public.wa_conversations set area_intake = jsonb_build_object(
  'area_id', 'e3360000-0000-4000-8000-0000000000a1', 'script_id', 'e3360000-0000-4000-8000-0000000000a2',
  'type', 'divorcio', 'etapa', 'perguntas', 'asked', 1)
where id = 'c3360000-0000-4000-8000-000000000005';
insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, data, created_at) values
  ('b3360000-0000-4000-8000-00000000000a', 'c3360000-0000-4000-8000-000000000001', 'routed', 'system', '{"way":"passenger"}', now() - interval '50 minutes'),
  ('b3360000-0000-4000-8000-00000000000a', 'c3360000-0000-4000-8000-000000000003', 'routed', 'system', '{"way":"passenger"}', now() - interval '50 minutes'),
  ('b3360000-0000-4000-8000-00000000000a', 'c3360000-0000-4000-8000-000000000004', 'routed', 'system', '{"way":"passenger"}', now() - interval '50 minutes'),
  ('b3360000-0000-4000-8000-00000000000a', 'c3360000-0000-4000-8000-000000000006', 'routed', 'system', '{"way":"area","area":"Trabalhista"}', now() - interval '50 minutes'),
  ('b3360000-0000-4000-8000-00000000000a', 'c3360000-0000-4000-8000-000000000007', 'routed', 'system', '{"way":"aside"}', now() - interval '50 minutes'),
  ('b3360000-0000-4000-8000-00000000000b', 'c3360000-0000-4000-8000-000000000008', 'routed', 'system', '{"way":"passenger"}', now() - interval '50 minutes');
-- What each wrote, and Rui's answer to Ana.
insert into public.wa_messages (id, org_id, conversation_id, number_id, direction, kind, body, status, sent_by, created_at)
select id::uuid, 'b3360000-0000-4000-8000-00000000000a', conv::uuid, 'f3360000-0000-4000-8000-00000000000a', dir, 'text', body,
       case when dir = 'in' then 'received' else 'sent' end, who::uuid, now() - make_interval(mins => ago)
from (values
  ('d3360000-0000-4000-8000-000000000001', 'c3360000-0000-4000-8000-000000000001', 'in', 'Meu voo foi cancelado', null, 40),
  ('d3360000-0000-4000-8000-000000000002', 'c3360000-0000-4000-8000-000000000001', 'out', 'Vou ver com a equipe', 'a3360000-0000-4000-8000-000000000002', 10),
  ('d3360000-0000-4000-8000-000000000003', 'c3360000-0000-4000-8000-000000000002', 'out', 'Seu voo foi cancelado', null, 40),
  ('d3360000-0000-4000-8000-000000000006', 'c3360000-0000-4000-8000-000000000006', 'in', 'Fui demitida sem receber', null, 40)
) as m (id, conv, dir, body, who, ago);

-- Bruno's trip, and ONE's alert of its cancellation, which qualifies.
insert into public.tracked_trips (id, org_id, passenger_name, phone, airline_iata, is_test, label, consent_wording, consent_at, consent_channel) values
  ('ae336000-0000-4000-8000-00000000000a', 'b3360000-0000-4000-8000-00000000000a', 'Bruno Teste', '5562999990012', 'G3', true,
   'cancelamento', 'Concordo em receber avisos sobre a viagem que cadastrei.', now(), 'test');
insert into public.tracked_legs (org_id, trip_id, position, flight_number, origin_iata, destination_iata, scheduled_departure_local, scheduled_arrival_local) values
  ('b3360000-0000-4000-8000-00000000000a', 'ae336000-0000-4000-8000-00000000000a', 1, 'G31450', 'BSB', 'GIG', '2099-01-10 14:00', '2099-01-10 15:45');
insert into public.flight_alerts (id, org_id, trip_id, kind, rule_version, status, sent_at, message_id, qualification, created_at) values
  ('ae336000-0000-4000-8000-0000000000a1', 'b3360000-0000-4000-8000-00000000000a', 'ae336000-0000-4000-8000-00000000000a',
   'cancelled', 'flight-problem-v1', 'sent', now() - interval '40 minutes', 'd3360000-0000-4000-8000-000000000003',
   '{"rule":"qualificacao-v1","outcome":"qualifies","reasons":[],"missing":[],"assumptions":[]}', now() - interval '40 minutes');

-- Dora's case opened from her conversation.
insert into public.cases (id, org_id, seq, module, incident, airline_iata) values
  ('c3361000-0000-4000-8000-000000000004', 'b3360000-0000-4000-8000-00000000000a', 1, 'direito-do-passageiro', 'overbooking', 'G3');
update public.wa_conversations set intake_case_id = 'c3361000-0000-4000-8000-000000000004'
where id = 'c3360000-0000-4000-8000-000000000004';

-- The market of the test alone (rolled back at the end), and Lima's fee terms: 30% of what is won.
delete from public.market_decisions;
insert into public.market_decisions (key, source, court, party, airline_iata, day, instance, result, moral_cents, problem)
select 'funil-' || n, 'fake', 'TJGO', 'Gol', 'G3', current_date - 30, 'first', 'procedente', 500000, 'cancellation'
from generate_series(1, 6) n;
insert into public.fee_terms (org_id, module, incident, success_percent) values
  ('b3360000-0000-4000-8000-00000000000a', 'direito-do-passageiro', null, 30);

-- ---------- ONE follows every conversation ----------

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(
  (select count(*)::integer from public.funnel_due(50)),
  8,
  'the sweep claims each conversation with a message ONE did not follow'
);
select is((select count(*)::integer from public.funnel_due(50)), 0, 'and a claimed one is not claimed twice at once');
select is(
  public.follow_funnel_conversation('c3360000-0000-4000-8000-000000000001', 99) ->> 'code',
  'not_working',
  'a follow with another claim does nothing'
);
reset role;

insert into res select 'c' || n, pg_temp.follow(('c3360000-0000-4000-8000-00000000000' || n)::uuid) from generate_series(1, 8) n;

select is(
  (select pg_temp.stage_of('c3360000-0000-4000-8000-000000000001') || '|' || f.name || '|' || f.origin || '|' || f.value_cents
          || '|' || f.value_by || '|' || f.value_of || '|' || (f.subject ->> 'problema') || '|' || (f.subject ->> 'companhia')
   from pg_temp.card('c3360000-0000-4000-8000-000000000001') f),
  'Qualificado|Ana Alves|organic|150000|one|fees|cancellation|G3',
  'offered the case, Ana is qualified, worth 30% of what the market gives such a case'
);
select is(
  (select pg_temp.stage_of('c3360000-0000-4000-8000-000000000002') || '|' || (f.subject ->> 'problema') || '|' || f.value_cents
   from pg_temp.card('c3360000-0000-4000-8000-000000000002') f),
  'Qualificado|cancellation|150000',
  'Bruno, whose alert qualifies, is qualified waiting for his yes'
);
select is(
  (select f.outcome || '|' || f.lost_reason from pg_temp.card('c3360000-0000-4000-8000-000000000003') f),
  'lost|Desistiu',
  'Caio said no: his card is lost, and why'
);
select is(
  (select f.outcome || '|' || f.case_id || '|' || f.origin from pg_temp.card('c3360000-0000-4000-8000-000000000004') f),
  'won|c3361000-0000-4000-8000-000000000004|ads',
  'Dora''s case opened: her card ended as the case, and she came from an ad'
);
select is(
  (select f.area_id || '|' || pg_temp.stage_of('c3360000-0000-4000-8000-000000000005') || '|' || (f.subject ->> 'tipo')
   from pg_temp.card('c3360000-0000-4000-8000-000000000005') f),
  'e3360000-0000-4000-8000-0000000000a1|Triagem|Divórcio consensual',
  'Edu in the triage of the area is in its Triagem, about a divorce'
);
select is(
  (select f.area_id || '|' || pg_temp.stage_of('c3360000-0000-4000-8000-000000000006') || '|' || f.origin || '|' || f.origin_detail
   from pg_temp.card('c3360000-0000-4000-8000-000000000006') f),
  'e3360000-0000-4000-8000-0000000000a3|Novo contato|referral|Gil Gomes',
  'Fabi, sent to Trabalhista on a friend''s word, is a new contact there, with who referred her'
);
select is(
  (select pg_temp.got('c6', 'read') || '|' || jsonb_array_length(payload -> 'candidates') from res where name = 'c6'),
  'true|3',
  'and ONE owes reading her conversation with the three stages ahead of her'
);
select is(
  (select pg_temp.got('c7', 'code') || '|' || count(*) from public.funnel_cards where conversation_id = 'c3360000-0000-4000-8000-000000000007'),
  'no_area|0',
  'a conversation set aside as nothing of a client has no card'
);
select is(
  (select f.org_id || '|' || f.area_id || '|' || f.value_cents || '|' || f.value_of
   from pg_temp.card('c3360000-0000-4000-8000-000000000008') f),
  'b3360000-0000-4000-8000-00000000000b|' || pg_temp.id('module_b') || '|500000|claim',
  'Prado''s Ana is on Prado''s board, worth the expected result itself with no fee terms'
);
select is(
  (select count(*)::integer from public.funnel_card_events e join public.funnel_cards f on f.id = e.card_id
   where f.org_id = 'b3360000-0000-4000-8000-00000000000a' and e.kind = 'opened' and e.actor_id is null),
  6,
  'each card says ONE opened it'
);

-- ---------- ONE reads the firm's own stages ----------

insert into ids values ('fabi', (pg_temp.card('c3360000-0000-4000-8000-000000000006')).id);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into res values ('read1', public.record_funnel_reading(pg_temp.id('fabi'),
  (select id from public.funnel_stages where area_id = 'e3360000-0000-4000-8000-0000000000a3' and name = 'Reunião marcada'),
  '  Marquei com a doutora   na terça às 15h ', now()));
reset role;
select is(
  pg_temp.got('read1', 'code') || '|' || pg_temp.stage_of('c3360000-0000-4000-8000-000000000006') || '|'
    || (select excerpt || '|' || (data ->> 'by') from public.funnel_card_events where card_id = pg_temp.id('fabi') order by id desc limit 1),
  'moved|Reunião marcada|Marquei com a doutora na terça às 15h|reading',
  'ONE moves the card to the stage it read, and keeps the words that showed it'
);

-- Rui takes it back.
select set_config('request.jwt.claims', '{"sub":"a3360000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(
  (select c ->> 'last_move' from jsonb_array_elements(public.firm_funnel('b3360000-0000-4000-8000-00000000000a',
     'e3360000-0000-4000-8000-0000000000a3') -> 'cards') c where c ->> 'id' = pg_temp.id('fabi')::text)::jsonb ->> 'undoable',
  'true',
  'the board offers taking back the move ONE read'
);
insert into res values ('undo', public.undo_funnel_move(pg_temp.id('fabi')));
select is(
  pg_temp.got('undo', 'code') || '|' || pg_temp.stage_of('c3360000-0000-4000-8000-000000000006'),
  'undone|Novo contato',
  'a person takes it back in one click'
);
select is(public.undo_funnel_move(pg_temp.id('fabi')) ->> 'code', 'nothing_to_undo', 'and only once');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(
  public.record_funnel_reading(pg_temp.id('fabi'),
    (select id from public.funnel_stages where area_id = 'e3360000-0000-4000-8000-0000000000a3' and name = 'Reunião marcada'),
    'Marquei com a doutora', now()) ->> 'code',
  'not_ahead',
  'ONE does not read the card into the stage a person took it back from'
);
reset role;

-- Lima wants a person to decide each move ONE reads.
insert into public.firm_autonomy (org_id, decision, mode) values ('b3360000-0000-4000-8000-00000000000a', 'move_funnel_card', 'approval');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into res values ('read2', public.record_funnel_reading(pg_temp.id('fabi'),
  (select id from public.funnel_stages where area_id = 'e3360000-0000-4000-8000-0000000000a3' and name = 'Proposta enviada'),
  'Recebi a proposta, vou ler', now()));
reset role;
select is(
  pg_temp.got('read2', 'code') || '|' || pg_temp.stage_of('c3360000-0000-4000-8000-000000000006') || '|'
    || (select s.name || '|' || f.suggested_excerpt from public.funnel_cards f join public.funnel_stages s on s.id = f.suggested_stage_id
        where f.id = pg_temp.id('fabi')),
  'suggested|Novo contato|Proposta enviada|Recebi a proposta, vou ler',
  'where a person decides, the move ONE read waits as a suggestion'
);
select set_config('request.jwt.claims', '{"sub":"a3360000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(
  public.answer_funnel_suggestion(pg_temp.id('fabi'), true) ->> 'code' || '|' || pg_temp.stage_of('c3360000-0000-4000-8000-000000000006'),
  'moved|Proposta enviada',
  'and a person takes it'
);

-- ---------- What a person does ----------

select is(
  public.move_funnel_card((pg_temp.card('c3360000-0000-4000-8000-000000000001')).id,
    (select id from public.funnel_stages where area_id = pg_temp.id('module_a') and key = 'novo_contato')) ->> 'code',
  'one_moves',
  'nobody drags a card of the passenger module: ONE moves it'
);
select is(
  public.move_funnel_card(pg_temp.id('fabi'),
    (select id from public.funnel_stages where area_id = 'e3360000-0000-4000-8000-0000000000a3' and name = 'Qualificação')) ->> 'code'
    || '|' || pg_temp.stage_of('c3360000-0000-4000-8000-000000000006'),
  'moved|Qualificação',
  'a person moves a card of another area, back too'
);
reset role;
update public.wa_conversations set last_message_at = now() - interval '1 minute' where id = 'c3360000-0000-4000-8000-000000000006';
insert into res values ('c6b', pg_temp.follow('c3360000-0000-4000-8000-000000000006'));
select is(
  pg_temp.stage_of('c3360000-0000-4000-8000-000000000006') || '|' || (select (held_by_person)::text from public.funnel_cards where id = pg_temp.id('fabi'))
    || '|' || (select string_agg(c ->> 'name', ',') from res, jsonb_array_elements(payload -> 'candidates') c where name = 'c6b'),
  'Qualificação|true|Proposta enviada',
  'ONE never takes back what a person moved, and reads on only the stages ahead not taken back'
);
select set_config('request.jwt.claims', '{"sub":"a3360000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(public.lose_funnel_card(pg_temp.id('fabi'), 'Porque sim', null) ->> 'field', 'reason', 'a card is lost only with one of the firm''s reasons');
insert into res values ('lose', public.lose_funnel_card(pg_temp.id('fabi'), 'Achou caro', null));
select is(
  pg_temp.got('lose', 'code')
    || '|' || (select outcome || '|' || lost_reason from public.funnel_cards where id = pg_temp.id('fabi')),
  'lost|lost|Achou caro',
  'a person marks it lost, with the reason'
);
insert into res values ('pulse_before', to_jsonb(public.funnel_pulse('b3360000-0000-4000-8000-00000000000a', 'e3360000-0000-4000-8000-0000000000a3')));
insert into res values ('reopen', public.move_funnel_card(pg_temp.id('fabi'),
  (select id from public.funnel_stages where area_id = 'e3360000-0000-4000-8000-0000000000a3' and name = 'Reunião marcada')));
select is(
  pg_temp.got('reopen', 'code')
    || '|' || (select coalesce(outcome, 'open') || '|' || pg_temp.stage_of('c3360000-0000-4000-8000-000000000006') from public.funnel_cards where id = pg_temp.id('fabi'))
    || '|' || (select kind from public.funnel_card_events where card_id = pg_temp.id('fabi') order by id desc limit 1),
  'moved|open|Reunião marcada|reopened',
  'a lost card moved to a stage comes back'
);
select isnt(
  public.funnel_pulse('b3360000-0000-4000-8000-00000000000a', 'e3360000-0000-4000-8000-0000000000a3'),
  (select payload #>> '{}' from res where name = 'pulse_before'),
  'the board''s pulse changes when a card moves'
);
insert into res values ('value', public.set_funnel_value(pg_temp.id('fabi'), 250000));
select is(
  pg_temp.got('value', 'code') || '|'
    || (select value_cents || '|' || value_by from public.funnel_cards where id = pg_temp.id('fabi')),
  'saved|250000|person',
  'a person gives the value of a card of another area'
);
select is(
  public.set_funnel_value((pg_temp.card('c3360000-0000-4000-8000-000000000001')).id, 1) ->> 'code',
  'one_values',
  'the module''s value is ONE''s'
);
select throws_ok(
  $$insert into public.funnel_cards (org_id, area_id, name, stage_id, origin) values
    ('b3360000-0000-4000-8000-00000000000a', 'e3360000-0000-4000-8000-0000000000a3', 'Alguém',
     (select id from public.funnel_stages where area_id = 'e3360000-0000-4000-8000-0000000000a3' and key = 'novo_contato'), 'other')$$,
  '42501', null,
  'nobody writes a card but through the functions'
);

-- ---------- The stages ----------

select is(
  public.save_funnel_stages('b3360000-0000-4000-8000-00000000000a', 'e3360000-0000-4000-8000-0000000000a3', '[]', null, null) ->> 'code',
  'not_allowed',
  'who attends does not change the stages'
);
select is(
  (public.firm_funnel('b3360000-0000-4000-8000-00000000000a', 'e3360000-0000-4000-8000-0000000000a3') -> 'may')::text,
  '{"move": true, "stages": false}',
  'and the board says so'
);
reset role;
insert into ids values
  ('t_novo', pg_temp.stage('e3360000-0000-4000-8000-0000000000a3', 'Novo contato')),
  ('t_qual', pg_temp.stage('e3360000-0000-4000-8000-0000000000a3', 'Qualificação')),
  ('t_reuniao', pg_temp.stage('e3360000-0000-4000-8000-0000000000a3', 'Reunião marcada')),
  ('t_proposta', pg_temp.stage('e3360000-0000-4000-8000-0000000000a3', 'Proposta enviada'));
select set_config('request.jwt.claims', '{"sub":"a3360000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into res values ('save1', public.save_funnel_stages('b3360000-0000-4000-8000-00000000000a', 'e3360000-0000-4000-8000-0000000000a3',
  jsonb_build_array(
    jsonb_build_object('id', pg_temp.id('t_novo')),
    jsonb_build_object('id', pg_temp.id('t_qual'), 'name', 'Qualificação', 'rule', 'O assunto é trabalhista e a pessoa contou o que houve.'),
    jsonb_build_object('id', pg_temp.id('t_proposta'), 'name', 'Proposta enviada', 'rule', 'O escritório mandou a proposta de honorários.'),
    jsonb_build_object('name', 'Contrato assinado', 'rule', 'A pessoa assinou o contrato de honorários.')),
  null, null));
select is(
  pg_temp.got('save1', 'code') || '|' || pg_temp.got('save1', 'cards'),
  'stage_has_cards|1',
  'a stage taken out with cards asks where they go'
);
insert into res values ('save2', public.save_funnel_stages('b3360000-0000-4000-8000-00000000000a', 'e3360000-0000-4000-8000-0000000000a3',
  jsonb_build_array(
    jsonb_build_object('id', pg_temp.id('t_novo')),
    jsonb_build_object('id', pg_temp.id('t_qual'), 'name', 'Qualificação', 'rule', 'O assunto é trabalhista e a pessoa contou o que houve.'),
    jsonb_build_object('id', pg_temp.id('t_proposta'), 'name', 'Proposta enviada', 'rule', 'O escritório mandou a proposta de honorários.'),
    jsonb_build_object('name', 'Contrato assinado', 'rule', 'A pessoa assinou o contrato de honorários.')),
  jsonb_build_object(pg_temp.id('t_reuniao')::text, pg_temp.id('t_qual')),
  '["Mudou de cidade", "Achou caro", "mudou de cidade"]'));
select is(
  pg_temp.got('save2', 'code') || '|'
    || (select string_agg(name || ':' || proposed, ',' order by position) from public.funnel_stages
        where area_id = 'e3360000-0000-4000-8000-0000000000a3' and removed_at is null)
    || '|' || pg_temp.stage_of('c3360000-0000-4000-8000-000000000006'),
  'saved|Novo contato:false,Qualificação:false,Proposta enviada:false,Contrato assinado:false|Qualificação',
  'who decides for the firm saves the stages, and the cards of a stage taken out go where they said'
);
select is(
  (select jsonb_agg(r ->> 'name') from jsonb_array_elements(public.firm_funnel('b3360000-0000-4000-8000-00000000000a',
     'e3360000-0000-4000-8000-0000000000a3') -> 'firm_reasons') r),
  '["Mudou de cidade"]'::jsonb,
  'the firm''s own reasons are kept once, beside the platform''s'
);
select is(
  public.save_funnel_stages('b3360000-0000-4000-8000-00000000000a', pg_temp.id('module_a'),
    (select jsonb_agg(jsonb_build_object('id', id) order by position) from public.funnel_stages
     where area_id = pg_temp.id('module_a') and removed_at is null)
    || jsonb_build_array(jsonb_build_object('name', 'Ligação feita', 'rule', 'O escritório ligou para a pessoa.')),
    null, null) ->> 'code',
  'one_stages',
  'the passenger module''s stages are ONE''s alone'
);
select is(
  public.save_funnel_stages('b3360000-0000-4000-8000-00000000000a', 'e3360000-0000-4000-8000-0000000000a1',
    jsonb_build_array(jsonb_build_object('id', (select id from public.funnel_stages where area_id = 'e3360000-0000-4000-8000-0000000000a1' and key = 'triagem'))),
    null, null) ->> 'code',
  'one_stages',
  'and ONE''s stages of a script never leave'
);
reset role;

-- ---------- The case opens; Caio comes back ----------

insert into public.cases (id, org_id, seq, module, incident, airline_iata) values
  ('c3361000-0000-4000-8000-000000000002', 'b3360000-0000-4000-8000-00000000000a', 2, 'direito-do-passageiro', 'cancellation', 'G3');
update public.flight_alerts set answer = 'yes', answered_at = now(), case_id = 'c3361000-0000-4000-8000-000000000002'
where id = 'ae336000-0000-4000-8000-0000000000a1';
insert into res values ('c2b', pg_temp.follow('c3360000-0000-4000-8000-000000000002'));
select is(
  (select f.outcome || '|' || f.case_id || '|' || f.value_cents from pg_temp.card('c3360000-0000-4000-8000-000000000002') f),
  'won|c3361000-0000-4000-8000-000000000002|150000',
  'Bruno said yes and his case opened: his card ended as the case, with its value'
);
insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, data, created_at) values
  ('b3360000-0000-4000-8000-00000000000a', 'c3360000-0000-4000-8000-000000000003', 'routed', 'system', '{"way":"passenger"}', now() + interval '1 minute');
update public.wa_conversations set intake = '{"problema":"delay"}' where id = 'c3360000-0000-4000-8000-000000000003';
insert into res values ('c3b', pg_temp.follow('c3360000-0000-4000-8000-000000000003'));
select is(
  (select string_agg(coalesce(f.outcome, 'open') || ':' || s.name, ',' order by f.outcome nulls last)
   from public.funnel_cards f join public.funnel_stages s on s.id = f.stage_id
   where f.conversation_id = 'c3360000-0000-4000-8000-000000000003'),
  'lost:Novo contato,open:Em triagem',
  'Caio came back with another flight: a new card, the lost one kept'
);

-- ---------- The board ----------

select set_config('request.jwt.claims', '{"sub":"a3360000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into res values ('board', public.firm_funnel('b3360000-0000-4000-8000-00000000000a', null, null));
select is(
  (select payload -> 'area' ->> 'id' || '|' || (payload -> 'area' ->> 'kind') || '|' || jsonb_array_length(payload -> 'areas')
          || '|' || jsonb_array_length(payload -> 'stages') || '|' || jsonb_array_length(payload -> 'cards') || '|' || (payload ->> 'mode')
   from res where name = 'board'),
  pg_temp.id('module_a') || '|module|3|3|5|approval',
  'the board opens on the passenger module, with every card open and those that ended this month'
);
select is(
  (select payload -> 'numbers' from res where name = 'board'),
  '{"open": 2, "won": 2, "lost": 1, "leads": 5, "alone": 4, "open_with_value": 1, "open_value_cents": 150000}'::jsonb,
  'its numbers: in negotiation, the month''s leads, cases and losses, and those ONE attended alone'
);
select is(
  (select payload -> 'origins' from res where name = 'board'),
  '[{"origin": "organic", "leads": 4, "qualified": 2, "cases": 1}, {"origin": "ads", "leads": 1, "qualified": 1, "cases": 1}]'::jsonb,
  'and where the month''s leads came from, how many qualified and how many became a case'
);
select is(
  (select count(*)::integer from res, jsonb_array_elements(payload -> 'cards') c
   where name = 'board' and (c ? 'success_percent' or c::text like '%percent%')),
  0,
  'the board never reads a fee share'
);
select is(
  (select jsonb_agg(x ->> 'stage' || ':' || coalesce(x ->> 'outcome', 'open'))
   from jsonb_array_elements(public.conversation_funnel('c3360000-0000-4000-8000-000000000003')) x),
  '["Em triagem:open"]'::jsonb,
  'the contact''s card in the attendance reads the open card of each area'
);
reset role;
insert into public.task_columns (org_id, name, stage, position)
select 'b3360000-0000-4000-8000-00000000000a', 'A fazer', 'todo', 1
where not exists (select 1 from public.task_columns where org_id = 'b3360000-0000-4000-8000-00000000000a' and stage = 'todo');
insert into public.tasks (org_id, title, column_id, origin, opportunity_id, opportunity_label) values
  ('b3360000-0000-4000-8000-00000000000a', 'Ligar para a Fabi',
   (select id from public.task_columns where org_id = 'b3360000-0000-4000-8000-00000000000a' and stage = 'todo' limit 1),
   'opportunity', pg_temp.id('fabi'), 'Fabi · Trabalhista');
select throws_ok(
  $$insert into public.tasks (org_id, title, column_id, origin, opportunity_id, opportunity_label) values
    ('b3360000-0000-4000-8000-00000000000a', 'Ligar',
     (select id from public.task_columns where org_id = 'b3360000-0000-4000-8000-00000000000a' and stage = 'todo' limit 1),
     'opportunity', gen_random_uuid(), 'Ninguém · Trabalhista')$$,
  '23503', null,
  'a task of an opportunity names a card'
);
select set_config('request.jwt.claims', '{"sub":"a3360000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into res values ('detail', public.funnel_card_detail(pg_temp.id('fabi')));
select is(
  (select (payload ->> 'stage') || '|' || jsonb_array_length(payload -> 'tasks') || '|' || (payload -> 'tasks' -> 0 ->> 'title')
          || '|' || (select string_agg(e ->> 'kind', ',' order by (e ->> 'id')::bigint) from jsonb_array_elements(payload -> 'events') e)
   from res where name = 'detail'),
  'Qualificação|1|Ligar para a Fabi|opened,moved,undone,suggested,moved,moved,lost,reopened,value,moved',
  'a card''s detail tells its whole history, and its tasks'
);
select is(
  (select (e ->> 'by_one') || '|' || (e ->> 'who') from res, jsonb_array_elements(payload -> 'events') e
   where name = 'detail' and e ->> 'kind' = 'undone'),
  'false|Rui Reis',
  'with who did each thing'
);
reset role;

-- ---------- Prado ----------

select set_config('request.jwt.claims', '{"sub":"a3360000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok(
  $$select public.firm_funnel('b3360000-0000-4000-8000-00000000000a', null, null)$$,
  '42501', null,
  'Prado does not read Lima''s Funil'
);
select throws_ok(
  $$select public.funnel_pulse('b3360000-0000-4000-8000-00000000000a', null)$$,
  '42501', null,
  'nor its pulse'
);
select is(
  (select count(*)::integer from public.funnel_cards) || '|' || (select count(*)::integer from public.funnel_card_events)
    || '|' || (select count(*)::integer from public.funnel_stages where org_id = 'b3360000-0000-4000-8000-00000000000a')
    || '|' || (select count(*)::integer from public.funnel_loss_reasons),
  '1|1|0|0',
  'and sees its own card alone'
);
select is(
  public.move_funnel_card(pg_temp.id('fabi'), pg_temp.id('t_novo')) ->> 'code'
    || '|' || coalesce(public.funnel_card_detail(pg_temp.id('fabi'))::text, 'null')
    || '|' || public.conversation_funnel('c3360000-0000-4000-8000-000000000006')::text,
  'not_found|null|[]',
  'nor moves, opens or reads a card of Lima'
);
select is(
  (select jsonb_array_length(public.firm_funnel('b3360000-0000-4000-8000-00000000000b', null, null) -> 'cards')),
  1,
  'Prado''s board has its Ana'
);
reset role;

select * from finish();
rollback;
