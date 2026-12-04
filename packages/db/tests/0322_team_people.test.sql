begin;
create extension if not exists pgtap;
select plan(30);

-- ============================================================
-- The team as people (0322). Firm Souza (Lia, owner and partner; Rafa,
-- administrator and lawyer; Duda, attendance) and firm Prado (Caio). Every
-- member of the firm has a row of the Time, a partner's bond the partner's.
-- Lia admits Joana, who works without ONE, and Ana, who will use it, with the
-- POP of admission: the invitation goes, the tasks are made, and Ana's
-- account takes her row when it joins. Duda reads the Time without the CPF
-- and changes nothing. Lia registers Rafa's exit today and Duda's ahead:
-- ONE ends Rafa's access at once and Duda's on her day. Nothing of Souza
-- reaches Prado, and the documents of the team are read only by who
-- manages it.
--
-- Every person, firm, name and fact here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3220000-0000-4000-8000-000000000001', 'lia@souza-equipe.invalid', 'Lia Souza'),
  ('a3220000-0000-4000-8000-000000000002', 'rafa@souza-equipe.invalid', 'Rafa Costa'),
  ('a3220000-0000-4000-8000-000000000003', 'duda@souza-equipe.invalid', 'Duda Reis'),
  ('a3220000-0000-4000-8000-000000000004', 'caio@prado-equipe.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3220000-0000-4000-8000-00000000000a', 'Souza Advocacia', 'souza-equipe', 'a3220000-0000-4000-8000-000000000001'),
  ('b3220000-0000-4000-8000-00000000000b', 'Prado Advogados', 'prado-equipe', 'a3220000-0000-4000-8000-000000000004');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3220000-0000-4000-8000-00000000000a', 'a3220000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3220000-0000-4000-8000-00000000000a', 'a3220000-0000-4000-8000-000000000002', 'admin', 'advogado'),
  ('b3220000-0000-4000-8000-00000000000a', 'a3220000-0000-4000-8000-000000000003', 'member', 'atendimento'),
  ('b3220000-0000-4000-8000-00000000000b', 'a3220000-0000-4000-8000-000000000004', 'owner', 'socio');
insert into public.finance_cost_centers (id, org_id, name) values
  ('c3220000-0000-4000-8000-00000000000a', 'b3220000-0000-4000-8000-00000000000a', 'Administrativo'),
  ('c3220000-0000-4000-8000-00000000000b', 'b3220000-0000-4000-8000-00000000000b', 'Administrativo');
insert into public.files (id, org_id, purpose, storage_path, name, declared_mime, declared_bytes, status, sha256, bytes, detected_mime, expires_at, confirmed_at) values
  ('e3220000-0000-4000-8000-00000000000a', 'b3220000-0000-4000-8000-00000000000a', 'team',
   'org/b3220000-0000-4000-8000-00000000000a/team/e3220000-0000-4000-8000-00000000000a',
   'contrato.pdf', 'application/pdf', 100, 'stored', repeat('c', 64), 100, 'application/pdf', now() + interval '1 hour', now());

create temp table res (name text primary key, payload jsonb);
grant select, insert on res to anon, authenticated, service_role;
create function pg_temp.got(key text, field text) returns text language sql as $$
  select payload ->> field from res where name = key
$$;
create function pg_temp.person(org uuid, who text) returns uuid language sql as $$
  select id from public.team_people where org_id = org and name = who
$$;

-- 1-2. Every member has a row of the Time; a partner's bond is the partner's, the others wait to be said.
select is(
  (select array_agg(name || ':' || coalesce(bond, '-') order by name) from public.team_people where org_id = 'b3220000-0000-4000-8000-00000000000a'),
  array['Duda Reis:-', 'Lia Souza:socio', 'Rafa Costa:-'],
  'each member of the firm has a row of the Time, a partner as a partner'
);
select is(
  (select count(*)::integer from public.team_people where org_id = 'b3220000-0000-4000-8000-00000000000b'),
  1, 'the other firm has its own'
);

-- 3-4. Duda reads the Time and admits nobody.
select set_config('request.jwt.claims', '{"sub":"a3220000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into res values ('time_duda', public.firm_team_people('b3220000-0000-4000-8000-00000000000a'));
select ok(
  (pg_temp.got('time_duda', 'manages'))::boolean = false
    and jsonb_array_length((select payload -> 'people' from res where name = 'time_duda')) = 3
    and (select payload -> 'cost_centers' from res where name = 'time_duda') = 'null'::jsonb,
  'anybody of the firm reads the Time, and only who manages it the cost centres'
);
insert into res values ('admit_duda', public.admit_team_person('b3220000-0000-4000-8000-00000000000a',
  jsonb_build_object('name', 'Joana Lima', 'bond', 'empregado'), null, null, null));
select is(pg_temp.got('admit_duda', 'code'), 'not_allowed', 'who does not manage the team admits nobody');

-- 5. Lia without the second factor admits nobody.
select set_config('request.jwt.claims', '{"sub":"a3220000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);
insert into res values ('admit_aal1', public.admit_team_person('b3220000-0000-4000-8000-00000000000a',
  jsonb_build_object('name', 'Joana Lima', 'bond', 'empregado'), null, null, null));
select is(pg_temp.got('admit_aal1', 'code'), 'second_factor', 'an admission asks the second factor');

-- 6-9. Lia admits Joana, who works without ONE; a CPF, a bond and a cost centre that cannot stand are refused.
select set_config('request.jwt.claims', '{"sub":"a3220000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into res values ('admit_joana', public.admit_team_person('b3220000-0000-4000-8000-00000000000a',
  jsonb_build_object('name', '  Joana   Lima ', 'bond', 'empregado', 'job_title', 'Recepção', 'cpf', '529.982.247-25',
    'cost_center_id', 'c3220000-0000-4000-8000-00000000000a', 'admitted_on', '2026-11-03',
    'file_id', 'e3220000-0000-4000-8000-00000000000a'), null, null, null));
-- The CPF and the document are no columns the team reads: checked as the database's owner.
reset role;
select ok(
  pg_temp.got('admit_joana', 'code') = 'admitted'
    and (select name = 'Joana Lima' and user_id is null and email is null and bond = 'empregado' and cpf = '52998224725'
                and admitted_on = date '2026-11-03' and file_id = 'e3220000-0000-4000-8000-00000000000a'
         from public.team_people where id = pg_temp.got('admit_joana', 'id')::uuid),
  'who works without ONE enters the Time with no account, the document kept with her'
);
set local role authenticated;
insert into res values ('bad_cpf', public.admit_team_person('b3220000-0000-4000-8000-00000000000a',
  jsonb_build_object('name', 'Outra Pessoa', 'bond', 'empregado', 'cpf', '111.111.111-11'), null, null, null));
select is(pg_temp.got('bad_cpf', 'field'), 'cpf', 'a CPF that does not check is refused');
insert into res values ('bad_center', public.admit_team_person('b3220000-0000-4000-8000-00000000000a',
  jsonb_build_object('name', 'Outra Pessoa', 'bond', 'empregado', 'cost_center_id', 'c3220000-0000-4000-8000-00000000000b'), null, null, null));
select is(pg_temp.got('bad_center', 'field'), 'cost_center_id', 'a cost centre of another firm is refused');
insert into res values ('no_bond', public.admit_team_person('b3220000-0000-4000-8000-00000000000a',
  jsonb_build_object('name', 'Outra Pessoa'), null, null, null));
select is(pg_temp.got('no_bond', 'field'), 'bond', 'an admission says the bond');

-- 10-13. Lia writes the POP of admission and admits Ana, who will use ONE: the invitation goes and the tasks are made.
insert into res values ('pop', public.save_pop('b3220000-0000-4000-8000-00000000000a', null, 'Admissão', 'admission', null,
  '[{"title":"Assinar o contrato","offset":"D+0","who":"applier"},{"title":"Dar os acessos","offset":"D+1","who":"applier"}]'::jsonb));
select is(pg_temp.got('pop', 'code'), 'saved', 'the firm writes its POP of admission');
insert into res values ('bad_days', public.admit_team_person('b3220000-0000-4000-8000-00000000000a',
  jsonb_build_object('name', 'Ana Prado', 'bond', 'empregado', 'uses_one', true, 'email', 'ana@souza-equipe.invalid',
    'firm_function', 'advogado'), repeat('a', 64), pg_temp.got('pop', 'id')::uuid, '["2026-12-08"]'::jsonb));
select is(pg_temp.got('bad_days', 'code'), 'invalid_days', 'the days are as many as the steps');
insert into res values ('admit_ana', public.admit_team_person('b3220000-0000-4000-8000-00000000000a',
  jsonb_build_object('name', 'Ana Prado', 'bond', 'empregado', 'uses_one', true, 'email', 'Ana@souza-equipe.invalid',
    'firm_function', 'advogado', 'admitted_on', '2026-12-08'),
  repeat('a', 64), pg_temp.got('pop', 'id')::uuid, '["2026-12-08","2026-12-09"]'::jsonb));
select ok(
  pg_temp.got('admit_ana', 'code') = 'admitted' and (pg_temp.got('admit_ana', 'tasks'))::integer = 2
    and exists (select 1 from public.firm_invitations i where i.id = pg_temp.got('admit_ana', 'invitation')::uuid
                and i.email = 'ana@souza-equipe.invalid' and i.firm_function = 'advogado' and i.role = 'member')
    and (select array_agg(due_on order by step_position) from public.tasks t
         join public.pop_runs r on r.id = t.pop_run_id
         where r.team_person_id = pg_temp.got('admit_ana', 'id')::uuid and r.trigger = 'admission' and t.origin = 'internal')
      = array[date '2026-12-08', date '2026-12-09'],
  'Ana is invited with her function, and the POP of admission makes its tasks on the days counted'
);
insert into res values ('again', public.admit_team_person('b3220000-0000-4000-8000-00000000000a',
  jsonb_build_object('name', 'Ana Prado', 'bond', 'empregado', 'email', 'ana@souza-equipe.invalid'), null, null, null));
select is(pg_temp.got('again', 'code'), 'already_in_team', 'the same address is admitted once');

-- 14-15. Ana's account joins the firm and takes her row, with the POP's run.
reset role;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('a3220000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'ana@souza-equipe.invalid', '', now(), '{}', '{"display_name":"Ana Prado"}', now(), now());
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3220000-0000-4000-8000-00000000000a', 'a3220000-0000-4000-8000-000000000005', 'member', 'advogado');
select ok(
  (select user_id = 'a3220000-0000-4000-8000-000000000005' from public.team_people where id = pg_temp.got('admit_ana', 'id')::uuid)
    and (select count(*) from public.team_people where org_id = 'b3220000-0000-4000-8000-00000000000a') = 5,
  'the account takes the row waiting under its address, and no second row is made'
);
select ok(
  (select subject_user_id = 'a3220000-0000-4000-8000-000000000005' from public.pop_runs
   where team_person_id = pg_temp.got('admit_ana', 'id')::uuid),
  'the POP of admission is of the account now'
);

-- 16-17. Lia reads the CPF and how far the admission is; Duda reads neither.
select set_config('request.jwt.claims', '{"sub":"a3220000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into res values ('time_lia', public.firm_team_people('b3220000-0000-4000-8000-00000000000a'));
select ok(
  (select p ->> 'cpf' = '52998224725' from res, jsonb_array_elements(payload -> 'people') p where name = 'time_lia' and p ->> 'name' = 'Joana Lima')
    and (select (p -> 'admission' ->> 'total')::integer = 2 and (p -> 'admission' ->> 'done')::integer = 0
         from res, jsonb_array_elements(payload -> 'people') p where name = 'time_lia' and p ->> 'name' = 'Ana Prado')
    and jsonb_array_length((select payload -> 'pops' from res where name = 'time_lia')) = 1,
  'who manages the team reads the CPF, how far an admission is, and the POPs of the team'
);
select set_config('request.jwt.claims', '{"sub":"a3220000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
insert into res values ('time_duda2', public.firm_team_people('b3220000-0000-4000-8000-00000000000a'));
select ok(
  (select bool_and(p -> 'cpf' = 'null'::jsonb and p -> 'file_id' = 'null'::jsonb)
   from res, jsonb_array_elements(payload -> 'people') p where name = 'time_duda2'),
  'the rest of the team reads no CPF and no document'
);

-- 18. The CPF is not a column the team reads.
select throws_ok(
  $$select cpf from public.team_people limit 1$$,
  '42501', null, 'a CPF of the team is never read from the table'
);

-- 19-20. A change of a person: Lia says Rafa's bond; Duda changes nothing.
insert into res values ('change_duda', public.save_team_person(pg_temp.person('b3220000-0000-4000-8000-00000000000a', 'Rafa Costa'),
  '{"bond":"associado"}'::jsonb));
select is(pg_temp.got('change_duda', 'code'), 'not_allowed', 'who does not manage the team changes nobody');
select set_config('request.jwt.claims', '{"sub":"a3220000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into res values ('change_lia', public.save_team_person(pg_temp.person('b3220000-0000-4000-8000-00000000000a', 'Rafa Costa'),
  '{"bond":"associado","name":"Outro Nome","job_title":"Advogado associado"}'::jsonb));
select ok(
  pg_temp.got('change_lia', 'code') = 'saved'
    and (select bond = 'associado' and name = 'Rafa Costa' and job_title = 'Advogado associado'
         from public.team_people where id = pg_temp.person('b3220000-0000-4000-8000-00000000000a', 'Rafa Costa')),
  'who manages the team says the bond and the job; an account keeps its own name'
);

-- 21-23. The exits: the owner's is refused, Rafa's today ends his access at once, Duda's ahead waits for her day.
select set_config('request.jwt.claims', '{"sub":"a3220000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
insert into res values ('exit_owner', public.register_team_exit(pg_temp.person('b3220000-0000-4000-8000-00000000000a', 'Lia Souza'),
  current_date, 'Saída de teste', null, null));
select is(pg_temp.got('exit_owner', 'code'), 'owner_cannot_leave', 'the owner passes the ownership before an exit');
select set_config('request.jwt.claims', '{"sub":"a3220000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into res values ('exit_rafa', public.register_team_exit(pg_temp.person('b3220000-0000-4000-8000-00000000000a', 'Rafa Costa'),
  (now() at time zone 'America/Sao_Paulo')::date, 'Encerrou a associação', null, null));
select ok(
  pg_temp.got('exit_rafa', 'access_ended') = 'true'
    and not exists (select 1 from public.memberships where user_id = 'a3220000-0000-4000-8000-000000000002')
    and (select left_kind = 'registered' and access_ended_at is not null and user_id is not null
         from public.team_people where id = pg_temp.person('b3220000-0000-4000-8000-00000000000a', 'Rafa Costa')),
  'an exit of today ends the access to ONE at once, and the row says the exit registered'
);
insert into res values ('exit_duda', public.register_team_exit(pg_temp.person('b3220000-0000-4000-8000-00000000000a', 'Duda Reis'),
  (now() at time zone 'America/Sao_Paulo')::date + 10, 'Fim do contrato', null, null));
select ok(
  pg_temp.got('exit_duda', 'access_ended') = 'false'
    and exists (select 1 from public.memberships where user_id = 'a3220000-0000-4000-8000-000000000003'),
  'an exit ahead keeps the access until its day'
);
insert into res values ('exit_twice', public.register_team_exit(pg_temp.person('b3220000-0000-4000-8000-00000000000a', 'Duda Reis'),
  current_date, 'De novo', null, null));
select is(pg_temp.got('exit_twice', 'code'), 'already_left', 'an exit is registered once');

-- 25. On Duda's day, ONE ends her access.
reset role;
update public.team_people set left_on = current_date - 1 where id = pg_temp.person('b3220000-0000-4000-8000-00000000000a', 'Duda Reis');
set local role service_role;
select is(public.end_team_accesses_due(50), 1, 'on the day of an exit, ONE ends the access');
reset role;

-- 26. An account taken out of a firm with no exit registered says so.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('a3220000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'bia@prado-equipe.invalid', '', now(), '{}', '{"display_name":"Bia Nunes"}', now(), now());
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3220000-0000-4000-8000-00000000000b', 'a3220000-0000-4000-8000-000000000006', 'member', 'atendimento');
delete from public.memberships where user_id = 'a3220000-0000-4000-8000-000000000006';
select ok(
  (select left_kind = 'account_removed' and left_on is not null and access_ended_at is not null
   from public.team_people where user_id = 'a3220000-0000-4000-8000-000000000006'),
  'an account taken out of the firm leaves its row said as such'
);

-- 27-29. Nothing of Souza reaches Prado.
select set_config('request.jwt.claims', '{"sub":"a3220000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok(
  public.firm_team_people('b3220000-0000-4000-8000-00000000000a') is null
    and not exists (select 1 from public.team_people where org_id = 'b3220000-0000-4000-8000-00000000000a'),
  'another firm reads nothing of the Time'
);
insert into res values ('prado_change', public.save_team_person(pg_temp.person('b3220000-0000-4000-8000-00000000000a', 'Joana Lima'),
  '{"bond":"prestador"}'::jsonb));
select is(pg_temp.got('prado_change', 'code'), 'not_found', 'another firm changes nobody of the Time');
insert into res values ('prado_exit', public.register_team_exit(pg_temp.person('b3220000-0000-4000-8000-00000000000a', 'Joana Lima'),
  current_date, 'Tentativa de fora', null, null));
select is(pg_temp.got('prado_exit', 'code'), 'not_found', 'another firm registers no exit');

-- 30. The document of the team is read by who manages it, never by the rest of the team.
select set_config('request.jwt.claims', '{"sub":"a3220000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal2"}', true);
select ok(
  not exists (select 1 from public.files where id = 'e3220000-0000-4000-8000-00000000000a'),
  'a lawyer of the firm reads no document of the team'
);

select * from finish();
rollback;
