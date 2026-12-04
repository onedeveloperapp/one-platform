begin;
create extension if not exists pgtap;
select plan(18);

-- ============================================================
-- The résumé a candidate sends in the WhatsApp conversation (0335). Firm
-- Lima has an open vacancy and a closed one; Ana wrote about the open one
-- and became its candidate with no résumé, her number kept with the ninth
-- digit while WhatsApp names it without. The PDF she sends in the
-- conversation is for her card; a photo, a file too large or one the firm
-- sent is not a résumé of hers; a number with no candidate, or one only
-- on a closed vacancy, has none. The copy joins her card only with the
-- same bytes, ONE then owes its reading, and her history says it. Firm
-- Prado, with a conversation of the same number, reaches nothing of Lima.
--
-- Every person, firm, number and fact here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3350000-0000-4000-8000-000000000001', 'lia@lima-curriculo.invalid', 'Lia Lima'),
  ('a3350000-0000-4000-8000-000000000004', 'caio@prado-curriculo.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3350000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-curriculo', 'a3350000-0000-4000-8000-000000000001'),
  ('b3350000-0000-4000-8000-00000000000b', 'Prado Advogados', 'prado-curriculo', 'a3350000-0000-4000-8000-000000000004');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3350000-0000-4000-8000-00000000000a', 'a3350000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3350000-0000-4000-8000-00000000000b', 'a3350000-0000-4000-8000-000000000004', 'owner', 'socio');

insert into public.vacancies (id, org_id, title, status, public_token, rule_version, opened_at, closed_at) values
  ('e3350000-0000-4000-8000-000000000001', 'b3350000-0000-4000-8000-00000000000a', 'Advogada ou advogado júnior', 'open',
   'tokendecurriculoaberta0123456789', 'vaga-v1', now(), null),
  ('e3350000-0000-4000-8000-000000000002', 'b3350000-0000-4000-8000-00000000000a', 'Estágio em direito', 'closed',
   'tokendecurriculofechada012345678', 'vaga-v1', now() - interval '20 days', now() - interval '2 days');

insert into public.connections (id, org_id, provider, external_id, label, status, connected_by, connected_at) values
  ('93350000-0000-4000-8000-00000000000a', 'b3350000-0000-4000-8000-00000000000a', 'whatsapp', 'curriculo-waba-a', 'WhatsApp',
   'connected', 'a3350000-0000-4000-8000-000000000001', now()),
  ('93350000-0000-4000-8000-00000000000b', 'b3350000-0000-4000-8000-00000000000b', 'whatsapp', 'curriculo-waba-b', 'WhatsApp',
   'connected', 'a3350000-0000-4000-8000-000000000004', now());
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3350000-0000-4000-8000-00000000000a', 'b3350000-0000-4000-8000-00000000000a', '93350000-0000-4000-8000-00000000000a',
   'meta', 'numero-335-a', 'conta-335-a', '5562900003351'),
  ('f3350000-0000-4000-8000-00000000000b', 'b3350000-0000-4000-8000-00000000000b', '93350000-0000-4000-8000-00000000000b',
   'meta', 'numero-335-b', 'conta-335-b', '5562900003352');
-- Ana (without the ninth digit, as WhatsApp may name her), Bruno (no candidate), Bia (only on the closed vacancy),
-- and Ana again at Prado.
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name) values
  ('c3350000-0000-4000-8000-000000000001', 'b3350000-0000-4000-8000-00000000000a', 'f3350000-0000-4000-8000-00000000000a', '556299990001', 'Ana'),
  ('c3350000-0000-4000-8000-000000000002', 'b3350000-0000-4000-8000-00000000000a', 'f3350000-0000-4000-8000-00000000000a', '5562999990002', 'Bruno'),
  ('c3350000-0000-4000-8000-000000000003', 'b3350000-0000-4000-8000-00000000000a', 'f3350000-0000-4000-8000-00000000000a', '5562999990003', 'Bia'),
  ('c3350000-0000-4000-8000-000000000004', 'b3350000-0000-4000-8000-00000000000b', 'f3350000-0000-4000-8000-00000000000b', '556299990001', 'Ana');

insert into public.files (id, org_id, purpose, storage_path, name, declared_mime, declared_bytes, status, sha256, bytes,
                          detected_mime, confirmed_at, expires_at)
select id::uuid, org::uuid, purpose, 'org/' || org || '/' || purpose || '/' || id, name, mime, bytes, 'stored', repeat(sha, 64),
       bytes, mime, now(), now() + interval '1 hour'
from (values
  -- What came in the conversations.
  ('d3350000-0000-4000-8000-000000000001', 'b3350000-0000-4000-8000-00000000000a', 'whatsapp', 'curriculo-ana.pdf', 'application/pdf', 2000, 'a'),
  ('d3350000-0000-4000-8000-000000000002', 'b3350000-0000-4000-8000-00000000000a', 'whatsapp', 'foto.jpg', 'image/jpeg', 2000, 'b'),
  ('d3350000-0000-4000-8000-000000000003', 'b3350000-0000-4000-8000-00000000000a', 'whatsapp', 'curriculo-grande.pdf', 'application/pdf', 20000000, 'c'),
  ('d3350000-0000-4000-8000-000000000004', 'b3350000-0000-4000-8000-00000000000a', 'whatsapp', 'modelo.pdf', 'application/pdf', 2000, 'd'),
  ('d3350000-0000-4000-8000-000000000005', 'b3350000-0000-4000-8000-00000000000a', 'whatsapp', 'curriculo-bruno.pdf', 'application/pdf', 2000, 'e'),
  ('d3350000-0000-4000-8000-000000000006', 'b3350000-0000-4000-8000-00000000000a', 'whatsapp', 'curriculo-bia.pdf', 'application/pdf', 2000, 'f'),
  ('d3350000-0000-4000-8000-000000000007', 'b3350000-0000-4000-8000-00000000000b', 'whatsapp', 'curriculo-ana.pdf', 'application/pdf', 2000, 'a'),
  -- The backend's copies, of the hiring: one with other bytes, one with Ana's, one more of hers.
  ('d3350000-0000-4000-8000-000000000011', 'b3350000-0000-4000-8000-00000000000a', 'hiring', 'curriculo-ana.pdf', 'application/pdf', 2000, '1'),
  ('d3350000-0000-4000-8000-000000000012', 'b3350000-0000-4000-8000-00000000000a', 'hiring', 'curriculo-ana.pdf', 'application/pdf', 2000, 'a'),
  ('d3350000-0000-4000-8000-000000000013', 'b3350000-0000-4000-8000-00000000000a', 'hiring', 'curriculo-ana.pdf', 'application/pdf', 2000, 'a')
) as f (id, org, purpose, name, mime, bytes, sha);

insert into public.wa_messages (org_id, conversation_id, number_id, direction, origin, kind, status, media_status, media_mime,
                                media_filename, media_file_id)
select org::uuid, conv::uuid, num::uuid, dir, 'cloud', kind, case when dir = 'in' then 'received' else 'sent' end, 'stored', mime,
       name, file::uuid
from (values
  ('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000001', 'f3350000-0000-4000-8000-00000000000a', 'in', 'document', 'application/pdf', 'curriculo-ana.pdf', 'd3350000-0000-4000-8000-000000000001'),
  ('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000001', 'f3350000-0000-4000-8000-00000000000a', 'in', 'image', 'image/jpeg', 'foto.jpg', 'd3350000-0000-4000-8000-000000000002'),
  ('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000001', 'f3350000-0000-4000-8000-00000000000a', 'in', 'document', 'application/pdf', 'curriculo-grande.pdf', 'd3350000-0000-4000-8000-000000000003'),
  ('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000001', 'f3350000-0000-4000-8000-00000000000a', 'out', 'document', 'application/pdf', 'modelo.pdf', 'd3350000-0000-4000-8000-000000000004'),
  ('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000002', 'f3350000-0000-4000-8000-00000000000a', 'in', 'document', 'application/pdf', 'curriculo-bruno.pdf', 'd3350000-0000-4000-8000-000000000005'),
  ('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000003', 'f3350000-0000-4000-8000-00000000000a', 'in', 'document', 'application/pdf', 'curriculo-bia.pdf', 'd3350000-0000-4000-8000-000000000006'),
  ('b3350000-0000-4000-8000-00000000000b', 'c3350000-0000-4000-8000-000000000004', 'f3350000-0000-4000-8000-00000000000b', 'in', 'document', 'application/pdf', 'curriculo-ana.pdf', 'd3350000-0000-4000-8000-000000000007')
) as m (org, conv, num, dir, kind, mime, name, file);

create temp table res (name text primary key, payload jsonb);
create function pg_temp.got(key text, field text) returns text language sql as $$
  select payload ->> field from res where name = key
$$;

-- Ana writes about the open vacancy: ONE's attendance makes her its candidate, with no résumé (0324).
insert into res values ('ana', public.candidate_from_conversation('b3350000-0000-4000-8000-00000000000a',
  'e3350000-0000-4000-8000-000000000001', 'Ana Souza', '5562999990001'));
-- Bia stays only on the closed vacancy.
insert into public.candidates (org_id, vacancy_id, name, phone, source, reading)
values ('b3350000-0000-4000-8000-00000000000a', 'e3350000-0000-4000-8000-000000000002', 'Bia Reis', '5562999990003', 'whatsapp', 'none');

-- 1-2. Only the backend calls either function.
select ok(
  not has_function_privilege('authenticated', 'public.conversation_resume_candidate(uuid, uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.conversation_resume_candidate(uuid, uuid, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.conversation_resume_candidate(uuid, uuid, uuid)', 'execute'),
  'only the backend asks whose résumé a file of the conversation is'
);
select ok(
  not has_function_privilege('authenticated', 'public.candidate_resume_from_conversation(uuid, uuid, uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.candidate_resume_from_conversation(uuid, uuid, uuid, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.candidate_resume_from_conversation(uuid, uuid, uuid, uuid)', 'execute'),
  'only the backend joins a résumé to a candidate'
);

-- 3. Ana's PDF is for her card, though WhatsApp names her number without the ninth digit.
insert into res values ('look_ana', public.conversation_resume_candidate('b3350000-0000-4000-8000-00000000000a',
  'c3350000-0000-4000-8000-000000000001', 'd3350000-0000-4000-8000-000000000001'));
select ok(
  pg_temp.got('look_ana', 'code') = 'candidate' and pg_temp.got('look_ana', 'candidate_id') = pg_temp.got('ana', 'id')
  and pg_temp.got('look_ana', 'mime') = 'application/pdf'
  and pg_temp.got('look_ana', 'storage_path') = 'org/b3350000-0000-4000-8000-00000000000a/whatsapp/d3350000-0000-4000-8000-000000000001',
  'a PDF Ana sent is for her card, with or without the ninth digit'
);

-- 4-5. A photo and a file too large are not a résumé; a file the firm sent is not hers.
select is(
  array[
    public.conversation_resume_candidate('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000001',
      'd3350000-0000-4000-8000-000000000002') ->> 'code',
    public.conversation_resume_candidate('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000001',
      'd3350000-0000-4000-8000-000000000003') ->> 'code'
  ],
  array['not_a_resume', 'not_a_resume'],
  'a photo or a file larger than a résumé may be is not a résumé'
);
select is(
  public.conversation_resume_candidate('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000001',
    'd3350000-0000-4000-8000-000000000004') ->> 'code',
  'not_found',
  'a file the firm sent in the conversation is not the person''s'
);

-- 6-7. A number with no candidate has none; nor one only on a closed vacancy.
select is(
  public.conversation_resume_candidate('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000002',
    'd3350000-0000-4000-8000-000000000005') ->> 'code',
  'not_candidate',
  'a PDF from a number with no candidate is no candidate''s résumé'
);
select is(
  public.conversation_resume_candidate('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000003',
    'd3350000-0000-4000-8000-000000000006') ->> 'code',
  'not_candidate',
  'a candidate only on a closed vacancy takes no résumé'
);

-- 8-9. Prado reaches nothing of Lima: neither her conversation nor her file, and its own Ana is no candidate there.
select is(
  array[
    public.conversation_resume_candidate('b3350000-0000-4000-8000-00000000000b', 'c3350000-0000-4000-8000-000000000001',
      'd3350000-0000-4000-8000-000000000001') ->> 'code',
    public.conversation_resume_candidate('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000001',
      'd3350000-0000-4000-8000-000000000007') ->> 'code'
  ],
  array['not_found', 'not_found'],
  'another firm''s conversation or file is not found'
);
select is(
  public.conversation_resume_candidate('b3350000-0000-4000-8000-00000000000b', 'c3350000-0000-4000-8000-000000000004',
    'd3350000-0000-4000-8000-000000000007') ->> 'code',
  'not_candidate',
  'the same number at another firm finds none of Lima''s candidates'
);

-- 10-11. The copy joins only with the same bytes, and only from a conversation of her number.
select is(
  public.candidate_resume_from_conversation('b3350000-0000-4000-8000-00000000000a', pg_temp.got('ana', 'id')::uuid,
    'd3350000-0000-4000-8000-000000000011', 'd3350000-0000-4000-8000-000000000001') ->> 'code',
  'invalid_data',
  'a copy with other bytes does not join'
);
select is(
  public.candidate_resume_from_conversation('b3350000-0000-4000-8000-00000000000a', pg_temp.got('ana', 'id')::uuid,
    'd3350000-0000-4000-8000-000000000012', 'd3350000-0000-4000-8000-000000000005') ->> 'code',
  'not_found',
  'a file from another number''s conversation does not join her card'
);

-- 12-14. Her copy joins; ONE owes its reading; her history and the record say it.
insert into res values ('join', public.candidate_resume_from_conversation('b3350000-0000-4000-8000-00000000000a',
  pg_temp.got('ana', 'id')::uuid, 'd3350000-0000-4000-8000-000000000012', 'd3350000-0000-4000-8000-000000000001'));
select ok(
  pg_temp.got('join', 'code') = 'attached' and exists (
    select 1 from public.candidates c
    where c.id = pg_temp.got('ana', 'id')::uuid and c.resume_file_id = 'd3350000-0000-4000-8000-000000000012'
      and c.reading = 'waiting' and c.reading_attempts = 0
  ),
  'her copy joins her card and waits for ONE''s reading'
);
select ok(
  exists (
    select 1 from public.candidate_events e
    where e.candidate_id = pg_temp.got('ana', 'id')::uuid and e.kind = 'resume' and e.actor_id is null
      and e.data ->> 'source' = 'whatsapp'
  ) and exists (
    select 1 from public.audit_events a
    where a.entity_id = pg_temp.got('ana', 'id') and a.action = 'candidate.resume_joined' and a.actor_id is null
  ),
  'her history says the résumé came by WhatsApp, and the record keeps it'
);
select ok(
  exists (
    select 1 from public.candidate_reading_due(50) d
    where d.candidate_id = pg_temp.got('ana', 'id')::uuid and d.file_id = 'd3350000-0000-4000-8000-000000000012'
      and d.mime = 'application/pdf'
  ),
  'ONE''s reading takes it as any résumé'
);

-- 15-16. Once she has one, another does not take its place.
select is(
  public.conversation_resume_candidate('b3350000-0000-4000-8000-00000000000a', 'c3350000-0000-4000-8000-000000000001',
    'd3350000-0000-4000-8000-000000000001') ->> 'code',
  'already_has',
  'a candidate with a résumé is said to have one'
);
select is(
  public.candidate_resume_from_conversation('b3350000-0000-4000-8000-00000000000a', pg_temp.got('ana', 'id')::uuid,
    'd3350000-0000-4000-8000-000000000013', 'd3350000-0000-4000-8000-000000000001') ->> 'code',
  'already_has',
  'a second copy does not replace her résumé'
);

-- 17. Prado cannot join anything to Lima's candidate.
select is(
  public.candidate_resume_from_conversation('b3350000-0000-4000-8000-00000000000b', pg_temp.got('ana', 'id')::uuid,
    'd3350000-0000-4000-8000-000000000013', 'd3350000-0000-4000-8000-000000000007') ->> 'code',
  'not_candidate',
  'another firm cannot join a résumé to a candidate of Lima'
);

-- 18. The copy that did not join is still the hiring's to take back after a day (0324).
update public.files set created_at = now() - interval '2 days' where id = 'd3350000-0000-4000-8000-000000000013';
select ok(
  exists (select 1 from public.hiring_unused_documents(500) u where u.file_id = 'd3350000-0000-4000-8000-000000000013')
  and not exists (select 1 from public.hiring_unused_documents(500) u where u.file_id = 'd3350000-0000-4000-8000-000000000012'),
  'a copy no candidate took is taken back, and hers is kept'
);

select * from finish();
rollback;
