-- ============================================================
-- Each lawyer's hours for meetings, and the areas a colleague may be
-- referred for (0341, M7's round 3, item B; the operator's concordo on the
-- canvas, 2026-12-04).
--
--   * `meeting_settings` and `meeting_hours`: when each lawyer of the firm (a
--     partner or a lawyer) takes meetings, by weekday, in one or more spans, how
--     long a meeting lasts and the interval after it. The attendant will offer
--     only free times of these (round 4: the hours less what the Agenda of ONE
--     already holds). A lawyer with no hours is offered no meeting. Each lawyer
--     changes their own; a partner, or who manages the firm, changes anybody's.
--   * `firm_referable_areas`: the areas of law the firm does not attend, the only
--     ones a colleague of 0340 may be registered for, for the screen that offers
--     them.
-- ============================================================

-- ---------- Each lawyer's hours ----------

create table public.meeting_settings (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- How long a meeting lasts, and the interval kept after each.
  meeting_minutes integer not null default 30,
  gap_minutes integer not null default 0,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (org_id, user_id),
  constraint meeting_settings_minutes_check check (meeting_minutes in (15, 20, 30, 45, 60, 90)),
  constraint meeting_settings_gap_check check (gap_minutes in (0, 5, 10, 15, 20, 30, 45, 60))
);

create table public.meeting_hours (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  user_id uuid not null,
  -- As `extract(dow)`: 0 is Sunday, 6 Saturday.
  weekday smallint not null,
  starts_at time not null,
  ends_at time not null,
  constraint meeting_hours_person_fkey foreign key (org_id, user_id)
    references public.meeting_settings (org_id, user_id) on delete cascade,
  constraint meeting_hours_weekday_check check (weekday between 0 and 6),
  constraint meeting_hours_order_check check (starts_at < ends_at)
);

create index meeting_hours_person_idx on public.meeting_hours (org_id, user_id, weekday, starts_at);

alter table public.meeting_settings enable row level security;
alter table public.meeting_hours enable row level security;
revoke all on table public.meeting_settings, public.meeting_hours from public, anon, authenticated;
create policy "meeting_settings_select_members" on public.meeting_settings
  for select to authenticated using (public.is_org_member(org_id) or public.is_superadmin());
create policy "meeting_hours_select_members" on public.meeting_hours
  for select to authenticated using (public.is_org_member(org_id) or public.is_superadmin());
grant select on table public.meeting_settings, public.meeting_hours to authenticated;
create trigger guard_impersonation_meeting_settings after insert or update or delete on public.meeting_settings
  for each statement execute function public.guard_impersonation_readonly();
create trigger guard_impersonation_meeting_hours after insert or update or delete on public.meeting_hours
  for each statement execute function public.guard_impersonation_readonly();

/** Whether a member of the firm takes meetings as a lawyer: a partner or a lawyer of it. */
create or replace function public.firm_lawyer(target_org uuid, target_member uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target_org and m.user_id = target_member
      and m.firm_function in ('socio', 'advogado')
  );
$$;
revoke all on function public.firm_lawyer(uuid, uuid) from public, anon, authenticated;

/**
 * A lawyer's hours for meetings, all at once: `target_data` is
 * `{"minutos": 30, "intervalo": 15, "horarios": [{"dia": 1, "de": "08:00", "ate": "12:00"}, ...]}`, `dia` as
 * `extract(dow)`. An empty `horarios` leaves the lawyer with no hours: the attendant offers no meeting with them.
 * The lawyer changes their own; a partner, or who manages the firm, anybody's. Second factor, never in a support
 * visit, on the record.
 */
create or replace function public.set_meeting_hours(target_org uuid, target_member uuid, target_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  minutes integer;
  gap integer;
  spans jsonb := coalesce(target_data -> 'horarios', '[]'::jsonb);
  span jsonb;
  days smallint[] := '{}';
  starts_list time[] := '{}';
  ends_list time[] := '{}';
  day integer;
  starts time;
  ends time;
  clock constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  if not public.is_org_member(target_org)
     or not (caller = target_member or public.manages_attendant(target_org)) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  perform public.require_aal2();
  if target_member is null or not public.firm_lawyer(target_org, target_member) then
    return jsonb_build_object('ok', false, 'code', 'not_lawyer');
  end if;

  minutes := case when jsonb_typeof(target_data -> 'minutos') = 'number' then (target_data ->> 'minutos')::numeric::integer end;
  gap := case when jsonb_typeof(target_data -> 'intervalo') = 'number' then (target_data ->> 'intervalo')::numeric::integer end;
  if minutes is null or minutes not in (15, 20, 30, 45, 60, 90) then
    return jsonb_build_object('ok', false, 'code', 'invalid_minutes');
  end if;
  if gap is null or gap not in (0, 5, 10, 15, 20, 30, 45, 60) then
    return jsonb_build_object('ok', false, 'code', 'invalid_gap');
  end if;
  if jsonb_typeof(spans) <> 'array' or jsonb_array_length(spans) > 28 then
    return jsonb_build_object('ok', false, 'code', 'invalid_hours');
  end if;

  for span in select value from jsonb_array_elements(spans) loop
    if jsonb_typeof(span) <> 'object' or jsonb_typeof(span -> 'dia') <> 'number'
       or coalesce(span ->> 'de', '') !~ clock or coalesce(span ->> 'ate', '') !~ clock then
      return jsonb_build_object('ok', false, 'code', 'invalid_hours');
    end if;
    day := (span ->> 'dia')::numeric::integer;
    starts := (span ->> 'de')::time;
    ends := (span ->> 'ate')::time;
    if day not between 0 and 6 or starts >= ends then
      return jsonb_build_object('ok', false, 'code', 'invalid_hours');
    end if;
    -- A span shorter than one meeting holds none.
    if ends - starts < make_interval(mins => minutes) then
      return jsonb_build_object('ok', false, 'code', 'span_too_short');
    end if;
    days := days || day::smallint;
    starts_list := starts_list || starts;
    ends_list := ends_list || ends;
  end loop;
  if exists (
    select 1
    from unnest(days, starts_list, ends_list) with ordinality a (weekday, starts_at, ends_at, n)
    join unnest(days, starts_list, ends_list) with ordinality b (weekday, starts_at, ends_at, n)
      on a.weekday = b.weekday and a.n < b.n and a.starts_at < b.ends_at and b.starts_at < a.ends_at
  ) then
    return jsonb_build_object('ok', false, 'code', 'overlapping_hours');
  end if;
  if exists (select 1 from unnest(days) d (weekday) group by d.weekday having count(*) > 4) then
    return jsonb_build_object('ok', false, 'code', 'invalid_hours');
  end if;

  insert into public.meeting_settings as s (org_id, user_id, meeting_minutes, gap_minutes, updated_by, updated_at)
  values (target_org, target_member, minutes, gap, caller, now())
  on conflict (org_id, user_id) do update
    set meeting_minutes = excluded.meeting_minutes, gap_minutes = excluded.gap_minutes,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  delete from public.meeting_hours h where h.org_id = target_org and h.user_id = target_member;
  insert into public.meeting_hours (org_id, user_id, weekday, starts_at, ends_at)
  select target_org, target_member, n.weekday, n.starts_at, n.ends_at
  from unnest(days, starts_list, ends_list) n (weekday, starts_at, ends_at);

  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (target_org, caller, 'firm.meeting_hours_set', 'profile', target_member::text,
          jsonb_build_object('spans', cardinality(days), 'minutes', minutes, 'gap', gap,
                             'own', caller = target_member));
  return jsonb_build_object('ok', true, 'code', 'saved', 'spans', cardinality(days));
end;
$$;
revoke all on function public.set_meeting_hours(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_meeting_hours(uuid, uuid, jsonb) to authenticated;

-- ---------- The areas a colleague may be referred for ----------

/** The areas of law the firm does not attend, in the platform's order: the only ones a colleague is registered for. */
create or replace function public.firm_referable_areas(target_org uuid)
returns table (key text, name text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (public.is_org_member(target_org) or public.is_superadmin()) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  select l.key, l.name from public.law_areas l
  where l.retired_at is null and not public.firm_attends_area(target_org, l.key)
  order by l.position, l.key;
end;
$$;
revoke all on function public.firm_referable_areas(uuid) from public, anon;
grant execute on function public.firm_referable_areas(uuid) to authenticated;
