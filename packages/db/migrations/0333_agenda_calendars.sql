-- 0333_agenda_calendars: the Agenda in calendars (M7, item G; the owner's "concordo" of 2026-12-04 on the canvas
-- "A Agenda, com calendários"). Besides the deadlines, the hearings, the sessions of judgment and the tasks with a
-- day, the agenda reads two calendars ONE already had and never showed there:
--
-- - the publications, each on the day the DJEN made it available, with what a person said it is and whether the
--   awareness of ONE's triage is still owed (0104): never what the AI said in shadow (`ai_*`), which is not a
--   member's to read (0028), nor the text; a publication read from a lawsuit's past (0286) is no news of the day
--   and stays out, as a cancelled one does;
-- - the days with no deadline of the courts where the firm has a lawsuit still open: the closed and the suspended
--   days of each court's forensic calendar (0034), the same rows the deadlines are counted over, with whom each one
--   applies to (the kinds of lawsuit, the systems, the comarcas), and where the firm's lawsuits are, so the app
--   keeps only a day that touches one of them (`@flyee/rules/deadlines`, `comarcaKey`). The suspension of the code
--   (20 December to 20 January) and the national holidays are the rule's own and are drawn by the app.
--
-- Every key `agenda_items` answered (0320) stays as it was; `firm_agenda` (0167), the morning's e-mail and the
-- calendar link read it as before, and those two never draw the new keys.

/** A publication on the agenda is read by the firm and the day it was made available. */
create index if not exists publications_agenda_idx on public.publications (org_id, available_on)
  where active and not from_history;

/** What the agenda shows (0320, redefined): the publications of the days and the courts' days with no deadline too. */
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
    'duration_minutes', greatest(public.hearings_setting('duration_minutes', 60), 1)
  );
$$;
revoke all on function public.agenda_items(uuid, date, date, text) from public, anon, authenticated;
