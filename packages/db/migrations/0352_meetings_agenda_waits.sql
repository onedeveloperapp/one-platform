-- 0352_meetings_agenda_waits: the meetings with a lawyer on the Agenda and in what waits for a person of the firm
-- (M7's round 4, item F, the canvas the owner agreed with on 2026-12-04, its proposal 2; the shape agreed with UI the
-- same day). Three functions, each redefined over the meetings of 0350:
--
-- - `agenda_items` (0333): `meetings` too, each meeting with a time, set or held and decided, never one cancelled,
--   with the lawyer as its person, the client as the firm saved them, whether it paused the case and whether ONE set
--   it. The Agenda draws them as the calendar "Reuniões"; `firm_agenda` passes the key through, and the morning's
--   e-mail and the calendar link never draw it.
-- - `wa_team_owes` (0332, dropped and created again with two columns): a meeting held that nobody decided by the end
--   of the day after it, in Brasília, makes its conversation wait for a person of the firm since then, with the
--   meeting and its case (the oldest, when two), so the bell, the Hoje and "Esperando você" (0345) say it in their
--   one count. Before that end, the case's card asks it alone ("Como o caso segue?").
-- - `firm_team_waits` (0332): each item says the meeting, its case and the case's number.
-- - `firm_inbox_rows` (0327): whether a meeting nobody decided is why the row waits (`meeting_owed`).
-- - `firm_inbox_pulse` (0329) and `case_pulse` (0320): the meetings and the pauses, and a meeting passing its time,
--   move the marks the attendance screen and the case's screen follow; neither read them until now.
--
-- When a meeting held and not decided is owed to a person is one rule (`client_meeting_due`), which the case's card
-- reads too (`firm_case_meeting`, 0350, its `waits_from`).

/**
 * When a meeting held and not decided waits for a person of the firm (0352, the canvas's proposal 2): at the end of
 * the day after it, in Brasília. Before that, the case's card asks it alone. Internal.
 */
create or replace function public.client_meeting_due(target_starts_at timestamptz)
returns timestamptz
language sql
stable
set search_path = public
as $$
  select ((target_starts_at at time zone 'America/Sao_Paulo')::date + 2)::timestamp at time zone 'America/Sao_Paulo';
$$;
revoke all on function public.client_meeting_due(timestamptz) from public, anon, authenticated;

/** What the agenda shows (0333, redefined): the meetings with a lawyer too (0352). */
create or replace function public.agenda_items(target_org uuid, from_day date, to_day date, target_module text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'deadlines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'act', d.act, 'act_name', a.name, 'title', d.title, 'status', d.status, 'due_on', d.due_on,
        'starts_on', d.starts_on, 'explanation', d.explanation, 'case_id', d.case_id, 'case_seq', c.seq,
        'is_test', coalesce(c.is_test, false), 'cnj', d.cnj, 'court', d.court,
        'changed_at', greatest(d.created_at, d.computed_at, d.confirmed_at),
        'people', public.agenda_deadline_people(d.id)
      ) order by d.due_on, d.id)
      from public.deadlines d
      left join public.deadline_acts a on a.slug = d.act
      left join public.cases c on c.id = d.case_id
      where d.org_id = target_org and d.status in ('proposed', 'confirmed') and d.due_on is not null
        and d.due_on between from_day and to_day + 31
        and (target_module is null or c.module = target_module)
    ), '[]'::jsonb),
    'hearings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', h.id, 'kind', h.kind, 'mode', h.mode, 'status', h.status, 'starts_at', h.starts_at,
        'time_zone', h.time_zone, 'case_id', h.case_id, 'case_seq', c.seq, 'is_test', coalesce(c.is_test, false),
        'cnj', p.cnj, 'court', p.court, 'attendee_user_id', h.attendee_user_id,
        'changed_at', h.updated_at, 'people', public.agenda_hearing_people(h.id)
      ) order by h.starts_at, h.id)
      from public.hearings h
      join public.cases c on c.id = h.case_id
      join public.proceedings p on p.id = h.proceeding_id
      where h.org_id = target_org
        and h.starts_at >= (from_day::timestamp at time zone 'America/Sao_Paulo') - interval '1 day'
        and h.starts_at < ((to_day + 1)::timestamp at time zone 'America/Sao_Paulo') + interval '1 day'
        and (target_module is null or c.module = target_module)
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'kind', s.kind, 'starts_on', s.starts_on, 'starts_at', s.starts_at,
        'limit_on', case when s.limit_revision = s.revision then s.limit_on end,
        'limit_hour', case when s.limit_revision = s.revision then s.limit_hour end,
        'oral_choice', s.oral_choice, 'case_id', s.case_id, 'case_seq', c.seq,
        'is_test', coalesce(c.is_test, false), 'cnj', p.cnj, 'court', p.court, 'changed_at', s.updated_at,
        'people', public.agenda_session_people(s.id)
      ) order by s.starts_on, s.id)
      from public.judgment_sessions s
      join public.cases c on c.id = s.case_id
      join public.proceedings p on p.id = s.proceeding_id
      where s.org_id = target_org and s.status = 'scheduled'
        and (s.starts_on between from_day and to_day
             or (s.limit_revision = s.revision and s.limit_on between from_day and to_day))
        and (target_module is null or c.module = target_module)
    ), '[]'::jsonb),
    -- The tasks with a day (0320): the open ones of a person, never ONE's own.
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'starts_on', t.due_on, 'done', t.done_at is not null,
        'case_id', t.case_id, 'case_seq', c.seq, 'is_test', coalesce(c.is_test, false),
        'origin', t.origin, 'changed_at', t.updated_at, 'people', public.agenda_task_people(t.id)
      ) order by t.due_on, t.id)
      from public.tasks t
      left join public.cases c on c.id = t.case_id
      where t.org_id = target_org and not t.by_one and t.due_on between from_day and to_day
        and (target_module is null or c.module = target_module)
    ), '[]'::jsonb),
    -- The publications of the days (0333): what a person said each one is, and whether the awareness of ONE's
    -- triage is owed; never the AI's shadow answer nor the text.
    'publications', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'available_on', p.available_on, 'court', p.court, 'cnj', p.cnj, 'kind', p.kind,
        'document_type', p.document_type, 'category', p.category, 'ack_owed', p.ack_owed,
        'case_id', p.case_id, 'case_seq', c.seq, 'is_test', coalesce(c.is_test, false)
      ) order by p.available_on, p.id)
      from public.publications p
      left join public.cases c on c.id = p.case_id
      where p.org_id = target_org and p.active and not p.from_history
        and p.available_on between from_day and to_day
        and (target_module is null or c.module = target_module)
    ), '[]'::jsonb),
    -- The closed and the suspended days of the courts where the firm has a lawsuit still open (0333), and where
    -- those lawsuits are: the app keeps a day only when it touches one of them.
    'court_days', coalesce((
      select jsonb_agg(jsonb_build_object(
        'court', d.court, 'day', d.day, 'kind', d.kind, 'label', d.label,
        'proceeding_kinds', d.proceeding_kinds, 'systems', d.systems, 'comarcas', d.comarcas
      ) order by d.day, d.court, d.label)
      from public.court_calendar_days d
      where d.day between from_day and to_day and d.kind in ('closed', 'suspended')
        and d.court in (
          select p.court from public.proceedings p join public.cases c on c.id = p.case_id
          where p.org_id = target_org and p.status <> 'closed' and p.court is not null
            and (target_module is null or c.module = target_module)
        )
    ), '[]'::jsonb),
    'court_places', coalesce((
      select jsonb_agg(place order by place ->> 'court', place ->> 'kind', place ->> 'system', place ->> 'comarca')
      from (
        select distinct jsonb_build_object('court', p.court, 'kind', p.kind, 'system', p.system, 'comarca', p.comarca)
          as place
        from public.proceedings p join public.cases c on c.id = p.case_id
        where p.org_id = target_org and p.status <> 'closed' and p.court is not null
          and (target_module is null or c.module = target_module)
      ) places
    ), '[]'::jsonb),
    -- The meetings with a lawyer (0350, 0352): each with a time, set or held, never one cancelled; with whom (the
    -- lawyer, while of the firm), the client as the firm saved them, whether it paused the case, whether ONE set it.
    'meetings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'status', m.status, 'outcome', m.outcome, 'starts_at', m.starts_at, 'ends_at', m.ends_at,
        'mode', m.mode, 'time_zone', 'America/Sao_Paulo', 'contact', coalesce(w.saved_name, w.contact_name, ''),
        'blocks', m.blocks, 'by_one', m.booked_by_one, 'conversation_id', m.conversation_id,
        'case_id', m.case_id, 'case_seq', c.seq, 'is_test', coalesce(c.is_test, false), 'changed_at', m.updated_at,
        'people', case when exists (select 1 from public.memberships ms
                                    where ms.org_id = target_org and ms.user_id = m.lawyer_id)
                       then array[m.lawyer_id] else '{}'::uuid[] end
      ) order by m.starts_at, m.id)
      from public.client_meetings m
      join public.wa_conversations w on w.id = m.conversation_id
      left join public.cases c on c.id = m.case_id
      where m.org_id = target_org and m.status in ('scheduled', 'done')
        and m.starts_at >= (from_day::timestamp at time zone 'America/Sao_Paulo') - interval '1 day'
        and m.starts_at < ((to_day + 1)::timestamp at time zone 'America/Sao_Paulo') + interval '1 day'
        and (target_module is null or c.module = target_module)
    ), '[]'::jsonb),
    'duration_minutes', greatest(public.hearings_setting('duration_minutes', 60), 1)
  );
$$;
revoke all on function public.agenda_items(uuid, date, date, text) from public, anon, authenticated;

/**
 * The conversations that wait for a person of the firm now (0332, redefined by 0352): an open wait on the team's side
 * (`wa_open_waits`), an answer of ONE that waits for a person's "Enviar", or a meeting held that nobody decided by the
 * end of the day after it (Brasília, `client_meetings`, 0350). One row a conversation: since the oldest of them, how
 * its wait opened (a person called, or the client wrote; null when only a meeting or an answer waits), whether an
 * answer of ONE waits, and the meeting with its case. Internal: the Hoje, the bell and "Esperando você" read it.
 */
drop function public.wa_team_owes(uuid);
create function public.wa_team_owes(target_org uuid)
returns table (conversation_id uuid, since timestamptz, opened_by text, approval boolean, meeting_id uuid, case_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  with waits as materialized (
    select w.conversation_id, w.started_at, w.opened_by
    from public.wa_open_waits(target_org) w
    where w.side = 'team'
  ), replies as materialized (
    select r.subject_id::uuid as conversation_id, min(a.created_at) as created_at
    from public.approvals a
    join public.ai_runs r on r.id = a.run_id
    where a.org_id = target_org and a.status = 'pending' and a.task = 'atendimento.conversa'
      and r.subject_type = 'wa_conversation'
      and r.subject_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    group by r.subject_id
  ), meetings as materialized (
    -- The oldest meeting held of each conversation that nobody decided by the end of the day after it.
    select distinct on (m.conversation_id) m.conversation_id, m.id, m.case_id, d.due
    from public.client_meetings m
    cross join lateral (select public.client_meeting_due(m.starts_at) as due) d
    where m.org_id = target_org and m.status = 'scheduled' and m.starts_at <= now() and d.due <= now()
    order by m.conversation_id, m.starts_at, m.id
  ), ids as (
    select w.conversation_id from waits w
    union
    select r.conversation_id from replies r
    union
    select mt.conversation_id from meetings mt
  )
  select i.conversation_id,
    -- least() leaves a null out: since the wait opened, since ONE's answer waits, or since the meeting is owed.
    least(
      (select min(w.started_at) from waits w where w.conversation_id = i.conversation_id),
      (select r.created_at from replies r where r.conversation_id = i.conversation_id),
      (select mt.due from meetings mt where mt.conversation_id = i.conversation_id)
    ),
    (select w.opened_by from waits w where w.conversation_id = i.conversation_id order by w.started_at limit 1),
    exists (select 1 from replies r where r.conversation_id = i.conversation_id),
    (select mt.id from meetings mt where mt.conversation_id = i.conversation_id),
    (select mt.case_id from meetings mt where mt.conversation_id = i.conversation_id)
  from ids i
  join public.wa_conversations c on c.id = i.conversation_id and c.org_id = target_org;
$$;

revoke all on function public.wa_team_owes(uuid) from public, anon, authenticated;

/** What waits for a person of the firm, as the bell and the Hoje list it (0332, redefined): with the meeting (0352). */
create or replace function public.firm_team_waits(target_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  list_size integer := least(greatest(public.pending_setting('list_size', 20), 1), 100);
  called_late integer := greatest(public.pending_setting('called_late_minutes', 30), 1);
  answer jsonb;
begin
  if auth.uid() is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  with owes as materialized (
    select o.conversation_id, o.since, o.opened_by, o.approval, o.meeting_id, o.case_id
    from public.wa_team_owes(target_org) o
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'conversation_id', c.id,
        'contact', coalesce(c.saved_name, c.contact_name, ''),
        'reason', case when o.opened_by = 'call' then c.called_reason end,
        'approval', o.approval,
        'since', o.since,
        'late', o.since < now() - make_interval(mins => called_late),
        -- A meeting held that nobody decided (0352): its conversation waits for how the case goes on.
        'meeting_id', o.meeting_id,
        'case_id', o.case_id,
        'case_seq', (select cs.seq from public.cases cs where cs.id = o.case_id)
      ) order by o.since, c.id)
      from (select * from owes order by since, conversation_id limit list_size) o
      join public.wa_conversations c on c.id = o.conversation_id
    ), '[]'::jsonb),
    'total', (select count(*) from owes)
  ) into answer;
  return answer;
end;
$$;

revoke all on function public.firm_team_waits(uuid) from public, anon;
grant execute on function public.firm_team_waits(uuid) to authenticated;

/**
 * What each row of the attendance screen's list says beyond the conversation's own columns (0327, redefined): and
 * whether a meeting of the client with a lawyer was held and nobody decided how the case goes on (0352).
 */
create or replace function public.firm_inbox_rows(target_org uuid, target_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  long_hours integer := greatest(coalesce((public.wa_setting('long_wait_hours') #>> '{}')::integer, 2), 1);
begin
  if auth.uid() is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if coalesce(cardinality(target_ids), 0) > 200 then
    raise exception 'too_many' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id,
      'agent', c.agent,
      'assigned_to', c.assigned_to,
      'assigned_name', holder.display_name,
      'called', c.called_reason is not null,
      'wait_since', ow.started_at,
      'wait_side', ow.side,
      'long_wait', ow.started_at is not null and ow.started_at <= now() - make_interval(hours => long_hours),
      'area_id', area.id,
      'area_name', area.name,
      'from_ad', c.ad_referral is not null,
      -- A meeting held that nobody decided by the end of the day after it (0352): why the row waits for the team.
      'meeting_owed', exists (
        select 1 from public.client_meetings mt
        where mt.conversation_id = c.id and mt.org_id = target_org and mt.status = 'scheduled'
          and mt.starts_at <= now() and public.client_meeting_due(mt.starts_at) <= now()),
      'last_by', case
        when latest_message.direction is null then null
        when latest_message.direction = 'in' then 'client'
        when latest_message.origin = 'app' then 'phone'
        when latest_message.by_one then 'one'
        else 'person' end,
      'last_by_name', case when latest_message.direction = 'out' and not latest_message.by_one and latest_message.origin <> 'app' then writer.display_name end
    ) order by t.ord)
    from unnest(target_ids) with ordinality as t (id, ord)
    join public.wa_conversations c on c.id = t.id and c.org_id = target_org
    left join public.profiles holder on holder.id = c.assigned_to
    left join public.wa_open_waits(target_org) ow on ow.conversation_id = c.id
    left join public.firm_areas area on area.id = public.wa_conversation_area(c.id)
    left join lateral (
      select m.direction, m.origin, m.by_one, m.sent_by from public.wa_messages m
      where m.conversation_id = c.id and m.kind not in ('reaction', 'system')
      order by m.created_at desc, m.id desc
      limit 1
    ) latest_message on true
    left join public.profiles writer on writer.id = latest_message.sent_by
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.firm_inbox_rows(uuid, uuid[]) from public, anon;
grant execute on function public.firm_inbox_rows(uuid, uuid[]) to authenticated;

/** The mark the attendance screen follows (0329, redefined): the meetings and the pauses too (0352). */
create or replace function public.firm_inbox_pulse(target_org uuid, target_conversation uuid default null)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  since timestamptz := now() - interval '30 days';
begin
  if me is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return md5(concat_ws('|',
    (select string_agg(concat_ws(':', c.id, c.last_message_at, c.last_message_direction, c.unread_count, c.agent,
                                 c.assigned_to, c.called_at, c.last_inbound_at), ',' order by c.id)
     from public.wa_conversations c
     where c.org_id = target_org
       and (c.last_message_at > since or c.agent_changed_at > since or c.assigned_at > since or c.called_at > since)),
    (select string_agg(concat_ws(':', w.id, w.ended_at), ',' order by w.id)
     from public.wa_waits w where w.org_id = target_org and (w.ended_at is null or w.ended_at > now() - interval '1 day')),
    (select count(*)::text || ':' || coalesce(max(n.created_at)::text, '')
     from public.wa_conversation_notes n where n.org_id = target_org and n.created_at > since),
    (select count(*)::text from public.approvals a
     where a.org_id = target_org and a.status = 'pending' and a.task = 'atendimento.conversa'),
    (select count(*)::text || ':' || coalesce(max(o.opted_out_at)::text, '') from public.wa_optouts o where o.org_id = target_org),
    (select count(*)::text || ':' || coalesce(max(q.updated_at)::text, '')
     from public.wa_quick_replies q where q.org_id = target_org),
    (select count(*) filter (where s.status = 'scheduled')::text || ':' || coalesce(max(coalesce(s.settled_at, s.created_at))::text, '')
     from public.wa_scheduled_messages s where s.org_id = target_org and s.created_at > since),
    (select count(*)::text || ':' || coalesce(max(t.created_at)::text, '')
     from public.team_room_messages t
     join public.chatwoot_room_members m on m.room_id = t.room_id and m.user_id = me
     where t.org_id = target_org and t.created_at > since),
    (select coalesce(max(x.read_at)::text, '') from public.team_room_reads x where x.org_id = target_org and x.user_id = me),
    (select string_agg(concat_ws(':', r.id, r.name, r.archived_at), ',' order by r.id)
     from public.chatwoot_rooms r
     join public.chatwoot_room_members m on m.room_id = r.id and m.user_id = me
     where r.org_id = target_org),
    -- The meetings with a lawyer (0350) and the cases paused until one, and how many are owed now (0352): the
    -- contact's card and "Esperando você" follow them, also when a meeting passes the end of the day after it.
    (select count(*)::text || ':' || coalesce(max(mt.updated_at)::text, '') || ':'
            || count(*) filter (where mt.status = 'scheduled' and mt.starts_at <= now()
                                  and public.client_meeting_due(mt.starts_at) <= now())::text
     from public.client_meetings mt where mt.org_id = target_org and (mt.updated_at > since or mt.status = 'scheduled')),
    (select count(*)::text || ':' || coalesce(max(greatest(p.started_at, p.ended_at))::text, '')
     from public.case_pauses p where p.org_id = target_org and (p.ended_at is null or p.ended_at > since)),
    case when target_conversation is not null then concat_ws('/',
      (select string_agg(concat_ws(':', m.id, m.status, m.media_status), ',' order by m.created_at, m.id)
       from (
         select x.id, x.status, x.media_status, x.created_at from public.wa_messages x
         where x.conversation_id = target_conversation and x.org_id = target_org
         order by x.created_at desc
         limit 100
       ) m),
      (select count(*)::text || ':' || coalesce(max(e.created_at)::text, '')
       from public.wa_conversation_events e where e.conversation_id = target_conversation and e.org_id = target_org))
    end
  ));
end;
$$;

revoke all on function public.firm_inbox_pulse(uuid, uuid) from public, anon;
grant execute on function public.firm_inbox_pulse(uuid, uuid) to authenticated;

/** The mark the case's screen follows (0320, redefined): the meetings with a lawyer and the pauses too (0352). */
create or replace function public.case_pulse(target_case uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  current_case public.cases%rowtype;
  advance public.case_advances%rowtype;
  stale integer := greatest(public.case_advance_setting('stale_minutes', 15), 1);
  stamp text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into current_case from public.cases where id = target_case;
  if not found or not public.is_org_member(current_case.org_id) then
    raise exception 'case_not_found' using errcode = 'P0002';
  end if;
  select * into advance from public.case_advances where case_id = target_case;

  select md5(concat_ws('|',
    current_case::text,
    (select concat(count(*), '/', max(e.at)) from public.case_events e where e.case_id = target_case),
    (select concat(a.waiting, '/', a.checked_at, '/', a.waiting_since, '/', a.claimed_at, '/', a.woken_at, '/', a.after)
       from public.case_advances a where a.case_id = target_case),
    -- Where the data ONE asks the passenger in the chat stands (0280): asked, to ask, or later.
    (select coalesce(string_agg(concat_ws(',', d.person_id, d.state), ';'), '') from public.case_chat_data(target_case) d),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_parties t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.people t
       where t.id in (select cp.person_id from public.case_parties cp where cp.case_id = target_case)),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.flight_segments t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.flight_checks t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_documents t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_statements t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_interviews t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_interview_answers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.client_links t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.client_consents t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.signature_envelopes t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_papers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.civil_court_answers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.residence_declarations t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.free_justice_answers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.piece_fact_checks t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_document_answers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.proceedings t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t::text), '')) from public.proceeding_parties t
       where t.proceeding_id in (select p.id from public.proceedings p where p.case_id = target_case)),
    (select md5(coalesce(string_agg(t::text, ',' order by t::text), '')) from public.proceeding_lawyers t
       where t.proceeding_id in (select p.id from public.proceedings p where p.case_id = target_case)),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.proceeding_tracking t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_drafts t where t.case_id = target_case),
    (select concat(count(*), '/', max(v.created_at)) from public.case_draft_versions v
       where v.draft_id in (select d.id from public.case_drafts d where d.case_id = target_case)),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.filing_packages t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.dossiers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.deadlines t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.hearings t where t.case_id = target_case),
    -- The sessions of judgment and the limit the backend counts of each (0219).
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.judgment_sessions t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.client_notices t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.admin_complaints t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.lawsuit_facts t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_costs t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ','), '')) from public.case_fees t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.money_shares t where t.case_id = target_case),
    -- Of a publication, only what a member reads of it: never the AI's word in the shadow.
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.category, t.triaged_at, t.active, t.cancel_seen_at,
        t.review_due, t.judgment, t.judgment_source, t.ack_owed, t.acked_at), ';' order by t.id), ''))
       from public.publications t where t.case_id = target_case),
    (select md5(coalesce(string_agg(concat_ws(',', r.publication_id, r.kind, r.status, r.reason, r.updated_at), ';'
        order by r.publication_id, r.kind), ''))
       from public.publication_readings r
       where r.publication_id in (select p.id from public.publications p where p.case_id = target_case)),
    -- What follows the screen reads too, and no change of it moved the mark until 0298.
    -- ONE's own filing of a package (0101), step by step: the top says "o ONE envia ao tribunal" from it.
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.status, t.claimed_at, t.attempts, t.retry_after, t.sent_at,
        t.filed_at, t.protocol, t.error), ';' order by t.id), ''))
       from public.filing_submissions t where t.case_id = target_case),
    -- Whether ONE still triages each publication nobody triaged (0104), as a member reads it: never the AI's word.
    (select coalesce(string_agg(concat_ws(',', s.publication_id, s.state), ';' order by s.publication_id), '')
       from public.publication_triage_states(
         array(select p.id from public.publications p where p.case_id = target_case and p.category is null)) s),
    -- What ONE read a publication asks of the firm and of the client (0186), and where that reading stands.
    (select md5(coalesce(string_agg(concat_ws(',', t.publication_id, t.status, t.claimed_at, t.attempts, t.action,
        t.done_at, md5(coalesce(t.firm_summary, '')), md5(coalesce(t.client_summary, '')), md5(t.pending::text)), ';'
        order by t.publication_id), ''))
       from public.publication_actions t where t.case_id = target_case),
    -- ONE's reading of the history of a lawsuit filed before the case was in ONE (0286).
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.status, t.claimed_at, t.attempts, t.read_at, t.kept,
        t.error), ';' order by t.id), ''))
       from public.proceeding_history_reads t where t.case_id = target_case),
    -- The guide of each hearing (0187): that it was made and sent, never its words.
    (select md5(coalesce(string_agg(concat_ws(',', t.hearing_id, t.made_at, t.emailed_at), ';' order by t.hearing_id), ''))
       from public.hearing_briefs t where t.case_id = target_case),
    -- The way after a judgment (0185) and what a condemnation comes to (0184).
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.judgment_paths t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.lawsuit_amounts t where t.case_id = target_case),
    -- The tasks of a case of an area of the firm (0274).
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.position, t.done_at, t.done_by), ';' order by t.id), ''))
       from public.case_tasks t where t.case_id = target_case),
    -- The case's tasks, their checklists and comments, and the POPs applied to it (0320).
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.tasks t where t.case_id = target_case),
    (select md5(coalesce(string_agg(i::text, ',' order by i.id), '')) from public.task_checklist_items i
       where i.task_id in (select t.id from public.tasks t where t.case_id = target_case)),
    (select concat(count(*), '/', max(m.created_at)) from public.task_comments m
       where m.task_id in (select t.id from public.tasks t where t.case_id = target_case)),
    (select md5(coalesce(string_agg(r::text, ',' order by r.id), '')) from public.pop_runs r where r.case_id = target_case),
    -- Who the fees are split with (0159).
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.percent, t.ended_at), ';' order by t.id), ''))
       from public.case_fee_splits t where t.case_id = target_case),
    -- The batch each filing of the case on a court's screen is in (0264): whose turn it is there, the court's code
    -- asked of the lawyer, the lawyer's extension awaited, the confirmation of ONE's first filing (0316).
    (select md5(coalesce(string_agg(concat_ws(',', b.id, b.status, b.person_id, b.code_kind, b.code_asked_at,
        b.error, b.finished_at), ';' order by b.id), ''))
       from public.filing_batches b
       where b.id in (select s.batch_id from public.filing_submissions s
                      where s.case_id = target_case and s.batch_id is not null)),
    -- The lookups in the court's system of a filing that may be there (0314), and what each found (0316); never
    -- `updated_at`, which the extension's keeping of a lookup at work moves.
    (select md5(coalesce(string_agg(concat_ws(',', l.id, l.status, l.error, l.case_number, l.finished_at), ';'
        order by l.id), ''))
       from public.filing_lookups l
       where l.submission_id in (select s.id from public.filing_submissions s where s.case_id = target_case)),
    -- The notices stopped for the people of the case (0088).
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.source, t.ended_at), ';' order by t.id), ''))
       from public.notice_stops t
       where t.person_id in (select cp.person_id from public.case_parties cp where cp.case_id = target_case)),
    -- The meetings with a lawyer and the case's pauses (0350), and how many were held by now: the card "Reunião com
    -- o advogado" asks how the case goes on once its time passed (0352).
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.client_meetings t where t.case_id = target_case),
    (select count(*)::text from public.client_meetings t
       where t.case_id = target_case and t.status = 'scheduled' and t.starts_at <= now()),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_pauses t where t.case_id = target_case)
  )) into stamp;

  return jsonb_build_object(
    'stamp', stamp,
    'advance', jsonb_build_object(
      'running', coalesce(advance.claimed_at is not null and advance.claimed_at > now() - make_interval(mins => stale), false),
      'due', coalesce(advance.woken_at is not null
        and (advance.checked_at is null or advance.woken_at > advance.checked_at)
        and (advance.after is null or advance.after <= now()), false),
      'waiting_since', advance.waiting_since,
      'checked_at', advance.checked_at
    )
  );
end;
$$;
revoke all on function public.case_pulse(uuid) from public, anon;
grant execute on function public.case_pulse(uuid) to authenticated;

/** The meetings of a case, as its card shows them (0350, redefined): when one is owed, by the one rule (0352). */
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
    'waits_from', public.client_meeting_due(first_held),
    'last_outcome', (
      select jsonb_build_object('outcome', m.outcome, 'decided_at', m.decided_at, 'starts_at', m.starts_at)
      from public.client_meetings m
      where m.case_id = found_case.id and m.status = 'done'
      order by m.decided_at desc nulls last, m.starts_at desc limit 1));
end;
$$;
revoke all on function public.firm_case_meeting(uuid, uuid) from public, anon;
grant execute on function public.firm_case_meeting(uuid, uuid) to authenticated;
