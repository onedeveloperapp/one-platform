begin;
create extension if not exists pgtap;
select plan(34);

-- ============================================================
-- The firm's tasks and its procedures (0320). Firm Lima (Ana, partner;
-- Rui, lawyer; Bia, controladoria) and firm Prado (Caio). A new firm starts
-- with four columns. Ana writes a task of a case, moves it to "Feito" and
-- back; Rui cannot reorder the columns nor take away a column with tasks.
-- Bia writes a POP of the réplica: ONE proposes it on a confirmed deadline
-- of that act, with who does each step, and a person applies it with the
-- days the backend counted; ONE's own step follows the piece of the
-- deadline's publication; a second answer is refused, and another deadline
-- takes "no POP". A case opened after the firm's onboarding POP gets it
-- from ONE, once. A comment names a colleague of the firm and somebody of
-- another firm: only the colleague is told. The agenda, the home and the
-- case's mark read the tasks. Nothing of Lima reaches Prado.
--
-- Every person, firm, name and fact here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3200000-0000-4000-8000-000000000001', 'ana@lima-tarefas.invalid', 'Ana Lima'),
  ('a3200000-0000-4000-8000-000000000002', 'rui@lima-tarefas.invalid', 'Rui Costa'),
  ('a3200000-0000-4000-8000-000000000003', 'bia@lima-tarefas.invalid', 'Bia Freitas'),
  ('a3200000-0000-4000-8000-000000000004', 'caio@prado-tarefas.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3200000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-tarefas', 'a3200000-0000-4000-8000-000000000001'),
  ('b3200000-0000-4000-8000-00000000000b', 'Prado Advogados', 'prado-tarefas', 'a3200000-0000-4000-8000-000000000004');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3200000-0000-4000-8000-00000000000a', 'a3200000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3200000-0000-4000-8000-00000000000a', 'a3200000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3200000-0000-4000-8000-00000000000a', 'a3200000-0000-4000-8000-000000000003', 'member', 'controladoria'),
  ('b3200000-0000-4000-8000-00000000000b', 'a3200000-0000-4000-8000-000000000004', 'owner', 'socio');

-- A case of each firm; Lima's, cared for by Rui, has a lawsuit and a publication.
insert into public.cases (id, org_id, seq, module, incident, status, responsible_id) values
  ('c3200000-0000-4000-8000-00000000000a', 'b3200000-0000-4000-8000-00000000000a', 1, 'direito-do-passageiro', 'delay', 'filed',
   'a3200000-0000-4000-8000-000000000002'),
  ('c3200000-0000-4000-8000-00000000000b', 'b3200000-0000-4000-8000-00000000000b', 1, 'direito-do-passageiro', 'delay', 'filed', null);
insert into public.proceedings (id, org_id, case_id, kind, court, status, cnj, filed_at) values
  ('f3200000-0000-4000-8000-00000000000a', 'b3200000-0000-4000-8000-00000000000a', 'c3200000-0000-4000-8000-00000000000a',
   'comum', 'TJGO', 'filed', '10003012720998090100', '2099-09-01');
insert into public.publications (id, org_id, hash, court, cnj, available_on, kind, body, case_id) values
  ('e3200000-0000-4000-8000-00000000000a', 'b3200000-0000-4000-8000-00000000000a', 'hashdetarefa0001abcdefghijklm', 'TJGO',
   '10003012720998090100', current_date, 'Intimação', 'Texto de teste.', 'c3200000-0000-4000-8000-00000000000a');
-- Two confirmed deadlines of the réplica, and one of Prado.
insert into public.deadlines (id, org_id, cnj, court, case_id, proceeding_id, publication_id, title, act, trigger, trigger_on, days,
                              counting, due_on, status, confirmed_at, confirmed_by) values
  ('d3200000-0000-4000-8000-000000000001', 'b3200000-0000-4000-8000-00000000000a', '10003012720998090100', 'TJGO',
   'c3200000-0000-4000-8000-00000000000a', 'f3200000-0000-4000-8000-00000000000a', 'e3200000-0000-4000-8000-00000000000a',
   'Réplica à contestação', 'replica', 'publication', current_date, 15, 'business', current_date + 21, 'confirmed', now(),
   'a3200000-0000-4000-8000-000000000003'),
  ('d3200000-0000-4000-8000-000000000002', 'b3200000-0000-4000-8000-00000000000a', '10003012720998090100', 'TJGO',
   'c3200000-0000-4000-8000-00000000000a', 'f3200000-0000-4000-8000-00000000000a', null,
   'Réplica à contestação', 'replica', 'day', current_date, 15, 'business', current_date + 22, 'confirmed', now(),
   'a3200000-0000-4000-8000-000000000003'),
  ('d3200000-0000-4000-8000-00000000000b', 'b3200000-0000-4000-8000-00000000000b', '10003012720998090100', 'TJGO',
   'c3200000-0000-4000-8000-00000000000b', null, null,
   'Réplica à contestação', 'replica', 'day', current_date, 15, 'business', current_date + 21, 'confirmed', now(),
   'a3200000-0000-4000-8000-000000000004');

create temp table res (name text primary key, payload jsonb);
grant select, insert on res to anon, authenticated, service_role;
create function pg_temp.got(key text, field text) returns text language sql as $$
  select payload ->> field from res where name = key
$$;
create function pg_temp.column_of(org uuid, wanted text) returns uuid language sql as $$
  select id from public.task_columns where org_id = org and stage = wanted and archived_at is null order by position limit 1
$$;

-- 1. A new firm starts with its four columns.
select is(
  (select array_agg(name || ':' || stage order by position) from public.task_columns where org_id = 'b3200000-0000-4000-8000-00000000000a'),
  array['A fazer:todo', 'Fazendo:doing', 'Revisão:review', 'Feito:done'],
  'a new firm starts with A fazer, Fazendo, Revisão and Feito'
);

-- 2-6. Ana writes a task of the case, moves it to Feito and back.
select set_config('request.jwt.claims', '{"sub":"a3200000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into res values ('task', public.save_task('b3200000-0000-4000-8000-00000000000a', null, jsonb_build_object(
  'title', 'Conferir a partilha com o cliente', 'origin', 'case', 'case_id', 'c3200000-0000-4000-8000-00000000000a',
  'owner_id', 'a3200000-0000-4000-8000-000000000002', 'due_on', (current_date - 2)::text,
  'checklist', jsonb_build_array('Ler a minuta', 'Ligar para o cliente'))));
select is(pg_temp.got('task', 'code'), 'created', 'a member writes a task of a case');
select is(
  (select count(*)::integer from public.task_checklist_items where task_id = pg_temp.got('task', 'id')::uuid),
  2, 'the task comes with its checklist'
);
insert into res values ('bad_case', public.save_task('b3200000-0000-4000-8000-00000000000a', null, jsonb_build_object(
  'title', 'De outro escritório', 'origin', 'case', 'case_id', 'c3200000-0000-4000-8000-00000000000b')));
select is(pg_temp.got('bad_case', 'field'), 'case_id', 'a task never points at a case of another firm');
insert into res values ('done', public.mark_task_done(pg_temp.got('task', 'id')::uuid, true));
select ok(
  pg_temp.got('done', 'code') = 'done'
    and (select done_at is not null and done_by = 'a3200000-0000-4000-8000-000000000001' from public.tasks where id = pg_temp.got('task', 'id')::uuid),
  'moving a task to the column that closes it marks it done, by who moved it'
);
insert into res values ('reopened', public.move_task(pg_temp.got('task', 'id')::uuid,
  pg_temp.column_of('b3200000-0000-4000-8000-00000000000a', 'doing'), null));
select ok(
  (select done_at is null from public.tasks where id = pg_temp.got('task', 'id')::uuid)
    and (select array_agg(kind order by id) from public.task_events where task_id = pg_temp.got('task', 'id')::uuid)
      = array['created', 'done', 'reopened'],
  'moving it out opens it again, and its history says each step'
);

-- 7-8. Rui reorders nothing; Ana cannot take away a column that holds a task.
select set_config('request.jwt.claims', '{"sub":"a3200000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
insert into res values ('columns_rui', public.save_task_columns('b3200000-0000-4000-8000-00000000000a',
  '[{"name":"A fazer","stage":"todo"},{"name":"Feito","stage":"done"}]'::jsonb));
select is(pg_temp.got('columns_rui', 'code'), 'not_allowed', 'a lawyer who does not decide for the firm does not change the columns');
select set_config('request.jwt.claims', '{"sub":"a3200000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into res values ('columns_ana', public.save_task_columns('b3200000-0000-4000-8000-00000000000a', jsonb_build_array(
  jsonb_build_object('id', pg_temp.column_of('b3200000-0000-4000-8000-00000000000a', 'todo'), 'name', 'A fazer', 'stage', 'todo'),
  jsonb_build_object('id', pg_temp.column_of('b3200000-0000-4000-8000-00000000000a', 'done'), 'name', 'Feito', 'stage', 'done'))));
select ok(
  pg_temp.got('columns_ana', 'code') = 'column_has_tasks'
    and (select count(*) from public.task_columns where org_id = 'b3200000-0000-4000-8000-00000000000a' and archived_at is null) = 4,
  'a column that holds a task stays, and nothing of the change is kept'
);

-- 9-12. Bia writes the POP of the réplica; a second one of the same act, a bad step and a lawyer are refused.
select set_config('request.jwt.claims', '{"sub":"a3200000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
insert into res values ('pop', public.save_pop('b3200000-0000-4000-8000-00000000000a', null, 'Réplica', 'deadline', array['replica'],
  '[{"title":"Ler a contestação","offset":"D+1u","who":"responsible","checklist":["Ler os documentos da ré"]},
    {"title":"Escrever a réplica","offset":"D+1u","who":"one","one_work":"piece"},
    {"title":"Revisar a réplica","offset":"D-2u","who":"function","function":"socio","after":2},
    {"title":"Protocolar a réplica","offset":"D-1u","who":"case_lawyer"}]'::jsonb));
select is(pg_temp.got('pop', 'code'), 'saved', 'the controladoria writes a POP of an act');
insert into res values ('pop_twice', public.save_pop('b3200000-0000-4000-8000-00000000000a', null, 'Outra réplica', 'deadline', array['replica'],
  '[{"title":"Ler","offset":"D+1","who":"applier"}]'::jsonb));
select is(pg_temp.got('pop_twice', 'code'), 'pop_in_force', 'an act has one POP in force');
insert into res values ('pop_bad', public.save_pop('b3200000-0000-4000-8000-00000000000a', null, 'Recurso', 'deadline', array['recurso_inominado'],
  '[{"title":"Ler","offset":"D+400","who":"applier"}]'::jsonb));
select is(pg_temp.got('pop_bad', 'code'), 'invalid_step', 'a step more than a year away is refused');
select set_config('request.jwt.claims', '{"sub":"a3200000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
insert into res values ('pop_rui', public.save_pop('b3200000-0000-4000-8000-00000000000a', null, 'Recurso', 'deadline', array['recurso_inominado'],
  '[{"title":"Ler","offset":"D+1","who":"applier"}]'::jsonb));
select is(pg_temp.got('pop_rui', 'code'), 'not_allowed', 'a lawyer does not write the firm''s POPs');

-- 13-15. ONE proposes the POP on the confirmed deadlines of the act, with who does each step.
select set_config('request.jwt.claims', '{"sub":"a3200000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
insert into res values ('proposals', jsonb_build_object('list', public.deadline_pop_proposals('b3200000-0000-4000-8000-00000000000a',
  array['d3200000-0000-4000-8000-000000000001', 'd3200000-0000-4000-8000-000000000002', 'd3200000-0000-4000-8000-00000000000b']::uuid[])));
select is(
  (select jsonb_array_length(payload -> 'list') from res where name = 'proposals'),
  2, 'ONE proposes the POP on each confirmed deadline of its act, never one of another firm'
);
select is(
  (select array_agg(coalesce(o ->> 'owner', 'ONE') order by i)
   from res, jsonb_array_elements(payload -> 'list' -> 0 -> 'owners') with ordinality as x (o, i) where name = 'proposals'),
  array['a3200000-0000-4000-8000-000000000002', 'ONE', 'a3200000-0000-4000-8000-000000000001', 'a3200000-0000-4000-8000-000000000002'],
  'who cares for the case reads, ONE writes the piece of a publication, the partner reviews, the lawyer files'
);
select ok(
  (select (payload -> 'list' -> 1 -> 'owners' -> 1 ->> 'by_one')::boolean = false
      and payload -> 'list' -> 1 -> 'owners' -> 1 ->> 'owner' = 'a3200000-0000-4000-8000-000000000002'
   from res where name = 'proposals'),
  'a deadline that came from no publication has no piece of ONE to follow: its step falls to who cares for the case'
);

-- 16-20. Bia applies it with the days counted; ONE's step follows the piece; a second answer is refused.
insert into res values ('applied', public.apply_pop('b3200000-0000-4000-8000-00000000000a', pg_temp.got('pop', 'id')::uuid, null,
  'd3200000-0000-4000-8000-000000000001',
  jsonb_build_array((current_date + 1)::text, (current_date + 1)::text, (current_date + 19)::text, (current_date + 20)::text),
  current_date, current_date + 21));
select is(pg_temp.got('applied', 'tasks')::integer, 4, 'applying the POP makes its four tasks');
select ok(
  (select by_one and owner_id is null and one_work = 'piece' from public.tasks
   where pop_run_id = pg_temp.got('applied', 'run')::uuid and step_position = 2)
  and (select waits_for = (select id from public.tasks where pop_run_id = pg_temp.got('applied', 'run')::uuid and step_position = 2)
       from public.tasks where pop_run_id = pg_temp.got('applied', 'run')::uuid and step_position = 3),
  'the piece is ONE''s, and the review waits for it'
);
reset role;
insert into public.case_drafts (id, org_id, case_id, proceeding_id, template_name, template_body, mode, status, version, piece_kind, publication_id) values
  ('a3200000-0000-4000-8000-0000000000d1', 'b3200000-0000-4000-8000-00000000000a', 'c3200000-0000-4000-8000-00000000000a',
   'f3200000-0000-4000-8000-00000000000a', 'Réplica', 'Modelo de teste, com o texto de uma peça.', 'ai', 'generating', 0,
   'replica', 'e3200000-0000-4000-8000-00000000000a');
select is(
  (select c.stage from public.tasks t join public.task_columns c on c.id = t.column_id
   where t.pop_run_id = pg_temp.got('applied', 'run')::uuid and t.step_position = 2),
  'doing', 'while ONE writes the piece, its task is being done'
);
update public.case_drafts set status = 'proposed', version = 1 where id = 'a3200000-0000-4000-8000-0000000000d1';
select ok(
  (select c.stage = 'done' and t.done_at is not null from public.tasks t join public.task_columns c on c.id = t.column_id
   where t.pop_run_id = pg_temp.got('applied', 'run')::uuid and t.step_position = 2),
  'once the piece is written, ONE''s task is done'
);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3200000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
insert into res values ('again', public.apply_pop('b3200000-0000-4000-8000-00000000000a', pg_temp.got('pop', 'id')::uuid, null,
  'd3200000-0000-4000-8000-000000000001', '[null,null,null,null]'::jsonb, current_date, current_date + 21));
select is(pg_temp.got('again', 'code'), 'already_answered', 'a deadline takes one answer');

-- 21-23. The other deadline takes no POP; nothing is proposed any more; ONE's task is never moved by hand.
insert into res values ('declined', public.decline_deadline_pop('d3200000-0000-4000-8000-000000000002'));
select is(pg_temp.got('declined', 'code'), 'declined', 'a person says a deadline takes no POP');
select is(
  jsonb_array_length(public.deadline_pop_proposals('b3200000-0000-4000-8000-00000000000a',
    array['d3200000-0000-4000-8000-000000000001', 'd3200000-0000-4000-8000-000000000002']::uuid[])),
  0, 'an answered deadline is proposed nothing'
);
insert into res values ('one_moves', public.move_task(
  (select id from public.tasks where pop_run_id = pg_temp.got('applied', 'run')::uuid and step_position = 2),
  pg_temp.column_of('b3200000-0000-4000-8000-00000000000a', 'todo'), null));
select is(pg_temp.got('one_moves', 'code'), 'one_moves', 'ONE''s own task is never dragged by a person');

-- 24-26. The firm's onboarding POP: ONE applies it to a case opened after it, once.
insert into res values ('onboarding', public.save_pop('b3200000-0000-4000-8000-00000000000a', null, 'Boas-vindas do cliente', 'case_opened', null,
  '[{"title":"Ligar para o cliente","offset":"D+1u","who":"responsible"},{"title":"Conferir os documentos","offset":"D+3","who":"function","function":"controladoria"}]'::jsonb));
reset role;
update public.pops set created_at = now() - interval '1 hour' where id = pg_temp.got('onboarding', 'id')::uuid;
update public.cases set created_at = now() - interval '2 hours' where id = 'c3200000-0000-4000-8000-00000000000a';
insert into public.cases (id, org_id, seq, module, incident, responsible_id) values
  ('c3200000-0000-4000-8000-00000000000c', 'b3200000-0000-4000-8000-00000000000a', 2, 'direito-do-passageiro', 'delay',
   'a3200000-0000-4000-8000-000000000002');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(
  (select jsonb_agg(x ->> 'case_id') from jsonb_array_elements(public.pop_case_openings_due(50)) x
   where x ->> 'org_id' = 'b3200000-0000-4000-8000-00000000000a'),
  '["c3200000-0000-4000-8000-00000000000c"]'::jsonb,
  'only a case opened after the onboarding POP owes it'
);
insert into res values ('by_one', public.apply_pop_by_one('c3200000-0000-4000-8000-00000000000c', pg_temp.got('onboarding', 'id')::uuid,
  jsonb_build_array((current_date + 1)::text, (current_date + 3)::text), current_date));
insert into res values ('by_one_again', public.apply_pop_by_one('c3200000-0000-4000-8000-00000000000c', pg_temp.got('onboarding', 'id')::uuid,
  jsonb_build_array((current_date + 1)::text, (current_date + 3)::text), current_date));
select ok(
  pg_temp.got('by_one', 'code') = 'applied' and pg_temp.got('by_one_again', 'code') = 'already_applied'
    and (select count(*) from public.tasks where case_id = 'c3200000-0000-4000-8000-00000000000c') = 2
    and (select owner_id from public.tasks where case_id = 'c3200000-0000-4000-8000-00000000000c' and step_position = 2)
        = 'a3200000-0000-4000-8000-000000000003',
  'ONE applies it once, the controladoria''s step to Bia'
);
select is(
  (select applied_by from public.pop_runs where id = pg_temp.got('by_one', 'run')::uuid),
  null, 'the run says ONE applied it'
);

-- 27. A comment tells the colleague named, never somebody of another firm.
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3200000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into res values ('comment', public.add_task_comment(pg_temp.got('task', 'id')::uuid, '@Rui veja a página 14',
  array['a3200000-0000-4000-8000-000000000002', 'a3200000-0000-4000-8000-000000000004']::uuid[]));
select is(pg_temp.got('comment', 'mentions'), '["a3200000-0000-4000-8000-000000000002"]', 'only the colleague of the firm is told');

-- 28-30. The agenda, the home and the load read the tasks.
select ok(
  (select bool_or(x ->> 'title' = 'Ler a contestação') from jsonb_array_elements(
     public.firm_agenda('b3200000-0000-4000-8000-00000000000a', current_date, current_date + 30) -> 'tasks') x)
  and not (select bool_or(x ->> 'title' = 'Escrever a réplica') from jsonb_array_elements(
     public.firm_agenda('b3200000-0000-4000-8000-00000000000a', current_date, current_date + 30) -> 'tasks') x),
  'the agenda shows a person''s task with a day, never ONE''s'
);
select set_config('request.jwt.claims', '{"sub":"a3200000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
select is(
  (public.my_task_attention('b3200000-0000-4000-8000-00000000000a') ->> 'late_total')::integer,
  1, 'Rui''s late task is said on his home'
);
select is(
  (select (p ->> 'total')::integer from jsonb_array_elements(public.firm_task_load('b3200000-0000-4000-8000-00000000000a') -> 'people') p
   where p ->> 'id' = 'a3200000-0000-4000-8000-000000000002'),
  (select count(*)::integer from public.tasks where owner_id = 'a3200000-0000-4000-8000-000000000002' and done_at is null),
  'the load of a person counts their open tasks'
);

-- 31. The case's mark moves when one of its tasks does.
insert into res values ('mark1', public.case_pulse('c3200000-0000-4000-8000-00000000000a'));
select public.save_task_checklist_item(pg_temp.got('task', 'id')::uuid,
  (select id from public.task_checklist_items where task_id = pg_temp.got('task', 'id')::uuid order by position limit 1), null, true);
insert into res values ('mark2', public.case_pulse('c3200000-0000-4000-8000-00000000000a'));
select isnt(pg_temp.got('mark1', 'stamp'), pg_temp.got('mark2', 'stamp'), 'ticking an item of a task of the case moves the case''s mark');

-- 32-34. Nothing of Lima reaches Prado.
select set_config('request.jwt.claims', '{"sub":"a3200000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::integer from public.tasks), 0, 'Prado reads none of Lima''s tasks');
select throws_ok(
  $$select public.firm_task_board('b3200000-0000-4000-8000-00000000000a', 'all', null)$$,
  '42501', 'not_authorized', 'Prado does not read Lima''s board'
);
select is(public.task_detail(pg_temp.got('task', 'id')::uuid), null, 'nor one of its tasks');

select * from finish();
rollback;
