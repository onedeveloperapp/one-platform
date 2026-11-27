begin;
create extension if not exists pgtap;
select plan(18);

-- ============================================================
-- A filing that may be at the court is never let go (0312). Ana, partner of
-- firm A, files by her extension at the eproc of TJSP, which ONE still
-- learns. In her first batch she pressed the court's own button at a pause:
-- the database refuses to mark the filing as going for ONE (nobody confirmed
-- it in ONE), and the runner stops saying the outcome is unknown. The filing
-- stays, unknown, its package out of any new batch, until Ana says the court
-- lacks it; what of that batch was never taken is let go. A batch stopped
-- where nothing may have gone lets its filing go as before. Where ONE reads
-- the court's receipt with nothing pressed by ONE, the filing is marked as
-- gone and recorded as filed, whether it was taken or waited for her word.
-- Firm B reads none of it.
--
-- Every person, firm, name and number here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3120000-0000-4000-8000-000000000001', 'ana@lima-recibo.invalid', 'Ana Lima'),
  ('a3120000-0000-4000-8000-000000000002', 'caio@prado-recibo.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3120000-0000-4000-8000-00000000000a', 'Lima Advogados', 'lima-recibo', 'a3120000-0000-4000-8000-000000000001'),
  ('b3120000-0000-4000-8000-00000000000b', 'Prado Advocacia', 'prado-recibo', 'a3120000-0000-4000-8000-000000000002');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3120000-0000-4000-8000-00000000000a', 'a3120000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3120000-0000-4000-8000-00000000000b', 'a3120000-0000-4000-8000-000000000002', 'owner', 'socio');

create temporary table res (key text primary key, value jsonb);
grant all on res to authenticated, service_role, anon;

create function pg_temp.sign_in(who uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', 'aal2')::text, true); $$;
create function pg_temp.as_backend() returns void language sql as
$$ select set_config('request.jwt.claims', '{"role":"service_role"}', true); $$;
create function pg_temp.got(key text, field text) returns text language sql as
$$ select value ->> got.field from res where res.key = got.key; $$;
create function pg_temp.status_of(name text) returns text language sql as
$$ select coalesce((select s.status from public.filing_submissions s
                    where s.package_id = pg_temp.got(name, 'package_id')::uuid), 'gone'); $$;

-- A case of firm A with a planned lawsuit of the small-claims court of São Paulo on the eproc, its claimant and
-- lawyer, an accepted petition and a package of it ready, in a batch of Ana's extension (`batch`), owed.
create function pg_temp.ready(name text, batch uuid, cpf text) returns void language plpgsql as $$
declare
  org uuid := 'b3120000-0000-4000-8000-00000000000a';
  who uuid := 'a3120000-0000-4000-8000-000000000001';
  made jsonb;
  lawsuit uuid := gen_random_uuid();
  package uuid := gen_random_uuid();
  file jsonb;
  document uuid := gen_random_uuid();
begin
  perform pg_temp.sign_in(who);
  set local role authenticated;
  made := public.create_case(org, 'cancellation', 'LA', date '2026-09-20',
    jsonb_build_object('full_name', 'Cliente ' || initcap(name), 'cpf', cpf,
                       'phone', '5511999' || lpad((abs(hashtext(name)) % 1000000)::text, 6, '0'),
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
  perform public.confirm_file((file ->> 'file_id')::uuid, repeat('e', 64), 300000, 'application/pdf', 8);
  reset role;
  insert into public.case_documents (id, org_id, case_id, file_id, kind, source, status, decided_at)
  values (document, org, (made ->> 'case_id')::uuid, (file ->> 'file_id')::uuid, 'petition', 'firm', 'accepted', now());
  insert into public.filing_packages (id, org_id, case_id, proceeding_id, court, system, kind, status, petition_document_id,
                                      built_at)
  values (package, org, (made ->> 'case_id')::uuid, lawsuit, 'TJSP', 'eproc', 'juizado', 'ready', document, now());
  insert into public.filing_package_items (org_id, package_id, position, name, file_id, document_id, bytes, pages)
  values (org, package, 1, '01-peticao-inicial.pdf', (file ->> 'file_id')::uuid, document, 300000, 8);
  insert into public.filing_submissions (org_id, case_id, proceeding_id, package_id, channel, batch_id, learning, requested_by)
  values (org, (made ->> 'case_id')::uuid, lawsuit, package, 'extension', batch, true, who);
  insert into res values (name, made || jsonb_build_object('proceeding_id', lawsuit, 'package_id', package));
end;
$$;

-- Five batches of Ana's extension, running under their first claim.
insert into public.filing_batches (id, org_id, person_id, system_key, way, status, claims, claimed_at, started_at)
select id::uuid, 'b3120000-0000-4000-8000-00000000000a', 'a3120000-0000-4000-8000-000000000001', 'eproc-tjsp',
       'extension', 'running', 1, now(), now()
from (values ('f3120000-0000-4000-8000-000000000001'), ('f3120000-0000-4000-8000-000000000002'),
             ('f3120000-0000-4000-8000-000000000003'), ('f3120000-0000-4000-8000-000000000004'),
             ('f3120000-0000-4000-8000-000000000005')) as b (id);

select pg_temp.ready('um', 'f3120000-0000-4000-8000-000000000001', '52998224725');
select pg_temp.ready('dois', 'f3120000-0000-4000-8000-000000000001', '11144477735');
select pg_temp.ready('tres', 'f3120000-0000-4000-8000-000000000002', '12345678909');
select pg_temp.ready('quatro', 'f3120000-0000-4000-8000-000000000003', '52998224725');
select pg_temp.ready('cinco', 'f3120000-0000-4000-8000-000000000004', '11144477735');
select pg_temp.ready('seis', 'f3120000-0000-4000-8000-000000000005', '12345678909');
-- The second of the first batch comes after the first.
update public.filing_submissions set created_at = created_at + interval '1 minute'
where package_id = pg_temp.got('dois', 'package_id')::uuid;

select pg_temp.as_backend();
set local role service_role;
insert into res values ('um_next', public.next_batch_submission('f3120000-0000-4000-8000-000000000001', 1));
insert into res values ('tres_next', public.next_batch_submission('f3120000-0000-4000-8000-000000000002', 1));
insert into res values ('quatro_next', public.next_batch_submission('f3120000-0000-4000-8000-000000000003', 1));
insert into res values ('cinco_next', public.next_batch_submission('f3120000-0000-4000-8000-000000000004', 1));
insert into res values ('seis_next', public.next_batch_submission('f3120000-0000-4000-8000-000000000005', 1));

-- ---------- The lawyer pressed the court's button: the outcome is unknown ----------

select is(public.filing_submission_sending(pg_temp.got('um_next', 'submission_id')::uuid, 1) ->> 'code',
  'awaits_confirmation', 'a filing nobody confirmed in ONE is never marked as going for ONE to press');
select is(public.finish_filing_batch('f3120000-0000-4000-8000-000000000001', 1, 'unknown_outcome') ->> 'code', 'stopped',
  'the runner stops the batch saying the outcome is unknown');
select is(pg_temp.status_of('um'), 'unknown', 'the filing it held stays, unknown, instead of being let go');
select is((select error from public.filing_submissions where package_id = pg_temp.got('um', 'package_id')::uuid),
  'no_answer', 'with why');
select ok(exists (
  select 1 from public.case_events e where e.case_id = pg_temp.got('um', 'case_id')::uuid and e.kind = 'filing_unknown'
), 'and the case is told');
select is(pg_temp.status_of('dois'), 'gone', 'what of the batch was never taken is let go as before');
reset role;

-- ---------- Until the lawyer says what they found ----------

select pg_temp.sign_in('a3120000-0000-4000-8000-000000000001');
set local role authenticated;
select is(public.retry_filing_submission(
    (select id from public.filing_submissions where package_id = pg_temp.got('um', 'package_id')::uuid)) ->> 'code',
  'confirm_not_in_court', 'nothing of it goes again before a lawyer says the court lacks it');
select is(public.retry_filing_submission(
    (select id from public.filing_submissions where package_id = pg_temp.got('um', 'package_id')::uuid), true) ->> 'code',
  'freed', 'and once they say so, its package is free for a new batch');
reset role;

-- ---------- A stop where nothing may have gone ----------

select pg_temp.as_backend();
set local role service_role;
insert into res values ('tres_stop', public.finish_filing_batch('f3120000-0000-4000-8000-000000000002', 1, 'same_screen'));
select is(pg_temp.status_of('tres'), 'gone', 'a batch stopped where nothing may have gone lets its filing go as before');

-- ---------- The court's receipt with nothing pressed by ONE ----------

select is(public.filing_submission_at_court(pg_temp.got('quatro_next', 'submission_id')::uuid, 2) ->> 'code',
  'not_working', 'under another claim, nothing is marked');
select is(public.filing_submission_at_court(pg_temp.got('quatro_next', 'submission_id')::uuid, 1) ->> 'code',
  'sending', 'a filing nobody confirmed in ONE, whose receipt the court gave, is marked as gone');
select is(
  (select row(public.filing_submission_at_court(pg_temp.got('quatro_next', 'submission_id')::uuid, 1) ->> 'code',
              (select attempts from public.filing_submissions where id = pg_temp.got('quatro_next', 'submission_id')::uuid))::text),
  '(sending,1)', 'asked again, it answers the same and marks nothing twice');
select is(public.record_filing_submission(pg_temp.got('quatro_next', 'submission_id')::uuid, 1, 'filed') ->> 'code',
  'filed_unnumbered', 'its runner records it as filed');
select is(
  (select row(s.status, s.error)::text from public.filing_submissions s
   where s.id = pg_temp.got('quatro_next', 'submission_id')::uuid),
  '(filed,number_missing)', 'with no number read, a lawyer attaches it');

-- Held for Ana's word when she pressed the court's button herself.
insert into res values ('cinco_hold', public.hold_filing_submission(pg_temp.got('cinco_next', 'submission_id')::uuid, 1));
insert into res values ('cinco_court', public.filing_submission_at_court(pg_temp.got('cinco_next', 'submission_id')::uuid, 1));
select is(
  (select row(pg_temp.got('cinco_court', 'code'),
              (select status from public.filing_batches where id = 'f3120000-0000-4000-8000-000000000004'))::text),
  '(sending,running)', 'a filing held for the lawyer''s word is marked as gone, and its batch runs again');

-- Given back over a blocker after the lawyer's press (as `filing_submission_sending` does), then stopped with the
-- outcome unknown.
reset role;
update public.filing_submissions set status = 'owed', claimed_at = null
where id = pg_temp.got('seis_next', 'submission_id')::uuid;
select pg_temp.as_backend();
set local role service_role;
insert into res values ('seis_stop', public.finish_filing_batch('f3120000-0000-4000-8000-000000000005', 1, 'stopped_after_sending'));
select is(pg_temp.status_of('seis'), 'unknown', 'one its runner gave back over a blocker is kept too');
reset role;

-- ---------- Who reads it ----------

select pg_temp.sign_in('a3120000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select count(*)::integer from public.filing_submissions), 0, 'another firm reads none of it');
select throws_ok(
  format($$ select public.filing_submission_at_court(%L, 1) $$, pg_temp.got('cinco_next', 'submission_id')),
  '42501', null, 'and nobody but the backend marks a filing as gone');
reset role;

select * from finish();
rollback;
