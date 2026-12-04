begin;
create extension if not exists pgtap;
select plan(16);

-- ============================================================
-- "Como está o meu processo?" (0342). The worker that holds a conversation's turn reads, for the person whose phone
-- is the conversation's, what their own link shows of each open case: the stage in words, the case's lawyer, the
-- lawsuit's court and day of filing, the next hearing, the last movements in their words (since 0343 the code says
-- which the lawyer explains). A number of no client reads nothing; firm B's conversation with the same number reads only firm
-- B's case; nobody but the backend reads it, and only for the turn it holds. The conversation's instructions in
-- force read the facts, in the module's version published with them.
--
-- Every person, firm, number and lawsuit here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3420000-0000-4000-8000-000000000001', 'ana@souza-processo.invalid', 'Ana Souza'),
  ('a3420000-0000-4000-8000-000000000002', 'beto@rocha-processo.invalid', 'Beto Lima')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3420000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-processo', 'a3420000-0000-4000-8000-000000000001'),
  ('b3420000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-processo', 'a3420000-0000-4000-8000-000000000002');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3420000-0000-4000-8000-00000000000a', 'a3420000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3420000-0000-4000-8000-00000000000b', 'a3420000-0000-4000-8000-000000000002', 'owner', 'socio');
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3420000-0000-4000-8000-00000000000a', 'b3420000-0000-4000-8000-00000000000a', 'whatsapp', 'sessao-342-a', 'WhatsApp A', 'connected'),
  ('d3420000-0000-4000-8000-00000000000b', 'b3420000-0000-4000-8000-00000000000b', 'whatsapp', 'sessao-342-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3420000-0000-4000-8000-00000000000a', 'b3420000-0000-4000-8000-00000000000a', 'd3420000-0000-4000-8000-00000000000a', 'openwa', 'sessao-342-a', 'sessao-342-a', '5562900003421'),
  ('f3420000-0000-4000-8000-00000000000b', 'b3420000-0000-4000-8000-00000000000b', 'd3420000-0000-4000-8000-00000000000b', 'openwa', 'sessao-342-b', 'sessao-342-b', '5562900003422');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name, last_inbound_at, last_message_at, last_message_direction) values
  ('c3420000-0000-4000-8000-00000000000a', 'b3420000-0000-4000-8000-00000000000a', 'f3420000-0000-4000-8000-00000000000a', '5562999993421', 'Lúcia', now(), now(), 'in'),
  ('c3420000-0000-4000-8000-00000000001a', 'b3420000-0000-4000-8000-00000000000a', 'f3420000-0000-4000-8000-00000000000a', '5562999993499', 'Outra pessoa', now(), now(), 'in'),
  ('c3420000-0000-4000-8000-00000000000b', 'b3420000-0000-4000-8000-00000000000b', 'f3420000-0000-4000-8000-00000000000b', '5562999993421', 'Lúcia', now(), now(), 'in');
update public.wa_conversations set one_claimed_at = now(), one_claims = 1
where id in ('c3420000-0000-4000-8000-00000000000a', 'c3420000-0000-4000-8000-00000000001a', 'c3420000-0000-4000-8000-00000000000b');

create temporary table res (name text primary key, payload jsonb);
grant select, insert on res to anon, authenticated, service_role;

create function pg_temp.sign_in(who uuid, level text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', level)::text, true); $$;
create function pg_temp.as_backend() returns void language sql as
$$ select set_config('request.jwt.claims', '{"role":"service_role"}', true); $$;
create function pg_temp.got(name text, field text) returns text language sql as
$$ select payload ->> got.field from res where res.name = got.name; $$;

-- Firm A: Lúcia's case, a lawsuit filed 40 days ago, a hearing in six days, two movements, one a judgment.
select pg_temp.sign_in('a3420000-0000-4000-8000-000000000001');
set local role authenticated;
insert into res values ('case', public.create_case('b3420000-0000-4000-8000-00000000000a', 'delay', 'G3', date '2026-01-20',
  '{"full_name": "LUCIA TESTE ANDRADE", "birth_date": "1985-04-02", "phone": "5562999993421"}'::jsonb));
insert into res values ('go', public.save_proceeding(pg_temp.got('case', 'case_id')::uuid, null,
  jsonb_build_object('kind', 'juizado', 'court', 'TJGO', 'system', 'projudi', 'comarca', 'Goiânia', 'status', 'filed',
    'cnj', '5000401-61.2099.8.09.0051', 'filed_at', to_char(current_date - 40, 'YYYY-MM-DD')),
  array[pg_temp.got('case', 'party_id')::uuid]));
insert into res values ('hearing', public.save_hearing(null, pg_temp.got('go', 'proceeding_id')::uuid,
  jsonb_build_object('kind', 'conciliacao', 'mode', 'videoconferencia', 'day', to_char(current_date + 6, 'YYYY-MM-DD'),
    'time', '14:00', 'link', 'https://sala.invalid/342')));
reset role;
select pg_temp.sign_in('a3420000-0000-4000-8000-000000000002');
set local role authenticated;
insert into res values ('case_b', public.create_case('b3420000-0000-4000-8000-00000000000b', 'delay', 'AD', date '2026-01-20',
  '{"full_name": "LUCIA TESTE ANDRADE", "phone": "5562999993421"}'::jsonb));
reset role;

update public.cases set responsible_id = 'a3420000-0000-4000-8000-000000000001'
where id = pg_temp.got('case', 'case_id')::uuid;
insert into public.movements (org_id, case_id, proceeding_id, source, source_id, occurred_at, title) values
  ('b3420000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')::uuid, pg_temp.got('go', 'proceeding_id')::uuid,
   'projudi', '934200001', now() - interval '39 days', 'Processo Distribuído'),
  ('b3420000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')::uuid, pg_temp.got('go', 'proceeding_id')::uuid,
   'projudi', '934200002', now() - interval '2 days', 'Sentença de Procedência Parcial');

-- ---------- Only the backend reads it ----------

select pg_temp.sign_in('a3420000-0000-4000-8000-000000000001');
set local role authenticated;
select throws_ok(
  $$ select public.conversation_case_course('c3420000-0000-4000-8000-00000000000a', 1) $$,
  '42501', null, 'a person of the firm never reads it: the backend reads it for the turn it holds');
reset role;

-- ---------- What Lúcia's link shows ----------

select pg_temp.as_backend();
set local role service_role;
insert into res values ('course', public.conversation_case_course('c3420000-0000-4000-8000-00000000000a', 1));
insert into res select 'facts', payload #> '{cases,0,o_que_o_link_mostra}' from res where name = 'course';
insert into res select 'lawsuit', payload #> '{processos,0}' from res where name = 'facts';

select is(jsonb_array_length((select payload -> 'cases' from res where name = 'course')), 1,
  'the case of the person whose phone is the conversation''s');
select is((select (payload #>> '{cases,0,numero}')::integer from res where name = 'course'),
  (select seq from public.cases where id = pg_temp.got('case', 'case_id')::uuid), 'by the case''s number');
select is(pg_temp.got('facts', 'advogado'), 'Ana Souza', 'with the case''s lawyer by name');
select ok(pg_temp.got('facts', 'etapa') is not null, 'and the stage of the case in words');
select is(pg_temp.got('lawsuit', 'tribunal'), 'TJGO', 'the lawsuit''s court');
select is(pg_temp.got('lawsuit', 'distribuido_em'), to_char(current_date - 40, 'DD/MM/YYYY'), 'the day it was filed');
select is((select payload #>> '{proxima_audiencia,tipo}' from res where name = 'lawsuit'), 'audiência de conciliação',
  'the next hearing, in words');
select is((select payload #>> '{proxima_audiencia,quando}' from res where name = 'lawsuit'),
  to_char(current_date + 6, 'DD/MM/YYYY') || ' às 14:00', 'on its day and hour');
select is((select payload #>> '{movimentacoes,1,titulo}' from res where name = 'lawsuit'), 'Processo Distribuído',
  'a movement as the court wrote it');
-- Since 0343 the code says which movement the lawyer explains (movimento-advogado-v1 of @flyee/rules/outcome), before
-- the model reads it: the database gives each in its words, as the client's link shows them.
select is((select payload #>> '{movimentacoes,0,titulo}' from res where name = 'lawsuit'),
  'Sentença de Procedência Parcial', 'a judgment in its words, which the code tells only as a decision the lawyer explains');
select ok(not ((select payload from res where name = 'lawsuit') ? 'vara'),
  'never the unit, which the link does not show (0343)');

-- ---------- Nobody else's ----------

select is(public.conversation_case_course('c3420000-0000-4000-8000-00000000001a', 1) -> 'cases', '[]'::jsonb,
  'a number of no client reads no case');
select is(public.conversation_case_course('c3420000-0000-4000-8000-00000000000a', 7) ->> 'code', 'not_working',
  'nor a turn the worker does not hold');
select is(
  (select array_agg((c ->> 'numero')::integer) from jsonb_array_elements(
     public.conversation_case_course('c3420000-0000-4000-8000-00000000000b', 1) -> 'cases') c),
  array[(select seq from public.cases where id = pg_temp.got('case_b', 'case_id')::uuid)],
  'firm B''s conversation with the same number reads only firm B''s case');
reset role;

-- ---------- The instructions in force read the facts ----------

select ok(
  (select strpos(v.system_prompt, 'o_que_o_link_mostra') > 0
   from public.prompt_versions v where v.task = 'atendimento.conversa' and v.is_active)
  and (select (latest.manifest #>> '{prompts,atendimento.conversa}')::integer
       from public.module_versions latest
       where latest.module = 'direito-do-passageiro' and latest.status = 'published'
       order by latest.version desc limit 1)
      = (select v.version from public.prompt_versions v where v.task = 'atendimento.conversa' and v.is_active),
  'the conversation''s instructions in force read the facts, in the module''s latest published version');

select * from finish();
rollback;
