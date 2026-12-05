begin;
create extension if not exists pgtap;
select plan(6);

-- ============================================================
-- The lead's follow-up waits for the meeting (0353). At Lima, six people
-- stopped answering during the intake, ONE's message the last: Carla waits
-- to choose one of the times ONE offered, Davi booked a meeting he asked
-- for before going on, Elisa booked one that stops nothing, Fábio's meeting
-- that stopped the rest was held and the lawyer said to go on, Gabriel has
-- no meeting and Helena's was cancelled. Only Carla and Davi are owed no
-- follow-up, and Davi is owed one again once the lawyer decides. At Rocha,
-- Igor's blocking meeting holds his follow-up and João has none. The rule
-- stays the backend's.
--
-- Every person, firm and number here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('a3530000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'ana@lima-353.invalid', '', now(), '{}', '{"display_name":"Ana Lima"}', now(), now()),
  ('a3530000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'rui@rocha-353.invalid', '', now(), '{}', '{"display_name":"Rui Rocha"}', now(), now());
insert into public.organizations (id, name, slug, created_by) values
  ('b3530000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-353', 'a3530000-0000-4000-8000-000000000001'),
  ('b3530000-0000-4000-8000-00000000000b', 'Rocha Advogados', 'rocha-353', 'a3530000-0000-4000-8000-000000000002');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3530000-0000-4000-8000-00000000000a', 'a3530000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3530000-0000-4000-8000-00000000000b', 'a3530000-0000-4000-8000-000000000002', 'owner', 'socio');
insert into public.connections (id, org_id, provider, label, status) values
  ('c3530000-0000-4000-8000-000000000001', 'b3530000-0000-4000-8000-00000000000a', 'whatsapp', 'WhatsApp', 'connected'),
  ('c3530000-0000-4000-8000-000000000002', 'b3530000-0000-4000-8000-00000000000b', 'whatsapp', 'WhatsApp', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('d3530000-0000-4000-8000-000000000001', 'b3530000-0000-4000-8000-00000000000a', 'c3530000-0000-4000-8000-000000000001',
   'simulator', 'phone-353-1', 'waba-353-1', '5562900003531'),
  ('d3530000-0000-4000-8000-000000000002', 'b3530000-0000-4000-8000-00000000000b', 'c3530000-0000-4000-8000-000000000002',
   'simulator', 'phone-353-2', 'waba-353-2', '5562900003532');

insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name, agent, intake, intake_at,
                                     last_inbound_at, last_message_at, last_message_direction)
select ('e3530000-0000-4000-8000-00000000000' || k)::uuid, org::uuid, num::uuid, '55629999935' || k || '0', who, 'one',
       '{"problema":"delay"}', now() - interval '4 hours', now() - interval '4 hours',
       now() - interval '3 hours 30 minutes', 'out'
from (values
  ('1', 'b3530000-0000-4000-8000-00000000000a', 'd3530000-0000-4000-8000-000000000001', 'Carla Teste'),
  ('2', 'b3530000-0000-4000-8000-00000000000a', 'd3530000-0000-4000-8000-000000000001', 'Davi Teste'),
  ('3', 'b3530000-0000-4000-8000-00000000000a', 'd3530000-0000-4000-8000-000000000001', 'Elisa Teste'),
  ('4', 'b3530000-0000-4000-8000-00000000000a', 'd3530000-0000-4000-8000-000000000001', 'Fábio Teste'),
  ('5', 'b3530000-0000-4000-8000-00000000000a', 'd3530000-0000-4000-8000-000000000001', 'Gabriel Teste'),
  ('6', 'b3530000-0000-4000-8000-00000000000a', 'd3530000-0000-4000-8000-000000000001', 'Helena Teste'),
  ('7', 'b3530000-0000-4000-8000-00000000000b', 'd3530000-0000-4000-8000-000000000002', 'Igor Teste'),
  ('8', 'b3530000-0000-4000-8000-00000000000b', 'd3530000-0000-4000-8000-000000000002', 'João Teste')
) as v(k, org, num, who);

insert into public.client_meetings (id, org_id, conversation_id, status, blocks, offered, offered_at, starts_at, ends_at, mode,
                                    outcome, decided_at, cancelled_at, cancel_reason)
values
  ('f3530000-0000-4000-8000-000000000001', 'b3530000-0000-4000-8000-00000000000a', 'e3530000-0000-4000-8000-000000000001',
   'offered', false, jsonb_build_array(jsonb_build_object('inicio', now() + interval '1 day', 'fim', now() + interval '1 day 30 minutes')),
   now() - interval '3 hours 30 minutes', null, null, null, null, null, null, null),
  ('f3530000-0000-4000-8000-000000000002', 'b3530000-0000-4000-8000-00000000000a', 'e3530000-0000-4000-8000-000000000002',
   'scheduled', true, '[]', null, now() + interval '2 days', now() + interval '2 days 30 minutes', 'video', null, null, null, null),
  ('f3530000-0000-4000-8000-000000000003', 'b3530000-0000-4000-8000-00000000000a', 'e3530000-0000-4000-8000-000000000003',
   'scheduled', false, '[]', null, now() + interval '2 days', now() + interval '2 days 30 minutes', 'call', null, null, null, null),
  ('f3530000-0000-4000-8000-000000000004', 'b3530000-0000-4000-8000-00000000000a', 'e3530000-0000-4000-8000-000000000004',
   'done', true, '[]', null, now() - interval '1 day', now() - interval '23 hours', 'video', 'seguir', now() - interval '20 hours', null, null),
  ('f3530000-0000-4000-8000-000000000006', 'b3530000-0000-4000-8000-00000000000a', 'e3530000-0000-4000-8000-000000000006',
   'cancelled', true, '[]', null, null, null, null, null, null, now() - interval '5 hours', 'client'),
  ('f3530000-0000-4000-8000-000000000007', 'b3530000-0000-4000-8000-00000000000b', 'e3530000-0000-4000-8000-000000000007',
   'scheduled', true, '[]', null, now() + interval '1 day', now() + interval '1 day 1 hour', 'office', null, null, null, null);

create temporary table res (name text primary key, payload jsonb);
grant select, insert on res to anon, authenticated, service_role;
create function pg_temp.owed(org uuid) returns jsonb language sql as $$
  select coalesce(jsonb_agg(o.contact_name order by o.contact_name), '[]'::jsonb)
  from public.lead_followups_owed(100) o where o.org_id = org;
$$;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into res select 'lima', pg_temp.owed('b3530000-0000-4000-8000-00000000000a');
insert into res select 'rocha', pg_temp.owed('b3530000-0000-4000-8000-00000000000b');
insert into res select 'davi_refused', public.one_lead_followup('e3530000-0000-4000-8000-000000000002', 'Oi, ainda posso te ajudar.');
reset role;

update public.client_meetings set status = 'done', outcome = 'seguir', decided_at = now(), updated_at = now()
where id = 'f3530000-0000-4000-8000-000000000002';

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into res select 'lima_after', pg_temp.owed('b3530000-0000-4000-8000-00000000000a');
reset role;

select is((select payload from res where name = 'lima'),
  '["Elisa Teste", "Fábio Teste", "Gabriel Teste", "Helena Teste"]'::jsonb,
  'no follow-up while ONE waits for a chosen time or a blocking meeting is booked; the rest are owed as before');
select is((select payload from res where name = 'rocha'), '["João Teste"]'::jsonb,
  'the other firm''s blocking meeting holds its own lead, and its other lead is owed');
select is((select payload ->> 'code' from res where name = 'davi_refused'), 'not_owed',
  'ONE does not write the follow-up to a lead whose blocking meeting is booked');
select is((select followups from public.wa_conversations where id = 'e3530000-0000-4000-8000-000000000002'), 0,
  'and nothing was counted for him');
select is((select payload from res where name = 'lima_after'),
  '["Davi Teste", "Elisa Teste", "Fábio Teste", "Gabriel Teste", "Helena Teste"]'::jsonb,
  'once the lawyer says to go on, the follow-up is owed again');
select ok(
  not has_function_privilege('authenticated', 'public.lead_followups_owed(integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.lead_followups_owed(integer)', 'EXECUTE'),
  'the rule stays the backend''s');

select * from finish();
rollback;
