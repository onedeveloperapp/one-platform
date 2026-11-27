-- ============================================================
-- 0312 · A filing that may be at the court is never let go (2026-11-27)
-- ============================================================
--
-- The test case 19 reached the court (the PJe of TJRJ gave its receipt) while
-- ONE dropped its filing and put its package back in the queue, where a new
-- batch would have sent it again. The lawyer had pressed the court's own
-- "Protocolar" at a pause of the extension's batch, then "Continuar": ONE read
-- the court's receipt, asked the database to mark the filing as going (0264's
-- `filing_submission_sending`), which refused it (ONE still learned the system
-- and nobody had confirmed it in ONE), so the outcome was unknown with nothing
-- marked, nothing was recorded, and the runner's stop deleted the submission
-- it held (`stop_filing_batch`).
--
-- - `stop_filing_batch`: a stop by the runner that says the filing may be at
--   the court (`unknown_outcome`, `stopped_after_sending`, `not_recorded`)
--   keeps the submission it held as unknown, the case told, instead of letting
--   it go: a lawyer looks in the court's system and attaches the receipt, or
--   says the court lacks it (0267's `retry_filing_submission`), and nothing of
--   it goes again before. What of the batch was never taken is let go as
--   before.
-- - `filing_submission_at_court`: the court's screen shows its receipt while
--   ONE pressed nothing that sends, or the lawyer pressed the court's own
--   button while ONE waited for their word: the submission the runner holds
--   under its claim (taken, held for that word, or given back over a blocker
--   by `filing_submission_sending`) is marked as gone, with no confirmation
--   nor blocker asked, since what the court may have taken is no longer ONE's
--   to hold, and its runner records what came of it
--   (`record_filing_submission`). Asked again, it answers the same. Service
--   role.

create or replace function public.stop_filing_batch(target_batch uuid, target_error text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  batch public.filing_batches%rowtype;
  backend boolean := auth.role() = 'service_role';
  held record;
  kept integer := 0;
begin
  select * into batch from public.filing_batches where id = target_batch for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not backend then
    if caller is null then
      raise exception 'not_authenticated' using errcode = '28000';
    end if;
    if public.is_impersonated() then
      raise exception 'impersonated' using errcode = '42501';
    end if;
    if not public.is_org_member(batch.org_id) or (
      batch.person_id is distinct from caller
      and not public.has_firm_function(batch.org_id, array['socio']::public.firm_function[])
      and not public.has_org_role(batch.org_id, array['owner', 'admin']::public.org_role[])
    ) then
      raise exception 'not_authorized' using errcode = '42501';
    end if;
  end if;
  if batch.status in ('done', 'stopped') then
    return jsonb_build_object('ok', true, 'code', batch.status);
  end if;
  -- The runner says what it held may be at the court: it stays, unknown, until a lawyer says what they found.
  if backend and target_error in ('unknown_outcome', 'stopped_after_sending', 'not_recorded') then
    for held in
      select s.id, s.org_id, s.case_id, s.package_id from public.filing_submissions s
      where s.batch_id = batch.id
        -- What its runner took: claimed, held for the lawyer's word, or given back over a blocker after a press.
        and (s.status in ('claimed', 'confirming') or (s.status = 'owed' and s.claims > 0))
      for update
    loop
      update public.filing_submissions set
        status = 'unknown', error = 'no_answer', claimed_at = null, updated_at = now(),
        message = 'O protocolo parou sem ler a resposta do tribunal. Veja no sistema do tribunal se a ação chegou.'
      where id = held.id;
      perform public.record_case_event(held.org_id, held.case_id, 'filing_unknown', 'system',
        jsonb_build_object('package', held.package_id, 'submission', held.id, 'batch', batch.id));
      kept := kept + 1;
    end loop;
  end if;
  delete from public.filing_submissions where batch_id = batch.id and status in ('owed', 'claimed', 'confirming');
  delete from public.filing_batch_codes where batch_id = batch.id;
  update public.filing_batches set
    status = 'stopped', finished_at = now(),
    error = case when backend then coalesce(target_error, 'stopped') else 'by_person' end
  where id = batch.id;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (batch.org_id, case when backend then null else caller end, 'filing_batch.stopped', 'filing_batch', batch.id::text,
          jsonb_build_object('error', case when backend then coalesce(target_error, 'stopped') else 'by_person' end,
                             'kept_unknown', kept));
  return jsonb_build_object('ok', true, 'code', 'stopped');
end;
$$;

create or replace function public.filing_submission_at_court(target_submission uuid, target_claim integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  submission public.filing_submissions%rowtype;
  batch public.filing_batches%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into submission from public.filing_submissions where id = target_submission for update;
  if not found or submission.claims <> target_claim or submission.claims = 0 or submission.batch_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_working');
  end if;
  -- Asked again under the same claim: it is already marked.
  if submission.status = 'sending' then
    return jsonb_build_object('ok', true, 'code', 'sending');
  end if;
  -- `owed` under its runner's claim: 0264's `filing_submission_sending` gave it back over a blocker, while the
  -- lawyer's own press may have sent it.
  if submission.status not in ('owed', 'claimed', 'confirming') then
    return jsonb_build_object('ok', false, 'code', 'not_working');
  end if;
  select * into batch from public.filing_batches where id = submission.batch_id for update;
  if not found or batch.status not in ('running', 'awaiting_confirmation') then
    return jsonb_build_object('ok', false, 'code', 'batch_not_running');
  end if;
  update public.filing_submissions
  set status = 'sending', sent_at = now(), attempts = attempts + 1, claimed_at = coalesce(claimed_at, now()),
      updated_at = now()
  where id = submission.id;
  update public.filing_batches set status = 'running', claimed_at = now()
  where id = batch.id and status = 'awaiting_confirmation';
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (submission.org_id, null, 'filing_submission.at_court', 'filing_submission', submission.id::text,
          jsonb_build_object('batch', batch.id, 'was', submission.status));
  return jsonb_build_object('ok', true, 'code', 'sending');
end;
$$;

revoke all on function public.filing_submission_at_court(uuid, integer) from public, anon, authenticated;
grant execute on function public.filing_submission_at_court(uuid, integer) to service_role;
