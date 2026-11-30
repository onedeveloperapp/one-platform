begin;
create extension if not exists pgtap;
select plan(14);

-- ============================================================
-- /protocolo and the case's filing follow what ONE and the lawyer do (0316). Ana, partner of firm A, has three cases
-- at the eproc of TJSP: one whose package waits for her (`livre`), one in a batch of her extension in course (`lote`)
-- and one whose package ONE is building (`nova`). The mark of /protocolo moves when ONE builds a package and when a
-- filing of the batch goes, though the batch's own row is untouched; the mark of the case moves when its batch asks
-- the court's code and when a lookup of its filing ends, and the mark of another case does not. The home counts as
-- ready to file what /protocolo lists so: never a package with ONE or maybe at the court, again one the court
-- refused. Firm B reads none of it.
--
-- Every person, firm, name and number here is invented: the lawsuits are of 2099, and the CPF is one every manual
-- uses as an example.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3160000-0000-4000-8000-000000000001', 'ana@lima-pulso.invalid', 'Ana Lima'),
  ('a3160000-0000-4000-8000-000000000003', 'caio@prado-pulso.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3160000-0000-4000-8000-00000000000a', 'Lima Advogados', 'lima-pulso', 'a3160000-0000-4000-8000-000000000001'),
  ('b3160000-0000-4000-8000-00000000000b', 'Prado Advocacia', 'prado-pulso', 'a3160000-0000-4000-8000-000000000003');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3160000-0000-4000-8000-00000000000a', 'a3160000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3160000-0000-4000-8000-00000000000b', 'a3160000-0000-4000-8000-000000000003', 'owner', 'socio');
insert into public.oab_registrations (user_id, uf, number) values
  ('a3160000-0000-4000-8000-000000000001', 'SP', '31601'),
  ('a3160000-0000-4000-8000-000000000003', 'SP', '31603');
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
create function pg_temp.ana() returns uuid language sql as $$ select 'a3160000-0000-4000-8000-000000000001'::uuid; $$;
create function pg_temp.firm() returns uuid language sql as $$ select 'b3160000-0000-4000-8000-00000000000a'::uuid; $$;

-- The marks and the count as a member reads them.
create function pg_temp.queue_mark(who uuid, org uuid) returns text language plpgsql as $$
declare
  mark text;
begin
  perform pg_temp.sign_in(who);
  set local role authenticated;
  mark := public.filing_pulse(org);
  reset role;
  return mark;
end;
$$;
create function pg_temp.case_mark(name text) returns text language plpgsql as $$
declare
  mark text;
begin
  perform pg_temp.sign_in(pg_temp.ana());
  set local role authenticated;
  mark := public.case_pulse(pg_temp.got(name, 'case_id')::uuid) ->> 'stamp';
  reset role;
  return mark;
end;
$$;
create function pg_temp.ready(who uuid, org uuid) returns integer language plpgsql as $$
declare
  answer jsonb;
begin
  perform pg_temp.sign_in(who);
  set local role authenticated;
  answer := public.firm_today(org);
  reset role;
  return (answer ->> 'filings_ready')::integer;
end;
$$;

-- A case of firm A against the airline of the test, with a planned lawsuit at the eproc of TJSP, Ana its lawyer, an
-- accepted petition and a package of it in `status`.
create function pg_temp.made(name text, client text, cpf text, status text) returns void language plpgsql as $$
declare
  org uuid := pg_temp.firm();
  who uuid := pg_temp.ana();
  made jsonb;
  lawsuit uuid := gen_random_uuid();
  package uuid := gen_random_uuid();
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
  values (lawsuit, org, (made ->> 'case_id')::uuid, 'juizado', 'TJSP', 'São Paulo', 'planned');
  update public.proceedings set system = 'eproc', system_approved_by = who, system_approved_at = now() where id = lawsuit;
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
  values (package, org, (made ->> 'case_id')::uuid, lawsuit, 'TJSP', 'eproc', 'juizado', status, document,
          case when status = 'ready' then now() - interval '1 day' end);
  insert into res values (name, made || jsonb_build_object('proceeding_id', lawsuit, 'package_id', package));
end;
$$;

select pg_temp.made('livre', 'Cliente Livre de Teste', '52998224725', 'ready');
select pg_temp.made('lote', 'Cliente do Lote', null, 'ready');
select pg_temp.made('nova', 'Cliente Novo', null, 'requested');

-- `lote` goes in a batch of Ana's extension in course, its filing owed.
insert into public.filing_batches (id, org_id, person_id, system_key, way, status, claims, started_at)
values ('c3160000-0000-4000-8000-0000000000b1', pg_temp.firm(), pg_temp.ana(),
        coalesce((select key from public.court_screen_systems where court = 'TJSP' and system = 'eproc'), 'eproc-tjsp'),
        'extension', 'running', 1, now());
insert into public.filing_submissions (id, org_id, case_id, proceeding_id, package_id, channel, status, batch_id, learning,
                                       requested_by)
values ('c3160000-0000-4000-8000-0000000000c1', pg_temp.firm(), pg_temp.got('lote', 'case_id')::uuid,
        pg_temp.got('lote', 'proceeding_id')::uuid, pg_temp.got('lote', 'package_id')::uuid, 'extension', 'owed',
        'c3160000-0000-4000-8000-0000000000b1', false, pg_temp.ana());

-- ---------- The mark of /protocolo ----------

select ok(pg_temp.queue_mark(pg_temp.ana(), pg_temp.firm()) ~ '^[0-9a-f]{32}$',
  'Ana reads the mark of her firm''s filing');

select pg_temp.sign_in('a3160000-0000-4000-8000-000000000003');
set local role authenticated;
select throws_ok($$ select public.filing_pulse('b3160000-0000-4000-8000-00000000000a') $$, '42501', 'not_authorized',
  'Caio, of firm B, reads nothing of firm A''s filing');
reset role;

insert into res values ('mark', to_jsonb(pg_temp.queue_mark(pg_temp.ana(), pg_temp.firm())));
update public.filing_packages set status = 'ready', built_at = now() where id = pg_temp.got('nova', 'package_id')::uuid;
select isnt(pg_temp.queue_mark(pg_temp.ana(), pg_temp.firm()), (select value #>> '{}' from res where key = 'mark'),
  'the mark moves when ONE builds a package of the queue');

update res set value = to_jsonb(pg_temp.queue_mark(pg_temp.ana(), pg_temp.firm())) where key = 'mark';
update public.filing_submissions set status = 'claimed' where id = 'c3160000-0000-4000-8000-0000000000c1';
select isnt(pg_temp.queue_mark(pg_temp.ana(), pg_temp.firm()), (select value #>> '{}' from res where key = 'mark'),
  'the mark moves when a filing of a batch in course goes on, the batch''s own row untouched');

update res set value = to_jsonb(pg_temp.queue_mark(pg_temp.ana(), pg_temp.firm())) where key = 'mark';
update public.filing_batches set status = 'awaiting_code', code_kind = 'app', code_asked_at = now()
where id = 'c3160000-0000-4000-8000-0000000000b1';
select isnt(pg_temp.queue_mark(pg_temp.ana(), pg_temp.firm()), (select value #>> '{}' from res where key = 'mark'),
  'the mark moves when the court asks the lawyer''s code');
update public.filing_batches set status = 'running', code_kind = null, code_asked_at = null
where id = 'c3160000-0000-4000-8000-0000000000b1';
update public.filing_submissions set status = 'owed' where id = 'c3160000-0000-4000-8000-0000000000c1';

-- ---------- The home counts what /protocolo lists ----------

select is(pg_temp.ready(pg_temp.ana(), pg_temp.firm()), 2,
  'the packages ready are the two nobody took: the one in Ana''s batch is with ONE');

update public.filing_submissions set status = 'refused' where id = 'c3160000-0000-4000-8000-0000000000c1';
select is(pg_temp.ready(pg_temp.ana(), pg_temp.firm()), 3,
  'one the court refused is the lawyer''s to file again');

update public.filing_submissions set status = 'unknown' where id = 'c3160000-0000-4000-8000-0000000000c1';
select is(pg_temp.ready(pg_temp.ana(), pg_temp.firm()), 2,
  'one that may be at the court is never counted ready');

update public.filing_submissions set status = 'owed' where id = 'c3160000-0000-4000-8000-0000000000c1';
update public.case_documents set status = 'received'
where id = (select petition_document_id from public.filing_packages where id = pg_temp.got('livre', 'package_id')::uuid);
select is(pg_temp.ready(pg_temp.ana(), pg_temp.firm()), 1,
  'one built with a petition back to review is held, by the rule /protocolo reads (0288)');
update public.case_documents set status = 'accepted'
where id = (select petition_document_id from public.filing_packages where id = pg_temp.got('livre', 'package_id')::uuid);

select is(pg_temp.ready('a3160000-0000-4000-8000-000000000003', 'b3160000-0000-4000-8000-00000000000b'), 0,
  'firm B counts none of firm A''s packages');

-- ---------- The case follows the batch its filing is in ----------

insert into res values ('lote-mark', to_jsonb(pg_temp.case_mark('lote')));
insert into res values ('livre-mark', to_jsonb(pg_temp.case_mark('livre')));
update public.filing_batches set status = 'awaiting_code', code_kind = 'app', code_asked_at = now()
where id = 'c3160000-0000-4000-8000-0000000000b1';
select isnt(pg_temp.case_mark('lote'), (select value #>> '{}' from res where key = 'lote-mark'),
  'the case''s mark moves when its batch asks the court''s code');
select is(pg_temp.case_mark('livre'), (select value #>> '{}' from res where key = 'livre-mark'),
  'the mark of a case with no filing in the batch does not');

update public.filing_submissions set status = 'unknown' where id = 'c3160000-0000-4000-8000-0000000000c1';
insert into public.filing_lookups (id, org_id, submission_id, person_id, system_key, status)
values ('c3160000-0000-4000-8000-0000000000d1', pg_temp.firm(), 'c3160000-0000-4000-8000-0000000000c1', pg_temp.ana(),
        (select system_key from public.filing_batches where id = 'c3160000-0000-4000-8000-0000000000b1'), 'working');
update res set value = to_jsonb(pg_temp.case_mark('lote')) where key = 'lote-mark';
update public.filing_lookups set status = 'not_found', finished_at = now() where id = 'c3160000-0000-4000-8000-0000000000d1';
select isnt(pg_temp.case_mark('lote'), (select value #>> '{}' from res where key = 'lote-mark'),
  'the case''s mark moves when the lookup of its filing at the court ends');

select pg_temp.sign_in('a3160000-0000-4000-8000-000000000003');
set local role authenticated;
select throws_ok(format($$ select public.case_pulse(%L) $$, pg_temp.got('lote', 'case_id')), 'P0002', 'case_not_found',
  'Caio reads no mark of firm A''s case');
reset role;

select * from finish();
rollback;
