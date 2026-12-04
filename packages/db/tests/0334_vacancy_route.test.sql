begin;
create extension if not exists pgtap;
select plan(14);

-- ============================================================
-- Who writes about an open vacancy goes to its selection (0334). The backend keeps the way of a vacancy, the one
-- question of which and the doubt after it on the conversation's record, with the vacancy kept in the routing's state
-- for the résumé sent next; a way that is none is still refused, and firm B's conversation is untouched. The second
-- version of the task that reads the subject is the one in force, reads the subject "vaga" and the vacancy's key
-- without asking either of a model's old answers, and keeps the first one's model; the firm says its own words of the
-- two new messages, the question of which with the vacancies it names.
--
-- Every person, firm, number and name here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3340000-0000-4000-8000-000000000001', 'ana@souza-vagas.invalid', 'Ana Souza'),
  ('a3340000-0000-4000-8000-000000000002', 'caio@rocha-vagas.invalid', 'Caio Rocha')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3340000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-vagas', 'a3340000-0000-4000-8000-000000000001'),
  ('b3340000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-vagas', 'a3340000-0000-4000-8000-000000000002');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3340000-0000-4000-8000-00000000000a', 'a3340000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3340000-0000-4000-8000-00000000000b', 'a3340000-0000-4000-8000-000000000002', 'owner', 'socio');
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3340000-0000-4000-8000-00000000000a', 'b3340000-0000-4000-8000-00000000000a', 'whatsapp', 'sessao-334-a', 'WhatsApp A', 'connected'),
  ('d3340000-0000-4000-8000-00000000000b', 'b3340000-0000-4000-8000-00000000000b', 'whatsapp', 'sessao-334-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3340000-0000-4000-8000-00000000000a', 'b3340000-0000-4000-8000-00000000000a', 'd3340000-0000-4000-8000-00000000000a', 'openwa', 'sessao-334-a', 'sessao-334-a', '5562900003341'),
  ('f3340000-0000-4000-8000-00000000000b', 'b3340000-0000-4000-8000-00000000000b', 'd3340000-0000-4000-8000-00000000000b', 'openwa', 'sessao-334-b', 'sessao-334-b', '5562900003342');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name, last_inbound_at, last_message_at, last_message_direction) values
  ('c3340000-0000-4000-8000-00000000000a', 'b3340000-0000-4000-8000-00000000000a', 'f3340000-0000-4000-8000-00000000000a', '5562999993341', 'Contato A', now(), now(), 'in'),
  ('c3340000-0000-4000-8000-00000000000b', 'b3340000-0000-4000-8000-00000000000b', 'f3340000-0000-4000-8000-00000000000b', '5562999993342', 'Contato B', now(), now(), 'in');
-- The backend holds both, as its claim of a turn does.
update public.wa_conversations set one_claimed_at = now(), one_claims = 1
where id in ('c3340000-0000-4000-8000-00000000000a', 'c3340000-0000-4000-8000-00000000000b');

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

-- ---------- The ways of a vacancy ----------

select is(
  public.record_conversation_route('c3340000-0000-4000-8000-00000000000a', 1, '{"asked": "vaga"}', 'vacancy_ask') ->> 'code',
  'kept', 'the backend keeps that ONE asked which vacancy'
);
select is(
  public.record_conversation_route('c3340000-0000-4000-8000-00000000000a', 1,
    '{"vacancy": "e3340000-0000-4000-8000-00000000000a"}', 'vacancy', 'Estagiário') ->> 'code',
  'kept', 'and the vacancy whose selection the person went to'
);
select is(
  public.record_conversation_route('c3340000-0000-4000-8000-00000000000a', 1, '{}', 'vacancy_unsure') ->> 'code',
  'kept', 'and the doubt after the question'
);
select is(
  (select route from public.wa_conversations where id = 'c3340000-0000-4000-8000-00000000000a'),
  '{"asked": "vaga", "vacancy": "e3340000-0000-4000-8000-00000000000a"}'::jsonb,
  'the vacancy kept in the routing''s state, for the résumé sent next'
);
select is(
  (select array_agg(e.data ->> 'way' || ':' || coalesce(e.data ->> 'area', '') order by e.data ->> 'way')
   from public.wa_conversation_events e
   where e.conversation_id = 'c3340000-0000-4000-8000-00000000000a' and e.kind = 'routed'),
  array['vacancy:Estagiário', 'vacancy_ask:', 'vacancy_unsure:'], 'each way on the conversation''s record, the vacancy''s title with it'
);
select is(
  public.record_conversation_route('c3340000-0000-4000-8000-00000000000a', 1, '{}', 'vaga') ->> 'code',
  'invalid_route', 'a way that is none is still refused'
);
select is(
  (select array[route::text, agent::text] from public.wa_conversations where id = 'c3340000-0000-4000-8000-00000000000b'),
  array['{}', 'one'], 'firm B''s conversation is untouched'
);

reset role;

select ok(
  not has_function_privilege('authenticated', 'public.record_conversation_route(uuid, integer, jsonb, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.record_conversation_route(uuid, integer, jsonb, text, text)', 'execute'),
  'nobody but the backend keeps the routing'
);

-- ---------- What the routing reads ----------

select is(
  (select count(*)::integer from public.prompt_versions where task = 'atendimento.assunto' and is_active),
  1, 'one version of the task that reads the subject in force'
);
select ok(
  (select output_schema #> '{properties,assunto,enum}' ? 'vaga' and output_schema #> '{properties,vaga}' is not null
   from public.prompt_versions where task = 'atendimento.assunto' and is_active),
  'the one in force reads the subject "vaga" and the vacancy''s key'
);
select ok(
  (select not (output_schema -> 'required') ? 'vaga' from public.prompt_versions where task = 'atendimento.assunto' and is_active),
  'without asking the vacancy of every answer'
);
select is(
  (select model from public.prompt_versions where task = 'atendimento.assunto' and is_active),
  (select model from public.prompt_versions where task = 'atendimento.assunto' and version = 1),
  'with the first version''s model'
);
select is(
  (select array_agg(key order by position) from public.one_messages where key in ('vacancy_received', 'vacancy_which')),
  array['vacancy_received', 'vacancy_which'], 'the firm says its own words of the two new messages'
);
select is(
  (select required from public.one_messages where key = 'vacancy_which'),
  array['vagas'], 'the question of which names the vacancies'
);

select * from finish();
rollback;
