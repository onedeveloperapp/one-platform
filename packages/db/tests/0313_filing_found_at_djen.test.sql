begin;
create extension if not exists pgtap;
select plan(17);

-- ============================================================
-- The filing ONE lost is kept, and its number is read at the DJEN (0313). Ana, partner of firm A, files by her
-- extension at the eproc of TJSP. Before 0312, a stop of a batch of one package that may have reached the court let
-- its filing go: ONE keeps it now as unknown, once, and never one that nothing says went (a stop by her, a stop
-- since 0312, a batch of two). When the DJEN shows a lawsuit of her clients against the airline that no lawsuit of
-- the firm has, ONE first looks for the filing it took to that court without reading its number: one of the same
-- claimants and airline, sent before the DJEN's first day, takes the number with its package, and no case is
-- opened; other names, a DJEN older than the filing, or two filings it may be, leave them as they are. Firm B reads
-- none of it.
--
-- Every person, firm, name and number here is invented: the lawsuits are of 2099.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3130000-0000-4000-8000-000000000001', 'ana@lima-djen.invalid', 'Ana Lima'),
  ('a3130000-0000-4000-8000-000000000002', 'caio@prado-djen.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3130000-0000-4000-8000-00000000000a', 'Lima Advogados', 'lima-djen', 'a3130000-0000-4000-8000-000000000001'),
  ('b3130000-0000-4000-8000-00000000000b', 'Prado Advocacia', 'prado-djen', 'a3130000-0000-4000-8000-000000000002');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3130000-0000-4000-8000-00000000000a', 'a3130000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3130000-0000-4000-8000-00000000000b', 'a3130000-0000-4000-8000-000000000002', 'owner', 'socio');
insert into public.oab_registrations (user_id, uf, number) values
  ('a3130000-0000-4000-8000-000000000001', 'SP', '31301'),
  ('a3130000-0000-4000-8000-000000000002', 'SP', '31302');
insert into public.firm_modules (org_id, module_key) values
  ('b3130000-0000-4000-8000-00000000000a', 'direito-do-passageiro'),
  ('b3130000-0000-4000-8000-00000000000b', 'direito-do-passageiro')
on conflict do nothing;
-- The company of the test, known by its name in court.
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
create function pg_temp.read_of(target_cnj text) returns uuid language sql as
$$ select id from public.djen_case_reads where cnj = target_cnj; $$;

-- A case of firm A against the airline of the test, its client named `client`, with a planned lawsuit of the
-- small-claims court of São Paulo on the eproc, Ana its lawyer, an accepted petition and a package of it ready.
create function pg_temp.ready(name text, client text) returns void language plpgsql as $$
declare
  org uuid := 'b3130000-0000-4000-8000-00000000000a';
  who uuid := 'a3130000-0000-4000-8000-000000000001';
  made jsonb;
  lawsuit uuid := gen_random_uuid();
  package uuid := gen_random_uuid();
  file jsonb;
  document uuid := gen_random_uuid();
begin
  perform pg_temp.sign_in(who);
  set local role authenticated;
  made := public.create_case(org, 'cancellation', 'ZZ', date '2026-09-20',
    jsonb_build_object('full_name', client,
                       'phone', '5511988' || lpad((abs(hashtext(name)) % 1000000)::text, 6, '0'),
                       'email', name || '@cliente.invalid'));
  reset role;
  update public.cases set status = 'drafting' where id = (made ->> 'case_id')::uuid;
  insert into public.proceedings (id, org_id, case_id, kind, court, comarca, status)
  values (lawsuit, org, (made ->> 'case_id')::uuid, 'juizado', 'TJSP', 'São Paulo', 'planned');
  update public.proceedings set system = 'eproc', system_approved_by = who, system_approved_at = now() where id = lawsuit;
  insert into public.proceeding_parties (proceeding_id, party_id, org_id) values (lawsuit, (made ->> 'party_id')::uuid, org);
  insert into public.proceeding_lawyers (proceeding_id, user_id, org_id) values (lawsuit, who, org);
  perform pg_temp.as_backend();
  set local role service_role;
  file := public.reserve_file(org, 'upload', 'inicial.pdf', 'application/pdf', 300000);
  perform public.confirm_file((file ->> 'file_id')::uuid, repeat('f', 64), 300000, 'application/pdf', 8);
  reset role;
  insert into public.case_documents (id, org_id, case_id, file_id, kind, source, status, decided_at)
  values (document, org, (made ->> 'case_id')::uuid, (file ->> 'file_id')::uuid, 'petition', 'firm', 'accepted', now());
  insert into public.filing_packages (id, org_id, case_id, proceeding_id, court, system, kind, status, petition_document_id,
                                      built_at)
  values (package, org, (made ->> 'case_id')::uuid, lawsuit, 'TJSP', 'eproc', 'juizado', 'ready', document,
          now() - interval '4 days');
  insert into public.filing_package_items (org_id, package_id, position, name, file_id, document_id, bytes, pages)
  values (org, package, 1, '01-peticao-inicial.pdf', (file ->> 'file_id')::uuid, document, 300000, 8);
  insert into res values (name, made || jsonb_build_object('proceeding_id', lawsuit, 'package_id', package));
end;
$$;

-- A batch of Ana's extension that took the package of `name` (with `packages` in it), stopped with `error`: what the
-- database wrote of it, its stop said as before 0312 or since.
create function pg_temp.stopped(batch uuid, name text, error text, packages integer, since boolean) returns void
language plpgsql as $$
declare
  org uuid := 'b3130000-0000-4000-8000-00000000000a';
  who uuid := 'a3130000-0000-4000-8000-000000000001';
begin
  insert into public.filing_batches (id, org_id, person_id, system_key, way, status, error, claims, approved_at,
                                     started_at, finished_at)
  values (batch, org, who, 'eproc-tjsp', 'extension', 'stopped', error, 1, now() - interval '3 days',
          now() - interval '3 days', now() - interval '3 days' + interval '20 minutes');
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (org, who, 'filing_batch.approved', 'filing_batch', batch::text,
          jsonb_build_object('way', 'extension', 'system', 'eproc-tjsp', 'learning', true, 'packages', packages));
  insert into public.case_events (org_id, case_id, at, kind, actor_type, actor_id, data)
  values (org, pg_temp.got(name, 'case_id')::uuid, now() - interval '3 days', 'filing_batch_approved', 'person', who,
          jsonb_build_object('way', 'extension', 'batch', batch, 'system', 'eproc-tjsp',
                             'package', pg_temp.got(name, 'package_id')::uuid));
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (org, null, 'filing_batch.stopped', 'filing_batch', batch::text,
          case when since then jsonb_build_object('error', error, 'kept_unknown', 0)
               else jsonb_build_object('error', error) end);
end;
$$;

-- A filing of `name` by a batch of Ana's extension, sent at `sent` and left unknown.
create function pg_temp.unknown(name text, batch uuid, sent timestamptz) returns void language plpgsql as $$
begin
  insert into public.filing_batches (id, org_id, person_id, system_key, way, status, error, claims, started_at, finished_at)
  values (batch, 'b3130000-0000-4000-8000-00000000000a', 'a3130000-0000-4000-8000-000000000001', 'eproc-tjsp',
          'extension', 'stopped', 'unknown_outcome', 1, sent, sent + interval '5 minutes');
  insert into public.filing_submissions (org_id, case_id, proceeding_id, package_id, channel, status, claims, attempts,
                                         sent_at, error, batch_id, learning, requested_by)
  values ('b3130000-0000-4000-8000-00000000000a', pg_temp.got(name, 'case_id')::uuid,
          pg_temp.got(name, 'proceeding_id')::uuid, pg_temp.got(name, 'package_id')::uuid, 'extension', 'unknown', 1, 1,
          sent, 'no_answer', batch, true, 'a3130000-0000-4000-8000-000000000001');
end;
$$;

-- A lawsuit of firm A's publications against the airline, owed a reading ONE's worker holds under its first claim.
create function pg_temp.published(cnj text, day date) returns void language plpgsql as $$
begin
  insert into public.publications (org_id, hash, court, cnj, available_on, kind, body, unit, class_name)
  values ('b3130000-0000-4000-8000-00000000000a', 'hash-djen-' || cnj, 'TJSP', cnj, day, 'Intimação',
          'Requerido: COMPANHIA AÉREA DE TESTE SA. Designada audiência de conciliação.',
          '1º Juizado Especial Cível do Foro Central', 'Procedimento do Juizado Especial Cível');
  insert into public.djen_case_reads (org_id, cnj, status, claims, claimed_at)
  values ('b3130000-0000-4000-8000-00000000000a', cnj, 'working', 1, now());
end;
$$;

-- What the DJEN addresses of a lawsuit: `client` on the side that sues, the airline sued, through Ana.
create function pg_temp.addressed(client text, day date) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'parties', jsonb_build_array(jsonb_build_object('name', client, 'side', 'active'),
                                 jsonb_build_object('name', 'COMPANHIA AEREA DE TESTE SA', 'side', 'passive')),
    'lawyers', jsonb_build_array(jsonb_build_object('uf', 'SP', 'number', '31301')),
    'day', day));
$$;

select pg_temp.ready('um', 'Cliente Um');
select pg_temp.ready('dois', 'Cliente Dois');
select pg_temp.ready('tres', 'Cliente Tres');
select pg_temp.ready('quatro', 'Cliente Quatro');
select pg_temp.ready('cinco', 'Márcia Cinco de Teste');
select pg_temp.ready('seis', 'Cliente Seis');
select pg_temp.ready('sete', 'Cliente Sete');
select pg_temp.ready('oito', 'Cliente Gêmeo');
select pg_temp.ready('nove', 'Cliente Gêmeo');

-- Before 0312: a stop that said the outcome was unknown (um), a stop by Ana (dois), a stop since 0312 (tres), a batch
-- of two packages (quatro).
select pg_temp.stopped('f3130000-0000-4000-8000-000000000001', 'um', 'unknown_outcome', 1, false);
select pg_temp.stopped('f3130000-0000-4000-8000-000000000002', 'dois', 'by_person', 1, false);
select pg_temp.stopped('f3130000-0000-4000-8000-000000000003', 'tres', 'unknown_outcome', 1, true);
select pg_temp.stopped('f3130000-0000-4000-8000-000000000004', 'quatro', 'not_recorded', 2, false);

-- Filings ONE took to the court and whose answer it never read.
select pg_temp.unknown('cinco', 'f3130000-0000-4000-8000-000000000005', now() - interval '3 days');
select pg_temp.unknown('seis', 'f3130000-0000-4000-8000-000000000006', now() - interval '3 days');
select pg_temp.unknown('sete', 'f3130000-0000-4000-8000-000000000007', now());
select pg_temp.unknown('oito', 'f3130000-0000-4000-8000-000000000008', now() - interval '3 days');
select pg_temp.unknown('nove', 'f3130000-0000-4000-8000-000000000009', now() - interval '3 days');

select pg_temp.published('31300014820998260100', current_date);
select pg_temp.published('31300023320998260100', current_date);
select pg_temp.published('31300031820998260100', current_date - 5);
select pg_temp.published('31300040320998260100', current_date);

-- ---------- What the stop let go before 0312 ----------

insert into res values ('kept', jsonb_build_object('n', public.keep_filings_let_go()));
insert into res values ('again', jsonb_build_object('n', public.keep_filings_let_go()));

select is(pg_temp.got('kept', 'n'), '1', 'ONE keeps the one filing a stop let go before 0312 while it may have been at the court');
select ok(
  (select s.status = 'unknown' and s.error = 'no_answer' and s.channel = 'extension' and s.learning
          and s.batch_id = 'f3130000-0000-4000-8000-000000000001'
          and s.sent_at = (select finished_at from public.filing_batches where id = 'f3130000-0000-4000-8000-000000000001')
   from public.filing_submissions s where s.package_id = pg_temp.got('um', 'package_id')::uuid)
  and (select status from public.filing_packages where id = pg_temp.got('um', 'package_id')::uuid) = 'ready',
  'it comes back unknown, of its batch, sent when the batch stopped, and its package stays ready for the receipt'
);
select ok(
  exists (select 1 from public.case_events e
          where e.case_id = pg_temp.got('um', 'case_id')::uuid and e.kind = 'filing_unknown'
            and (e.data ->> 'kept_after_stop')::boolean),
  'the case is told the filing may be at the court'
);
select ok(
  not exists (select 1 from public.filing_submissions s
              where s.package_id in (pg_temp.got('dois', 'package_id')::uuid, pg_temp.got('tres', 'package_id')::uuid,
                                     pg_temp.got('quatro', 'package_id')::uuid)),
  'nothing comes back of a stop by the lawyer, of a stop since 0312, or of a batch of two packages'
);
select ok(
  pg_temp.got('again', 'n') = '0'
  and (select count(*) from public.filing_submissions s where s.package_id = pg_temp.got('um', 'package_id')::uuid) = 1,
  'run again, it keeps nothing twice'
);
select pg_temp.sign_in('a3130000-0000-4000-8000-000000000001');
set local role authenticated;
select throws_ok($$ select public.keep_filings_let_go() $$, '42501', null, 'a person cannot run it');
reset role;

-- ---------- The number read at the DJEN ----------

insert into res values ('cases_before', jsonb_build_object('n',
  (select count(*) from public.cases where org_id = 'b3130000-0000-4000-8000-00000000000a')));
select pg_temp.as_backend();
set local role service_role;
-- Her client's name as the court writes it: in capitals, with no accent.
insert into res values ('found', public.one_open_djen_case(pg_temp.read_of('31300014820998260100'), 1,
  pg_temp.addressed('MARCIA CINCO DE TESTE', current_date)));
reset role;

select ok(
  pg_temp.got('found', 'code') = 'skipped' and pg_temp.got('found', 'reason') = 'exists'
  and pg_temp.got('found', 'case_id') = pg_temp.got('cinco', 'case_id'),
  'the lawsuit the DJEN shows is the one ONE took to the court for that client'
);
select ok(
  (select pr.status = 'filed' and pr.cnj = '31300014820998260100'
          and pr.filed_at = ((now() - interval '3 days') at time zone 'America/Sao_Paulo')::date
          and pr.unit = '1º Juizado Especial Cível do Foro Central'
   from public.proceedings pr where pr.id = pg_temp.got('cinco', 'proceeding_id')::uuid),
  'it takes the number, the day it went and the unit the DJEN names'
);
select ok(
  (select status from public.filing_packages where id = pg_temp.got('cinco', 'package_id')::uuid) = 'filed'
  and exists (select 1 from public.filing_package_items i where i.package_id = pg_temp.got('cinco', 'package_id')::uuid),
  'its package is filed with it, never cancelled, and keeps the files that went to the court'
);
select ok(
  ((pg_temp.sub_of('cinco')).status, (pg_temp.sub_of('cinco')).case_number, (pg_temp.sub_of('cinco')).error)
    = ('filed'::text, '31300014820998260100'::text, 'number_from_djen'::text),
  'its filing is filed with the number read at the DJEN'
);
select ok(
  (select p.proceeding_id = pg_temp.got('cinco', 'proceeding_id')::uuid and p.case_id = pg_temp.got('cinco', 'case_id')::uuid
   from public.publications p where p.cnj = '31300014820998260100'),
  'what the DJEN published of it is the lawsuit''s'
);
select ok(
  exists (select 1 from public.case_events e
          where e.case_id = pg_temp.got('cinco', 'case_id')::uuid and e.kind = 'filed_found_at_djen'
            and e.data ->> 'was' = 'unknown')
  and (select status = 'skipped' and code = 'exists' from public.djen_case_reads where cnj = '31300014820998260100')
  and (select count(*) from public.cases where org_id = 'b3130000-0000-4000-8000-00000000000a')
      = pg_temp.got('cases_before', 'n')::bigint,
  'the case is told, the reading is left as the firm''s, and no case is opened'
);

select pg_temp.as_backend();
set local role service_role;
insert into res values ('other_names', public.one_open_djen_case(pg_temp.read_of('31300023320998260100'), 1,
  pg_temp.addressed('OUTRA PESSOA INVENTADA', current_date)));
insert into res values ('older', public.one_open_djen_case(pg_temp.read_of('31300031820998260100'), 1,
  pg_temp.addressed('CLIENTE SETE', current_date - 5)));
insert into res values ('two', public.one_open_djen_case(pg_temp.read_of('31300040320998260100'), 1,
  pg_temp.addressed('CLIENTE GEMEO', current_date)));
reset role;

select ok(
  pg_temp.got('other_names', 'code') = 'opened' and (pg_temp.sub_of('seis')).status = 'unknown'
  and (select status from public.proceedings where id = pg_temp.got('seis', 'proceeding_id')::uuid) = 'planned',
  'a lawsuit of other clients is a case of its own, and the filing of the firm stays as it was'
);
select ok(
  pg_temp.got('older', 'code') = 'opened' and (pg_temp.sub_of('sete')).status = 'unknown'
  and (select cnj from public.proceedings where id = pg_temp.got('sete', 'proceeding_id')::uuid) is null,
  'a lawsuit the DJEN showed before the filing went is never the filing''s'
);
select ok(
  pg_temp.got('two', 'code') = 'skipped' and pg_temp.got('two', 'reason') = 'filings_unclear'
  and (pg_temp.sub_of('oito')).status = 'unknown' and (pg_temp.sub_of('nove')).status = 'unknown'
  and (select code from public.djen_case_reads where cnj = '31300040320998260100') = 'filings_unclear'
  and not exists (select 1 from public.proceedings where cnj = '31300040320998260100'),
  'with two filings it may be, ONE numbers none and opens no case'
);

-- ---------- Firm B ----------

select pg_temp.sign_in('a3130000-0000-4000-8000-000000000002');
set local role authenticated;
select ok(
  (select count(*) from public.filing_submissions) = 0 and (select count(*) from public.djen_case_reads) = 0
  and (select count(*) from public.case_events) = 0,
  'firm B reads none of firm A''s filings, readings or cases'
);
select throws_ok(
  $$ select public.one_open_djen_case(gen_random_uuid(), 1, '[]'::jsonb) $$, '42501', null,
  'a person cannot read a lawsuit of the DJEN as ONE'
);
reset role;

select * from finish();
rollback;
