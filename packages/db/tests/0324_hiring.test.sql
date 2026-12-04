begin;
create extension if not exists pgtap;
select plan(29);

-- ============================================================
-- The vacancies (0324). Firm Lima (Lia, owner and partner; Rui, lawyer,
-- who interviews for the vacancy; Duda, attendance) and firm Prado (Caio).
-- The database refuses what the rule vaga-v1 refuses, with the very
-- examples of `@flyee/rules/hiring`. Lia's draft asks an age and a photo
-- and is not published until both go; published, its link takes an
-- application with the agreement to the talent bank, once per address.
-- ONE reads the résumé into a mark per criterion, never a score. Rui sees
-- his vacancy and its candidates, moves one and corrects a mark with the
-- reason; Duda sees neither. Closing the vacancy keeps who agreed to the
-- talent bank and takes away the rest; leaving the bank takes the person
-- away. Nothing of Lima reaches Prado.
--
-- Every person, firm, name and fact here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3250000-0000-4000-8000-000000000001', 'lia@lima-vagas.invalid', 'Lia Lima'),
  ('a3250000-0000-4000-8000-000000000002', 'rui@lima-vagas.invalid', 'Rui Costa'),
  ('a3250000-0000-4000-8000-000000000003', 'duda@lima-vagas.invalid', 'Duda Reis'),
  ('a3250000-0000-4000-8000-000000000004', 'caio@prado-vagas.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3250000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-vagas', 'a3250000-0000-4000-8000-000000000001'),
  ('b3250000-0000-4000-8000-00000000000b', 'Prado Advogados', 'prado-vagas', 'a3250000-0000-4000-8000-000000000004');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3250000-0000-4000-8000-00000000000a', 'a3250000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3250000-0000-4000-8000-00000000000a', 'a3250000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3250000-0000-4000-8000-00000000000a', 'a3250000-0000-4000-8000-000000000003', 'member', 'atendimento'),
  ('b3250000-0000-4000-8000-00000000000b', 'a3250000-0000-4000-8000-000000000004', 'owner', 'socio');

create temp table res (name text primary key, payload jsonb);
grant select, insert on res to anon, authenticated, service_role;
create function pg_temp.got(key text, field text) returns text language sql as $$
  select payload ->> field from res where name = key
$$;

-- 1. The database refuses what the rule refuses, example by example of `@flyee/rules/hiring`.
select is(
  (select array_agg(coalesce(public.criterion_protected(x.text), '-') order by x.n)
   from (values
     (1, 'Até 30 anos'), (2, 'Idade entre 25 e 35 anos'), (3, 'de 25 a 35 anos'), (4, 'Maior de 18 anos'), (5, 'Idade'),
     (6, 'Jovem e dinâmico'), (7, 'Nascidos após 1995'),
     (8, '10 anos de experiência'), (9, 'No mínimo 10 anos de experiência em juizado'), (10, 'Até 15 anos na advocacia'),
     (11, 'Formada há mais de 10 anos'), (12, '2 anos de prática em consumidor'),
     (13, 'Sexo feminino'), (14, 'Somente homens'), (15, 'Mulher'), (16, 'Gênero masculino'), (17, 'Solteira'),
     (18, 'Estado civil: casado'), (19, 'Não ter filhos'), (20, 'Não estar grávida'), (21, 'Natural de São Paulo'),
     (22, 'Pessoa branca'), (23, 'Sem deficiência'), (24, 'Não estar em reabilitação profissional'), (25, 'Boa saúde'),
     (26, 'Sem doenças crônicas'), (27, 'Evangélico'), (28, 'Sem filiação sindical'), (29, 'Heterossexual'),
     (30, 'Boa aparência'), (31, 'Currículo com foto'),
     (32, 'Experiência em direito da pessoa com deficiência'), (33, 'Atuação em violência de gênero'),
     (34, 'Conhecimento em direito de família'), (35, 'Prática em liberdade religiosa'), (36, 'Experiência em direito à saúde'),
     (37, 'Experiência em juizado e até 30 anos'), (38, 'Experiência em audiências, com foto no currículo'),
     (39, 'OAB ativa'), (40, 'Prática em juizado'), (41, 'Peças em direito do consumidor'), (42, 'Excel'),
     (43, 'Disponível para trabalhar em São Paulo'), (44, 'Aprovado no exame da OAB'), (45, 'Inglês intermediário'),
     (46, 'Cidade de São Paulo'), (47, '')
   ) as x (n, text)),
  array['idade', 'idade', 'idade', 'idade', 'idade', 'idade', 'idade',
        '-', '-', '-', '-', '-',
        'sexo', 'sexo', 'sexo', 'sexo', 'estado_civil', 'estado_civil', 'situacao_familiar', 'situacao_familiar', 'origem',
        'raca_cor', 'deficiencia', 'reabilitacao', 'saude', 'saude', 'religiao', 'politica_sindicato', 'orientacao_sexual',
        'aparencia', 'foto',
        '-', '-', '-', '-', '-', 'idade', 'foto',
        '-', '-', '-', '-', '-', '-', '-', '-', '-'],
  'the database reads a criterion as the rule vaga-v1 does'
);

-- 2-3. Duda sees no vacancy and writes none.
select set_config('request.jwt.claims', '{"sub":"a3250000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into res values ('save_duda', public.save_vacancy('b3250000-0000-4000-8000-00000000000a', null, '{"title":"Vaga"}'::jsonb));
select is(pg_temp.got('save_duda', 'code'), 'not_allowed', 'who does not manage the selection writes no vacancy');

-- 3-5. Lia's draft asks an age and a photo: it is not published until both go.
select set_config('request.jwt.claims', '{"sub":"a3250000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into res values ('draft', public.save_vacancy('b3250000-0000-4000-8000-00000000000a', null, jsonb_build_object(
  'title', 'Advogada ou advogado júnior', 'bond', 'empregado', 'about', 'Atende casos de passageiros.',
  'criteria', jsonb_build_array('OAB ativa', 'Prática em juizado', 'Até 30 anos', 'Currículo com foto'),
  'interviewers', jsonb_build_array('a3250000-0000-4000-8000-000000000002'))));
select is(pg_temp.got('draft', 'code'), 'saved', 'a partner writes a draft with its criteria and its interviewer');
insert into res values ('publish_flagged', public.publish_vacancy(pg_temp.got('draft', 'id')::uuid,
  'tokendevagadeteste0123456789abcdef', 'vaga-v1'));
select ok(
  pg_temp.got('publish_flagged', 'code') = 'protected_criterion' and (pg_temp.got('publish_flagged', 'count'))::integer = 2,
  'a vacancy that asks an age or a photo is not published'
);
insert into res values ('redraft', public.save_vacancy('b3250000-0000-4000-8000-00000000000a', pg_temp.got('draft', 'id')::uuid,
  jsonb_build_object('title', 'Advogada ou advogado júnior', 'bond', 'empregado', 'about', 'Atende casos de passageiros.',
    'criteria', jsonb_build_array('OAB ativa', 'Prática em juizado'),
    'interviewers', jsonb_build_array('a3250000-0000-4000-8000-000000000002'))));
insert into res values ('publish', public.publish_vacancy(pg_temp.got('draft', 'id')::uuid,
  'tokendevagadeteste0123456789abcdef', 'vaga-v1'));
select is(pg_temp.got('publish', 'code'), 'published', 'without them, it opens with its link');

-- 6-9. Anybody with the link applies, once, with the agreement to the talent bank.
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select is(public.vacancy_public('tokendevagadeteste0123456789abcdef') ->> 'title', 'Advogada ou advogado júnior',
  'the link opens the vacancy with its firm''s name');
insert into res values ('reserve', public.vacancy_apply_reserve('tokendevagadeteste0123456789abcdef', 'curriculo.pdf', 'application/pdf', 1000));
reset role;
update public.files set status = 'stored', sha256 = repeat('e', 64), bytes = 1000, detected_mime = 'application/pdf', confirmed_at = now()
where id = pg_temp.got('reserve', 'file_id')::uuid;
set local role anon;
insert into res values ('apply', public.vacancy_apply('tokendevagadeteste0123456789abcdef', jsonb_build_object(
  'name', 'Juliana Reis', 'email', 'juliana@exemplo.invalid', 'phone', '(11) 99999-5678', 'bank', true,
  'bank_text', 'Quero ficar no banco de talentos do escritório para outras vagas.'), pg_temp.got('reserve', 'file_id')::uuid));
select is(pg_temp.got('apply', 'code'), 'applied', 'a person applies by the link, with the résumé the backend measured');
insert into res values ('apply_again', public.vacancy_apply('tokendevagadeteste0123456789abcdef', jsonb_build_object(
  'name', 'Juliana Reis', 'email', 'JULIANA@exemplo.invalid'), pg_temp.got('reserve', 'file_id')::uuid));
select ok(pg_temp.got('apply_again', 'code') in ('already_applied', 'invalid_data'), 'the same address applies once');
insert into res values ('apply_wrong', public.vacancy_apply('outrotokenqualquer0123456789abcdef', '{"name":"X Y","email":"x@y.invalid"}'::jsonb, null));
select is(pg_temp.got('apply_wrong', 'code'), 'not_found', 'a link that opens no vacancy takes nothing');
reset role;
select ok(
  (select bank_agreed_at is not null and bank_text is not null and phone = '11999995678' and stage = 'inscritos' and reading = 'waiting'
   from public.candidates where email = 'juliana@exemplo.invalid'),
  'the candidate enters the first column, with the agreement and the text read, waiting for ONE'
);

-- 10-11. ONE reads the résumé: a mark per criterion with its excerpt, never a score.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into res values ('due', (select jsonb_agg(to_jsonb(d)) from public.candidate_reading_due(10) d));
select is(jsonb_array_length((select payload -> 0 -> 'criteria' from res where name = 'due')), 2,
  'ONE owes the reading, with the vacancy''s criteria');
insert into res values ('read', public.record_candidate_reading(
  (select payload -> 0 ->> 'candidate_id' from res where name = 'due')::uuid,
  jsonb_build_array(
    jsonb_build_object('criterion_id', (select payload -> 0 -> 'criteria' -> 0 ->> 'id' from res where name = 'due'), 'state', 'met',
                       'excerpt', 'OAB/SP 456.789'),
    jsonb_build_object('criterion_id', (select payload -> 0 -> 'criteria' -> 1 ->> 'id' from res where name = 'due'), 'state', 'unknown',
                       'excerpt', '')),
  false));
select ok(
  pg_temp.got('read', 'code') = 'read' and (pg_temp.got('read', 'marks'))::integer = 2
    and (select reading = 'read' from public.candidates where email = 'juliana@exemplo.invalid'),
  'the reading keeps each criterion''s state, and the candidate is read'
);
insert into res values ('from_chat', public.candidate_from_conversation('b3250000-0000-4000-8000-00000000000a',
  pg_temp.got('draft', 'id')::uuid, 'Marcos Vieira', '+55 (11) 98888-1234'));
insert into res values ('from_chat_again', public.candidate_from_conversation('b3250000-0000-4000-8000-00000000000a',
  pg_temp.got('draft', 'id')::uuid, 'Marcos Vieira', '5511988881234'));
select ok(
  pg_temp.got('from_chat', 'code') = 'added' and pg_temp.got('from_chat_again', 'code') = 'already_applied'
    and (select source = 'whatsapp' and reading = 'none' from public.candidates where phone = '5511988881234'),
  'who writes on WhatsApp about a vacancy enters its selection, once per number'
);
reset role;

-- 12-16. Rui interviews: he sees his vacancy and its candidate, moves her, corrects a mark with the reason, writes.
select set_config('request.jwt.claims', '{"sub":"a3250000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into res values ('rui_view', public.firm_vacancies('b3250000-0000-4000-8000-00000000000a'));
select ok(
  jsonb_array_length((select payload -> 'vacancies' from res where name = 'rui_view')) = 1
    and (select payload -> 'vacancies' -> 0 -> 'candidates' -> 0 ->> 'name' from res where name = 'rui_view') = 'Juliana Reis'
    and (select payload -> 'bank' from res where name = 'rui_view') = 'null'::jsonb,
  'an interviewer sees the vacancy they interview for, not the talent bank'
);
insert into res values ('move', public.move_candidate((select id from public.candidates where email = 'juliana@exemplo.invalid'),
  'triagem', null, false));
select ok(
  pg_temp.got('move', 'code') = 'moved'
    and exists (select 1 from public.candidate_events e
                where e.kind = 'moved' and e.actor_id = 'a3250000-0000-4000-8000-000000000002' and e.data ->> 'to' = 'triagem'),
  'a person moves the candidate, and the history says who'
);
insert into res values ('correct', public.correct_candidate_mark(
  (select m.id from public.candidate_marks m where m.state = 'unknown'), 'met', 'Disse na conversa que atua em juizado'));
select ok(
  pg_temp.got('correct', 'code') = 'corrected'
    and (select not by_one and corrected_reason is not null from public.candidate_marks where state = 'met' and excerpt is null),
  'a mark ONE made is corrected with the reason, as the person''s'
);
insert into res values ('comment', public.comment_candidate((select id from public.candidates where email = 'juliana@exemplo.invalid'),
  'Boa conversa sobre audiências.'));
select is(pg_temp.got('comment', 'code'), 'commented', 'who interviews writes after the talk');
select ok(
  exists (select 1 from public.files where id = pg_temp.got('reserve', 'file_id')::uuid),
  'who interviews reads the résumé of their vacancy'
);

-- 17-18. Duda sees neither the candidate nor the résumé.
select set_config('request.jwt.claims', '{"sub":"a3250000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
select ok(
  not exists (select 1 from public.candidates) and public.candidate_detail((select c ->> 'id' from res, jsonb_array_elements(payload -> 'vacancies' -> 0 -> 'candidates') c(c) where name = 'rui_view' limit 1)::uuid) is null,
  'the rest of the firm sees no candidate'
);
select ok(not exists (select 1 from public.files where id = pg_temp.got('reserve', 'file_id')::uuid), 'nor any résumé');

-- 19-21. Closing keeps who agreed to the talent bank and takes the rest; leaving the bank takes the person.
select set_config('request.jwt.claims', '{"sub":"a3250000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into res values ('manual', public.add_candidate(pg_temp.got('draft', 'id')::uuid,
  '{"name":"André Nunes","email":"andre@exemplo.invalid","source":"manual"}'::jsonb, null));
select is(pg_temp.got('manual', 'code'), 'added', 'a candidate sent by hand enters the vacancy');
insert into res values ('close', public.close_vacancy(pg_temp.got('draft', 'id')::uuid));
select ok(
  pg_temp.got('close', 'code') = 'closed' and (pg_temp.got('close', 'removed'))::integer = 2 and (pg_temp.got('close', 'kept'))::integer = 1,
  'closing takes away who did not agree to the talent bank and keeps who did'
);
insert into res values ('lia_view', public.firm_vacancies('b3250000-0000-4000-8000-00000000000a'));
select is(jsonb_array_length((select payload -> 'bank' from res where name = 'lia_view')), 1, 'the talent bank holds who agreed');
insert into res values ('leave', public.leave_talent_bank((select id from public.candidates where email = 'juliana@exemplo.invalid')));
select ok(
  pg_temp.got('leave', 'code') = 'left' and not exists (select 1 from public.candidates where email = 'juliana@exemplo.invalid'),
  'leaving the talent bank takes the person away'
);

-- 22. A closed vacancy's link takes nothing more.
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select is(public.vacancy_public('tokendevagadeteste0123456789abcdef'), null, 'a closed vacancy''s link opens nothing');
reset role;

-- 23-25. Nothing of Lima reaches Prado.
select set_config('request.jwt.claims', '{"sub":"a3250000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(jsonb_array_length(public.firm_vacancies('b3250000-0000-4000-8000-00000000000a') -> 'vacancies'), null,
  'another firm reads no vacancy of it');
select is((select count(*)::integer from public.vacancies), 0, 'nor any row of its vacancies');
insert into res values ('prado_move', public.move_candidate((select id from public.candidates limit 1), 'triagem', null, false));
select ok(pg_temp.got('prado_move', 'code') is distinct from 'moved', 'nor moves a candidate of it');

-- 26. The rule that checked a published vacancy is kept with it.
reset role;
select is((select rule_version from public.vacancies where id = pg_temp.got('draft', 'id')::uuid), 'vaga-v1',
  'a published vacancy keeps the rule that checked it');

select * from finish();
rollback;
