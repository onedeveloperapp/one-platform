-- ============================================================
-- 0331 · A fila das previsões anda sempre
--
-- Deploy e Testes found on 2026-12-04 that the sweep case-forecasts had
-- failed at every round since 2026-12-03 07:00Z, no forecast refreshed: one
-- call of `refresh_case_forecasts(40)` read 23 lawsuits due at once in 8.5
-- s, the API cuts a statement at 8 s, and everything it did was undone, to
-- fail the same way half an hour later. Each `proceeding_forecast` takes 0.5
-- to 1.9 s on the dev database.
--
-- 1. A call stops taking lawsuits once it has worked 4 seconds, and keeps
--    what it read: whatever the caller's limit, a round always moves the
--    queue, and the rest waits for the next call. The code already published
--    asks 40 and is saved by this; Deploy e Testes' sweep asks 3 at a time.
-- 2. A lawsuit filed goes to the head of the line only the first time it is
--    read as filed (`distributed_tried_at`): one whose forecast has no chance
--    to say then (no sample) waits for the day's cadence like the others,
--    instead of taking the head of every call and leaving the ones due for
--    20 hours unread. Its forecast at distribution is still kept the first
--    time a reading has a chance, as before (0250).
-- ============================================================

alter table public.case_forecasts add column distributed_tried_at timestamptz;
comment on column public.case_forecasts.distributed_tried_at is
  'When ONE last read the forecast of the lawsuit once filed (0331): a lawsuit filed goes to the head of the queue only while this is empty.';

-- The lawsuits filed and read already, with no forecast kept at their distribution: tried, they leave the head.
update public.case_forecasts f
set distributed_tried_at = f.refreshed_at
from public.proceedings p
where p.id = f.proceeding_id and p.status <> 'planned' and f.distributed_at is null;

/**
 * Refreshes the forecast of the open lawsuits (service role), the oldest read first: each once a day, and at once a
 * lawsuit just distributed, whose forecast then is kept to compare with its judgment (0250). A call stops taking
 * lawsuits once it has worked 4 seconds, and keeps what it read (0331). Returns how many were read.
 */
create or replace function public.refresh_case_forecasts(target_limit integer default 40)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  lawsuit record;
  answer jsonb;
  forecast jsonb;
  done integer := 0;
  started timestamptz := clock_timestamp();
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  for lawsuit in
    select p.id, p.org_id, p.case_id, (p.status <> 'planned') as distributed
    from public.proceedings p
    join public.cases c on c.id = p.case_id
    left join public.case_forecasts f on f.proceeding_id = p.id
    where p.status <> 'closed' and c.closed_at is null
      and (f.proceeding_id is null or f.refreshed_at < now() - interval '20 hours'
           or (p.status <> 'planned' and f.distributed_at is null and f.distributed_tried_at is null))
    order by (f.proceeding_id is null) desc,
      (p.status <> 'planned' and f.distributed_at is null and f.distributed_tried_at is null) desc,
      f.refreshed_at nulls first
    limit greatest(least(coalesce(target_limit, 40), 200), 1)
  loop
    -- The API cuts a statement at 8 s and undoes it whole: past 4 s of work, the rest waits for the next call.
    exit when done > 0 and clock_timestamp() - started > interval '4 seconds';
    answer := public.proceeding_forecast(lawsuit.id);
    forecast := answer -> 'forecast';
    insert into public.case_forecasts as f (proceeding_id, org_id, case_id, level, merits, chance_percent, median_cents,
                                            claimants, expected_cents, refreshed_at,
                                            distributed_at, distributed_level, distributed_merits, distributed_chance,
                                            distributed_median_cents, distributed_tried_at)
    values (
      lawsuit.id, lawsuit.org_id, lawsuit.case_id, forecast -> 'cut' ->> 'level', (forecast ->> 'merits')::integer,
      (forecast ->> 'chance_percent')::integer, (forecast -> 'moral' ->> 'median_cents')::bigint,
      coalesce((answer ->> 'claimants')::integer, 0), (answer ->> 'expected_cents')::bigint, now(),
      case when lawsuit.distributed and forecast ->> 'chance_percent' is not null then now() end,
      case when lawsuit.distributed and forecast ->> 'chance_percent' is not null then forecast -> 'cut' ->> 'level' end,
      case when lawsuit.distributed and forecast ->> 'chance_percent' is not null then (forecast ->> 'merits')::integer end,
      case when lawsuit.distributed then (forecast ->> 'chance_percent')::integer end,
      case when lawsuit.distributed and forecast ->> 'chance_percent' is not null then (forecast -> 'moral' ->> 'median_cents')::bigint end,
      case when lawsuit.distributed then now() end
    )
    on conflict (proceeding_id) do update set
      level = excluded.level, merits = excluded.merits, chance_percent = excluded.chance_percent,
      median_cents = excluded.median_cents, claimants = excluded.claimants, expected_cents = excluded.expected_cents,
      refreshed_at = now(),
      distributed_at = coalesce(f.distributed_at, excluded.distributed_at),
      distributed_level = case when f.distributed_at is null then excluded.distributed_level else f.distributed_level end,
      distributed_merits = case when f.distributed_at is null then excluded.distributed_merits else f.distributed_merits end,
      distributed_chance = case when f.distributed_at is null then excluded.distributed_chance else f.distributed_chance end,
      distributed_median_cents = case when f.distributed_at is null then excluded.distributed_median_cents else f.distributed_median_cents end,
      distributed_tried_at = coalesce(excluded.distributed_tried_at, f.distributed_tried_at);
    done := done + 1;
  end loop;
  return done;
end;
$$;

revoke all on function public.refresh_case_forecasts(integer) from public, anon, authenticated;
grant execute on function public.refresh_case_forecasts(integer) to service_role;
