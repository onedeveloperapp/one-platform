begin;
create extension if not exists pgtap;
select plan(12);

-- ============================================================
-- The attendance screen's "Esperando você" (0345): what `firm_inbox` lists and counts there is what `wa_team_owes`
-- (0332) says waits for a person of the firm, the same number and the same order as the bell's list
-- (`firm_team_waits`), the conversation passed to who reads first. Each firm reads its own and never another firm's.
--
-- Every person, firm, number and name here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3430000-0000-4000-8000-000000000001', 'bia@nunes-espera.invalid', 'Bia Nunes'),
  ('a3430000-0000-4000-8000-000000000002', 'davi@nunes-espera.invalid', 'Davi Reis'),
  ('a3430000-0000-4000-8000-000000000003', 'edu@teles-espera.invalid', 'Edu Teles')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3430000-0000-4000-8000-00000000000a', 'Nunes Advocacia', 'nunes-espera', 'a3430000-0000-4000-8000-000000000001'),
  ('b3430000-0000-4000-8000-00000000000b', 'Teles Advogados', 'teles-espera', 'a3430000-0000-4000-8000-000000000003');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3430000-0000-4000-8000-00000000000a', 'a3430000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3430000-0000-4000-8000-00000000000a', 'a3430000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3430000-0000-4000-8000-00000000000b', 'a3430000-0000-4000-8000-000000000003', 'owner', 'socio');

insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3430000-0000-4000-8000-00000000000a', 'b3430000-0000-4000-8000-00000000000a', 'whatsapp', 'sessao-343-a', 'WhatsApp A', 'connected'),
  ('d3430000-0000-4000-8000-00000000000b', 'b3430000-0000-4000-8000-00000000000b', 'whatsapp', 'sessao-343-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3430000-0000-4000-8000-00000000000a', 'b3430000-0000-4000-8000-00000000000a', 'd3430000-0000-4000-8000-00000000000a', 'meta', 'numero-343-a', 'conta-343-a', '5562900003431'),
  ('f3430000-0000-4000-8000-00000000000b', 'b3430000-0000-4000-8000-00000000000b', 'd3430000-0000-4000-8000-00000000000b', 'meta', 'numero-343-b', 'conta-343-b', '5562900003432');
-- 1 to 4 are Nunes', 5 is Teles'.
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name)
select ('c3430000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       case when n = 5 then 'b3430000-0000-4000-8000-00000000000b' else 'b3430000-0000-4000-8000-00000000000a' end::uuid,
       case when n = 5 then 'f3430000-0000-4000-8000-00000000000b' else 'f3430000-0000-4000-8000-00000000000a' end::uuid,
       '55629999934' || lpad(n::text, 2, '0'), 'Contato ' || n
from generate_series(1, 5) as n;

create function pg_temp.conv(n integer) returns uuid language sql as
$$ select ('c3430000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid; $$;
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
-- The conversation's ids a view of `firm_inbox` lists, in its order; and the bell's, in its order.
create function pg_temp.inbox(org uuid, view text) returns uuid[] language sql as $$
  select array(select jsonb_array_elements_text(public.firm_inbox(org, view) -> 'ids')::uuid);
$$;
create function pg_temp.bell(org uuid) returns uuid[] language sql as $$
  select array(select (item ->> 'conversation_id')::uuid
               from jsonb_array_elements(public.firm_team_waits(org) -> 'items') with ordinality as i (item, pos)
               order by pos);
$$;

-- 1: the client writes and ONE answers. 2: ONE calls a person, nobody answers yet. 3: the client writes, and ONE's
-- answer waits for a person's "Enviar". 5: Teles' client, and ONE calls a person there.
select pg_temp.said(1, 'in', pg_temp.t(0));
select pg_temp.said(1, 'out', pg_temp.t(30));
select pg_temp.called(2, pg_temp.t(100));
select pg_temp.said(3, 'in', pg_temp.t(150));
insert into public.ai_runs (id, org_id, task, prompt_version_id, provider, model, input_hash, status, output, finished_at,
                            subject_type, subject_id)
select 'e3430000-0000-4000-8000-0000000000f3', 'b3430000-0000-4000-8000-00000000000a', 'atendimento.conversa', v.id,
       v.provider, v.model, repeat('b', 64), 'succeeded', '{"resposta": "Boa tarde"}'::jsonb, now(), 'wa_conversation',
       'c3430000-0000-4000-8000-000000000003'
from public.prompt_versions v where v.task = 'atendimento.conversa' and v.is_active;
insert into public.approvals (org_id, run_id, task, approver_functions, created_at) values
  ('b3430000-0000-4000-8000-00000000000a', 'e3430000-0000-4000-8000-0000000000f3', 'atendimento.conversa',
   array['socio']::public.firm_function[], pg_temp.t(160));
select pg_temp.called(5, pg_temp.t(50));

-- ---------- Nunes, as its partner ----------

select set_config('request.jwt.claims', '{"sub":"a3430000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);

select is((public.firm_inbox('b3430000-0000-4000-8000-00000000000a') -> 'counts' ->> 'esperando-voce')::integer, 2,
  'Esperando você counts who ONE called and the answer of ONE that waits for Enviar');
select is((public.firm_inbox('b3430000-0000-4000-8000-00000000000a') -> 'counts' ->> 'esperando-voce')::integer,
  (public.firm_team_waits('b3430000-0000-4000-8000-00000000000a') ->> 'total')::integer,
  'the screen says the number the bell and the Hoje say');
select is(pg_temp.inbox('b3430000-0000-4000-8000-00000000000a', 'esperando-voce'),
  array['c3430000-0000-4000-8000-000000000002', 'c3430000-0000-4000-8000-000000000003']::uuid[],
  'the longest wait first: the call before the answer that waits');
select is(pg_temp.inbox('b3430000-0000-4000-8000-00000000000a', 'esperando-voce'),
  pg_temp.bell('b3430000-0000-4000-8000-00000000000a'),
  'in the order the bell lists them');
select ok(not ('c3430000-0000-4000-8000-000000000001'::uuid = any (pg_temp.inbox('b3430000-0000-4000-8000-00000000000a', 'esperando-voce')))
  and 'c3430000-0000-4000-8000-000000000001'::uuid = any (pg_temp.inbox('b3430000-0000-4000-8000-00000000000a', 'com-one')),
  'what ONE answered alone stays with ONE');
select is((public.firm_inbox('b3430000-0000-4000-8000-00000000000a') -> 'counts' ->> 'resposta')::integer, 1,
  'the answer that waits is still counted in its own view');

-- 4: a conversation passed to the partner, where the client writes later than the others.
update public.wa_conversations set agent = 'person', assigned_to = 'a3430000-0000-4000-8000-000000000001'
where id = pg_temp.conv(4);
select pg_temp.said(4, 'in', pg_temp.t(300));

select is(pg_temp.inbox('b3430000-0000-4000-8000-00000000000a', 'esperando-voce'),
  array['c3430000-0000-4000-8000-000000000004', 'c3430000-0000-4000-8000-000000000002',
        'c3430000-0000-4000-8000-000000000003']::uuid[],
  'what was passed to who reads comes first, then the longest wait');
select is((public.firm_inbox('b3430000-0000-4000-8000-00000000000a') -> 'counts' ->> 'esperando-voce')::integer,
  (public.firm_team_waits('b3430000-0000-4000-8000-00000000000a') ->> 'total')::integer,
  'and the count stays the bell''s');

-- The partner answers 2: it leaves both lists.
select pg_temp.said(2, 'out', pg_temp.t(400), 'a3430000-0000-4000-8000-000000000001');

select is(pg_temp.inbox('b3430000-0000-4000-8000-00000000000a', 'esperando-voce'),
  array['c3430000-0000-4000-8000-000000000004', 'c3430000-0000-4000-8000-000000000003']::uuid[],
  'a conversation answered by a person no longer waits');
select is((public.firm_team_waits('b3430000-0000-4000-8000-00000000000a') ->> 'total')::integer, 2,
  'nor on the bell');

-- ---------- Teles reads its own ----------

select set_config('request.jwt.claims', '{"sub":"a3430000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);

select is(pg_temp.inbox('b3430000-0000-4000-8000-00000000000b', 'esperando-voce'),
  array['c3430000-0000-4000-8000-000000000005']::uuid[],
  'another firm lists only its own conversation that waits');
select throws_ok(
  $$ select public.firm_inbox('b3430000-0000-4000-8000-00000000000a', 'esperando-voce') $$,
  '42501', 'not_authorized', 'and never another firm''s');

select * from finish();
rollback;
