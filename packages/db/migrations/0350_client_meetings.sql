-- ============================================================
-- A meeting with a lawyer, booked in the conversation, and the case's pause
-- (0350, M7's round 4, item F; the owner's concordo on the canvas,
-- 2026-12-04).
--
--   * How each lawyer meets: `meeting_settings.meeting_mode` (a call on this
--     WhatsApp, a video room of theirs, or the firm's office), set beside
--     their hours (0341).
--   * `client_meetings`: a client's ask to talk with a lawyer, as ONE read it
--     in a message (`asked_message_id`) and whether it stops the case until
--     then (`blocks`): the three free times ONE offered (the lawyer's hours
--     less what the Agenda of ONE holds of them: their meetings and the
--     hearings they answer for, never the AI's), the one the client chose, or
--     a person called to agree on another; then, after it, what the lawyer
--     chose (follow, another time, close the case, the client did not come).
--     With whom: the lawyer responsible for the case, with hours and a free
--     time; else the lawyer with hours who answers for most open cases of the
--     area; else the one with hours whose free time comes first.
--   * `case_pauses`: a case stopped until a meeting, by ONE at the client's
--     word or undone by a person ("Desfazer a pausa"). 0351 stops what the
--     case asks of the client while it holds.
--   * The reminder the day before (`meeting_reminder`, a kind of notice whose
--     template the firm submits as every notice's, 0038): in the conversation
--     while its 24 hours are open, else as the firm's approved template, else
--     kept as not sent with why.
--   * A new version of `atendimento.conversa` that marks, in each answer,
--     whether the person wants to talk with a lawyer and whether that stops
--     the rest, or wants another time, or no meeting at all.
-- ============================================================

-- ---------- How each lawyer meets ----------

alter table public.meeting_settings
  add column meeting_mode text not null default 'call',
  add column video_link text;

alter table public.meeting_settings
  add constraint meeting_settings_mode_check check (meeting_mode in ('call', 'video', 'office')),
  add constraint meeting_settings_video_check check (
    (video_link is null or (char_length(video_link) <= 300 and video_link ~ '^https://[^[:space:]]+\.[^[:space:]]+$'))
    and (meeting_mode <> 'video' or video_link is not null)
  );

/**
 * A lawyer's hours for meetings, all at once (replaces 0341's): as there, and how they meet (`forma`: `ligacao`, a
 * call on the firm's WhatsApp; `video`, in their own video room, whose address is `sala`; `escritorio`, at the firm's
 * office). A video meeting needs its room.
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
  mode text;
  room text;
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
  -- How they meet: what they had when the screen sends none.
  mode := case coalesce(target_data ->> 'forma', '')
    when 'ligacao' then 'call' when 'video' then 'video' when 'escritorio' then 'office'
    when '' then coalesce((select s.meeting_mode from public.meeting_settings s
                           where s.org_id = target_org and s.user_id = target_member), 'call')
  end;
  if mode is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_mode');
  end if;
  -- The room: the one sent, or, when none is sent, the one they had.
  room := case when target_data ? 'sala' then nullif(btrim(coalesce(target_data ->> 'sala', '')), '')
               else (select s.video_link from public.meeting_settings s
                     where s.org_id = target_org and s.user_id = target_member) end;
  if mode = 'video' and room is null then
    return jsonb_build_object('ok', false, 'code', 'video_link_required');
  end if;
  if room is not null and (char_length(room) > 300 or room !~ '^https://[^[:space:]]+\.[^[:space:]]+$') then
    return jsonb_build_object('ok', false, 'code', 'invalid_video_link');
  end if;
  if mode <> 'video' then
    room := null;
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

  insert into public.meeting_settings as s (org_id, user_id, meeting_minutes, gap_minutes, meeting_mode, video_link,
                                            updated_by, updated_at)
  values (target_org, target_member, minutes, gap, mode, room, caller, now())
  on conflict (org_id, user_id) do update
    set meeting_minutes = excluded.meeting_minutes, gap_minutes = excluded.gap_minutes,
        meeting_mode = excluded.meeting_mode, video_link = excluded.video_link,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  delete from public.meeting_hours h where h.org_id = target_org and h.user_id = target_member;
  insert into public.meeting_hours (org_id, user_id, weekday, starts_at, ends_at)
  select target_org, target_member, n.weekday, n.starts_at, n.ends_at
  from unnest(days, starts_list, ends_list) n (weekday, starts_at, ends_at);

  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (target_org, caller, 'firm.meeting_hours_set', 'profile', target_member::text,
          jsonb_build_object('spans', cardinality(days), 'minutes', minutes, 'gap', gap, 'mode', mode,
                             'own', caller = target_member));
  return jsonb_build_object('ok', true, 'code', 'saved', 'spans', cardinality(days));
end;
$$;
revoke all on function public.set_meeting_hours(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_meeting_hours(uuid, uuid, jsonb) to authenticated;

-- How long before a meeting may start, how far ahead its times go, and when the day before reminds it.
update public.platform_settings
set value = value || jsonb_build_object('meeting_lead_minutes', 120, 'meeting_days_ahead', 21, 'meeting_remind_hours', 24)
where key = 'whatsapp' and not (value ? 'meeting_lead_minutes');

-- ---------- The meetings ----------

create table public.client_meetings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  conversation_id uuid not null,
  case_id uuid,
  lawyer_id uuid references public.profiles (id) on delete set null,
  -- offered    ONE offered free times and waits for the client's choice;
  -- to_person  a person agrees on the time (no free time, no lawyer with hours, or the client asked another);
  -- scheduled  the time is set;
  -- done       after it, what the lawyer chose (`outcome`);
  -- cancelled  the client called it off, another time took its place, or a person cancelled it.
  status text not null,
  -- The client asked to talk before the case goes on: the case pauses until it (`case_pauses`).
  blocks boolean not null default false,
  -- What the client wants to talk about, in their words as ONE read them.
  subject text,
  -- The client's message ONE read the ask in.
  asked_message_id uuid,
  -- The free times ONE offered: [{"inicio": timestamptz, "fim": timestamptz}].
  offered jsonb not null default '[]'::jsonb,
  offered_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  mode text,
  -- The video room or the office's address, as the client was told.
  place text,
  booked_by_one boolean not null default true,
  booked_by uuid references public.profiles (id) on delete set null,
  booked_at timestamptz,
  -- The meeting this one takes the place of (another time).
  replaces_id uuid,
  -- The reminder of the day before: in the conversation, as the firm's template, or not sent and why.
  reminded_at timestamptz,
  reminder text,
  reminder_reason text,
  -- What the lawyer chose after it.
  outcome text,
  outcome_reason text,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id) on delete set null,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (conversation_id, org_id) references public.wa_conversations (id, org_id) on delete cascade,
  foreign key (case_id, org_id) references public.cases (id, org_id) on delete set null (case_id),
  foreign key (asked_message_id, org_id) references public.wa_messages (id, org_id) on delete set null (asked_message_id),
  foreign key (replaces_id, org_id) references public.client_meetings (id, org_id) on delete set null (replaces_id),
  constraint client_meetings_status_check check (status in ('offered', 'to_person', 'scheduled', 'done', 'cancelled')),
  constraint client_meetings_mode_check check (mode is null or mode in ('call', 'video', 'office')),
  constraint client_meetings_offered_check check (jsonb_typeof(offered) = 'array' and jsonb_array_length(offered) <= 6),
  constraint client_meetings_time_check check (
    (status not in ('scheduled', 'done') or (starts_at is not null and ends_at is not null and mode is not null))
    and (starts_at is null or ends_at > starts_at)
  ),
  constraint client_meetings_text_check check (
    (subject is null or char_length(subject) between 1 and 200)
    and (place is null or char_length(place) <= 400)
    and (outcome_reason is null or char_length(outcome_reason) between 1 and 1000)
  ),
  constraint client_meetings_reminder_check check (reminder is null or reminder in ('text', 'template', 'not_sent')),
  constraint client_meetings_outcome_check check (
    (outcome is null or outcome in ('seguir', 'remarcar', 'encerrar', 'faltou'))
    and ((status = 'done') = (outcome is not null))
  ),
  constraint client_meetings_cancel_check check (
    (status = 'cancelled') = (cancelled_at is not null)
    and (cancel_reason is null or cancel_reason in ('client', 'rescheduled', 'firm', 'case_closed'))
  )
);

-- One open ask a conversation: what the client wrote next answers it.
create unique index client_meetings_open_ask_key on public.client_meetings (conversation_id)
  where status in ('offered', 'to_person');
create index client_meetings_lawyer_idx on public.client_meetings (org_id, lawyer_id, starts_at)
  where status in ('scheduled', 'done');
create index client_meetings_case_idx on public.client_meetings (case_id, created_at desc) where case_id is not null;
create index client_meetings_firm_idx on public.client_meetings (org_id, starts_at);

alter table public.client_meetings enable row level security;
revoke all on table public.client_meetings from public, anon, authenticated;
create policy "client_meetings_select_members" on public.client_meetings
  for select to authenticated using (public.is_org_member(org_id) or public.is_superadmin());
grant select on table public.client_meetings to authenticated;
create trigger guard_impersonation_client_meetings after insert or update or delete on public.client_meetings
  for each statement execute function public.guard_impersonation_readonly();

-- ---------- The case's pause ----------

create table public.case_pauses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  case_id uuid not null,
  meeting_id uuid,
  started_at timestamptz not null default now(),
  -- seguir     the lawyer chose to go on after the meeting;
  -- desfeita   a person undid the pause;
  -- encerrar   the case was closed after the meeting.
  ended_at timestamptz,
  ended_by uuid references public.profiles (id) on delete set null,
  end_kind text,
  unique (id, org_id),
  foreign key (case_id, org_id) references public.cases (id, org_id) on delete cascade,
  foreign key (meeting_id, org_id) references public.client_meetings (id, org_id) on delete set null (meeting_id),
  constraint case_pauses_end_check check (
    (ended_at is null) = (end_kind is null) and (end_kind is null or end_kind in ('seguir', 'desfeita', 'encerrar'))
  )
);

create unique index case_pauses_open_key on public.case_pauses (case_id) where ended_at is null;
create index case_pauses_meeting_idx on public.case_pauses (meeting_id) where meeting_id is not null;

alter table public.case_pauses enable row level security;
revoke all on table public.case_pauses from public, anon, authenticated;
create policy "case_pauses_select_members" on public.case_pauses
  for select to authenticated using (public.is_org_member(org_id) or public.is_superadmin());
grant select on table public.case_pauses to authenticated;
create trigger guard_impersonation_case_pauses after insert or update or delete on public.case_pauses
  for each statement execute function public.guard_impersonation_readonly();

/** Whether a case is paused until a meeting (0350): what it asks of the client waits. Internal. */
create or replace function public.case_paused(target_case uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.case_pauses p where p.case_id = target_case and p.ended_at is null);
$$;
revoke all on function public.case_paused(uuid) from public, anon, authenticated;

-- The conversation's timeline says what ONE did of a meeting and of a pause.
alter table public.wa_conversation_events drop constraint wa_conversation_events_kind_check;
alter table public.wa_conversation_events add constraint wa_conversation_events_kind_check check (kind in (
  'case_opened', 'link_sent', 'person_called', 'taken_over', 'returned_to_one', 'declined', 'stopped',
  'document_joined', 'statement_joined', 'not_qualified', 'lead_followup', 'came_from_ad', 'routed', 'set_aside',
  'passed', 'meeting_booked', 'meeting_changed', 'case_paused', 'pause_ended'
));

-- ---------- The free times ----------

/** A WhatsApp setting as a whole number, or the default (0350). Internal. */
create or replace function public.wa_setting_int(setting_key text, fallback integer)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case when jsonb_typeof(public.wa_setting(setting_key)) = 'number'
              then floor((public.wa_setting(setting_key) #>> '{}')::numeric)::integer
              else fallback end;
$$;
revoke all on function public.wa_setting_int(text, integer) from public, anon, authenticated;

/**
 * Whether a lawyer's Agenda holds something between two moments (0350): another meeting of theirs (its interval after
 * it kept), or a hearing they answer for (its duration as the Agenda draws it). A meeting given is left out (the one
 * being moved). Internal.
 */
create or replace function public.lawyer_busy(
  target_org uuid, target_lawyer uuid, from_at timestamptz, until_at timestamptz, skip_meeting uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.client_meetings m
    left join public.meeting_settings s on s.org_id = m.org_id and s.user_id = m.lawyer_id
    where m.org_id = target_org and m.lawyer_id = target_lawyer and m.status = 'scheduled'
      and m.id is distinct from skip_meeting
      and m.starts_at < until_at
      and m.ends_at + make_interval(mins => coalesce(s.gap_minutes, 0)) > from_at
  ) or exists (
    select 1 from public.hearings h
    where h.org_id = target_org and h.status = 'scheduled'
      and h.starts_at < until_at
      and h.starts_at + make_interval(mins => greatest(public.hearings_setting('duration_minutes', 60), 1)) > from_at
      and target_lawyer = any (public.agenda_hearing_people(h.id))
  );
$$;
revoke all on function public.lawyer_busy(uuid, uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;

/**
 * The first free times of a lawyer from a moment (0350): their hours of each weekday (Brasília), cut in meetings of
 * their length and interval, each from the moment given on, within the days ahead of the setting, less what their
 * Agenda holds. The system's, never the AI's. Internal.
 */
create or replace function public.meeting_free_slots(
  target_org uuid, target_lawyer uuid, target_after timestamptz, target_count integer default 3,
  skip_meeting uuid default null
)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  with settings as (
    select s.meeting_minutes, s.gap_minutes from public.meeting_settings s
    where s.org_id = target_org and s.user_id = target_lawyer
  ),
  days as (
    select (target_after at time zone 'America/Sao_Paulo')::date + g as day
    from generate_series(0, greatest(public.wa_setting_int('meeting_days_ahead', 21), 1)) g
  ),
  spans as (
    select d.day, h.starts_at as span_from, h.ends_at as span_to
    from days d
    join public.meeting_hours h on h.org_id = target_org and h.user_id = target_lawyer
      and h.weekday = extract(dow from d.day)
  ),
  grid as (
    select ((sp.day + sp.span_from) at time zone 'America/Sao_Paulo')
             + make_interval(mins => n * (st.meeting_minutes + st.gap_minutes)) as slot_from,
           st.meeting_minutes, st.gap_minutes,
           (sp.day + sp.span_to) at time zone 'America/Sao_Paulo' as span_end
    from spans sp
    cross join settings st
    cross join lateral generate_series(
      0, floor(extract(epoch from (sp.span_to - sp.span_from)) / 60 / (st.meeting_minutes + st.gap_minutes))::integer
    ) n
  )
  select g.slot_from, g.slot_from + make_interval(mins => g.meeting_minutes)
  from grid g
  where g.slot_from + make_interval(mins => g.meeting_minutes) <= g.span_end
    and g.slot_from >= target_after
    and not public.lawyer_busy(target_org, target_lawyer, g.slot_from,
          g.slot_from + make_interval(mins => g.meeting_minutes + g.gap_minutes), skip_meeting)
  order by g.slot_from
  limit greatest(coalesce(target_count, 3), 1);
$$;
revoke all on function public.meeting_free_slots(uuid, uuid, timestamptz, integer, uuid) from public, anon, authenticated;

/** The earliest moment a meeting may start now: the setting's minutes ahead (0350). Internal. */
create or replace function public.meeting_earliest()
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select now() + make_interval(mins => greatest(public.wa_setting_int('meeting_lead_minutes', 120), 0));
$$;
revoke all on function public.meeting_earliest() from public, anon, authenticated;

/**
 * The lawyers a meeting may be with, in order (0350): the one given first (the lawyer of the meeting moved), then the
 * case's responsible lawyer, then the lawyers with hours by how many open cases of the area they answer for, then by
 * how soon their first free time comes. Only partners and lawyers of the firm with hours. Internal.
 */
create or replace function public.meeting_lawyers_for(
  target_org uuid, target_case uuid, target_area uuid, first_lawyer uuid default null
)
returns table (user_id uuid, rank integer)
language sql
stable
security definer
set search_path = public
as $$
  with lawyers as (
    select s.user_id from public.meeting_settings s
    where s.org_id = target_org and public.firm_lawyer(target_org, s.user_id)
      and exists (select 1 from public.meeting_hours h where h.org_id = s.org_id and h.user_id = s.user_id)
  ),
  scored as (
    select l.user_id,
      case when l.user_id = first_lawyer then 0
           when l.user_id = (select c.responsible_id from public.cases c where c.id = target_case and c.org_id = target_org)
             then 1
           else 2 end as tier,
      (select count(*) from public.cases c
       where c.org_id = target_org and c.responsible_id = l.user_id and c.status not in ('closed', 'declined')
         and target_area is not null and c.area_id = target_area) as of_area,
      (select f.starts_at from public.meeting_free_slots(target_org, l.user_id, public.meeting_earliest(), 1) f) as first_free
    from lawyers l
  )
  select s.user_id, (row_number() over (order by s.tier, s.of_area desc, s.first_free nulls last, s.user_id))::integer
  from scored s;
$$;
revoke all on function public.meeting_lawyers_for(uuid, uuid, uuid, uuid) from public, anon, authenticated;

/** How the client is told they meet (0350): by a call on this WhatsApp, by video at the room, or at the office. Internal. */
create or replace function public.meeting_how_words(target_org uuid, target_mode text, target_place text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case target_mode
    when 'call' then 'por ligação neste WhatsApp'
    when 'video' then 'por vídeo' || coalesce(', pelo link ' || nullif(target_place, ''), '')
    when 'office' then 'no escritório' || coalesce(', ' || nullif(target_place, ''), '')
    else null
  end;
$$;
revoke all on function public.meeting_how_words(uuid, text, text) from public, anon, authenticated;

/** The firm's office as a client is told where to go (0350): the street, the number, the district, the city. Internal. */
create or replace function public.firm_office_address(target_org uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case when o.office_street is null or o.office_city is null then null else
    o.office_street || coalesce(', nº ' || o.office_number, '') || coalesce(', ' || o.office_complement, '')
    || coalesce(', ' || o.office_district, '') || ', ' || o.office_city || coalesce('/' || o.office_uf, '')
  end
  from public.organizations o where o.id = target_org;
$$;
revoke all on function public.firm_office_address(uuid) from public, anon, authenticated;

/** A meeting as the turn, the screens and the backend read it (0350). Internal. */
create or replace function public.meeting_json(target_meeting uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', m.id,
    'status', m.status,
    'blocks', m.blocks,
    'subject', m.subject,
    'case_id', m.case_id,
    'case_seq', (select c.seq from public.cases c where c.id = m.case_id),
    'lawyer_id', m.lawyer_id,
    'lawyer', (select nullif(btrim(coalesce(pf.display_name, '')), '') from public.profiles pf where pf.id = m.lawyer_id),
    'lawyer_is_case_lawyer', m.lawyer_id is not null
      and m.lawyer_id = (select c.responsible_id from public.cases c where c.id = m.case_id),
    'offered', m.offered,
    'starts_at', m.starts_at,
    'ends_at', m.ends_at,
    'mode', m.mode,
    'how', public.meeting_how_words(m.org_id, m.mode, m.place),
    'paused', m.case_id is not null and exists (
      select 1 from public.case_pauses p where p.case_id = m.case_id and p.ended_at is null and p.meeting_id = m.id),
    'replaces_id', m.replaces_id,
    'outcome', m.outcome
  )
  from public.client_meetings m where m.id = target_meeting;
$$;
revoke all on function public.meeting_json(uuid) from public, anon, authenticated;

/**
 * Offers a meeting's free times anew (0350): the first lawyer of `meeting_lawyers_for` with free times, the three
 * first of them; none, the ask goes to a person. Writes the row and answers it. Internal.
 */
create or replace function public.meeting_offer_times(target_meeting uuid, first_lawyer uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  meeting public.client_meetings%rowtype;
  area uuid;
  candidate record;
  times jsonb;
  skip uuid;
begin
  select * into meeting from public.client_meetings where id = target_meeting for update;
  if meeting.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select c.area_id into area from public.cases c where c.id = meeting.case_id;
  if area is null then
    -- A conversation with no case: the area of the subject it was routed by (0257), when there is one.
    select a.id into area from public.wa_conversations wc
    join public.firm_areas a on a.org_id = wc.org_id and a.id::text = wc.area_intake ->> 'area_id'
    where wc.id = meeting.conversation_id;
  end if;
  -- The meeting being moved keeps its own time free while new ones are offered.
  select r.id into skip from public.client_meetings r where r.id = meeting.replaces_id;
  for candidate in
    select l.user_id from public.meeting_lawyers_for(meeting.org_id, meeting.case_id, area, first_lawyer) l order by l.rank
  loop
    select coalesce(jsonb_agg(jsonb_build_object('inicio', f.starts_at, 'fim', f.ends_at) order by f.starts_at), '[]'::jsonb)
      into times
    from public.meeting_free_slots(meeting.org_id, candidate.user_id, public.meeting_earliest(), 3, skip) f;
    if jsonb_array_length(times) > 0 then
      update public.client_meetings set
        status = 'offered', lawyer_id = candidate.user_id, offered = times, offered_at = now(), updated_at = now()
      where id = meeting.id;
      return jsonb_build_object('ok', true, 'code', 'offered', 'meeting', public.meeting_json(meeting.id));
    end if;
  end loop;
  update public.client_meetings set
    status = 'to_person', offered = '[]'::jsonb, offered_at = null, updated_at = now()
  where id = meeting.id;
  return jsonb_build_object('ok', true,
    'code', case when exists (
      select 1 from public.meeting_lawyers_for(meeting.org_id, meeting.case_id, area, first_lawyer)) then 'no_time'
      else 'no_lawyer' end,
    'meeting', public.meeting_json(meeting.id));
end;
$$;
revoke all on function public.meeting_offer_times(uuid, uuid) from public, anon, authenticated;

/** Pauses a case until a meeting, or moves its open pause to it (0350). Internal. */
create or replace function public.meeting_pause_case(target_meeting uuid, by_person uuid default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  meeting public.client_meetings%rowtype;
  opened boolean := false;
begin
  select * into meeting from public.client_meetings where id = target_meeting;
  if meeting.case_id is null or not meeting.blocks then
    return false;
  end if;
  update public.case_pauses set meeting_id = meeting.id where case_id = meeting.case_id and ended_at is null;
  if not found then
    insert into public.case_pauses (org_id, case_id, meeting_id) values (meeting.org_id, meeting.case_id, meeting.id)
    on conflict do nothing;
    opened := found;
  end if;
  if opened then
    perform public.record_case_event(meeting.org_id, meeting.case_id, 'case_paused',
      case when by_person is null then 'ai' else 'person' end,
      jsonb_build_object('meeting_id', meeting.id, 'subject', meeting.subject));
    insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, data)
    values (meeting.org_id, meeting.conversation_id, 'case_paused', 'system',
            jsonb_build_object('meeting_id', meeting.id, 'case_id', meeting.case_id,
                               'case_seq', (select c.seq from public.cases c where c.id = meeting.case_id)));
  end if;
  return opened;
end;
$$;
revoke all on function public.meeting_pause_case(uuid, uuid) from public, anon, authenticated;

/** Ends a case's open pause (0350), saying how and by whom. Internal. */
create or replace function public.meeting_end_pause(target_case uuid, target_kind text, by_person uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  pause public.case_pauses%rowtype;
begin
  update public.case_pauses set ended_at = now(), ended_by = by_person, end_kind = target_kind
  where case_id = target_case and ended_at is null
  returning * into pause;
  if pause.id is null then
    return false;
  end if;
  perform public.record_case_event(pause.org_id, pause.case_id, 'case_resumed', 'person',
    jsonb_build_object('how', target_kind, 'meeting_id', pause.meeting_id));
  insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, actor_id, data)
  select pause.org_id, m.conversation_id, 'pause_ended', 'person', by_person,
         jsonb_build_object('case_id', pause.case_id, 'case_seq', (select c.seq from public.cases c where c.id = pause.case_id),
                            'how', target_kind, 'meeting_id', m.id)
  from public.client_meetings m where m.id = pause.meeting_id;
  return true;
end;
$$;
revoke all on function public.meeting_end_pause(uuid, text, uuid) from public, anon, authenticated;

-- ---------- In the conversation: what ONE does at the client's word ----------

/**
 * For the worker that holds a conversation's turn (0350): the meeting the client is asked to choose a time of, the
 * next one set, and the cases of theirs paused until one. Service role only.
 */
create or replace function public.conversation_meeting(target_conversation uuid, target_claim integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  conversation public.wa_conversations%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into conversation from public.conversation_held(target_conversation, target_claim);
  if conversation.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_working');
  end if;
  return jsonb_build_object('ok', true,
    'open', (select public.meeting_json(m.id) from public.client_meetings m
             where m.conversation_id = conversation.id and m.status in ('offered', 'to_person')),
    'next', (select public.meeting_json(m.id) from public.client_meetings m
             where m.conversation_id = conversation.id and m.status = 'scheduled' and m.ends_at > now()
             order by m.starts_at limit 1),
    'paused', coalesce((
      select jsonb_agg(c.seq order by c.seq)
      from public.cases c
      where c.org_id = conversation.org_id and c.status not in ('closed', 'declined')
        and exists (select 1 from public.case_pauses p where p.case_id = c.id and p.ended_at is null)
        and exists (
          select 1 from public.case_parties cp join public.people p on p.id = cp.person_id
          where cp.case_id = c.id and p.org_id = conversation.org_id
            and p.phone = any (public.wa_phone_variants(conversation.contact_wa_id)))
    ), '[]'::jsonb));
end;
$$;
revoke all on function public.conversation_meeting(uuid, integer) from public, anon, authenticated;
grant execute on function public.conversation_meeting(uuid, integer) to service_role;

/**
 * ONE read in the client's message that they want to talk with a lawyer (0350): an ask of the conversation, about the
 * case of theirs named (else their latest open one, else none), stopping it until then when `target_blocks`; its
 * three free times offered, or a person to agree on one. A meeting set and still ahead moved when `target_move`. The
 * pause starts at the ask: the client is told nothing more is asked until the meeting. Service role only.
 */
create or replace function public.one_offer_meeting(
  target_conversation uuid, target_claim integer, target_case_seq integer, target_blocks boolean,
  target_subject text, target_move boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  conversation public.wa_conversations%rowtype;
  found_case uuid;
  moved public.client_meetings%rowtype;
  meeting uuid;
  asked uuid;
  subject_words text := left(nullif(btrim(regexp_replace(coalesce(target_subject, ''), '\s+', ' ', 'g')), ''), 200);
  answer jsonb;
  paused boolean;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into conversation from public.conversation_held(target_conversation, target_claim);
  if conversation.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_working');
  end if;
  -- The case: the one named, if it is the client's and open; else their open case changed last.
  select c.id into found_case
  from public.cases c
  where c.org_id = conversation.org_id and c.status not in ('closed', 'declined')
    and (target_case_seq is null or c.seq = target_case_seq)
    and exists (
      select 1 from public.case_parties cp join public.people p on p.id = cp.person_id
      where cp.case_id = c.id and p.org_id = conversation.org_id
        and p.phone = any (public.wa_phone_variants(conversation.contact_wa_id)))
  order by c.updated_at desc nulls last, c.seq desc
  limit 1;
  if found_case is null and target_case_seq is not null then
    return public.one_offer_meeting(target_conversation, target_claim, null, target_blocks, target_subject, target_move);
  end if;
  select m.id into asked from public.wa_messages m
  where m.conversation_id = conversation.id and m.direction = 'in'
  order by m.created_at desc limit 1;

  if target_move then
    select * into moved from public.client_meetings m
    where m.conversation_id = conversation.id and m.status = 'scheduled' and m.starts_at > now()
    order by m.starts_at limit 1;
    if moved.id is null then
      return jsonb_build_object('ok', false, 'code', 'nothing_to_move');
    end if;
    found_case := coalesce(moved.case_id, found_case);
  end if;

  -- The open ask of the conversation, taken again; or a new one.
  select m.id into meeting from public.client_meetings m
  where m.conversation_id = conversation.id and m.status in ('offered', 'to_person')
  for update;
  if meeting is null then
    insert into public.client_meetings (org_id, conversation_id, case_id, status, blocks, subject, asked_message_id,
                                        replaces_id)
    values (conversation.org_id, conversation.id, found_case, 'to_person',
            coalesce(target_blocks, false) or coalesce(moved.blocks, false), subject_words, asked,
            moved.id)
    returning id into meeting;
  else
    update public.client_meetings set
      case_id = coalesce(case_id, found_case),
      blocks = blocks or coalesce(target_blocks, false),
      subject = coalesce(subject_words, subject),
      asked_message_id = coalesce(asked, asked_message_id),
      replaces_id = coalesce(moved.id, replaces_id),
      updated_at = now()
    where id = meeting;
  end if;
  -- A new ask stops the case at once; a meeting being moved keeps the pause until the new time is set.
  paused := moved.id is null and public.meeting_pause_case(meeting, null);
  answer := public.meeting_offer_times(meeting, moved.lawyer_id);
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (conversation.org_id, null, 'meeting.offered_by_one', 'client_meeting', meeting::text,
          jsonb_build_object('code', answer ->> 'code', 'blocks', coalesce(target_blocks, false), 'paused', paused,
                             'moves', moved.id is not null));
  return answer || jsonb_build_object('paused_now', paused);
end;
$$;
revoke all on function public.one_offer_meeting(uuid, integer, integer, boolean, text, boolean) from public, anon, authenticated;
grant execute on function public.one_offer_meeting(uuid, integer, integer, boolean, text, boolean) to service_role;

/**
 * The client chose one of the times ONE offered (0350): set, if it is still free (checked under the lawyer's lock);
 * else the free times again. The meeting it moves is called off; the pause follows the new one. Service role only.
 */
create or replace function public.one_book_meeting(target_conversation uuid, target_claim integer, target_starts_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  conversation public.wa_conversations%rowtype;
  meeting public.client_meetings%rowtype;
  chosen jsonb;
  settings public.meeting_settings%rowtype;
  place_words text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into conversation from public.conversation_held(target_conversation, target_claim);
  if conversation.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_working');
  end if;
  select * into meeting from public.client_meetings m
  where m.conversation_id = conversation.id and m.status = 'offered'
  for update;
  if meeting.id is null then
    return jsonb_build_object('ok', false, 'code', 'no_offer');
  end if;
  select value into chosen from jsonb_array_elements(meeting.offered)
  where (value ->> 'inicio')::timestamptz = target_starts_at;
  if chosen is null then
    return jsonb_build_object('ok', false, 'code', 'not_offered', 'meeting', public.meeting_json(meeting.id));
  end if;
  perform pg_advisory_xact_lock(hashtextextended('meeting_lawyer:' || meeting.lawyer_id::text, 0));
  select * into settings from public.meeting_settings s where s.org_id = meeting.org_id and s.user_id = meeting.lawyer_id;
  if settings.user_id is null
     or (chosen ->> 'inicio')::timestamptz < now()
     or public.lawyer_busy(meeting.org_id, meeting.lawyer_id, (chosen ->> 'inicio')::timestamptz,
          (chosen ->> 'fim')::timestamptz + make_interval(mins => settings.gap_minutes), meeting.replaces_id) then
    -- Taken meanwhile: the free times again, with the same lawyer first.
    return public.meeting_offer_times(meeting.id, meeting.lawyer_id) || jsonb_build_object('taken', true);
  end if;
  place_words := case settings.meeting_mode
    when 'video' then settings.video_link
    when 'office' then public.firm_office_address(meeting.org_id)
  end;
  update public.client_meetings set
    status = 'scheduled', starts_at = (chosen ->> 'inicio')::timestamptz, ends_at = (chosen ->> 'fim')::timestamptz,
    mode = settings.meeting_mode, place = place_words, booked_by_one = true, booked_at = now(), updated_at = now()
  where id = meeting.id;
  perform public.meeting_booked(meeting.id, null);
  return jsonb_build_object('ok', true, 'code', 'booked', 'meeting', public.meeting_json(meeting.id));
end;
$$;
revoke all on function public.one_book_meeting(uuid, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.one_book_meeting(uuid, integer, timestamptz) to service_role;

/** What follows a meeting set (0350): the one it moves called off, the pause moved, the timelines told. Internal. */
create or replace function public.meeting_booked(target_meeting uuid, by_person uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  meeting public.client_meetings%rowtype;
begin
  select * into meeting from public.client_meetings where id = target_meeting;
  if meeting.replaces_id is not null then
    update public.client_meetings set
      status = 'cancelled', cancelled_at = now(), cancelled_by = by_person, cancel_reason = 'rescheduled', updated_at = now()
    where id = meeting.replaces_id and status = 'scheduled';
  end if;
  perform public.meeting_pause_case(meeting.id, by_person);
  insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, actor_id, data)
  values (meeting.org_id, meeting.conversation_id, 'meeting_booked',
          case when by_person is null then 'system' else 'person' end, by_person,
          jsonb_build_object('meeting_id', meeting.id, 'lawyer_id', meeting.lawyer_id,
            'lawyer', (select nullif(btrim(coalesce(pf.display_name, '')), '') from public.profiles pf where pf.id = meeting.lawyer_id),
            'starts_at', meeting.starts_at, 'mode', meeting.mode, 'case_id', meeting.case_id,
            'case_seq', (select c.seq from public.cases c where c.id = meeting.case_id),
            'paused', public.case_paused(meeting.case_id), 'moved', meeting.replaces_id is not null));
  if meeting.case_id is not null then
    perform public.record_case_event(meeting.org_id, meeting.case_id, 'meeting_booked',
      case when by_person is null then 'ai' else 'person' end,
      jsonb_build_object('meeting_id', meeting.id, 'starts_at', meeting.starts_at, 'mode', meeting.mode,
                         'lawyer_id', meeting.lawyer_id));
  end if;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (meeting.org_id, by_person, case when by_person is null then 'meeting.booked_by_one' else 'meeting.booked' end,
          'client_meeting', meeting.id::text,
          jsonb_build_object('starts_at', meeting.starts_at, 'mode', meeting.mode, 'blocks', meeting.blocks,
                             'moves', meeting.replaces_id));
end;
$$;
revoke all on function public.meeting_booked(uuid, uuid) from public, anon, authenticated;

/** The client asked another time than those offered, or none fits (0350): a person agrees on it. Service role only. */
create or replace function public.one_meeting_to_person(target_conversation uuid, target_claim integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  conversation public.wa_conversations%rowtype;
  meeting uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into conversation from public.conversation_held(target_conversation, target_claim);
  if conversation.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_working');
  end if;
  update public.client_meetings set status = 'to_person', updated_at = now()
  where conversation_id = conversation.id and status in ('offered', 'to_person')
  returning id into meeting;
  if meeting is null then
    return jsonb_build_object('ok', false, 'code', 'no_offer');
  end if;
  return jsonb_build_object('ok', true, 'code', 'to_person', 'meeting', public.meeting_json(meeting));
end;
$$;
revoke all on function public.one_meeting_to_person(uuid, integer) from public, anon, authenticated;
grant execute on function public.one_meeting_to_person(uuid, integer) to service_role;

/**
 * The client called off the meeting ahead, or their ask (0350). The case stays paused: a person says how it goes on.
 * Service role only.
 */
create or replace function public.one_cancel_meeting(target_conversation uuid, target_claim integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  conversation public.wa_conversations%rowtype;
  meeting public.client_meetings%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into conversation from public.conversation_held(target_conversation, target_claim);
  if conversation.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_working');
  end if;
  select * into meeting from public.client_meetings m
  where m.conversation_id = conversation.id
    and (m.status in ('offered', 'to_person') or (m.status = 'scheduled' and m.starts_at > now()))
  order by (m.status = 'scheduled'), m.starts_at
  limit 1
  for update;
  if meeting.id is null then
    return jsonb_build_object('ok', false, 'code', 'nothing_to_cancel');
  end if;
  update public.client_meetings set
    status = 'cancelled', cancelled_at = now(), cancel_reason = 'client', updated_at = now()
  where id = meeting.id;
  insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, data)
  values (meeting.org_id, meeting.conversation_id, 'meeting_changed', 'system',
          jsonb_build_object('meeting_id', meeting.id, 'what', 'cancelled_by_client', 'starts_at', meeting.starts_at));
  if meeting.case_id is not null then
    perform public.record_case_event(meeting.org_id, meeting.case_id, 'meeting_cancelled', 'client',
      jsonb_build_object('meeting_id', meeting.id, 'starts_at', meeting.starts_at));
  end if;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (meeting.org_id, null, 'meeting.cancelled_by_client', 'client_meeting', meeting.id::text,
          jsonb_build_object('starts_at', meeting.starts_at));
  return jsonb_build_object('ok', true, 'code', 'cancelled', 'meeting', public.meeting_json(meeting.id),
                            'paused', public.case_paused(meeting.case_id));
end;
$$;
revoke all on function public.one_cancel_meeting(uuid, integer) from public, anon, authenticated;
grant execute on function public.one_cancel_meeting(uuid, integer) to service_role;

-- ---------- What the firm does of a meeting ----------

/** The meeting a person acts on, locked, if they may (0350): a member of its firm, never in a support visit. Internal. */
create or replace function public.meeting_for_member(target_org uuid, target_meeting uuid)
returns public.client_meetings
language plpgsql
security definer
set search_path = public
as $$
declare
  meeting public.client_meetings%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  if not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into meeting from public.client_meetings m where m.id = target_meeting and m.org_id = target_org for update;
  return meeting;
end;
$$;
revoke all on function public.meeting_for_member(uuid, uuid) from public, anon, authenticated;

/**
 * After a meeting, how the case goes on (0350): `seguir` ends the pause and the case asks again what it waits for;
 * `remarcar` offers the client new free times (the backend writes them, `tell`); `faltou`, the client did not come,
 * offers them too; `encerrar` closes the case with the reason given. A person of the firm, on the record. Answers what
 * the backend tells the client.
 */
create or replace function public.decide_client_meeting(target_org uuid, target_meeting uuid, target_outcome text,
                                                        target_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  meeting public.client_meetings%rowtype := public.meeting_for_member(target_org, target_meeting);
  reason text := left(nullif(btrim(regexp_replace(coalesce(target_reason, ''), '\s+', ' ', 'g')), ''), 1000);
  next_meeting uuid;
  offer jsonb;
  closed jsonb;
begin
  if meeting.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if target_outcome is null or target_outcome not in ('seguir', 'remarcar', 'encerrar', 'faltou') then
    return jsonb_build_object('ok', false, 'code', 'invalid_outcome');
  end if;
  if meeting.status <> 'scheduled' then
    return jsonb_build_object('ok', false, 'code', case when meeting.status = 'done' then 'already_decided' else 'not_scheduled' end);
  end if;
  if meeting.starts_at > now() then
    return jsonb_build_object('ok', false, 'code', 'not_yet');
  end if;
  if target_outcome = 'encerrar' then
    if meeting.case_id is null then
      return jsonb_build_object('ok', false, 'code', 'no_case');
    end if;
    if reason is null or char_length(reason) < 8 then
      return jsonb_build_object('ok', false, 'code', 'reason_required');
    end if;
    closed := public.set_case_status(meeting.case_id, 'closed', reason);
    if coalesce((closed ->> 'ok')::boolean, false) is not true then
      return closed;
    end if;
  end if;

  update public.client_meetings set
    status = 'done', outcome = target_outcome, outcome_reason = reason, decided_by = caller, decided_at = now(),
    updated_at = now()
  where id = meeting.id;
  if target_outcome in ('seguir', 'encerrar') and meeting.case_id is not null then
    perform public.meeting_end_pause(meeting.case_id, target_outcome, caller);
  end if;
  if target_outcome in ('remarcar', 'faltou') then
    -- A new ask in the conversation, with the same lawyer first; the pause follows it.
    update public.client_meetings set status = 'cancelled', cancelled_at = now(), cancelled_by = caller,
      cancel_reason = 'rescheduled', updated_at = now()
    where conversation_id = meeting.conversation_id and status in ('offered', 'to_person');
    insert into public.client_meetings (org_id, conversation_id, case_id, status, blocks, subject, booked_by_one)
    values (meeting.org_id, meeting.conversation_id, meeting.case_id, 'to_person', meeting.blocks, meeting.subject, true)
    returning id into next_meeting;
    perform public.meeting_pause_case(next_meeting, caller);
    offer := public.meeting_offer_times(next_meeting, meeting.lawyer_id);
  end if;

  insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, actor_id, data)
  values (meeting.org_id, meeting.conversation_id, 'meeting_changed', 'person', caller,
          jsonb_build_object('meeting_id', meeting.id, 'what', target_outcome, 'starts_at', meeting.starts_at));
  if meeting.case_id is not null then
    perform public.record_case_event(meeting.org_id, meeting.case_id, 'meeting_decided', 'person',
      jsonb_build_object('meeting_id', meeting.id, 'outcome', target_outcome));
  end if;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (meeting.org_id, caller, 'meeting.decided', 'client_meeting', meeting.id::text,
          jsonb_build_object('outcome', target_outcome, 'case_id', meeting.case_id, 'next', next_meeting));
  return jsonb_build_object('ok', true, 'code', 'decided', 'outcome', target_outcome,
    'conversation_id', meeting.conversation_id, 'meeting', public.meeting_json(meeting.id),
    'next', offer -> 'meeting', 'next_code', offer ->> 'code');
end;
$$;
revoke all on function public.decide_client_meeting(uuid, uuid, text, text) from public, anon;
grant execute on function public.decide_client_meeting(uuid, uuid, text, text) to authenticated;

/**
 * A meeting set and still ahead offered again at other times (0350), from the conversation's card ("Remarcar"): the
 * client chooses among the new ones in the conversation; the meeting set stands until they do. A person of the firm.
 */
create or replace function public.reschedule_client_meeting(target_org uuid, target_meeting uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  meeting public.client_meetings%rowtype := public.meeting_for_member(target_org, target_meeting);
  next_meeting uuid;
  offer jsonb;
begin
  if meeting.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if meeting.status <> 'scheduled' or meeting.starts_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'not_ahead');
  end if;
  update public.client_meetings set status = 'cancelled', cancelled_at = now(), cancelled_by = caller,
    cancel_reason = 'rescheduled', updated_at = now()
  where conversation_id = meeting.conversation_id and status in ('offered', 'to_person');
  insert into public.client_meetings (org_id, conversation_id, case_id, status, blocks, subject, replaces_id)
  values (meeting.org_id, meeting.conversation_id, meeting.case_id, 'to_person', meeting.blocks, meeting.subject, meeting.id)
  returning id into next_meeting;
  offer := public.meeting_offer_times(next_meeting, meeting.lawyer_id);
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (meeting.org_id, caller, 'meeting.rescheduled', 'client_meeting', meeting.id::text,
          jsonb_build_object('next', next_meeting, 'code', offer ->> 'code'));
  return jsonb_build_object('ok', true, 'code', 'offered', 'conversation_id', meeting.conversation_id,
                            'meeting', public.meeting_json(meeting.id),
                            'next', offer -> 'meeting', 'next_code', offer ->> 'code');
end;
$$;
revoke all on function public.reschedule_client_meeting(uuid, uuid) from public, anon;
grant execute on function public.reschedule_client_meeting(uuid, uuid) to authenticated;

/**
 * A person sets the time ONE could not (0350): the ask the client left to a person ("Outro horário", no free time),
 * with a lawyer of the firm, at a moment ahead free in their Agenda, at their hours or not. A person of the firm, on
 * the record.
 */
create or replace function public.book_client_meeting(target_org uuid, target_meeting uuid, target_lawyer uuid,
                                                      target_starts_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  meeting public.client_meetings%rowtype := public.meeting_for_member(target_org, target_meeting);
  settings public.meeting_settings%rowtype;
  minutes integer;
  way text;
  place_words text;
begin
  if meeting.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if meeting.status not in ('offered', 'to_person') then
    return jsonb_build_object('ok', false, 'code', 'not_open');
  end if;
  if target_lawyer is null or not public.firm_lawyer(target_org, target_lawyer) then
    return jsonb_build_object('ok', false, 'code', 'not_lawyer');
  end if;
  if target_starts_at is null or target_starts_at < now() + interval '5 minutes'
     or target_starts_at > now() + interval '120 days' then
    return jsonb_build_object('ok', false, 'code', 'invalid_time');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('meeting_lawyer:' || target_lawyer::text, 0));
  select * into settings from public.meeting_settings s where s.org_id = target_org and s.user_id = target_lawyer;
  minutes := coalesce(settings.meeting_minutes, 30);
  way := coalesce(settings.meeting_mode, 'call');
  if public.lawyer_busy(target_org, target_lawyer, target_starts_at,
       target_starts_at + make_interval(mins => minutes + coalesce(settings.gap_minutes, 0)), meeting.replaces_id) then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;
  place_words := case way when 'video' then settings.video_link when 'office' then public.firm_office_address(target_org) end;
  update public.client_meetings set
    status = 'scheduled', lawyer_id = target_lawyer, starts_at = target_starts_at,
    ends_at = target_starts_at + make_interval(mins => minutes), mode = way, place = place_words,
    booked_by_one = false, booked_by = caller, booked_at = now(), updated_at = now()
  where id = meeting.id;
  perform public.meeting_booked(meeting.id, caller);
  return jsonb_build_object('ok', true, 'code', 'booked', 'conversation_id', meeting.conversation_id,
                            'meeting', public.meeting_json(meeting.id));
end;
$$;
revoke all on function public.book_client_meeting(uuid, uuid, uuid, timestamptz) from public, anon;
grant execute on function public.book_client_meeting(uuid, uuid, uuid, timestamptz) to authenticated;

/**
 * A person undoes a case's pause (0350): ONE read the client wrong, or the case goes on before the meeting. The
 * meeting stands, no longer stopping the case. A person of the firm, on the record.
 */
create or replace function public.undo_case_pause(target_org uuid, target_case uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  found_case public.cases%rowtype := public.case_for_writer(target_case);
  meeting uuid;
begin
  if found_case.org_id is distinct from target_org then
    return jsonb_build_object('ok', false, 'code', 'case_not_found');
  end if;
  select p.meeting_id into meeting from public.case_pauses p where p.case_id = target_case and p.ended_at is null;
  if not public.meeting_end_pause(target_case, 'desfeita', caller) then
    return jsonb_build_object('ok', true, 'code', 'not_paused');
  end if;
  update public.client_meetings set blocks = false, updated_at = now()
  where id = meeting and status in ('offered', 'to_person', 'scheduled');
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (target_org, caller, 'case.pause_undone', 'case', target_case::text, jsonb_build_object('meeting_id', meeting));
  return jsonb_build_object('ok', true, 'code', 'undone', 'case_id', target_case, 'meeting_id', meeting);
end;
$$;
revoke all on function public.undo_case_pause(uuid, uuid) from public, anon;
grant execute on function public.undo_case_pause(uuid, uuid) to authenticated;

/** A lawyer's free times ahead, for the panel where a person sets one (0350): members of the firm. */
create or replace function public.lawyer_free_times(target_org uuid, target_lawyer uuid, target_count integer default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if not public.firm_lawyer(target_org, target_lawyer) then
    return jsonb_build_object('ok', false, 'code', 'not_lawyer');
  end if;
  return jsonb_build_object('ok', true, 'times', coalesce((
    select jsonb_agg(jsonb_build_object('inicio', f.starts_at, 'fim', f.ends_at) order by f.starts_at)
    from public.meeting_free_slots(target_org, target_lawyer, public.meeting_earliest(),
           least(greatest(coalesce(target_count, 12), 1), 40)) f
  ), '[]'::jsonb));
end;
$$;
revoke all on function public.lawyer_free_times(uuid, uuid, integer) from public, anon;
grant execute on function public.lawyer_free_times(uuid, uuid, integer) to authenticated;

/**
 * ONE writes to the client of a meeting what the firm chose of it (0350): the case goes on, new free times, the time
 * a person set. Inside the conversation's 24 hours only (a notice, answering nobody); else `window_closed`, and the
 * screen says a person writes by a template. Service role only.
 */
create or replace function public.one_tell_meeting(target_meeting uuid, target_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  meeting public.client_meetings%rowtype;
  conversation public.wa_conversations%rowtype;
  text_body text := nullif(btrim(coalesce(target_body, '')), '');
  message uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into meeting from public.client_meetings where id = target_meeting;
  if meeting.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into conversation from public.wa_conversations where id = meeting.conversation_id;
  if text_body is null or char_length(text_body) > 4096 then
    return jsonb_build_object('ok', false, 'code', 'invalid_body');
  end if;
  if not public.wa_window_open(conversation.last_inbound_at) then
    return jsonb_build_object('ok', false, 'code', 'window_closed');
  end if;
  if exists (select 1 from public.wa_optouts o where o.org_id = conversation.org_id and o.contact_wa_id = conversation.contact_wa_id) then
    return jsonb_build_object('ok', false, 'code', 'opted_out');
  end if;
  if not exists (select 1 from public.wa_numbers n where n.id = conversation.number_id and n.status = 'active') then
    return jsonb_build_object('ok', false, 'code', 'number_disconnected');
  end if;
  insert into public.wa_messages (org_id, conversation_id, number_id, direction, origin, kind, body, status, reply)
  values (conversation.org_id, conversation.id, conversation.number_id, 'out', 'cloud', 'text', text_body, 'queued', false)
  returning id into message;
  update public.wa_conversations set
    last_message_at = now(), last_message_preview = public.wa_preview('text', text_body), last_message_direction = 'out'
  where id = conversation.id
    and not (last_message_direction = 'in' and last_inbound_at is not null and last_inbound_at >= last_message_at);
  return jsonb_build_object('ok', true, 'code', 'queued', 'message_id', message);
end;
$$;
revoke all on function public.one_tell_meeting(uuid, text) from public, anon, authenticated;
grant execute on function public.one_tell_meeting(uuid, text) to service_role;

/**
 * New free times the firm asked for that ONE could not write (the conversation's 24 hours closed): the ask goes to a
 * person, who writes by a template and sets the time (0350). Service role only.
 */
create or replace function public.meeting_ask_to_person(target_meeting uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  update public.client_meetings set status = 'to_person', updated_at = now()
  where id = target_meeting and status = 'offered';
  return jsonb_build_object('ok', found, 'code', case when found then 'to_person' else 'not_offered' end);
end;
$$;
revoke all on function public.meeting_ask_to_person(uuid) from public, anon, authenticated;
grant execute on function public.meeting_ask_to_person(uuid) to service_role;

-- ---------- What the screens read ----------

/**
 * The meetings of a conversation, for its contact card (0350): the ask open (offered, or left to a person), the next
 * meeting set, the ones held and not yet decided, and the client's cases paused until one. Members of the firm.
 */
create or replace function public.firm_conversation_meetings(target_org uuid, target_conversation uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  conversation public.wa_conversations%rowtype;
begin
  if auth.uid() is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into conversation from public.wa_conversations c where c.id = target_conversation and c.org_id = target_org;
  if conversation.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return jsonb_build_object('ok', true,
    'open', (select public.meeting_json(m.id) from public.client_meetings m
             where m.conversation_id = conversation.id and m.status in ('offered', 'to_person')),
    'next', (select public.meeting_json(m.id) from public.client_meetings m
             where m.conversation_id = conversation.id and m.status = 'scheduled' and m.starts_at > now()
             order by m.starts_at limit 1),
    'undecided', coalesce((
      select jsonb_agg(public.meeting_json(m.id) order by m.starts_at)
      from public.client_meetings m
      where m.conversation_id = conversation.id and m.status = 'scheduled' and m.starts_at <= now()
    ), '[]'::jsonb),
    'paused', coalesce((
      select jsonb_agg(jsonb_build_object('case_id', c.id, 'seq', c.seq, 'since', p.started_at, 'meeting_id', p.meeting_id)
                       order by c.seq)
      from public.case_pauses p
      join public.cases c on c.id = p.case_id
      join public.client_meetings m on m.id = p.meeting_id
      where p.ended_at is null and p.org_id = target_org and m.conversation_id = conversation.id
    ), '[]'::jsonb),
    -- The client's messages ONE read an ask for a lawyer in, and whether it stopped the case: the thread marks them.
    'asked', coalesce((
      select jsonb_agg(jsonb_build_object('message_id', m.asked_message_id, 'blocks', m.blocks) order by m.created_at)
      from public.client_meetings m
      where m.conversation_id = conversation.id and m.asked_message_id is not null
    ), '[]'::jsonb));
end;
$$;
revoke all on function public.firm_conversation_meetings(uuid, uuid) from public, anon;
grant execute on function public.firm_conversation_meetings(uuid, uuid) to authenticated;

/**
 * A case's meetings with its client, for the case's card (0350), in the shape of the contact card's read
 * (`firm_conversation_meetings`), of this case alone: the ask open, the next meeting set, the ones held and not yet
 * decided, and the case's pause. Besides: when the first meeting held goes to "Esperando você" (the end of the day
 * after it, in Brasília) if nobody chose how the case goes on, and how the latest one decided ended. Members.
 */
create or replace function public.firm_case_meeting(target_org uuid, target_case uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  found_case public.cases%rowtype;
  first_held timestamptz;
begin
  if auth.uid() is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into found_case from public.cases c where c.id = target_case and c.org_id = target_org;
  if found_case.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select min(m.starts_at) into first_held from public.client_meetings m
  where m.case_id = found_case.id and m.status = 'scheduled' and m.starts_at <= now();
  return jsonb_build_object('ok', true,
    'open', (select public.meeting_json(m.id) from public.client_meetings m
             where m.case_id = found_case.id and m.status in ('offered', 'to_person')
             order by m.created_at desc limit 1),
    'next', (select public.meeting_json(m.id) from public.client_meetings m
             where m.case_id = found_case.id and m.status = 'scheduled' and m.starts_at > now()
             order by m.starts_at limit 1),
    'undecided', coalesce((
      select jsonb_agg(public.meeting_json(m.id) order by m.starts_at)
      from public.client_meetings m
      where m.case_id = found_case.id and m.status = 'scheduled' and m.starts_at <= now()
    ), '[]'::jsonb),
    'paused', coalesce((
      select jsonb_agg(jsonb_build_object('case_id', found_case.id, 'seq', found_case.seq, 'since', p.started_at,
                                          'meeting_id', p.meeting_id))
      from public.case_pauses p
      where p.case_id = found_case.id and p.ended_at is null
    ), '[]'::jsonb),
    'asked', '[]'::jsonb,
    'waits_from', case when first_held is not null then
      ((first_held at time zone 'America/Sao_Paulo')::date + 2)::timestamp at time zone 'America/Sao_Paulo' end,
    'last_outcome', (
      select jsonb_build_object('outcome', m.outcome, 'decided_at', m.decided_at, 'starts_at', m.starts_at)
      from public.client_meetings m
      where m.case_id = found_case.id and m.status = 'done'
      order by m.decided_at desc nulls last, m.starts_at desc limit 1));
end;
$$;
revoke all on function public.firm_case_meeting(uuid, uuid) from public, anon;
grant execute on function public.firm_case_meeting(uuid, uuid) to authenticated;

-- ---------- The reminder of the day before ----------

alter table public.notice_kinds drop constraint notice_kinds_kind_check;
alter table public.notice_kinds add constraint notice_kinds_kind_check check (kind in (
  'hearing_reminder', 'hearing_change', 'lawsuit_update', 'payment_alert', 'document_refused', 'flight_problem',
  'case_received', 'lawsuit_filed', 'case_questions', 'trip_departure', 'trip_arrival', 'welcome',
  'hearing_brief', 'hearing_result', 'hearing_outcome', 'filing_waits', 'filing_batch_waits', 'bill_reminder',
  'meeting_reminder'
));
alter table public.notice_kinds drop constraint notice_kinds_params_check;
alter table public.notice_kinds add constraint notice_kinds_params_check check (
  cardinality(params) between 1 and 9 and cardinality(examples) = cardinality(params)
  and params <@ array['first_name', 'firm', 'hearing', 'lawsuit', 'moment', 'how', 'change', 'status', 'document', 'reason',
                      'flight', 'what', 'assistance', 'next', 'court', 'outcome', 'amount', 'due_day', 'how_to_pay',
                      'lawyer']
);

insert into public.notice_kinds (kind, position, template_base, body, footer, params, examples) values
  ('meeting_reminder', 19, 'one_lembrete_reuniao',
   'Olá, {{1}}. O escritório {{2}} lembra da sua conversa com {{3}}, marcada para {{4}}, {{5}}. Se não puder, responda a esta mensagem para marcar outro horário.',
   'Para não receber estes avisos, responda SAIR.',
   array['first_name', 'firm', 'lawyer', 'moment', 'how'],
   array['Maria', 'Souza Advogados', 'Caio Rocha', 'amanhã, sexta-feira, 06/12/2099, às 14:00, horário de Brasília',
         'no escritório, Rua das Flores, nº 100, Centro, Goiânia/GO'])
on conflict (kind) do nothing;

-- The test chats on now get the new kind too (0055).
do $$
declare
  chat record;
begin
  for chat in select c.org_id, c.number_id from public.test_chats c where c.status = 'active' loop
    perform public.test_chat_templates(chat.org_id, chat.number_id);
  end loop;
end;
$$;

/**
 * The reminders of the meetings due now (0350), claimed and queued in one statement each: for each meeting set whose
 * day-before moment came (the setting's hours before it, at least an hour ahead; never one set within those hours,
 * which the client was just told of), within the notices' hours, in the
 * conversation while its 24 hours are open (a notice, answering nobody), else by the firm's approved template of the
 * official API, else kept as not sent with why (the client stopped the notices, no template, no official number).
 * Answers the messages queued, for the backend to deliver. Service role only.
 */
create or replace function public.reserve_meeting_reminders(target_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  from_hour integer := least(greatest(public.notices_setting('send_from_hour', 8), 0), 23);
  until_hour integer := least(greatest(public.notices_setting('send_until_hour', 20), 1), 24);
  now_hour integer := extract(hour from now() at time zone 'America/Sao_Paulo')::integer;
  ahead interval := make_interval(hours => greatest(public.wa_setting_int('meeting_remind_hours', 24), 2));
  most integer := least(greatest(coalesce(target_limit, 50), 1), 200);
  meeting public.client_meetings%rowtype;
  conversation public.wa_conversations%rowtype;
  person public.people%rowtype;
  route record;
  sender public.wa_numbers%rowtype;
  template public.wa_templates%rowtype;
  first_name text;
  lawyer text;
  moment text;
  how text;
  words text;
  params text[];
  skip text;
  message uuid;
  queued uuid[] := '{}';
  skipped integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if now_hour < from_hour or now_hour >= until_hour then
    return jsonb_build_object('ok', true, 'messages', '[]'::jsonb, 'skipped', 0);
  end if;
  for meeting in
    select m.* from public.client_meetings m
    where m.status = 'scheduled' and m.reminded_at is null
      and m.starts_at > now() + interval '1 hour' and m.starts_at <= now() + ahead
      -- A meeting set less than the hours ahead was just told: no reminder of the day before.
      and coalesce(m.booked_at, m.created_at) <= m.starts_at - ahead
    order by m.starts_at
    limit most
    for update skip locked
  loop
    select * into conversation from public.wa_conversations where id = meeting.conversation_id;
    select p.* into person from public.people p
    where p.org_id = meeting.org_id and p.phone = any (public.wa_phone_variants(conversation.contact_wa_id))
    order by (exists (select 1 from public.case_parties cp where cp.person_id = p.id and cp.case_id = meeting.case_id)) desc,
             p.created_at
    limit 1;
    first_name := initcap(lower(split_part(btrim(coalesce(person.full_name, conversation.contact_name, '')), ' ', 1)));
    lawyer := (select nullif(btrim(coalesce(pf.display_name, '')), '') from public.profiles pf where pf.id = meeting.lawyer_id);
    moment := public.notice_moment(meeting.starts_at, 'America/Sao_Paulo',
      case when (meeting.starts_at at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
           then 'hoje, '
           when (meeting.starts_at at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date + 1
           then 'amanhã, ' else '' end);
    how := public.meeting_how_words(meeting.org_id, meeting.mode, meeting.place);
    skip := null;
    message := null;
    if exists (select 1 from public.wa_optouts o where o.org_id = conversation.org_id and o.contact_wa_id = conversation.contact_wa_id)
       or (person.id is not null and public.notice_person_blocker(meeting.org_id, person.id) is not null) then
      skip := 'opted_out';
    elsif lawyer is null or how is null then
      skip := 'invalid_values';
    elsif public.wa_window_open(conversation.last_inbound_at)
          and exists (select 1 from public.wa_numbers n where n.id = conversation.number_id and n.status = 'active') then
      words := 'Oi' || coalesce(', ' || nullif(first_name, ''), '') || '. Lembrete da sua conversa com ' || lawyer || ', '
        || moment || ', ' || how || '. Se não puder, responda aqui que eu ofereço outros horários.';
      insert into public.wa_messages (org_id, conversation_id, number_id, direction, origin, kind, body, status, reply)
      values (meeting.org_id, conversation.id, conversation.number_id, 'out', 'cloud', 'text', words, 'queued', false)
      returning id into message;
      update public.client_meetings set reminded_at = now(), reminder = 'text', updated_at = now() where id = meeting.id;
    else
      select * into route from public.notice_kind_route(meeting.org_id, 'meeting_reminder');
      select t.* into template from public.wa_templates t where t.id = route.template_id;
      select n.* into sender from public.wa_numbers n
      join public.connections cn on cn.id = n.connection_id and cn.status = 'connected'
      where n.id = conversation.number_id and n.status = 'active' and n.waba_id = template.waba_id;
      params := array[
        public.notice_value(nullif(first_name, '')),
        public.notice_value((select o.name from public.organizations o where o.id = meeting.org_id)),
        public.notice_value(lawyer), public.notice_value(moment), public.notice_value(how)
      ];
      skip := case
        when route.blocker is not null or template.id is null then 'no_template'
        when sender.id is null then 'no_official_number'
        when array_position(params, null) is not null or template.param_count <> cardinality(params) then 'invalid_values'
      end;
      if skip is null then
        words := public.notice_rendered(template.body, params);
        insert into public.wa_messages (
          org_id, conversation_id, number_id, direction, origin, kind, body, template_id, template_name, template_params,
          status, reply
        ) values (
          meeting.org_id, conversation.id, sender.id, 'out', 'cloud', 'template', words, template.id, template.name,
          to_jsonb(params), 'queued', false
        )
        returning id into message;
        update public.client_meetings set reminded_at = now(), reminder = 'template', updated_at = now()
        where id = meeting.id;
      end if;
    end if;
    if message is not null then
      update public.wa_conversations set
        last_message_at = now(), last_message_preview = public.wa_preview('text', words), last_message_direction = 'out'
      where id = conversation.id
        and not (last_message_direction = 'in' and last_inbound_at is not null and last_inbound_at >= last_message_at);
      queued := queued || message;
    else
      update public.client_meetings set reminded_at = now(), reminder = 'not_sent', reminder_reason = skip, updated_at = now()
      where id = meeting.id;
      skipped := skipped + 1;
    end if;
    person := null;
    template := null;
    sender := null;
  end loop;
  return jsonb_build_object('ok', true, 'messages', to_jsonb(queued), 'skipped', skipped);
end;
$$;
revoke all on function public.reserve_meeting_reminders(integer) from public, anon, authenticated;
grant execute on function public.reserve_meeting_reminders(integer) to service_role;

alter table public.client_meetings add constraint client_meetings_reminder_reason_check check (
  reminder_reason is null or reminder_reason in ('opted_out', 'invalid_values', 'no_template', 'no_official_number')
);

-- ---------- The conversation marks the ask of a lawyer ----------

insert into public.prompt_versions (task, version, provider, model, effort, system_prompt, output_schema, max_tokens, is_active, note)
select
  v.task,
  (select max(w.version) + 1 from public.prompt_versions w where w.task = v.task),
  v.provider, v.model, v.effort,
  v.system_prompt || chr(10) || chr(10) ||
    $rule$Em cada resposta, marque reuniao: se a pessoa quer conversar com um advogado do escritório. Isto vale no lugar da regra de chamar uma pessoa quando ela quer falar com um advogado.
- "nao": ela não pede conversa com um advogado.
- "marcar": quer conversar com um advogado (uma conversa, uma ligação, uma reunião, tirar uma dúvida com ele) e não diz que quer parar o caso até lá.
- "marcar_e_parar": quer conversar com o advogado antes de seguir: antes de assinar, de mandar documentos ou de continuar o caso.
- "remarcar": já tem conversa marcada (reuniao_marcada) e quer outro horário.
- "desmarcar": já tem conversa marcada e não quer mais.
Quando reuniao não é "nao", deixe resposta vazia e chamar_pessoa null: o sistema oferece os horários livres. Nunca proponha, invente ou confirme um horário. motivo_reuniao: em até 80 caracteres, sobre o que ela quer conversar, nas palavras dela (por exemplo, antes de assinar a procuração), ou null. caso_reuniao: o número do caso de que ela fala, ou null.
Quando vier reuniao_marcada e a pessoa perguntar da conversa, responda só com o que está nela. Quando vier horarios_oferecidos, a pessoa ainda não escolheu: se ela falar de outra coisa, responda e lembre que pode escolher um dos horários da lista. Quando um caso vier com pausado, não peça documentos nem assinatura dele: diga que ele está parado até a conversa com o advogado.$rule$,
  jsonb_set(
    jsonb_set(v.output_schema, '{required}', (v.output_schema -> 'required') || '["reuniao", "motivo_reuniao", "caso_reuniao"]'::jsonb),
    '{properties}',
    (v.output_schema -> 'properties') || jsonb_build_object(
      'reuniao', jsonb_build_object('type', 'string', 'enum', jsonb_build_array('nao', 'marcar', 'marcar_e_parar', 'remarcar', 'desmarcar')),
      'motivo_reuniao', jsonb_build_object('type', jsonb_build_array('string', 'null'), 'maxLength', 200),
      'caso_reuniao', jsonb_build_object('type', jsonb_build_array('integer', 'null'))
    )
  ),
  v.max_tokens, false,
  'Marca em cada mensagem se a pessoa quer conversar com um advogado e se isso para o caso; o sistema oferece os horários (0350).'
from public.prompt_versions v
where v.task = 'atendimento.conversa' and v.is_active
  and not (v.output_schema -> 'properties') ? 'reuniao';

update public.prompt_versions as v set is_active = false
where v.task = 'atendimento.conversa' and v.is_active
  and not (v.output_schema -> 'properties') ? 'reuniao'
  and exists (
    select 1 from public.prompt_versions w
    where w.task = v.task and w.version > v.version and (w.output_schema -> 'properties') ? 'reuniao'
  );
update public.prompt_versions as v set is_active = true
where v.task = 'atendimento.conversa'
  and v.version = (select max(w.version) from public.prompt_versions w where w.task = v.task)
  and (v.output_schema -> 'properties') ? 'reuniao';

-- In the module's new version: every conversation from now on (a conversation takes the latest published, 0212).
delete from public.module_versions v
where v.status = 'draft'
  and exists (select 1 from public.product_modules m where m.key = v.module and 'atendimento.conversa' = any (m.version_tasks));

insert into public.module_versions (module, version, status, manifest, note, published_at)
select latest.module,
       (select max(o.version) from public.module_versions o where o.module = latest.module) + 1,
       'published',
       jsonb_set(latest.manifest, '{prompts,atendimento.conversa}', to_jsonb(conversa.version)),
       'O ONE marca quem quer conversar com um advogado e oferece os horários livres do sistema (0350).',
       now()
from (
  select distinct on (v.module) v.module, v.manifest
  from public.module_versions v
  join public.product_modules m on m.key = v.module and m.retired_at is null and 'atendimento.conversa' = any (m.version_tasks)
  where v.status = 'published'
  order by v.module, v.version desc
) latest
cross join (select w.version from public.prompt_versions w where w.task = 'atendimento.conversa' and w.is_active) conversa
where (latest.manifest #>> '{prompts,atendimento.conversa}')::integer is distinct from conversa.version;
