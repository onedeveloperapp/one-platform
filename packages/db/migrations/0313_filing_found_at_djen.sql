-- ============================================================
-- 0313 · The filing ONE lost is kept, and its number is read at the DJEN (2026-11-29)
-- ============================================================
--
-- The test case 19 was filed at the PJe of TJRJ on 2026-11-27 by a lawyer's extension batch, and ONE never knew:
-- the batch stopped with the court's answer unread (`unknown_outcome`) and the stop of then deleted the filing it
-- held, a few minutes before 0312 made a stop keep it. Its package went back to "ready", the case said nothing of
-- the court, and the first act the court publishes in the DJEN would have had ONE open a second case for the same
-- lawsuit (0287), since no lawsuit of the firm has its number.
--
-- - `keep_filings_let_go`: what a stop let go before 0312 while it may have been at the court is kept as 0312 keeps
--   it now: the filing of a batch of one package whose runner stopped saying so, its package still ready, its lawsuit
--   planned, with no filing of it since and no batch of it after, comes back unknown, the case told. The package is
--   left as it is: a lawyer attaches the receipt to it (`attach_filing_receipt`, 0286), or says the court lacks it
--   (0267's `retry_filing_submission`). Run once here; again, it keeps nothing twice. Internal.
-- - `one_open_djen_case` (0287): before opening a case, ONE looks for the lawsuit it took to that court and whose
--   number it never read (the filing unknown, still going an hour after, or filed with no number), of the same
--   claimants and airline, sent no later than the DJEN's first day of the lawsuit; exactly one takes the number,
--   filed with its package, and no case is opened. A lawsuit filed by hand with ONE's package and no receipt is left
--   as before: nothing says it went.
--
-- Every person, number and text of its tests is invented.

-- ---------- What the stop let go before 0312 ----------

create or replace function public.keep_filings_let_go()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  lost record;
  kept uuid;
  total integer := 0;
begin
  for lost in
    select b.id as batch_id, b.org_id, b.way, b.person_id, b.error,
           coalesce(b.finished_at, b.updated_at) as stopped_at,
           coalesce((approved.metadata ->> 'learning')::boolean, false) as learning,
           pk.id as package_id, pk.case_id, pk.proceeding_id
    from public.filing_batches b
    join lateral (
      select a.metadata from public.audit_events a
      where a.org_id = b.org_id and a.action = 'filing_batch.approved' and a.entity_type = 'filing_batch'
        and a.entity_id = b.id::text
      order by a.created_at
      limit 1
    ) approved on true
    join public.case_events went on went.org_id = b.org_id and went.kind = 'filing_batch_approved'
      and went.data ->> 'batch' = b.id::text
    join public.filing_packages pk on pk.org_id = b.org_id and pk.id::text = went.data ->> 'package'
    join public.proceedings pr on pr.id = pk.proceeding_id
    where b.status = 'stopped'
      and b.error in ('unknown_outcome', 'stopped_after_sending', 'not_recorded')
      -- A batch of one package: the filing its runner held is that one.
      and approved.metadata ->> 'packages' = '1'
      -- Stopped before 0312: a stop since says what it kept.
      and not exists (
        select 1 from public.audit_events a
        where a.org_id = b.org_id and a.action = 'filing_batch.stopped' and a.entity_id = b.id::text
          and a.metadata ? 'kept_unknown')
      and pk.status = 'ready' and pr.status = 'planned'
      and not exists (select 1 from public.filing_submissions s where s.package_id = pk.id)
      -- No batch of it approved after the stop: what came later is that batch's.
      and not exists (
        select 1 from public.case_events later
        where later.org_id = b.org_id and later.kind = 'filing_batch_approved'
          and later.data ->> 'package' = pk.id::text and later.at > coalesce(b.finished_at, b.updated_at))
    for update of pk
  loop
    insert into public.filing_submissions (org_id, case_id, proceeding_id, package_id, channel, status, claims, attempts,
                                           sent_at, message, error, batch_id, learning, requested_by)
    values (lost.org_id, lost.case_id, lost.proceeding_id, lost.package_id, lost.way, 'unknown', 1, 1, lost.stopped_at,
            'O protocolo parou sem ler a resposta do tribunal. Veja no sistema do tribunal se a ação chegou.',
            'no_answer', lost.batch_id, lost.learning, lost.person_id)
    on conflict (package_id) do nothing
    returning id into kept;
    if kept is null then
      continue;
    end if;
    perform public.record_case_event(lost.org_id, lost.case_id, 'filing_unknown', 'system',
      jsonb_build_object('package', lost.package_id, 'submission', kept, 'batch', lost.batch_id,
                         'kept_after_stop', true));
    insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
    values (lost.org_id, null, 'filing_submission.kept', 'filing_submission', kept::text,
            jsonb_build_object('batch', lost.batch_id, 'error', lost.error));
    total := total + 1;
  end loop;
  return total;
end;
$$;

revoke all on function public.keep_filings_let_go() from public, anon, authenticated;

select public.keep_filings_let_go();

-- ---------- The number of a lawsuit ONE took to the court, read at the DJEN ----------

/**
 * ONE opens the case of a lawsuit it read at the DJEN (0287; `target_communications`: what each communication of the
 * lawsuit is addressed to and the day it was made available, `{parties: [{name, side}], lawyers: [{uf, number}],
 * day}`). The firm's clients are the parties of the side that sues in the communications that go through a lawyer
 * of the firm (a person, never a company nor an airline, each once, ten at most), written as names; the airline is
 * the one the side sued names, else the one the firm's publications of it name, and only one.
 *
 * First (0313), the lawsuit may be one ONE took to this court and whose number it never read: the filing a lawyer's
 * batch left unknown (the court's answer not read), one still going an hour after it went, or one the court took
 * with no number read, of a lawsuit of the firm still planned in this court, whose claimants are the parties of the
 * side that sues and every party of that side is of its case, against this airline (or a case with none), sent no
 * later than the first day the DJEN shows of the lawsuit and in its year or before. Exactly one: the number is that
 * lawsuit's, filed on the day it went, its package filed with it (never cancelled, which would drop the files that
 * went to the court), its filing filed with the number read at the DJEN (`number_from_djen`), the case told; no case
 * is opened, and the reading is left as `exists`. More than one: none is opened nor numbered (`filings_unclear`).
 *
 * Else, as ONE: the case in court, of the passenger module, with its claimants; the lawsuit filed with its number,
 * its court, its unit and its kind; a line of the day's batch of ONE's own, which the firm undoes as any import; and
 * its history owed to the DJEN (0286).
 *
 * What ONE does not open stays on record with why (`skipped`): the lawsuit already in the firm (`exists`), no
 * lawyer of the firm in what the DJEN addresses (`no_lawyer_of_firm`), the firm on the side sued
 * (`firm_on_defense`), no client of the side that sues (`no_client`), no airline or more than one
 * (`airline_unclear`), a firm that no longer has the module or keeps the decision with a person (`by_person`),
 * several filings of the firm it may be (`filings_unclear`). Service role.
 */
create or replace function public.one_open_djen_case(target_read uuid, target_claim integer, target_communications jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  reading public.djen_case_reads%rowtype;
  communications jsonb := case when jsonb_typeof(target_communications) = 'array' then target_communications else '[]'::jsonb end;
  firm_lawyers text[];
  mine jsonb;
  active_names text[];
  passive_words text;
  airline_codes text[];
  airline text;
  clients text[] := '{}';
  candidate text;
  cleaned text;
  latest_unit text;
  latest_class text;
  court_row public.courts%rowtype;
  kind_value text;
  batch public.import_batches%rowtype;
  next_seq integer;
  new_case uuid;
  person uuid;
  first_person uuid;
  others uuid[] := '{}';
  parties uuid[] := '{}';
  party uuid;
  saved jsonb;
  line integer;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  skip text;
  -- 0313: the first day the DJEN shows of the lawsuit, and the filing of the firm it may be.
  first_day date;
  went uuid[];
  filing public.filing_submissions%rowtype;
  lawsuit public.proceedings%rowtype;
  sent_day date;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into reading from public.djen_case_reads where id = target_read for update;
  if not found or reading.status <> 'working' or reading.claims is distinct from target_claim then
    return jsonb_build_object('ok', false, 'code', 'not_working');
  end if;
  if jsonb_array_length(communications) > 1000 then
    communications := '[]'::jsonb;
  end if;

  -- Who the firm's lawyers are: their registrations at the bar, as the DJEN keys them.
  select coalesce(array_agg(r.uf || r.number), '{}') into firm_lawyers
  from public.oab_registrations r
  join public.memberships m on m.user_id = r.user_id and m.org_id = reading.org_id;
  -- What goes through one of them.
  select coalesce(jsonb_agg(c.value), '[]'::jsonb) into mine
  from jsonb_array_elements(communications) c
  where exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(c.value -> 'lawyers') = 'array' then c.value -> 'lawyers' else '[]'::jsonb end) l
    where upper(coalesce(l.value ->> 'uf', '')) || upper(coalesce(l.value ->> 'number', '')) = any (firm_lawyers)
  );
  select coalesce(array_agg(distinct btrim(regexp_replace(p.value ->> 'name', '\s+', ' ', 'g'))), '{}') into active_names
  from jsonb_array_elements(mine) c,
       jsonb_array_elements(case when jsonb_typeof(c.value -> 'parties') = 'array' then c.value -> 'parties' else '[]'::jsonb end) p
  where p.value ->> 'side' = 'active' and char_length(btrim(coalesce(p.value ->> 'name', ''))) between 3 and 200;
  select public.djen_words(string_agg(p.value ->> 'name', ' ')) into passive_words
  from jsonb_array_elements(communications) c,
       jsonb_array_elements(case when jsonb_typeof(c.value -> 'parties') = 'array' then c.value -> 'parties' else '[]'::jsonb end) p
  where p.value ->> 'side' = 'passive';

  if exists (select 1 from public.proceedings pr where pr.org_id = reading.org_id and pr.cnj = reading.cnj) then
    skip := 'exists';
  elsif not public.firm_uses_module(reading.org_id, 'direito-do-passageiro')
        or (reading.asked_by is null and public.firm_autonomy_mode(reading.org_id, 'open_case_from_djen') <> 'auto') then
    skip := 'by_person';
  elsif jsonb_array_length(mine) = 0 then
    skip := 'no_lawyer_of_firm';
  elsif cardinality(active_names) = 0 and exists (
    select 1 from jsonb_array_elements(mine) c,
         jsonb_array_elements(case when jsonb_typeof(c.value -> 'parties') = 'array' then c.value -> 'parties' else '[]'::jsonb end) p
    where p.value ->> 'side' = 'passive'
  ) then
    skip := 'firm_on_defense';
  end if;

  if skip is null then
    -- The airline: the one the side sued names, else the one the firm's publications of the lawsuit name.
    airline_codes := public.airlines_named(passive_words);
    if cardinality(airline_codes) <> 1 then
      airline_codes := public.airlines_named((
        select public.djen_words(string_agg(left(p.body, 4000), ' '))
        from public.publications p where p.org_id = reading.org_id and p.cnj = reading.cnj and p.active));
    end if;
    if cardinality(airline_codes) = 1 then
      airline := airline_codes[1];
    else
      skip := 'airline_unclear';
    end if;
  end if;

  if skip is null then
    -- The clients: people, never a company nor an airline, ten at most, each once whatever its capitals and accents
    -- (never by a part of the name: a father and a son "Filho" are two claimants).
    foreach candidate in array active_names loop
      cleaned := public.name_case(candidate);
      if cleaned !~ '[[:alpha:]]' or cleaned ~ '[0-9]' or public.djen_name_is_company(cleaned)
         or cardinality(public.airlines_named(public.djen_words(cleaned))) > 0 then
        continue;
      end if;
      if exists (select 1 from unnest(clients) chosen where public.slugify(chosen) = public.slugify(cleaned)) then
        continue;
      end if;
      clients := clients || left(cleaned, 200);
      exit when cardinality(clients) >= 10;
    end loop;
    if cardinality(clients) = 0 then
      skip := 'no_client';
    end if;
  end if;

  if skip is not null then
    update public.djen_case_reads set status = 'skipped', code = skip, claimed_at = null where id = reading.id;
    return jsonb_build_object('ok', true, 'code', 'skipped', 'reason', skip);
  end if;

  -- The court, by the number; the unit and the kind, by the latest publication that names them.
  select * into court_row from public.courts c
  where c.cnj_segment = substr(reading.cnj, 14, 1) and c.cnj_code = substr(reading.cnj, 15, 2);
  select p.unit, p.class_name into latest_unit, latest_class
  from public.publications p
  where p.org_id = reading.org_id and p.cnj = reading.cnj and (p.unit is not null or p.class_name is not null)
  order by p.available_on desc, p.captured_at desc
  limit 1;
  kind_value := case
    when public.djen_words(coalesce(latest_unit, '') || ' ' || coalesce(latest_class, '')) ~ '\m(JUIZADO|RECURSAL|INOMINADO)'
    then 'juizado' else 'comum' end;

  -- The lawsuit ONE took to this court and whose number it never read (0313). The first day the DJEN shows of it: of
  -- its communications, and of the firm's publications of it.
  begin
    select min((c.value ->> 'day')::date) into first_day
    from jsonb_array_elements(communications) c
    where coalesce(c.value ->> 'day', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
  exception when invalid_datetime_format or datetime_field_overflow then
    first_day := null;
  end;
  first_day := least(first_day, (
    select min(p.available_on) from public.publications p where p.org_id = reading.org_id and p.cnj = reading.cnj));

  select coalesce(array_agg(distinct s.id), '{}') into went
  from public.filing_submissions s
  join public.filing_packages fp on fp.id = s.package_id and fp.status = 'ready'
  join public.proceedings pr on pr.id = s.proceeding_id and pr.status = 'planned' and pr.cnj is null
  join public.cases c on c.id = s.case_id and c.status not in ('closed', 'declined')
  where s.org_id = reading.org_id
    and pr.court = court_row.acronym
    and (s.status = 'unknown'
         or (s.status = 'sending' and s.sent_at < now() - interval '1 hour')
         or (s.status = 'filed' and s.case_number is null))
    and s.sent_at is not null and first_day is not null
    and (s.sent_at at time zone 'America/Sao_Paulo')::date <= first_day
    and substr(reading.cnj, 10, 4) >= to_char(s.sent_at at time zone 'America/Sao_Paulo', 'YYYY')
    and coalesce(c.airline_iata, airline) = airline
    -- Every claimant of the lawsuit is a party of the side that sues, and every party of that side is of its case.
    and exists (
      select 1 from public.proceeding_parties pp
      join public.case_parties cp on cp.id = pp.party_id and cp.role = 'claimant'
      where pp.proceeding_id = pr.id)
    and not exists (
      select 1 from public.proceeding_parties pp
      join public.case_parties cp on cp.id = pp.party_id and cp.role = 'claimant'
      join public.people pe on pe.id = cp.person_id
      where pp.proceeding_id = pr.id
        and not exists (select 1 from unnest(clients) n where public.slugify(n) = public.slugify(pe.full_name)))
    and not exists (
      select 1 from unnest(clients) n
      where not exists (
        select 1 from public.case_parties cp
        join public.people pe on pe.id = cp.person_id
        where cp.case_id = s.case_id and public.slugify(pe.full_name) = public.slugify(n)));

  if cardinality(went) > 1 then
    update public.djen_case_reads set status = 'skipped', code = 'filings_unclear', claimed_at = null
    where id = reading.id;
    return jsonb_build_object('ok', true, 'code', 'skipped', 'reason', 'filings_unclear');
  end if;
  if cardinality(went) = 1 then
    select * into filing from public.filing_submissions where id = went[1] for update;
    select * into lawsuit from public.proceedings where id = filing.proceeding_id for update;
    sent_day := (filing.sent_at at time zone 'America/Sao_Paulo')::date;
    perform set_config('one.system_case', filing.case_id::text, true);
    -- Its package is filed first: a lawsuit that goes filed with its package still ready cancels the package and
    -- drops the files that went to the court (0027's `proceedings_close_filing_packages`).
    update public.filing_packages set status = 'filed' where id = filing.package_id;
    saved := public.save_proceeding(filing.case_id, lawsuit.id, jsonb_build_object(
      'kind', lawsuit.kind, 'court', lawsuit.court, 'comarca', lawsuit.comarca,
      'unit', coalesce(left(latest_unit, 200), lawsuit.unit), 'system', lawsuit.system,
      'forum_basis', lawsuit.forum_basis, 'forum_reason', lawsuit.forum_reason, 'forum_city', lawsuit.forum_city,
      'status', 'filed', 'cnj', reading.cnj, 'filed_at', sent_day::text));
    if not coalesce((saved ->> 'ok')::boolean, false) then
      raise exception using errcode = 'P0001', message = coalesce(saved ->> 'code', 'lawsuit_refused');
    end if;
    update public.filing_submissions
    set status = 'filed', case_number = reading.cnj, filed_at = now(), error = 'number_from_djen', claimed_at = null,
        updated_at = now()
    where id = filing.id;
    perform public.record_case_event(filing.org_id, filing.case_id, 'filed_found_at_djen', 'system',
      jsonb_build_object('package', filing.package_id, 'submission', filing.id, 'proceeding', lawsuit.id,
                         'was', filing.status));
    perform set_config('one.system_case', '', true);
    update public.djen_case_reads set status = 'skipped', code = 'exists', claimed_at = null where id = reading.id;
    return jsonb_build_object('ok', true, 'code', 'skipped', 'reason', 'exists', 'case_id', filing.case_id);
  end if;

  -- The day's batch of ONE's own, or a new one.
  select * into batch from public.import_batches b
  where b.org_id = reading.org_id and b.kind = 'djen' and b.status = 'committed'
    and (b.created_at at time zone 'America/Sao_Paulo')::date = today
  order by b.created_at desc
  limit 1
  for update;
  if not found then
    insert into public.import_batches (org_id, kind, source_system, status, committed_at, created_by)
    values (reading.org_id, 'djen', 'DJEN', 'committed', now(), reading.asked_by)
    returning * into batch;
  end if;

  -- The case, as ONE: in court, of the passenger module, with its claimants.
  perform set_config('one.system_case', '', true);
  perform 1 from public.organizations where id = reading.org_id for no key update;
  select coalesce(max(c.seq), 0) + 1 into next_seq from public.cases c where c.org_id = reading.org_id;
  insert into public.cases (org_id, seq, module, incident, airline_iata, status, status_changed_at)
  values (reading.org_id, next_seq, 'direito-do-passageiro', 'other', airline, 'filed', now())
  returning id into new_case;
  perform set_config('one.system_case', new_case::text, true);

  foreach candidate in array clients loop
    insert into public.people (org_id, full_name, updated_via)
    values (reading.org_id, candidate, 'firm')
    returning id into person;
    insert into public.case_parties (org_id, case_id, person_id, role)
    values (reading.org_id, new_case, person, 'claimant')
    returning id into party;
    parties := parties || party;
    if first_person is null then
      first_person := person;
    else
      others := others || person;
    end if;
  end loop;

  saved := public.save_proceeding(new_case, null,
    jsonb_strip_nulls(jsonb_build_object(
      'kind', kind_value, 'court', court_row.acronym, 'cnj', reading.cnj, 'status', 'filed',
      'unit', left(latest_unit, 200))),
    parties);
  if not coalesce((saved ->> 'ok')::boolean, false) then
    raise exception using errcode = 'P0001', message = coalesce(saved ->> 'code', 'lawsuit_refused');
  end if;

  line := batch.rows_count + 1;
  insert into public.import_rows (org_id, batch_id, row_number, cnj, outcome, decided_at, case_id, proceeding_id,
                                  person_id, person_created, more_people)
  values (reading.org_id, batch.id, line, reading.cnj, 'created', clock_timestamp(), new_case,
          (saved ->> 'proceeding_id')::uuid, first_person, true, others);
  update public.import_batches set rows_count = line, updated_at = now() where id = batch.id;
  update public.import_batches set counts = public.import_batch_counts(batch.id) where id = batch.id;

  perform public.record_case_event(reading.org_id, new_case, 'opened_from_djen', 'system',
    jsonb_build_object('seq', next_seq, 'batch', batch.id, 'line', line, 'proceeding', (saved ->> 'proceeding_id')::uuid,
                       'claimants', cardinality(clients)));
  perform public.queue_proceeding_history((saved ->> 'proceeding_id')::uuid, reading.asked_by);
  perform set_config('one.system_case', '', true);

  update public.djen_case_reads
  set status = 'opened', code = null, claimed_at = null, case_id = new_case, batch_id = batch.id
  where id = reading.id;
  return jsonb_build_object('ok', true, 'code', 'opened', 'case_id', new_case, 'seq', next_seq);
exception when sqlstate 'P0001' then
  perform set_config('one.system_case', '', true);
  update public.djen_case_reads
  set status = 'skipped', code = coalesce(substring(lower(sqlerrm) from '^[a-z][a-z0-9_]{1,59}$'), 'refused'), claimed_at = null
  where id = target_read;
  return jsonb_build_object('ok', true, 'code', 'skipped', 'reason', 'refused');
end;
$$;

revoke all on function public.one_open_djen_case(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.one_open_djen_case(uuid, integer, jsonb) to service_role;
