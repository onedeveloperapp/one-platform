begin;
create extension if not exists pgtap;
select plan(16);

-- ============================================================
-- The lawyer's extension: its version, and the lookup with no panel open (0317). Ana, partner of firm A, files and
-- looks up by her extension at the eproc of TJSP. Her extension says its version in every call, kept on her link;
-- the least version ONE gives work to is data. She alone turns her lookups with no panel open off and on (the backend
-- for the link that calls, or Ana in ONE), never a colleague. A lookup that no one was there to finish never holds
-- the filing back from her panel, and two of them in a day end the lookups with no panel for it that day. A filing
-- owed a lookup for a day is told to her once. Firm B reads none of it, and no person calls the backend's functions.
--
-- Every person, firm, name and number here is invented: the CPF is one every manual uses as an example.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3170000-0000-4000-8000-000000000001', 'ana@lima-versao.invalid', 'Ana Lima'),
  ('a3170000-0000-4000-8000-000000000002', 'bia@lima-versao.invalid', 'Bia Lima'),
  ('a3170000-0000-4000-8000-000000000003', 'caio@prado-versao.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3170000-0000-4000-8000-00000000000a', 'Lima Advogados', 'lima-versao', 'a3170000-0000-4000-8000-000000000001'),
  ('b3170000-0000-4000-8000-00000000000b', 'Prado Advocacia', 'prado-versao', 'a3170000-0000-4000-8000-000000000003');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3170000-0000-4000-8000-00000000000a', 'a3170000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3170000-0000-4000-8000-00000000000a', 'a3170000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3170000-0000-4000-8000-00000000000b', 'a3170000-0000-4000-8000-000000000003', 'owner', 'socio');
insert into public.oab_registrations (user_id, uf, number) values
  ('a3170000-0000-4000-8000-000000000001', 'SP', '31701'),
  ('a3170000-0000-4000-8000-000000000002', 'SP', '31702'),
  ('a3170000-0000-4000-8000-000000000003', 'SP', '31703');
insert into public.airlines (iata, name, country, legal_name, court_names) values
  ('ZZ', 'Companhia de Teste', 'BR', 'COMPANHIA AEREA DE TESTE SA', array['COMPANHIA AEREA DE TESTE SA'])
on conflict (iata) do update set court_names = excluded.court_names, active = true;

-- Ana's extension, linked, and Caio's, of firm B.
insert into public.extension_links (id, org_id, user_id, token_hash, label, linked_at, last_seen_at) values
  ('c3170000-0000-4000-8000-000000000001', 'b3170000-0000-4000-8000-00000000000a',
   'a3170000-0000-4000-8000-000000000001', repeat('a', 64), 'Chrome', now() - interval '1 day', now() - interval '1 day'),
  ('c3170000-0000-4000-8000-000000000003', 'b3170000-0000-4000-8000-00000000000b',
   'a3170000-0000-4000-8000-000000000003', repeat('c', 64), 'Chrome', now() - interval '1 day', now() - interval '1 day');

create temporary table res (key text primary key, value jsonb);
grant all on res to authenticated, service_role, anon;

create function pg_temp.sign_in(who uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', 'aal2')::text, true); $$;
create function pg_temp.as_backend() returns void language sql as
$$ select set_config('request.jwt.claims', '{"role":"service_role"}', true); $$;
create function pg_temp.got(key text, field text) returns text language sql as
$$ select value ->> got.field from res where res.key = got.key; $$;
-- Whether the filing of `name` is owed a lookup to Ana, and whether with no panel open.
create function pg_temp.owed(name text) returns text language sql as
$$ select coalesce((select case when o.unattended then 'alone' else 'panel' end
   from public.filing_lookups_owed('b3170000-0000-4000-8000-00000000000a', 'a3170000-0000-4000-8000-000000000001') o
   where o.submission_id = pg_temp.got(name, 'submission_id')::uuid), 'no'); $$;
-- A lookup of the filing of `name` that ended `minutes` ago, stopped with `why`.
create function pg_temp.ended(name text, why text, minutes integer) returns void language sql as
$$ insert into public.filing_lookups (org_id, submission_id, person_id, system_key, status, error, finished_at, claimed_at)
   values ('b3170000-0000-4000-8000-00000000000a', pg_temp.got(name, 'submission_id')::uuid,
           'a3170000-0000-4000-8000-000000000001', 'eproc-tjsp', 'stopped', why,
           now() - make_interval(mins => minutes), now() - make_interval(mins => minutes + 1)); $$;

-- What a call of set_extension_link_background by whoever signed in comes to: ok, or the error's code.
create function pg_temp.try_background(link uuid, turned boolean) returns text language plpgsql as $$
begin
  perform public.set_extension_link_background(link, turned);
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;

-- A case of firm A against the airline of the test, with a planned lawsuit at `court` on `system`, Ana its lawyer, an
-- accepted petition and a package of it ready, and its filing by a batch of Ana's extension, sent two days ago, in
-- `status` (`channel` the way it went).
create function pg_temp.went(name text, client text, cpf text, court text, system text, channel text, status text)
returns void language plpgsql as $$
declare
  org uuid := 'b3170000-0000-4000-8000-00000000000a';
  who uuid := 'a3170000-0000-4000-8000-000000000001';
  made jsonb;
  lawsuit uuid := gen_random_uuid();
  package uuid := gen_random_uuid();
  batch uuid := gen_random_uuid();
  submission uuid := gen_random_uuid();
  file jsonb;
  document uuid := gen_random_uuid();
begin
  perform pg_temp.sign_in(who);
  set local role authenticated;
  made := public.create_case(org, 'cancellation', 'ZZ', date '2026-09-20',
    jsonb_strip_nulls(jsonb_build_object('full_name', client, 'cpf', cpf,
                       'phone', '5511977' || lpad((abs(hashtext(name)) % 1000000)::text, 6, '0'),
                       'email', name || '@cliente.invalid')));
  reset role;
  update public.cases set status = 'drafting' where id = (made ->> 'case_id')::uuid;
  insert into public.proceedings (id, org_id, case_id, kind, court, comarca, status)
  values (lawsuit, org, (made ->> 'case_id')::uuid, 'juizado', court, 'São Paulo', 'planned');
  update public.proceedings set system = went.system, system_approved_by = who, system_approved_at = now() where id = lawsuit;
  insert into public.proceeding_parties (proceeding_id, party_id, org_id) values (lawsuit, (made ->> 'party_id')::uuid, org);
  insert into public.proceeding_lawyers (proceeding_id, user_id, org_id) values (lawsuit, who, org);
  perform pg_temp.as_backend();
  set local role service_role;
  file := public.reserve_file(org, 'upload', 'inicial.pdf', 'application/pdf', 300000);
  perform public.confirm_file((file ->> 'file_id')::uuid, repeat('a', 64), 300000, 'application/pdf', 8);
  reset role;
  insert into public.case_documents (id, org_id, case_id, file_id, kind, source, status, decided_at)
  values (document, org, (made ->> 'case_id')::uuid, (file ->> 'file_id')::uuid, 'petition', 'firm', 'accepted', now());
  insert into public.filing_packages (id, org_id, case_id, proceeding_id, court, system, kind, status, petition_document_id,
                                      built_at)
  values (package, org, (made ->> 'case_id')::uuid, lawsuit, court, went.system, 'juizado', 'ready', document,
          now() - interval '3 days');
  insert into public.filing_package_items (org_id, package_id, position, name, file_id, document_id, bytes, pages)
  values (org, package, 1, '01-peticao-inicial.pdf', (file ->> 'file_id')::uuid, document, 300000, 8);
  if channel in ('browser', 'extension') then
    insert into public.filing_batches (id, org_id, person_id, system_key, way, status, error, claims, started_at, finished_at)
    values (batch, org, who, coalesce((select key from public.court_screen_systems where court_screen_systems.court = went.court
                                        and court_screen_systems.system = went.system), 'eproc-tjsp'),
            channel, 'stopped', 'unknown_outcome', 1, now() - interval '2 days', now() - interval '2 days');
  else
    batch := null;
  end if;
  insert into public.filing_submissions (id, org_id, case_id, proceeding_id, package_id, channel, status, claims, attempts,
                                         sent_at, error, batch_id, learning, requested_by)
  values (submission, org, (made ->> 'case_id')::uuid, lawsuit, package, channel, status, 1, 1,
          now() - interval '2 days', case when status = 'unknown' then 'no_answer' end, batch, true, who);
  insert into res values (name, made || jsonb_build_object('proceeding_id', lawsuit, 'package_id', package,
                                                           'submission_id', submission));
end;
$$;


select pg_temp.went('um', 'Cliente Um de Teste', '52998224725', 'TJSP', 'eproc', 'extension', 'unknown');
select pg_temp.went('dois', 'Cliente Dois', null, 'TJSP', 'eproc', 'extension', 'unknown');
select pg_temp.went('tres', 'Cliente Tres', null, 'TJSP', 'eproc', 'extension', 'unknown');
select pg_temp.went('quatro', 'Cliente Quatro', null, 'TJSP', 'eproc', 'extension', 'unknown');
-- The third went two hours ago: not yet a day owed.
update public.filing_submissions set sent_at = now() - interval '2 hours', updated_at = now() - interval '2 hours'
where id = pg_temp.got('tres', 'submission_id')::uuid;

-- ---------- What each extension is ----------

select ok(
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'extension_links'
          and column_name = 'version')
  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'extension_links'
              and column_name = 'background_lookups' and column_default = 'true')
  and exists (select 1 from information_schema.columns where table_schema = 'public'
              and table_name = 'court_screen_systems' and column_name = 'entry_path'),
  'a link keeps its version and whether it looks up alone, on unless the lawyer turns it off, and a system its entry'
);

select pg_temp.as_backend();
set local role service_role;
insert into res values ('minimum', to_jsonb(public.extension_minimum_version()));
insert into res values ('who', public.extension_link_of(repeat('a', 64), '0.6.0'));
reset role;
insert into res values ('kept', to_jsonb((select version from public.extension_links
                                          where id = 'c3170000-0000-4000-8000-000000000001')));
select pg_temp.as_backend();
set local role service_role;
insert into res values ('bad', public.extension_link_of(repeat('a', 64), '0.6'));
insert into res values ('none', public.extension_link_of(repeat('a', 64), null));
reset role;

select ok(
  (select value from res where key = 'minimum') = '"0.6.0"'::jsonb
  and (select is_public from public.platform_settings where key = 'extension'),
  'the least version ONE gives work to is data, public for the settings to compare'
);
select ok(
  pg_temp.got('who', 'ok')::boolean and pg_temp.got('who', 'background') = 'true'
  and pg_temp.got('who', 'minimum') = '0.6.0' and (select value from res where key = 'kept') = '"0.6.0"'::jsonb,
  'the link of a call says whether it looks up alone and the least version, and keeps the version the call said'
);
select is(
  (select version from public.extension_links where id = 'c3170000-0000-4000-8000-000000000001'),
  '0.6.0',
  'a call with no version, or with one that is not a version, leaves the version kept'
);

select pg_temp.sign_in('a3170000-0000-4000-8000-000000000001');
set local role authenticated;
insert into res values ('ana_reads', to_jsonb((select array_agg(version || ':' || background_lookups::text)
                                               from public.extension_links)));
reset role;
select pg_temp.sign_in('a3170000-0000-4000-8000-000000000003');
set local role authenticated;
insert into res values ('caio_reads', to_jsonb((select count(*) from public.extension_links
                                                where org_id = 'b3170000-0000-4000-8000-00000000000a')));
reset role;
select ok(
  (select value from res where key = 'ana_reads') = '["0.6.0:true"]'::jsonb
  and (select value from res where key = 'caio_reads') = '0'::jsonb,
  'the lawyer reads the version of her own link and whether it looks up alone; another firm reads none of it'
);

-- ---------- Whether it looks up alone: the lawyer's choice ----------

select pg_temp.as_backend();
set local role service_role;
insert into res values ('off', public.set_extension_link_background('c3170000-0000-4000-8000-000000000001', false));
reset role;
select ok(
  pg_temp.got('off', 'code') = 'off'
  and not (select background_lookups from public.extension_links where id = 'c3170000-0000-4000-8000-000000000001')
  and exists (select 1 from public.audit_events where action = 'extension_link.background'
              and entity_id = 'c3170000-0000-4000-8000-000000000001'
              and actor_id = 'a3170000-0000-4000-8000-000000000001' and metadata ->> 'on' = 'false'),
  'the panel of the link turns its lookups with no panel open off, recorded as the lawyer''s'
);

select pg_temp.sign_in('a3170000-0000-4000-8000-000000000002');
set local role authenticated;
insert into res values ('bia_try', to_jsonb(pg_temp.try_background('c3170000-0000-4000-8000-000000000001', true)));
reset role;
select is((select value from res where key = 'bia_try'), '"42501"'::jsonb, 'a colleague never turns them on or off for her');

select pg_temp.sign_in('a3170000-0000-4000-8000-000000000001');
set local role authenticated;
insert into res values ('on', public.set_extension_link_background('c3170000-0000-4000-8000-000000000001', true));
insert into res values ('same', public.set_extension_link_background('c3170000-0000-4000-8000-000000000001', true));
reset role;
update public.extension_links set ended_at = now(), end_reason = 'by_lawyer'
where id = 'c3170000-0000-4000-8000-000000000003';
select pg_temp.as_backend();
set local role service_role;
insert into res values ('ended', public.set_extension_link_background('c3170000-0000-4000-8000-000000000003', false));
reset role;
select ok(
  pg_temp.got('on', 'code') = 'on' and pg_temp.got('same', 'code') = 'unchanged'
  and pg_temp.got('ended', 'code') = 'not_found'
  and (select background_lookups from public.extension_links where id = 'c3170000-0000-4000-8000-000000000001'),
  'she turns them on in ONE herself; a link that ended takes no choice'
);

-- ---------- What is owed, and whether alone ----------

select pg_temp.as_backend();
set local role service_role;
insert into res values ('fresh', to_jsonb(pg_temp.owed('um')));
reset role;
select pg_temp.ended('um', 'unattended_login', 5);
select pg_temp.as_backend();
set local role service_role;
insert into res values ('one_alone', to_jsonb(pg_temp.owed('um')));
reset role;
select pg_temp.ended('um', 'unattended_question', 2);
select pg_temp.as_backend();
set local role service_role;
insert into res values ('two_alone', to_jsonb(pg_temp.owed('um')));
reset role;
select pg_temp.ended('dois', 'by_lawyer', 30);
select pg_temp.ended('quatro', 'by_lawyer', 120);
select pg_temp.as_backend();
set local role service_role;
insert into res values ('held', to_jsonb(pg_temp.owed('dois')));
insert into res values ('after', to_jsonb(pg_temp.owed('quatro')));
reset role;

select is((select value from res where key = 'fresh'), '"alone"'::jsonb,
  'a filing that may be at the court is owed a lookup, with no panel open too');
select is((select value from res where key = 'one_alone'), '"alone"'::jsonb,
  'a lookup no one was there to finish never holds it back, from the panel nor alone');
select is((select value from res where key = 'two_alone'), '"panel"'::jsonb,
  'two in a day leave it to the panel for that day');
select ok(
  (select value from res where key = 'held') = '"no"'::jsonb and (select value from res where key = 'after') = '"alone"'::jsonb,
  'a stop of the lawyer''s own holds it for an hour, as before'
);

-- ---------- A filing owed a lookup for a day, told once ----------

select pg_temp.as_backend();
set local role service_role;
insert into res values ('asks', to_jsonb((
  select array_agg(r.key order by r.key) from public.filing_lookup_asks_owed(50) o
  join res r on r.value ->> 'submission_id' = o.submission_id::text
  where o.user_id = 'a3170000-0000-4000-8000-000000000001')));
insert into res values ('asked', public.reserve_filing_lookup_ask(pg_temp.got('um', 'submission_id')::uuid,
  'a3170000-0000-4000-8000-000000000001', array['Ana', 'eproc do TJSP', 'o ONE precisa conferir uma ação']));
insert into res values ('asked_again', public.reserve_filing_lookup_ask(pg_temp.got('um', 'submission_id')::uuid,
  'a3170000-0000-4000-8000-000000000001', array['Ana', 'eproc do TJSP', 'o ONE precisa conferir uma ação']));
insert into res values ('asks_after', to_jsonb((
  select array_agg(r.key order by r.key) from public.filing_lookup_asks_owed(50) o
  join res r on r.value ->> 'submission_id' = o.submission_id::text
  where o.user_id = 'a3170000-0000-4000-8000-000000000001')));
reset role;

select is((select value from res where key = 'asks'), '["quatro", "um"]'::jsonb,
  'a filing owed a lookup for a day is to be told to the lawyer of its batch; one held by her stop, or that went today, not yet');
select ok(
  pg_temp.got('asked', 'code') = 'skipped' and pg_temp.got('asked', 'reason') = 'no_phone'
  and pg_temp.got('asked', 'user_id') = 'a3170000-0000-4000-8000-000000000001'
  and pg_temp.got('asked_again', 'code') = 'not_owed'
  and (select value from res where key = 'asks_after') = '["quatro"]'::jsonb
  and exists (select 1 from public.audit_events where action = 'filing_lookup.asked'
              and entity_id = pg_temp.got('um', 'submission_id')),
  'it is told once: with no WhatsApp of hers, kept as skipped with why, the bell still hers to ring'
);

select pg_temp.sign_in('a3170000-0000-4000-8000-000000000001');
set local role authenticated;
insert into res values ('ana_asks', to_jsonb((select count(*) from public.filing_lookup_asks)));
reset role;
select pg_temp.sign_in('a3170000-0000-4000-8000-000000000003');
set local role authenticated;
insert into res values ('caio_asks', to_jsonb((select count(*) from public.filing_lookup_asks)));
reset role;
select ok(
  (select value from res where key = 'ana_asks') = '1'::jsonb and (select value from res where key = 'caio_asks') = '0'::jsonb,
  'the firm reads what ONE told its lawyer; another firm reads none of it'
);

select ok(
  not has_function_privilege('authenticated', 'public.extension_link_of(text, text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.extension_minimum_version()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.filing_lookup_asks_owed(integer, uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.reserve_filing_lookup_ask(uuid, uuid, text[])', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.filing_lookups_owed(uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.set_extension_link_background(uuid, boolean)', 'EXECUTE')
  and not has_table_privilege('authenticated', 'public.filing_lookup_asks', 'INSERT'),
  'no person calls the backend''s functions nor writes what ONE told'
);

select * from finish();
rollback;
