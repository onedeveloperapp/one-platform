-- 0346_home_follows_waits: the Hoje follows who waits for the team, and counts the meetings booked (M7, items C and F;
-- 2026-12-04)
--
-- The home's mark (`firm_pulse`, 0104) is what the open Hoje asks every few seconds and reads the page again when it
-- changes. It never read the team's waits: a client who wrote to a person, an answer of ONE waiting for "Enviar", and
-- since 0352 a meeting held that nobody decided by the end of the day after it reached the Hoje's list and its "N
-- esperam agora" only at the next visit. The mark now reads them by their one rule (`firm_team_waits`, 0332, over
-- `wa_team_owes`), computed at each read: a meeting starts to owe because time passes, with no row changing, and the
-- mark moves at the read after that moment. Everything else of the mark is as 0104 wrote it.
--
-- The Hoje's numbers (`firm_home_numbers`, 0332) gain the card the owner's canvas drew for front F: the meetings with a
-- lawyer booked in the period, by ONE in the conversation or by a person, beside the same span before (`booked_at` of
-- 0350); one called off never counts, nor one of a test case while the firm has a real one.

/** The mark of what the home shows (0104, redefined): who waits for the team too (0346). */
create or replace function public.firm_pulse(target_org uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object('stamp', md5(concat_ws('|',
    public.firm_today(target_org)::text,
    public.firm_pending(target_org)::text,
    public.firm_case_journey(target_org, null)::text,
    public.firm_publication_acks(target_org)::text,
    (select concat(count(*), '/', max(c.updated_at)) from public.cases c where c.org_id = target_org),
    (select max(e.at)::text from public.case_events e where e.org_id = target_org),
    -- Who waits for a person of the firm now, and since when (0332, with the meetings of 0352).
    public.firm_team_waits(target_org)::text
  )));
$$;

revoke all on function public.firm_pulse(uuid) from public, anon;
grant execute on function public.firm_pulse(uuid) to authenticated;

/**
 * The numbers of the Hoje for a period (0332, redefined): the meetings with a lawyer booked in it too (0346).
 *
 * - `meetings`: the meetings booked in the span (`client_meetings.booked_at`), set or held, never one called off; a
 *   test case's left out while the firm has a real case, one of no case counted.
 *
 * Everything else as 0332 wrote it.
 */
create or replace function public.firm_home_numbers(
  target_org uuid,
  target_from timestamptz,
  target_to timestamptz,
  target_back_days integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  back interval;
  answer jsonb;
begin
  if auth.uid() is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if target_from is null or target_to is null or target_to <= target_from
     or target_to - target_from > interval '46 days'
     or target_back_days is null or target_back_days < 1 or target_back_days > 46 then
    raise exception 'invalid_period' using errcode = '22023';
  end if;
  back := make_interval(days => target_back_days);

  with waits as materialized (
    select w.conversation_id, w.side, w.ended_at, w.seconds
    from public.firm_reply_waits(target_org, target_from - back, target_to) w
  ), closed as materialized (
    select w.conversation_id, w.side, w.seconds,
      w.ended_at >= target_from as now_part,
      w.ended_at < target_to - back as before_part
    from waits w
    where w.ended_at is not null
  ), cut as materialized (
    select not public.firm_has_real_case(target_org) as tests
  ), funnel as materialized (
    select f.person_id from public.people_funnel(target_org) f
    where f.point in ('lead', 'cliente', 'nao_qualificado')
  ), known as materialized (
    select p.id,
      p.created_at >= target_from as now_part,
      p.created_at < target_to - back as before_part,
      (
        select c.origin
        from public.case_parties cp
        join public.cases c on c.id = cp.case_id
        cross join cut
        where cp.person_id = p.id and c.org_id = target_org and cp.role in ('claimant', 'guardian')
          and (cut.tests or not c.is_test)
        order by c.created_at, c.id
        limit 1
      ) as origin
    from public.people p
    join funnel f on f.person_id = p.id
    where p.org_id = target_org and p.created_at >= target_from - back and p.created_at < target_to
  ), met as materialized (
    -- The meetings with a lawyer booked in either span (0350): set or held, never one called off; a test case's left
    -- out as the leads leave them, one of no case counted.
    select m.booked_at >= target_from as now_part,
      m.booked_at < target_to - back as before_part
    from public.client_meetings m
    left join public.cases c on c.id = m.case_id
    cross join cut
    where m.org_id = target_org and m.status in ('scheduled', 'done')
      and m.booked_at >= target_from - back and m.booked_at < target_to
      and (m.case_id is null or cut.tests or not c.is_test)
  )
  select jsonb_build_object(
    'conversations', jsonb_build_object(
      'now', (select count(distinct c.conversation_id) from closed c where c.now_part),
      'before', (select count(distinct c.conversation_id) from closed c where c.before_part)
    ),
    'one_seconds', jsonb_build_object(
      'now', (select round(percentile_cont(0.5) within group (order by c.seconds))::integer
              from closed c where c.now_part and c.side = 'one'),
      'before', (select round(percentile_cont(0.5) within group (order by c.seconds))::integer
                 from closed c where c.before_part and c.side = 'one')
    ),
    'team_seconds', jsonb_build_object(
      'now', (select round(percentile_cont(0.5) within group (order by c.seconds))::integer
              from closed c where c.now_part and c.side = 'team'),
      'before', (select round(percentile_cont(0.5) within group (order by c.seconds))::integer
                 from closed c where c.before_part and c.side = 'team')
    ),
    'team_waiting', (select count(*) from public.wa_team_owes(target_org)),
    'meetings', jsonb_build_object(
      'now', (select count(*) from met where met.now_part),
      'before', (select count(*) from met where met.before_part)
    ),
    'leads', jsonb_build_object(
      'now', (select count(*) from known k where k.now_part),
      'before', (select count(*) from known k where k.before_part),
      'channels', coalesce((
        select jsonb_object_agg(x.channel, x.n)
        from (
          select coalesce(k.origin, 'none') as channel, count(*) as n
          from known k where k.now_part
          group by 1
        ) x
      ), '{}'::jsonb)
    )
  ) into answer;
  return answer;
end;
$$;

revoke all on function public.firm_home_numbers(uuid, timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.firm_home_numbers(uuid, timestamptz, timestamptz, integer) to authenticated;
