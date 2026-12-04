begin;
create extension if not exists pgtap;
select plan(31);

-- ============================================================
-- What a review of M7's round 3 found (0343). What a client's link shows is read for every person the conversation's
-- number is of in a case (two claimants with one phone: both their lawsuits), each movement in its own words (the
-- code says which the lawyer explains), the hearing's place, never the unit; the case's lawyer is named only while a
-- lawyer or a partner of the firm, and the backend is told who to warn. A colleague moves within an area's list, never
-- another firm's. The referrals are counted whole, for the firm's people only. The test phone asks the second factor
-- of who manages the attendant and holds a firm to its runs of the hour, firm B's apart.
--
-- Every person, firm, number and lawsuit here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3430000-0000-4000-8000-000000000001', 'ana@souza-revisao.invalid', 'Ana Souza'),
  ('a3430000-0000-4000-8000-000000000002', 'caio@rocha-revisao.invalid', 'Caio Rocha'),
  ('a3430000-0000-4000-8000-000000000003', 'bia@souza-revisao.invalid', 'Bia Lima'),
  ('a3430000-0000-4000-8000-000000000004', 'davi@souza-revisao.invalid', 'Davi Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3430000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-revisao', 'a3430000-0000-4000-8000-000000000001'),
  ('b3430000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-revisao', 'a3430000-0000-4000-8000-000000000002');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3430000-0000-4000-8000-00000000000a', 'a3430000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3430000-0000-4000-8000-00000000000a', 'a3430000-0000-4000-8000-000000000003', 'member', 'atendimento'),
  ('b3430000-0000-4000-8000-00000000000a', 'a3430000-0000-4000-8000-000000000004', 'member', 'advogado'),
  ('b3430000-0000-4000-8000-00000000000b', 'a3430000-0000-4000-8000-000000000002', 'owner', 'socio');
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3430000-0000-4000-8000-00000000000a', 'b3430000-0000-4000-8000-00000000000a', 'whatsapp', 'sessao-343-a', 'WhatsApp A', 'connected'),
  ('d3430000-0000-4000-8000-00000000000b', 'b3430000-0000-4000-8000-00000000000b', 'whatsapp', 'sessao-343-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3430000-0000-4000-8000-00000000000a', 'b3430000-0000-4000-8000-00000000000a', 'd3430000-0000-4000-8000-00000000000a', 'openwa', 'sessao-343-a', 'sessao-343-a', '5562900003431'),
  ('f3430000-0000-4000-8000-00000000000b', 'b3430000-0000-4000-8000-00000000000b', 'd3430000-0000-4000-8000-00000000000b', 'openwa', 'sessao-343-b', 'sessao-343-b', '5562900003432');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name, last_inbound_at, last_message_at, last_message_direction) values
  ('c3430000-0000-4000-8000-00000000000a', 'b3430000-0000-4000-8000-00000000000a', 'f3430000-0000-4000-8000-00000000000a', '5562999993431', 'Lúcia', now(), now(), 'in'),
  ('c3430000-0000-4000-8000-00000000000b', 'b3430000-0000-4000-8000-00000000000b', 'f3430000-0000-4000-8000-00000000000b', '5562999993431', 'Lúcia', now(), now(), 'in');
update public.wa_conversations set one_claimed_at = now(), one_claims = 1
where id in ('c3430000-0000-4000-8000-00000000000a', 'c3430000-0000-4000-8000-00000000000b');

create temporary table res (name text primary key, payload jsonb);
grant select, insert, update on res to anon, authenticated, service_role;
create temporary table colleague (key text primary key, id uuid);
grant all on colleague to authenticated, service_role;

create function pg_temp.sign_in(who uuid, level text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', level)::text, true); $$;
create function pg_temp.as_backend() returns void language sql as
$$ select set_config('request.jwt.claims', '{"role":"service_role"}', true); $$;
create function pg_temp.got(name text, field text) returns text language sql as
$$ select payload ->> got.field from res where res.name = got.name; $$;
create function pg_temp.course() returns jsonb language sql as
$$ select public.conversation_case_course('c3430000-0000-4000-8000-00000000000a', 1) #> '{cases,0}'; $$;
create function pg_temp.criminal() returns text[] language sql as
$$ select array_agg(c.name order by c.position, c.created_at, c.id)
   from public.firm_colleagues c join public.firm_colleague_areas a on a.colleague_id = c.id and a.law_area = 'criminal'
   where c.org_id = 'b3430000-0000-4000-8000-00000000000a' and c.removed_at is null; $$;
create function pg_temp.familia() returns text[] language sql as
$$ select array_agg(c.name order by c.position, c.created_at, c.id)
   from public.firm_colleagues c join public.firm_colleague_areas a on a.colleague_id = c.id and a.law_area = 'familia'
   where c.org_id = 'b3430000-0000-4000-8000-00000000000a' and c.removed_at is null; $$;

-- Firm A: Lúcia's case; Marcos, on Lúcia's phone, is a claimant of it too, in a lawsuit of his own.
select pg_temp.sign_in('a3430000-0000-4000-8000-000000000001');
set local role authenticated;
insert into res values ('case', public.create_case('b3430000-0000-4000-8000-00000000000a', 'delay', 'G3', date '2026-01-20',
  '{"full_name": "LUCIA TESTE ANDRADE", "birth_date": "1985-04-02", "phone": "5562999993431"}'::jsonb));
insert into res values ('go', public.save_proceeding(pg_temp.got('case', 'case_id')::uuid, null,
  jsonb_build_object('kind', 'juizado', 'court', 'TJGO', 'system', 'projudi', 'comarca', 'Goiânia', 'status', 'filed',
    'cnj', '5000431-96.2099.8.09.0051', 'filed_at', to_char(current_date - 40, 'YYYY-MM-DD')),
  array[pg_temp.got('case', 'party_id')::uuid]));
insert into res values ('hearing', public.save_hearing(null, pg_temp.got('go', 'proceeding_id')::uuid,
  jsonb_build_object('kind', 'conciliacao', 'mode', 'videoconferencia', 'day', to_char(current_date + 6, 'YYYY-MM-DD'),
    'time', '14:00', 'link', 'https://sala.invalid/343')));
reset role;

insert into public.people (id, org_id, full_name, phone) values
  ('e3430000-0000-4000-8000-000000000002', 'b3430000-0000-4000-8000-00000000000a', 'MARCOS TESTE ANDRADE', '5562999993431');
insert into public.case_parties (id, org_id, case_id, person_id, role) values
  ('e3430000-0000-4000-8000-000000000012', 'b3430000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')::uuid,
   'e3430000-0000-4000-8000-000000000002', 'claimant');

select pg_temp.sign_in('a3430000-0000-4000-8000-000000000001');
set local role authenticated;
insert into res values ('go2', public.save_proceeding(pg_temp.got('case', 'case_id')::uuid, null,
  jsonb_build_object('kind', 'juizado', 'court', 'TJGO', 'system', 'projudi', 'comarca', 'Goiânia', 'status', 'filed',
    'cnj', '5000432-81.2099.8.09.0051', 'filed_at', to_char(current_date - 10, 'YYYY-MM-DD')),
  array['e3430000-0000-4000-8000-000000000012'::uuid]));
reset role;
select pg_temp.sign_in('a3430000-0000-4000-8000-000000000002');
set local role authenticated;
insert into res values ('case_b', public.create_case('b3430000-0000-4000-8000-00000000000b', 'delay', 'AD', date '2026-01-20',
  '{"full_name": "LUCIA TESTE ANDRADE", "phone": "5562999993431"}'::jsonb));
reset role;

update public.hearings set place = 'Fórum Cível de Goiânia, sala 4'
where proceeding_id = pg_temp.got('go', 'proceeding_id')::uuid;
update public.cases set responsible_id = 'a3430000-0000-4000-8000-000000000003'
where id = pg_temp.got('case', 'case_id')::uuid;
insert into public.movements (org_id, case_id, proceeding_id, source, source_id, occurred_at, title) values
  ('b3430000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')::uuid, pg_temp.got('go', 'proceeding_id')::uuid,
   'projudi', '934300001', now() - interval '2 days', 'Acórdão'),
  ('b3430000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')::uuid, pg_temp.got('go2', 'proceeding_id')::uuid,
   'projudi', '934300002', now() - interval '9 days', 'Processo Distribuído');

-- ---------- The old shapes are gone ----------

select has_function('public', 'case_course_facts', array['uuid', 'uuid[]'], 'the facts read every person of the number');
select is(
  public.case_course_facts(pg_temp.got('case', 'case_id')::uuid, 'e3430000-0000-4000-8000-000000000002'::uuid),
  public.case_course_facts(pg_temp.got('case', 'case_id')::uuid, array['e3430000-0000-4000-8000-000000000002'::uuid]),
  'and the form of one person, kept for 0344 on a new database, reads as the list of one');
select hasnt_function('public', 'move_firm_colleague', array['uuid', 'uuid', 'text'],
  'a colleague no longer moves without the area of the list drawn');

-- ---------- What the link shows, for every person of the number ----------

select pg_temp.as_backend();
set local role service_role;
insert into res values ('course', pg_temp.course());
select is(jsonb_array_length(public.conversation_case_course('c3430000-0000-4000-8000-00000000000a', 1) -> 'cases'), 1,
  'two claimants with one phone are one case');
select is(
  (select array_agg(p ->> 'numero' order by p ->> 'numero') from jsonb_array_elements(
     (select payload #> '{o_que_o_link_mostra,processos}' from res where name = 'course')) p),
  array['50004319620998090051', '50004328120998090051'],
  'with the lawsuits of both: none is lost to the other');
select is(
  (select payload #>> '{o_que_o_link_mostra,processos,1,movimentacoes,0,titulo}' from res where name = 'course'),
  'Acórdão', 'each movement in its own words: the code says which the lawyer explains');
select ok(
  not exists (
    select 1 from jsonb_array_elements((select payload #> '{o_que_o_link_mostra,processos}' from res where name = 'course')) p
    where p ? 'vara' or exists (select 1 from jsonb_array_elements(p -> 'movimentacoes') m where m ? 'o_que' or m ? 'decisao')),
  'never the unit, which the link does not show, nor a decision decided by the database');
select is(
  (select payload #>> '{o_que_o_link_mostra,processos,1,proxima_audiencia,onde}' from res where name = 'course'),
  'Fórum Cível de Goiânia, sala 4', 'the hearing''s place, as the link says it');
select is(
  (select array[payload #>> '{o_que_o_link_mostra,advogado}', payload ->> 'responsavel'] from res where name = 'course'),
  array[null, null]::text[], 'a case in the hands of who attends names no lawyer, and warns none');
reset role;

update public.cases set responsible_id = 'a3430000-0000-4000-8000-000000000004'
where id = pg_temp.got('case', 'case_id')::uuid;
select pg_temp.as_backend();
set local role service_role;
select is(
  (select array[c #>> '{o_que_o_link_mostra,advogado}', c ->> 'responsavel'] from pg_temp.course() c),
  array['Davi Prado', 'a3430000-0000-4000-8000-000000000004'], 'a lawyer of the firm is named, and is the one warned');
reset role;

delete from public.memberships
where org_id = 'b3430000-0000-4000-8000-00000000000a' and user_id = 'a3430000-0000-4000-8000-000000000004';
select pg_temp.as_backend();
set local role service_role;
select is(
  (select array[c #>> '{o_que_o_link_mostra,advogado}', c ->> 'responsavel'] from pg_temp.course() c),
  array[null, null]::text[], 'a lawyer who left the firm is neither named nor warned');
select is(
  (select array_agg((c ->> 'numero')::integer) from jsonb_array_elements(
     public.conversation_case_course('c3430000-0000-4000-8000-00000000000b', 1) -> 'cases') c),
  array[(select seq from public.cases where id = pg_temp.got('case_b', 'case_id')::uuid)],
  'firm B''s conversation with the same number reads only firm B''s case');
reset role;

select pg_temp.sign_in('a3430000-0000-4000-8000-000000000001');
set local role authenticated;
select is(
  jsonb_array_length(public.attendant_test_case('b3430000-0000-4000-8000-00000000000a', pg_temp.got('case', 'case_id')::uuid)
    #> '{o_que_o_link_mostra,processos}'),
  1, 'the test phone still plays the case''s first client, with their own lawsuit');

-- ---------- A colleague moves within an area's list ----------

insert into colleague
select 'renata', (public.save_firm_colleague('b3430000-0000-4000-8000-00000000000a', null, jsonb_build_object(
  'name', 'Renata Lins', 'oab', 'GO 99.401', 'city', 'Goiânia', 'phone', '62900000401',
  'areas', jsonb_build_array('criminal', 'familia'), 'aware', true)) ->> 'id')::uuid;
insert into colleague
select 'tiago', (public.save_firm_colleague('b3430000-0000-4000-8000-00000000000a', null, jsonb_build_object(
  'name', 'Tiago Moreira', 'oab', 'GO 99.402', 'city', 'Anápolis', 'phone', '62900000402',
  'areas', jsonb_build_array('familia'), 'aware', true)) ->> 'id')::uuid;
insert into colleague
select 'silvia', (public.save_firm_colleague('b3430000-0000-4000-8000-00000000000a', null, jsonb_build_object(
  'name', 'Sílvia Prates', 'oab', 'GO 99.403', 'city', 'Goiânia', 'phone', '62900000403',
  'areas', jsonb_build_array('criminal'), 'aware', true)) ->> 'id')::uuid;
select is(pg_temp.criminal(), array['Renata Lins', 'Sílvia Prates'], 'the criminal list, in the firm''s order');

select is(
  public.move_firm_colleague('b3430000-0000-4000-8000-00000000000a', (select id from colleague where key = 'silvia'), 'up', 'criminal') ->> 'code',
  'moved', 'a colleague moves up the list of an area');
select is(pg_temp.criminal(), array['Sílvia Prates', 'Renata Lins'],
  'past the colleague above them in that area, though another area''s colleague sits between them');
select is(pg_temp.familia(), array['Renata Lins', 'Tiago Moreira'], 'and the other area''s list keeps its order');
select is(
  public.move_firm_colleague('b3430000-0000-4000-8000-00000000000a', (select id from colleague where key = 'renata'), 'down', 'familia') ->> 'code',
  'moved', 'a colleague moves down the list of an area');
select is(array[pg_temp.familia(), pg_temp.criminal()], array[array['Tiago Moreira', 'Renata Lins'], array['Sílvia Prates', 'Renata Lins']],
  'below the one under them there, the list of their other area as it was');
select is(
  public.move_firm_colleague('b3430000-0000-4000-8000-00000000000a', (select id from colleague where key = 'silvia'), 'up', 'criminal') ->> 'code',
  'unchanged', 'the first of an area goes no higher');
select is(
  public.move_firm_colleague('b3430000-0000-4000-8000-00000000000a', (select id from colleague where key = 'tiago'), 'up', 'criminal') ->> 'code',
  'not_found', 'a colleague moves only in a list they are in');
select is(
  public.move_firm_colleague('b3430000-0000-4000-8000-00000000000a', (select id from colleague where key = 'tiago'), 'up') ->> 'code',
  'moved', 'with no area, along the firm''s whole list');
reset role;

select pg_temp.sign_in('a3430000-0000-4000-8000-000000000002');
set local role authenticated;
select is(
  public.move_firm_colleague('b3430000-0000-4000-8000-00000000000b', (select id from colleague where key = 'renata'), 'down', 'criminal') ->> 'code',
  'not_found', 'firm B never moves firm A''s colleague');
reset role;

-- ---------- The referrals, counted whole ----------

insert into public.firm_referrals (org_id, conversation_id, colleague_id, law_area, colleague_name, colleague_oab, chosen_by)
select 'b3430000-0000-4000-8000-00000000000a', 'c3430000-0000-4000-8000-00000000000a', c.id, r.area, c.name, 'OAB/GO 99.4', 'first'
from (values ('renata', 'familia'), ('renata', 'criminal'), ('silvia', 'criminal')) as r (key, area)
join colleague k on k.key = r.key
join public.firm_colleagues c on c.id = k.id;

select pg_temp.sign_in('a3430000-0000-4000-8000-000000000003');
set local role authenticated;
select is(
  (select array_agg(c.name || ':' || r.referrals order by c.name)
   from public.firm_colleague_referrals('b3430000-0000-4000-8000-00000000000a') r
   join public.firm_colleagues c on c.id = r.colleague_id),
  array['Renata Lins:2', 'Sílvia Prates:1'], 'anybody of the firm reads how many referrals each colleague had');
reset role;
select pg_temp.sign_in('a3430000-0000-4000-8000-000000000002');
set local role authenticated;
select throws_ok(
  $$ select * from public.firm_colleague_referrals('b3430000-0000-4000-8000-00000000000a') $$,
  '42501', null, 'firm B reads none of firm A''s');
reset role;

-- ---------- The test phone's gate ----------

select is(public.wa_setting('attendant_test_runs_per_hour'), '120'::jsonb, 'a firm runs the test phone 120 times an hour');

select pg_temp.sign_in('a3430000-0000-4000-8000-000000000001');
set local role authenticated;
select is(public.attendant_test_gate('b3430000-0000-4000-8000-00000000000a') ->> 'ok', 'true',
  'a partner with the second factor runs the test phone');
reset role;
select pg_temp.sign_in('a3430000-0000-4000-8000-000000000001', 'aal1');
set local role authenticated;
select throws_like($$ select public.attendant_test_gate('b3430000-0000-4000-8000-00000000000a') $$,
  '%second_factor_required%', 'never without the second factor: it spends the firm''s AI');
reset role;
select pg_temp.sign_in('a3430000-0000-4000-8000-000000000003');
set local role authenticated;
select throws_like($$ select public.attendant_test_gate('b3430000-0000-4000-8000-00000000000a') $$,
  '%not_authorized%', 'nor by who attends, who does not manage the attendant');
reset role;

update public.platform_settings set value = value || '{"attendant_test_runs_per_hour": 1}'::jsonb where key = 'whatsapp';
insert into public.ai_runs (id, org_id, task, prompt_version_id, provider, model, input_hash, status, output, finished_at, subject_type, subject_id)
select 'e3430000-0000-4000-8000-000000000031', 'b3430000-0000-4000-8000-00000000000a', 'atendimento.conversa', v.id, v.provider, v.model,
       repeat('a', 64), 'succeeded', '{"resposta": "teste"}'::jsonb, now(), 'attendant_test', 'b3430000-0000-4000-8000-00000000000a'
from public.prompt_versions v where v.task = 'atendimento.conversa' and v.is_active;

select pg_temp.sign_in('a3430000-0000-4000-8000-000000000001');
set local role authenticated;
select is(public.attendant_test_gate('b3430000-0000-4000-8000-00000000000a') ->> 'code', 'too_many',
  'a firm past its runs of the hour waits');
reset role;
select pg_temp.sign_in('a3430000-0000-4000-8000-000000000002');
set local role authenticated;
select is(public.attendant_test_gate('b3430000-0000-4000-8000-00000000000b') ->> 'ok', 'true',
  'and firm B''s runs are its own');
reset role;

select * from finish();
rollback;
