begin;
create extension if not exists pgtap;
select plan(19);

-- ============================================================
-- ONE looks in the court's system for a filing that may be there (0314). Ana, partner of firm A, files by her
-- extension at the eproc of TJSP. A filing of hers that may be at the court is owed a lookup to her extension (never
-- to a colleague who neither signs the lawsuit nor sent it, never one of the test court, of a system without the
-- extension, or already filed). Her lookup is hers under its claim; one a runner left is taken again after ten
-- minutes. What the extension found takes the lawsuit as filed with its package and the court's list as receipt; a
-- number of another court, or of another lawsuit of the firm, is unclear; nothing is written over a filing that no
-- longer waits. Firm B reads none of it, and no person calls any of it.
--
-- Every person, firm, name and number here is invented: the lawsuits are of 2099, and the CPF is one every manual
-- uses as an example.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3140000-0000-4000-8000-000000000001', 'ana@lima-consulta.invalid', 'Ana Lima'),
  ('a3140000-0000-4000-8000-000000000002', 'bia@lima-consulta.invalid', 'Bia Lima'),
  ('a3140000-0000-4000-8000-000000000003', 'caio@prado-consulta.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3140000-0000-4000-8000-00000000000a', 'Lima Advogados', 'lima-consulta', 'a3140000-0000-4000-8000-000000000001'),
  ('b3140000-0000-4000-8000-00000000000b', 'Prado Advocacia', 'prado-consulta', 'a3140000-0000-4000-8000-000000000003');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3140000-0000-4000-8000-00000000000a', 'a3140000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3140000-0000-4000-8000-00000000000a', 'a3140000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3140000-0000-4000-8000-00000000000b', 'a3140000-0000-4000-8000-000000000003', 'owner', 'socio');
insert into public.oab_registrations (user_id, uf, number) values
  ('a3140000-0000-4000-8000-000000000001', 'SP', '31401'),
  ('a3140000-0000-4000-8000-000000000002', 'SP', '31402'),
  ('a3140000-0000-4000-8000-000000000003', 'SP', '31403');
insert into public.airlines (iata, name, country, legal_name, court_names) values
  ('ZZ', 'Companhia de Teste', 'BR', 'COMPANHIA AEREA DE TESTE SA', array['COMPANHIA AEREA DE TESTE SA'])
on conflict (iata) do update set court_names = excluded.court_names, active = true;

create temporary table res (key text primary key, value jsonb);
grant all on res to authenticated, service_role, anon;

create function pg_temp.sign_in(who uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', 'aal2')::text, true); $$;
create function pg_temp.as_backend() returns void language sql as
$$ select set_config('request.jwt.claims', '{"role":"service_role"}', true); $$;
create function pg_temp.got(key text, field text) returns text language sql as
$$ select value ->> got.field from res where res.key = got.key; $$;
create function pg_temp.sub_of(name text) returns public.filing_submissions language sql as
$$ select s from public.filing_submissions s where s.package_id = pg_temp.got(name, 'package_id')::uuid; $$;
-- The cases whose filing is owed a lookup to `who`, by their names here; and whether one of them is.
create function pg_temp.owed(who uuid) returns text[] language sql as
$$ select coalesce(array_agg(r.key order by r.key), '{}')
   from public.filing_lookups_owed('b3140000-0000-4000-8000-00000000000a', who) o
   join res r on r.value ? 'package_id' and r.value ->> 'submission_id' = o.submission_id::text; $$;
create function pg_temp.is_owed(name text) returns boolean language sql as
$$ select name = any (pg_temp.owed('a3140000-0000-4000-8000-000000000001')); $$;

-- A case of firm A against the airline of the test, with a planned lawsuit at `court` on `system`, Ana its lawyer, an
-- accepted petition and a package of it ready, and its filing by a batch of Ana's extension, sent two days ago, in
-- `status` (`channel` the way it went).
create function pg_temp.went(name text, client text, cpf text, court text, system text, channel text, status text)
returns void language plpgsql as $$
declare
  org uuid := 'b3140000-0000-4000-8000-00000000000a';
  who uuid := 'a3140000-0000-4000-8000-000000000001';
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

-- A receipt the backend made, of purpose filing_receipt, stored.
create function pg_temp.receipt() returns uuid language plpgsql as $$
declare
  file jsonb;
begin
  perform pg_temp.as_backend();
  set local role service_role;
  file := public.reserve_file('b3140000-0000-4000-8000-00000000000a', 'filing_receipt', 'recibo.pdf', 'application/pdf', 20000);
  perform public.confirm_file((file ->> 'file_id')::uuid, repeat('b', 64), 20000, 'application/pdf', 1);
  reset role;
  return (file ->> 'file_id')::uuid;
end;
$$;

select pg_temp.went('um', 'Cliente Um de Teste', '52998224725', 'TJSP', 'eproc', 'extension', 'unknown');
select pg_temp.went('dois', 'Cliente Dois', null, 'TJSP', 'eproc', 'test_court', 'unknown');
select pg_temp.went('tres', 'Cliente Tres', null, 'TJRJ', 'eproc', 'extension', 'unknown');
select pg_temp.went('quatro', 'Cliente Quatro', null, 'TJSP', 'eproc', 'extension', 'filed');
select pg_temp.went('cinco', 'Cliente Cinco', null, 'TJSP', 'eproc', 'extension', 'unknown');
select pg_temp.went('seis', 'Cliente Seis', null, 'TJSP', 'eproc', 'extension', 'unknown');
select pg_temp.went('sete', 'Cliente Sete', null, 'TJSP', 'eproc', 'extension', 'unknown');
select pg_temp.went('oito', 'Cliente Oito', null, 'TJSP', 'eproc', 'extension', 'unknown');
select pg_temp.went('nove', 'Cliente Nove', null, 'TJSP', 'eproc', 'extension', 'unknown');

-- ---------- What is owed, and to whom ----------

select pg_temp.as_backend();
set local role service_role;
insert into res values ('owed_ana', to_jsonb(pg_temp.owed('a3140000-0000-4000-8000-000000000001')));
insert into res values ('owed_bia', to_jsonb(pg_temp.owed('a3140000-0000-4000-8000-000000000002')));
insert into res values ('started', public.start_filing_lookup(pg_temp.got('um', 'submission_id')::uuid,
  'a3140000-0000-4000-8000-000000000001', null));
insert into res values ('again', public.start_filing_lookup(pg_temp.got('um', 'submission_id')::uuid,
  'a3140000-0000-4000-8000-000000000001', null));
insert into res values ('by_bia', public.start_filing_lookup(pg_temp.got('cinco', 'submission_id')::uuid,
  'a3140000-0000-4000-8000-000000000002', null));
insert into res values ('to_find', public.filing_lookup_to_find(pg_temp.got('started', 'lookup_id')::uuid, 1));
insert into res values ('touched', jsonb_build_object(
  'right', public.touch_filing_lookup(pg_temp.got('started', 'lookup_id')::uuid, 1),
  'wrong', public.touch_filing_lookup(pg_temp.got('started', 'lookup_id')::uuid, 2)));
reset role;

select is(
  (select value from res where key = 'owed_ana'),
  '["cinco", "nove", "oito", "seis", "sete", "um"]'::jsonb,
  'a filing that may be at the court is owed a lookup to the lawyer who signs it, at a system of the extension, never of the test court nor one filed'
);
select is((select value from res where key = 'owed_bia'), '[]'::jsonb,
  'a colleague who neither signs the lawsuit nor sent it is owed none');
select ok(
  pg_temp.got('started', 'ok')::boolean and pg_temp.got('started', 'claim') = '1'
  and pg_temp.got('started', 'system_key') = 'eproc-tjsp'
  and pg_temp.got('again', 'code') = 'not_available' and pg_temp.got('by_bia', 'code') = 'not_owed',
  'the lookup is the lawyer''s under its first claim, and nobody starts another of it meanwhile'
);
select ok(
  pg_temp.got('to_find', 'court') = 'TJSP' and pg_temp.got('to_find', 'cnj_segment') = '8'
  and pg_temp.got('to_find', 'cnj_code') = '26'
  and (select value -> 'claimants' -> 0 ->> 'name' from res where key = 'to_find') = 'Cliente Um de Teste'
  and (select value -> 'claimants' -> 0 ->> 'cpf' from res where key = 'to_find') = '52998224725'
  and (select value -> 'defendant' ->> 'airline' from res where key = 'to_find') = 'ZZ'
  and (select value -> 'lawyer' ->> 'number' from res where key = 'to_find') = '31401'
  and pg_temp.got('to_find', 'sent_at') is not null,
  'it hands what to look for: the court and its digits, the claimant, the airline, the lawyer and the day it went'
);
select ok(
  pg_temp.got('touched', 'right')::boolean and not pg_temp.got('touched', 'wrong')::boolean,
  'only the runner that holds it keeps its claim'
);

-- A runner that stopped left it: after ten minutes, it is taken again.
update public.filing_lookups set claimed_at = now() - interval '11 minutes'
where id = pg_temp.got('started', 'lookup_id')::uuid;
select pg_temp.as_backend();
set local role service_role;
insert into res values ('retaken', public.start_filing_lookup(pg_temp.got('um', 'submission_id')::uuid,
  'a3140000-0000-4000-8000-000000000001', null));
-- A number of another court.
insert into res values ('other_court', public.record_filing_lookup(pg_temp.got('retaken', 'lookup_id')::uuid, 1,
  'found', '31400054820998190001'));
reset role;

select ok(
  pg_temp.got('retaken', 'ok')::boolean
  and (select status = 'stopped' and error = 'abandoned' from public.filing_lookups
       where id = pg_temp.got('started', 'lookup_id')::uuid),
  'a lookup a runner left is closed as abandoned when another starts'
);
select ok(
  pg_temp.got('other_court', 'code') = 'unclear' and pg_temp.got('other_court', 'reason') = 'number_refused'
  and (pg_temp.sub_of('um')).status = 'unknown'
  and (select status from public.filing_packages where id = pg_temp.got('um', 'package_id')::uuid) = 'ready'
  and exists (select 1 from public.case_events e where e.case_id = pg_temp.got('um', 'case_id')::uuid
              and e.kind = 'filing_unclear_at_court' and e.data ->> 'reason' = 'number_refused')
  and not pg_temp.is_owed('um'),
  'a number of another court is unclear, the filing stays as it was, the case is told, and it is not looked up again today'
);

-- ---------- Found ----------

insert into res values ('receipt', jsonb_build_object('id', pg_temp.receipt()));
select pg_temp.as_backend();
set local role service_role;
insert into res values ('cinco_started', public.start_filing_lookup(pg_temp.got('cinco', 'submission_id')::uuid,
  'a3140000-0000-4000-8000-000000000001', null));
insert into res values ('cinco_found', public.record_filing_lookup(pg_temp.got('cinco_started', 'lookup_id')::uuid, 1,
  'found', '3140001-10.2099.8.26.0100',
  ((now() - interval '1 day') at time zone 'America/Sao_Paulo')::date, pg_temp.got('receipt', 'id')::uuid));
reset role;

select is(pg_temp.got('cinco_found', 'code'), 'found', 'the lawsuit the extension found on the court''s list is filed');
select ok(
  (select pr.status = 'filed' and pr.cnj = '31400011020998260100'
          and pr.filed_at = ((now() - interval '1 day') at time zone 'America/Sao_Paulo')::date
   from public.proceedings pr where pr.id = pg_temp.got('cinco', 'proceeding_id')::uuid)
  and (select status from public.filing_packages where id = pg_temp.got('cinco', 'package_id')::uuid) = 'filed'
  and exists (select 1 from public.filing_package_items i where i.package_id = pg_temp.got('cinco', 'package_id')::uuid),
  'with its number and the day the court''s list shows, its package filed with it and its files kept'
);
select ok(
  ((pg_temp.sub_of('cinco')).status, (pg_temp.sub_of('cinco')).case_number, (pg_temp.sub_of('cinco')).error,
   (pg_temp.sub_of('cinco')).receipt_file_id::text)
    = ('filed'::text, '31400011020998260100'::text, 'number_from_lookup'::text, pg_temp.got('receipt', 'id'))
  and exists (select 1 from public.filing_receipts r where r.package_id = pg_temp.got('cinco', 'package_id')::uuid
              and r.file_id = pg_temp.got('receipt', 'id')::uuid and r.cnj = '31400011020998260100'),
  'its filing is filed with the number found and the court''s list as its receipt'
);
select ok(
  exists (select 1 from public.case_events e where e.case_id = pg_temp.got('cinco', 'case_id')::uuid
          and e.kind = 'filed_found_at_court')
  and (select status = 'found' and case_number = '31400011020998260100' from public.filing_lookups
       where id = pg_temp.got('cinco_started', 'lookup_id')::uuid),
  'the case is told, and the lookup keeps what it found'
);

-- ---------- Not found, a number the firm has, a filing that no longer waits, a stop ----------

select pg_temp.as_backend();
set local role service_role;
insert into res values ('seis_started', public.start_filing_lookup(pg_temp.got('seis', 'submission_id')::uuid,
  'a3140000-0000-4000-8000-000000000001', null));
insert into res values ('seis_none', public.record_filing_lookup(pg_temp.got('seis_started', 'lookup_id')::uuid, 1,
  'not_found'));
insert into res values ('oito_started', public.start_filing_lookup(pg_temp.got('oito', 'submission_id')::uuid,
  'a3140000-0000-4000-8000-000000000001', null));
insert into res values ('oito_used', public.record_filing_lookup(pg_temp.got('oito_started', 'lookup_id')::uuid, 1,
  'found', '31400011020998260100'));
insert into res values ('sete_started', public.start_filing_lookup(pg_temp.got('sete', 'submission_id')::uuid,
  'a3140000-0000-4000-8000-000000000001', null));
reset role;
-- Meanwhile a lawyer attached the receipt of sete.
update public.filing_submissions set status = 'filed', case_number = null, error = 'number_missing'
where id = pg_temp.got('sete', 'submission_id')::uuid;
select pg_temp.as_backend();
set local role service_role;
insert into res values ('sete_late', public.record_filing_lookup(pg_temp.got('sete_started', 'lookup_id')::uuid, 1,
  'found', '31400037720998260100'));
reset role;

select ok(
  pg_temp.got('seis_none', 'code') = 'not_found' and (pg_temp.sub_of('seis')).status = 'unknown'
  and exists (select 1 from public.case_events e where e.case_id = pg_temp.got('seis', 'case_id')::uuid
              and e.kind = 'filing_not_found_at_court'),
  'a lawsuit the court''s search does not show leaves the filing unknown for a lawyer, the case told'
);
select ok(
  pg_temp.got('oito_used', 'code') = 'unclear' and pg_temp.got('oito_used', 'reason') = 'cnj_in_use'
  and (pg_temp.sub_of('oito')).status = 'unknown'
  and (select status from public.filing_packages where id = pg_temp.got('oito', 'package_id')::uuid) = 'ready',
  'a number another lawsuit of the firm has is unclear, and the package stays ready'
);
select ok(
  pg_temp.got('sete_late', 'code') = 'not_unknown' and (pg_temp.sub_of('sete')).case_number is null
  and (select status = 'stopped' and error = 'not_unknown' from public.filing_lookups
       where id = pg_temp.got('sete_started', 'lookup_id')::uuid),
  'nothing is written over a filing that no longer waits for the lookup'
);

select pg_temp.as_backend();
set local role service_role;
-- The lawyer stops a lookup: it is not owed again for an hour.
insert into res values ('nove_started', public.start_filing_lookup(pg_temp.got('nove', 'submission_id')::uuid,
  'a3140000-0000-4000-8000-000000000001', null));
insert into res values ('nove_stop', public.record_filing_lookup(pg_temp.got('nove_started', 'lookup_id')::uuid, 1,
  'stopped', null, null, null, 'by_lawyer'));
insert into res values ('wrong_claim', public.record_filing_lookup(pg_temp.got('nove_started', 'lookup_id')::uuid, 9,
  'not_found'));
reset role;

select ok(
  pg_temp.got('nove_stop', 'code') = 'stopped'
  and (select error from public.filing_lookups where id = pg_temp.got('nove_started', 'lookup_id')::uuid) = 'by_lawyer'
  and (pg_temp.sub_of('nove')).status = 'unknown'
  and not pg_temp.is_owed('nove'),
  'a lookup the lawyer stopped ends with why, the filing as it was, and is not owed again for an hour'
);
select is(pg_temp.got('wrong_claim', 'code'), 'not_working', 'a claim that is not the runner''s records nothing');

-- ---------- Firm B, and people ----------

select pg_temp.sign_in('a3140000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select count(*)::int from public.filing_lookups), 0, 'firm B reads none of firm A''s lookups');
reset role;
select pg_temp.sign_in('a3140000-0000-4000-8000-000000000001');
set local role authenticated;
select ok((select count(*) from public.filing_lookups) > 0, 'firm A reads its own lookups');
select throws_ok(
  $$ select public.start_filing_lookup(gen_random_uuid(), auth.uid(), null) $$, '42501', null,
  'a person cannot start a lookup as the extension'
);
reset role;

select * from finish();
rollback;
