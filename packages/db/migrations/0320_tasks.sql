-- ============================================================
-- The firm's tasks and its procedures (0320), item I of M7, the owner's
-- decisions of 2026-12-02 and 03, agreed on the canvas "Tarefas, cobrança e
-- Equipe, antes e depois" on 2026-12-03:
--
--   * a board of the firm's tasks, its columns the firm's (A fazer,
--     Fazendo, Revisão, Feito by default, each column of one stage so ONE
--     knows where its own work goes); each task with whom it is of, its
--     day, a checklist and comments, and where it came from: a case, an
--     opportunity of the funnel, a conversation, or nothing (internal);
--   * POPs: the firm's procedures, each a list of tasks whose day is
--     counted from the event that pulled it (`@flyee/rules/tasks`, D+N,
--     D-N and D+Nu over the court's calendar), and who does each: who
--     cares for the case, the lawyer of the lawsuit, a function (the one
--     with the fewest open tasks), a person, who applies it, or ONE, in
--     what ONE already does (writing the piece);
--   * what pulls a POP: a confirmed deadline of an act the POP names
--     (ONE proposes it on the deadline, a person applies it), a case opened
--     (ONE applies it, the client's onboarding), an admission or an exit
--     (front L), or a person by hand. The days are counted by the rule in
--     the backend and handed in; the database keeps who and what;
--   * ONE's own task moves by itself: the piece of a deadline, followed by
--     the piece's own state (a trigger on `case_drafts`), never dragged;
--   * the firm's work of an area's script (0274) is a task of the board;
--     what the script says the client does stays on the case's card;
--   * the board, the load of the team, the case's card, the agenda
--     (`agenda_items` gains `tasks`), the home (the late tasks and the
--     day's) read here; the case's mark covers the tasks (`case_pulse`).
--
-- Every write: a member of the firm, never a support visit, audited.
-- ============================================================

-- ---------- The firm's board ----------

create table public.task_columns (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  position integer not null,
  -- What the column is in the way of a task: ONE moves its own work by it, and `done` closes a task.
  stage text not null,
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (id, org_id),
  constraint task_columns_name_check check (name = btrim(name) and char_length(name) between 2 and 40 and name !~ '[[:cntrl:]]'),
  constraint task_columns_stage_check check (stage in ('todo', 'doing', 'review', 'done'))
);
create index task_columns_org_idx on public.task_columns (org_id, position) where archived_at is null;

alter table public.task_columns enable row level security;
revoke all on table public.task_columns from public, anon, authenticated;
create policy "task_columns_select_member" on public.task_columns
  for select to authenticated using (public.is_org_member(org_id));
grant select on table public.task_columns to authenticated;
create trigger guard_impersonation_task_columns after insert or update or delete on public.task_columns
  for each statement execute function public.guard_impersonation_readonly();

/** The board's columns a firm starts with. Internal. */
create or replace function public.seed_task_columns(target_org uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.task_columns (org_id, name, position, stage)
  select target_org, c.name, c.position, c.stage
  from (values ('A fazer', 1, 'todo'), ('Fazendo', 2, 'doing'), ('Revisão', 3, 'review'), ('Feito', 4, 'done'))
    as c (name, position, stage)
  where not exists (select 1 from public.task_columns t where t.org_id = target_org);
$$;
revoke all on function public.seed_task_columns(uuid) from public, anon, authenticated;

select public.seed_task_columns(o.id) from public.organizations o;

create or replace function public.seed_task_columns_of_new_firm()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.seed_task_columns(new.id);
  return new;
end;
$$;
revoke all on function public.seed_task_columns_of_new_firm() from public, anon, authenticated;
create trigger seed_task_columns after insert on public.organizations
  for each row execute function public.seed_task_columns_of_new_firm();

/** The firm's first open column of a stage, or its first column at all. Internal. */
create or replace function public.task_column_of(target_org uuid, target_stage text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select c.id from public.task_columns c
  where c.org_id = target_org and c.archived_at is null
  order by (c.stage = target_stage) desc,
    -- Short of the stage, the nearest stage along the way.
    abs(array_position(array['todo', 'doing', 'review', 'done'], c.stage)
        - array_position(array['todo', 'doing', 'review', 'done'], target_stage)),
    c.position, c.id
  limit 1;
$$;
revoke all on function public.task_column_of(uuid, text) from public, anon, authenticated;

-- ---------- The firm's procedures ----------

create table public.pops (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  -- What pulls it: a confirmed deadline of one of its acts, a case opened, an admission, an exit, or a person.
  trigger text not null,
  acts text[] not null default '{}',
  -- Its tasks, in order: {title, offset ('D+2u'), who, function?, user?, one_work?, checklist[], after?}.
  steps jsonb not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archive_reason text,
  unique (id, org_id),
  constraint pops_name_check check (name = btrim(name) and char_length(name) between 2 and 80 and name !~ '[[:cntrl:]]'),
  constraint pops_trigger_check check (trigger in ('deadline', 'case_opened', 'admission', 'exit', 'manual')),
  constraint pops_acts_check check ((trigger = 'deadline') = (cardinality(acts) > 0)),
  constraint pops_steps_check check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 30),
  constraint pops_archive_check check ((archived_at is null) = (archive_reason is null))
);
create index pops_org_idx on public.pops (org_id) where archived_at is null;

alter table public.pops enable row level security;
revoke all on table public.pops from public, anon, authenticated;
create policy "pops_select_member" on public.pops
  for select to authenticated using (public.is_org_member(org_id));
grant select on table public.pops to authenticated;
create trigger guard_impersonation_pops after insert or update or delete on public.pops
  for each statement execute function public.guard_impersonation_readonly();

-- Each time a POP was applied, or a person said no POP to a deadline.
create table public.pop_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  pop_id uuid,
  trigger text not null,
  status text not null,
  case_id uuid,
  deadline_id uuid references public.deadlines (id) on delete cascade,
  -- Whom an admission or an exit is of (front L, 0322).
  subject_user_id uuid references public.profiles (id) on delete set null,
  subject_label text,
  starts_on date,
  ends_on date,
  -- Who applied it; none when ONE did.
  applied_by uuid references public.profiles (id) on delete set null,
  applied_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (pop_id, org_id) references public.pops (id, org_id) on delete set null (pop_id),
  foreign key (case_id, org_id) references public.cases (id, org_id) on delete cascade,
  constraint pop_runs_trigger_check check (trigger in ('deadline', 'case_opened', 'admission', 'exit', 'manual')),
  constraint pop_runs_status_check check (status in ('applied', 'declined')),
  constraint pop_runs_declined_check check (status = 'applied' or (trigger = 'deadline' and deadline_id is not null)),
  constraint pop_runs_label_check check (subject_label is null or char_length(subject_label) between 2 and 120)
);
-- One answer to each deadline, and the client's onboarding once per case.
create unique index pop_runs_deadline_idx on public.pop_runs (deadline_id) where deadline_id is not null;
create unique index pop_runs_case_opened_idx on public.pop_runs (case_id) where trigger = 'case_opened';
create index pop_runs_case_idx on public.pop_runs (case_id) where case_id is not null;

alter table public.pop_runs enable row level security;
revoke all on table public.pop_runs from public, anon, authenticated;
create policy "pop_runs_select_member" on public.pop_runs
  for select to authenticated using (public.is_org_member(org_id));
grant select on table public.pop_runs to authenticated;
create trigger guard_impersonation_pop_runs after insert or update or delete on public.pop_runs
  for each statement execute function public.guard_impersonation_readonly();

-- ---------- The tasks ----------

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  title text not null,
  notes text,
  column_id uuid not null,
  position double precision not null default 0,
  -- Whose it is: a person of the firm, or ONE's own work (`one_work`), or nobody yet.
  owner_id uuid references public.profiles (id) on delete set null,
  by_one boolean not null default false,
  one_work text,
  due_on date,
  -- Where it came from.
  origin text not null,
  case_id uuid,
  conversation_id uuid references public.wa_conversations (id) on delete set null,
  -- The funnel's opportunity: its table joins with the funnel (M7, item E), and its key then.
  opportunity_id uuid,
  opportunity_label text,
  -- The POP that made it, which of its steps, and how its day was counted.
  pop_run_id uuid,
  step_position integer,
  offset_code text,
  waits_for uuid references public.tasks (id) on delete set null,
  deadline_id uuid references public.deadlines (id) on delete set null,
  -- The step of an area's script it is (0274), once per case.
  script_key text,
  done_at timestamptz,
  done_by uuid references public.profiles (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (column_id, org_id) references public.task_columns (id, org_id),
  foreign key (case_id, org_id) references public.cases (id, org_id) on delete cascade,
  foreign key (pop_run_id, org_id) references public.pop_runs (id, org_id) on delete set null (pop_run_id),
  constraint tasks_title_check check (title = btrim(title) and char_length(title) between 2 and 160 and title !~ '[[:cntrl:]]'),
  constraint tasks_notes_check check (notes is null or char_length(notes) <= 4000),
  constraint tasks_origin_check check (
    (origin = 'case' and case_id is not null)
    or (origin = 'conversation' and conversation_id is not null)
    or (origin = 'opportunity' and opportunity_label is not null)
    or (origin = 'internal' and case_id is null)
    -- A conversation that is gone leaves its task as it was.
    or (origin = 'conversation' and conversation_id is null)
  ),
  constraint tasks_one_check check (
    (by_one = (one_work is not null)) and (one_work is null or one_work in ('piece')) and (not by_one or owner_id is null)
  ),
  constraint tasks_offset_check check (offset_code is null or offset_code ~ '^D[+-][0-9]{1,3}u?$'),
  constraint tasks_opportunity_check check (opportunity_label is null or char_length(opportunity_label) between 2 and 160),
  constraint tasks_script_check check (script_key is null or (case_id is not null and script_key ~ '^[a-z0-9_]{2,40}$')),
  constraint tasks_done_check check (done_by is null or done_at is not null)
);
create index tasks_board_idx on public.tasks (org_id, column_id, position) where done_at is null;
create index tasks_done_idx on public.tasks (org_id, done_at desc) where done_at is not null;
create index tasks_owner_idx on public.tasks (owner_id, due_on) where done_at is null;
create index tasks_case_idx on public.tasks (case_id) where case_id is not null;
create index tasks_conversation_idx on public.tasks (conversation_id) where conversation_id is not null;
create index tasks_deadline_idx on public.tasks (deadline_id) where deadline_id is not null;
create unique index tasks_script_idx on public.tasks (case_id, script_key) where script_key is not null;

create table public.task_checklist_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  task_id uuid not null,
  position integer not null,
  text text not null,
  done_at timestamptz,
  done_by uuid references public.profiles (id) on delete set null,
  foreign key (task_id, org_id) references public.tasks (id, org_id) on delete cascade,
  constraint task_checklist_text_check check (text = btrim(text) and char_length(text) between 1 and 200 and text !~ '[[:cntrl:]]'),
  constraint task_checklist_done_check check (done_by is null or done_at is not null)
);
create index task_checklist_task_idx on public.task_checklist_items (task_id, position);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  task_id uuid not null,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null,
  mentions uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  foreign key (task_id, org_id) references public.tasks (id, org_id) on delete cascade,
  constraint task_comments_body_check check (char_length(btrim(body)) between 1 and 2000)
);
create index task_comments_task_idx on public.task_comments (task_id, created_at);

-- What happened to a task, for its history: created, passed to another person, moved, done.
create table public.task_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  task_id uuid not null,
  at timestamptz not null default now(),
  actor_id uuid references public.profiles (id) on delete set null,
  kind text not null,
  data jsonb not null default '{}',
  foreign key (task_id, org_id) references public.tasks (id, org_id) on delete cascade,
  constraint task_events_kind_check check (kind in ('created', 'owner', 'moved', 'done', 'reopened', 'due', 'edited', 'one'))
);
create index task_events_task_idx on public.task_events (task_id, at);

do $$
declare
  t text;
begin
  foreach t in array array['tasks', 'task_checklist_items', 'task_comments', 'task_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('create policy "%s_select_member" on public.%I for select to authenticated using (public.is_org_member(org_id))', t, t);
    execute format('grant select on table public.%I to authenticated', t);
    execute format('create trigger guard_impersonation_%s after insert or update or delete on public.%I '
      'for each statement execute function public.guard_impersonation_readonly()', t, t);
  end loop;
end;
$$;

-- ---------- Who a step is of ----------

/** Who of the firm has the fewest open tasks, among those of a function. Internal. */
create or replace function public.least_loaded_member(target_org uuid, target_function public.firm_function)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.user_id from public.memberships m
  where m.org_id = target_org and m.firm_function = target_function
  order by (select count(*) from public.tasks t where t.owner_id = m.user_id and t.org_id = target_org and t.done_at is null),
    m.created_at, m.user_id
  limit 1;
$$;
revoke all on function public.least_loaded_member(uuid, public.firm_function) from public, anon, authenticated;

/**
 * Whether ONE writes the piece of a deadline (0189): the deadline came from a publication of the case, and a kind of
 * piece answers its act. Then the publication's reading asks ONE for that piece, as the firm lets ONE start pieces.
 * Internal.
 */
create or replace function public.one_writes_piece_of(target_deadline uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.deadlines d
    where d.id = target_deadline and d.publication_id is not null and d.case_id is not null
      and exists (select 1 from public.piece_kinds k where d.act is not null and (k.act_juizado = d.act or k.act_comum = d.act))
  );
$$;
revoke all on function public.one_writes_piece_of(uuid) from public, anon, authenticated;

/**
 * Who a POP's step is of, as the POP says and the case stands (0320): `{owner, by_one, one_work}`. Who cares for the
 * case, the lawyer of the lawsuit (the first the deadline's agenda names, then who cares for the case), the member of
 * a function with the fewest open tasks (who cares for the case first, when they have it), a person who is still of
 * the firm, who applies it, or ONE for the piece of a deadline ONE writes (`one_writes_piece_of`), else who cares for
 * the case; failing all, who applies it (none when ONE applies it). Internal.
 */
create or replace function public.pop_step_owner(
  target_org uuid, target_step jsonb, target_case uuid, target_deadline uuid, target_applier uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  who text := target_step ->> 'who';
  responsible uuid;
  chosen uuid;
  wanted text := target_step ->> 'function';
begin
  if target_case is not null then
    select c.responsible_id into responsible from public.cases c
    where c.id = target_case and c.org_id = target_org
      and exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = c.responsible_id);
  end if;
  if who = 'one' and target_step ->> 'one_work' = 'piece' and target_deadline is not null
     and public.one_writes_piece_of(target_deadline) then
    return jsonb_build_object('owner', null, 'by_one', true, 'one_work', 'piece');
  end if;
  chosen := case who
    when 'responsible' then responsible
    when 'case_lawyer' then coalesce(
      (select p from unnest(case when target_deadline is not null then public.agenda_deadline_people(target_deadline) end) p
       where exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = p) limit 1),
      responsible)
    when 'function' then case
      when wanted in ('socio', 'advogado', 'controladoria', 'atendimento') then coalesce(
        (select responsible where exists (
           select 1 from public.memberships m
           where m.org_id = target_org and m.user_id = responsible and m.firm_function = wanted::public.firm_function)),
        public.least_loaded_member(target_org, wanted::public.firm_function))
      end
    when 'person' then (
      select m.user_id from public.memberships m
      where m.org_id = target_org and m.user_id::text = target_step ->> 'user')
    when 'applier' then target_applier
    else responsible
  end;
  return jsonb_build_object('owner', coalesce(chosen, responsible, target_applier), 'by_one', false, 'one_work', null);
end;
$$;
revoke all on function public.pop_step_owner(uuid, jsonb, uuid, uuid, uuid) from public, anon, authenticated;

-- ---------- What a POP may say ----------

/** The reason a POP's steps are not ones it may hold, or null. Internal. */
create or replace function public.pop_steps_problem(target_org uuid, target_steps jsonb)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  step jsonb;
  item jsonb;
  index integer := 0;
  count_steps integer;
begin
  if target_steps is null or jsonb_typeof(target_steps) <> 'array' then
    return 'invalid_steps';
  end if;
  count_steps := jsonb_array_length(target_steps);
  if count_steps not between 1 and 30 then
    return 'invalid_steps';
  end if;
  for step in select value from jsonb_array_elements(target_steps) loop
    index := index + 1;
    if jsonb_typeof(step) <> 'object' then
      return 'invalid_step';
    end if;
    if coalesce(char_length(btrim(step ->> 'title')), 0) not between 2 and 160 or (step ->> 'title') ~ '[[:cntrl:]]' then
      return 'invalid_step';
    end if;
    if coalesce(step ->> 'offset', '') !~ '^D[+-][0-9]{1,3}u?$' then
      return 'invalid_step';
    end if;
    if (regexp_match(step ->> 'offset', '^D[+-]([0-9]{1,3})'))[1]::integer > 365 then
      return 'invalid_step';
    end if;
    if coalesce(step ->> 'who', '') not in ('responsible', 'case_lawyer', 'function', 'person', 'applier', 'one') then
      return 'invalid_step';
    end if;
    if step ->> 'who' = 'function' and coalesce(step ->> 'function', '') not in ('socio', 'advogado', 'controladoria', 'atendimento') then
      return 'invalid_step';
    end if;
    if step ->> 'who' = 'person' and not exists (
      select 1 from public.memberships m where m.org_id = target_org and m.user_id::text = step ->> 'user'
    ) then
      return 'invalid_person';
    end if;
    if step ->> 'who' = 'one' and coalesce(step ->> 'one_work', '') <> 'piece' then
      return 'invalid_step';
    end if;
    if step ? 'checklist' then
      if jsonb_typeof(step -> 'checklist') <> 'array' or jsonb_array_length(step -> 'checklist') > 20 then
        return 'invalid_step';
      end if;
      for item in select value from jsonb_array_elements(step -> 'checklist') loop
        if jsonb_typeof(item) <> 'string' or char_length(btrim(item #>> '{}')) not between 1 and 200 then
          return 'invalid_step';
        end if;
      end loop;
    end if;
    if step ->> 'after' is not null then
      if (step ->> 'after') !~ '^[0-9]{1,2}$' then
        return 'invalid_step';
      end if;
      if (step ->> 'after')::integer not between 1 and index - 1 then
        return 'invalid_step';
      end if;
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function public.pop_steps_problem(uuid, jsonb) from public, anon, authenticated;

/**
 * Somebody who decides for the firm, or of the controladoria, writes a POP (0320): a new one, or a change of one, which
 * never changes the tasks it already made. A deadline's POP names its acts, and an act has one POP in force; a case
 * opened, an admission and an exit have one each.
 */
create or replace function public.save_pop(
  target_org uuid, target_pop uuid, target_name text, target_trigger text, target_acts text[], target_steps jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  label text := nullif(btrim(regexp_replace(coalesce(target_name, ''), '\s+', ' ', 'g')), '');
  v_acts text[] := coalesce((select array_agg(distinct a order by a) from unnest(coalesce(target_acts, '{}')) a where a <> ''), '{}');
  problem text;
  existing public.pops%rowtype;
  saved uuid;
  clash text;
begin
  if caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  if not public.is_org_member(target_org) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not (public.decides_for_firm(target_org)
          or public.has_firm_function(target_org, array['controladoria']::public.firm_function[])) then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  if label is null or char_length(label) not between 2 and 80 then
    return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'name');
  end if;
  if coalesce(target_trigger, '') not in ('deadline', 'case_opened', 'admission', 'exit', 'manual') then
    return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'trigger');
  end if;
  if target_trigger = 'deadline' then
    if cardinality(v_acts) = 0 or exists (select 1 from unnest(v_acts) a where not exists (select 1 from public.deadline_acts d where d.slug = a)) then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'acts');
    end if;
  else
    v_acts := '{}';
  end if;
  problem := public.pop_steps_problem(target_org, target_steps);
  if problem is not null then
    return jsonb_build_object('ok', false, 'code', problem, 'field', 'steps');
  end if;
  if target_pop is not null then
    select * into existing from public.pops p where p.id = target_pop and p.org_id = target_org and p.archived_at is null for update;
    if existing.id is null then
      return jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
  end if;
  -- One POP in force for each act, and for each other event but the hand.
  select p.name into clash from public.pops p
  where p.org_id = target_org and p.archived_at is null and p.id is distinct from target_pop
    and ((target_trigger = 'deadline' and p.trigger = 'deadline' and p.acts && v_acts)
         or (target_trigger in ('case_opened', 'admission', 'exit') and p.trigger = target_trigger))
  limit 1;
  if clash is not null then
    return jsonb_build_object('ok', false, 'code', 'pop_in_force', 'field', 'trigger', 'other', clash);
  end if;
  if existing.id is null then
    insert into public.pops (org_id, name, trigger, acts, steps, created_by)
    values (target_org, label, target_trigger, v_acts, target_steps, caller)
    returning id into saved;
  else
    update public.pops set name = label, trigger = target_trigger, acts = v_acts, steps = target_steps, updated_at = now()
    where id = existing.id;
    saved := existing.id;
  end if;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (target_org, caller, case when existing.id is null then 'pop.created' else 'pop.changed' end, 'pop', saved::text,
          jsonb_build_object('trigger', target_trigger, 'steps', jsonb_array_length(target_steps)));
  return jsonb_build_object('ok', true, 'code', 'saved', 'id', saved);
end;
$$;
revoke all on function public.save_pop(uuid, uuid, text, text, text[], jsonb) from public, anon;
grant execute on function public.save_pop(uuid, uuid, text, text, text[], jsonb) to authenticated;

/**
 * A POP leaves use (0320): archived with its reason when a run used it, deleted otherwise. The tasks it made stay.
 */
create or replace function public.archive_pop(target_pop uuid, target_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  pop_row public.pops%rowtype;
  why text := nullif(btrim(coalesce(target_reason, '')), '');
begin
  if caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  select * into pop_row from public.pops p where p.id = target_pop for update;
  if pop_row.id is null or not public.is_org_member(pop_row.org_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not (public.decides_for_firm(pop_row.org_id)
          or public.has_firm_function(pop_row.org_id, array['controladoria']::public.firm_function[])) then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  if exists (select 1 from public.pop_runs r where r.pop_id = pop_row.id) then
    if why is null or char_length(why) not between 3 and 300 then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'reason');
    end if;
    update public.pops set archived_at = now(), archive_reason = why where id = pop_row.id;
    insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
    values (pop_row.org_id, caller, 'pop.archived', 'pop', pop_row.id::text, jsonb_build_object('reason', why));
    return jsonb_build_object('ok', true, 'code', 'archived');
  end if;
  delete from public.pops where id = pop_row.id;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id)
  values (pop_row.org_id, caller, 'pop.deleted', 'pop', pop_row.id::text);
  return jsonb_build_object('ok', true, 'code', 'deleted');
end;
$$;
revoke all on function public.archive_pop(uuid, text) from public, anon;
grant execute on function public.archive_pop(uuid, text) to authenticated;

/** The firm's POPs and the acts of the deadlines, for its page (0320). */
create or replace function public.firm_pops(target_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when auth.uid() is null or not public.is_org_member(target_org) then null else jsonb_build_object(
    'pops', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'trigger', p.trigger, 'acts', to_jsonb(p.acts), 'steps', p.steps,
        'archived_at', p.archived_at, 'archive_reason', p.archive_reason, 'updated_at', p.updated_at,
        'runs', (select count(*) from public.pop_runs r where r.pop_id = p.id and r.status = 'applied'),
        'cases', (select count(distinct r.case_id) from public.pop_runs r where r.pop_id = p.id and r.status = 'applied')
      ) order by p.archived_at nulls first, p.name, p.id)
      from public.pops p where p.org_id = target_org
    ), '[]'::jsonb),
    'acts', coalesce((
      select jsonb_agg(jsonb_build_object('slug', a.slug, 'name', a.name) order by a.position, a.slug)
      from public.deadline_acts a where coalesce(a.active, true)
    ), '[]'::jsonb),
    'can_edit', public.decides_for_firm(target_org)
      or public.has_firm_function(target_org, array['controladoria']::public.firm_function[])
  ) end;
$$;
revoke all on function public.firm_pops(uuid) from public, anon;
grant execute on function public.firm_pops(uuid) to authenticated;

-- ---------- Applying a POP ----------

/**
 * Makes a run's tasks (0320), from the POP's steps and the days the backend counted for each (`target_days`, one per
 * step, 'YYYY-MM-DD' or null). Internal: `apply_pop` and `apply_pop_by_one` call it.
 */
create or replace function public.make_pop_tasks(
  target_run uuid, target_pop public.pops, target_days jsonb, target_case uuid, target_deadline uuid,
  target_applier uuid, target_origin text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  step jsonb;
  index integer := 0;
  owner jsonb;
  made uuid[] := '{}';
  task_id uuid;
  todo uuid := public.task_column_of(target_pop.org_id, 'todo');
  due date;
  base double precision := coalesce((select max(t.position) from public.tasks t where t.org_id = target_pop.org_id), 0);
begin
  for step in select value from jsonb_array_elements(target_pop.steps) loop
    index := index + 1;
    owner := public.pop_step_owner(target_pop.org_id, step, target_case, target_deadline, target_applier);
    due := nullif(target_days ->> (index - 1), '')::date;
    insert into public.tasks (
      org_id, title, column_id, position, owner_id, by_one, one_work, due_on, origin, case_id, pop_run_id,
      step_position, offset_code, deadline_id, waits_for, created_by
    ) values (
      target_pop.org_id, btrim(step ->> 'title'), todo, base + index, (owner ->> 'owner')::uuid,
      (owner ->> 'by_one')::boolean, owner ->> 'one_work', due, target_origin, target_case, target_run,
      index, step ->> 'offset', target_deadline,
      case when step ->> 'after' is not null then made[(step ->> 'after')::integer] end,
      target_applier
    ) returning id into task_id;
    made := made || task_id;
    insert into public.task_checklist_items (org_id, task_id, position, text)
    select target_pop.org_id, task_id, c.ordinality, btrim(c.value #>> '{}')
    from jsonb_array_elements(coalesce(step -> 'checklist', '[]'::jsonb)) with ordinality as c (value, ordinality);
    insert into public.task_events (org_id, task_id, actor_id, kind, data)
    values (target_pop.org_id, task_id, target_applier, 'created',
            jsonb_build_object('pop', target_pop.name, 'run', target_run, 'step', index));
    if (owner ->> 'by_one')::boolean then
      perform public.task_follow_piece(task_id);
    end if;
  end loop;
  return index;
end;
$$;
revoke all on function public.make_pop_tasks(uuid, public.pops, jsonb, uuid, uuid, uuid, text) from public, anon, authenticated;

/**
 * A person applies a POP (0320): to a confirmed deadline (the one its act names, or another the firm chose), to a case
 * or by hand. The days come counted by the backend from the rule (`popTaskDay`), one per step; the database decides
 * who each step is of. A deadline takes one answer: a POP applied, or none (`decline_deadline_pop`).
 */
create or replace function public.apply_pop(
  target_org uuid, target_pop uuid, target_case uuid, target_deadline uuid, target_days jsonb,
  target_starts_on date, target_ends_on date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  pop public.pops%rowtype;
  deadline public.deadlines%rowtype;
  case_row public.cases%rowtype;
  run_id uuid;
  made integer;
  trigger_kind text;
begin
  if caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  if not public.is_org_member(target_org) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into pop from public.pops p where p.id = target_pop and p.org_id = target_org and p.archived_at is null;
  if pop.id is null then
    return jsonb_build_object('ok', false, 'code', 'pop_not_found');
  end if;
  if pop.trigger in ('admission', 'exit') then
    return jsonb_build_object('ok', false, 'code', 'pop_of_team');
  end if;
  if target_days is null or jsonb_typeof(target_days) <> 'array' or jsonb_array_length(target_days) <> jsonb_array_length(pop.steps)
     or exists (select 1 from jsonb_array_elements(target_days) d
                where jsonb_typeof(d) not in ('string', 'null')
                   or (jsonb_typeof(d) = 'string' and (d #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')) then
    return jsonb_build_object('ok', false, 'code', 'invalid_days');
  end if;
  if target_deadline is not null then
    select * into deadline from public.deadlines d where d.id = target_deadline and d.org_id = target_org for update;
    if deadline.id is null then
      return jsonb_build_object('ok', false, 'code', 'deadline_not_found');
    end if;
    if deadline.status <> 'confirmed' then
      return jsonb_build_object('ok', false, 'code', 'deadline_not_confirmed');
    end if;
    if exists (select 1 from public.pop_runs r where r.deadline_id = deadline.id) then
      return jsonb_build_object('ok', false, 'code', 'already_answered');
    end if;
  end if;
  if coalesce(target_case, deadline.case_id) is not null then
    select * into case_row from public.cases c where c.id = coalesce(target_case, deadline.case_id) and c.org_id = target_org;
    if case_row.id is null then
      return jsonb_build_object('ok', false, 'code', 'case_not_found');
    end if;
  end if;
  trigger_kind := case when deadline.id is not null then 'deadline' else 'manual' end;
  insert into public.pop_runs (org_id, pop_id, trigger, status, case_id, deadline_id, starts_on, ends_on, applied_by)
  values (target_org, pop.id, trigger_kind, 'applied', case_row.id, deadline.id, target_starts_on, target_ends_on, caller)
  returning id into run_id;
  made := public.make_pop_tasks(run_id, pop, target_days, case_row.id, deadline.id, caller,
    case when case_row.id is null then 'internal' else 'case' end);
  if case_row.id is not null then
    perform public.record_case_event(target_org, case_row.id, 'pop.applied', 'person',
      jsonb_build_object('pop', pop.name, 'tasks', made));
  end if;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (target_org, caller, 'pop.applied', 'pop_run', run_id::text,
          jsonb_build_object('pop', pop.id, 'case', case_row.id, 'deadline', deadline.id, 'tasks', made));
  return jsonb_build_object('ok', true, 'code', 'applied', 'run', run_id, 'tasks', made);
end;
$$;
revoke all on function public.apply_pop(uuid, uuid, uuid, uuid, jsonb, date, date) from public, anon;
grant execute on function public.apply_pop(uuid, uuid, uuid, uuid, jsonb, date, date) to authenticated;

/** A person says a confirmed deadline takes no POP (0320): the proposal leaves the deadline. */
create or replace function public.decline_deadline_pop(target_deadline uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  deadline public.deadlines%rowtype;
begin
  if caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  select * into deadline from public.deadlines d where d.id = target_deadline for update;
  if deadline.id is null or not public.is_org_member(deadline.org_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if exists (select 1 from public.pop_runs r where r.deadline_id = deadline.id) then
    return jsonb_build_object('ok', false, 'code', 'already_answered');
  end if;
  insert into public.pop_runs (org_id, pop_id, trigger, status, case_id, deadline_id, applied_by)
  values (deadline.org_id, null, 'deadline', 'declined', deadline.case_id, deadline.id, caller);
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id)
  values (deadline.org_id, caller, 'pop.declined', 'deadline', deadline.id::text);
  return jsonb_build_object('ok', true, 'code', 'declined');
end;
$$;
revoke all on function public.decline_deadline_pop(uuid) from public, anon;
grant execute on function public.decline_deadline_pop(uuid) to authenticated;

/**
 * What ONE proposes on confirmed deadlines (0320): for each one not answered yet, the POP in force of its act, the
 * event's days, the case's place and the court's calendar (for the backend to count the days by the rule), and who
 * each step is of. A deadline whose act has no POP in force has none.
 */
create or replace function public.deadline_pop_proposals(target_org uuid, target_deadlines uuid[])
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when auth.uid() is null or not public.is_org_member(target_org) then null else coalesce((
    select jsonb_agg(jsonb_build_object(
      'deadline_id', d.id,
      'case_id', d.case_id,
      'starts_on', coalesce(d.trigger_on, d.starts_on),
      'ends_on', d.due_on,
      'pop', jsonb_build_object('id', p.id, 'name', p.name, 'steps', p.steps),
      'owners', (
        select jsonb_agg(public.pop_step_owner(target_org, s.value, d.case_id, d.id, auth.uid())
          || jsonb_build_object('name', (select nullif(btrim(pr.display_name), '') from public.profiles pr
                                         where pr.id = (public.pop_step_owner(target_org, s.value, d.case_id, d.id, auth.uid()) ->> 'owner')::uuid))
          order by s.ordinality)
        from jsonb_array_elements(p.steps) with ordinality as s (value, ordinality)
      ),
      'court', coalesce(l.court, d.court),
      'place', jsonb_build_object('proceeding_kind', l.kind, 'system', l.system, 'comarca', l.comarca)
    ) || public.court_calendar(coalesce(l.court, d.court), extract(year from coalesce(d.trigger_on, d.starts_on, current_date))::integer)
    order by d.due_on, d.id)
    from public.deadlines d
    join lateral (
      select p.* from public.pops p
      where p.org_id = d.org_id and p.archived_at is null and p.trigger = 'deadline' and d.act = any (p.acts)
      order by p.updated_at desc limit 1
    ) p on true
    left join public.proceedings l on l.id = d.proceeding_id
    where d.org_id = target_org and d.id = any (coalesce(target_deadlines, '{}')) and d.status = 'confirmed'
      and d.due_on is not null and d.due_on >= current_date
      and not exists (select 1 from public.pop_runs r where r.deadline_id = d.id)
  ), '[]'::jsonb) end;
$$;
revoke all on function public.deadline_pop_proposals(uuid, uuid[]) from public, anon;
grant execute on function public.deadline_pop_proposals(uuid, uuid[]) to authenticated;

/**
 * Where a POP applied to a case counts its working days (0320): the case's latest lawsuit's court and place, and that
 * court's calendar from a year; none for a case with no lawsuit (weekends and national holidays only). A member of the
 * case's firm, or the backend.
 */
create or replace function public.case_pop_place(target_case uuid, target_year integer)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when c.id is null then null
    when auth.role() is distinct from 'service_role' and (auth.uid() is null or not public.is_org_member(c.org_id)) then null
    else jsonb_build_object(
      'court', l.court,
      'place', case when l.id is null then null
               else jsonb_build_object('proceeding_kind', l.kind, 'system', l.system, 'comarca', l.comarca) end
    ) || case when l.court is null then jsonb_build_object('years', '[]'::jsonb, 'days_off', '[]'::jsonb)
              else public.court_calendar(l.court, coalesce(target_year, extract(year from current_date)::integer)) end
  end
  from (select 1) one
  left join public.cases c on c.id = target_case
  left join lateral (
    select p.* from public.proceedings p where p.case_id = c.id order by p.filed_at desc nulls last, p.created_at desc limit 1
  ) l on true;
$$;
revoke all on function public.case_pop_place(uuid, integer) from public, anon;
grant execute on function public.case_pop_place(uuid, integer) to authenticated, service_role;

/**
 * The cases whose client's onboarding ONE owes (0320): opened after the firm's POP of a case opened was written (never
 * an older case), not closed, and with no run of it yet. The backend counts the days and applies it
 * (`apply_pop_by_one`). For the backend.
 */
create or replace function public.pop_case_openings_due(target_limit integer default 50)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(x order by x ->> 'opened_at'), '[]'::jsonb) from (
    select jsonb_build_object(
      'org_id', c.org_id, 'case_id', c.id, 'pop_id', p.id, 'steps', p.steps,
      'opened_at', c.created_at, 'opened_on', (c.created_at at time zone 'America/Sao_Paulo')::date
    ) as x
    from public.cases c
    join lateral (
      select p.* from public.pops p
      where p.org_id = c.org_id and p.archived_at is null and p.trigger = 'case_opened'
      order by p.updated_at desc limit 1
    ) p on true
    where c.created_at >= p.created_at and c.closed_at is null
      and not exists (select 1 from public.pop_runs r where r.case_id = c.id and r.trigger = 'case_opened')
    order by c.created_at
    limit greatest(least(coalesce(target_limit, 50), 200), 1)
  ) owed;
$$;
revoke all on function public.pop_case_openings_due(integer) from public, anon, authenticated;
grant execute on function public.pop_case_openings_due(integer) to service_role;

/** ONE applies the firm's POP of a case opened (0320), once per case; the days counted by the backend. For the backend. */
create or replace function public.apply_pop_by_one(target_case uuid, target_pop uuid, target_days jsonb, target_on date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  case_row public.cases%rowtype;
  pop public.pops%rowtype;
  run_id uuid;
  made integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into case_row from public.cases c where c.id = target_case for update;
  if case_row.id is null then
    return jsonb_build_object('ok', false, 'code', 'case_not_found');
  end if;
  select * into pop from public.pops p
  where p.id = target_pop and p.org_id = case_row.org_id and p.archived_at is null and p.trigger = 'case_opened';
  if pop.id is null then
    return jsonb_build_object('ok', false, 'code', 'pop_not_found');
  end if;
  if target_days is null or jsonb_typeof(target_days) <> 'array' or jsonb_array_length(target_days) <> jsonb_array_length(pop.steps) then
    return jsonb_build_object('ok', false, 'code', 'invalid_days');
  end if;
  insert into public.pop_runs (org_id, pop_id, trigger, status, case_id, starts_on, ends_on, applied_by)
  values (case_row.org_id, pop.id, 'case_opened', 'applied', case_row.id, target_on, target_on, null)
  on conflict do nothing
  returning id into run_id;
  if run_id is null then
    return jsonb_build_object('ok', true, 'code', 'already_applied');
  end if;
  made := public.make_pop_tasks(run_id, pop, target_days, case_row.id, null, null, 'case');
  perform public.record_case_event(case_row.org_id, case_row.id, 'pop.applied', 'system',
    jsonb_build_object('pop', pop.name, 'tasks', made));
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (case_row.org_id, null, 'pop.applied_by_one', 'pop_run', run_id::text,
          jsonb_build_object('pop', pop.id, 'case', case_row.id, 'tasks', made));
  return jsonb_build_object('ok', true, 'code', 'applied', 'run', run_id, 'tasks', made);
end;
$$;
revoke all on function public.apply_pop_by_one(uuid, uuid, jsonb, date) from public, anon, authenticated;
grant execute on function public.apply_pop_by_one(uuid, uuid, jsonb, date) to service_role;

-- ---------- ONE's own task follows its work ----------

/**
 * Where ONE's task of writing a deadline's piece stands (0320), by the piece of that deadline's publication in the
 * case: none yet, the task waits in the first column; being written, it is doing; written (to review, approved,
 * issued), it is done; failed or given up, it goes back to the first column for a person to see. Internal.
 */
create or replace function public.task_follow_piece(target_task uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  task public.tasks%rowtype;
  piece_status text;
  stage text;
  next_column uuid;
begin
  select * into task from public.tasks t where t.id = target_task and t.by_one and t.one_work = 'piece' for update;
  if task.id is null then
    return;
  end if;
  select dr.status into piece_status from public.case_drafts dr
  join public.deadlines d on d.id = task.deadline_id
  where dr.case_id = task.case_id and dr.piece_kind <> 'inicial'
    and d.publication_id is not null and dr.publication_id = d.publication_id
  order by dr.requested_at desc, dr.id desc limit 1;
  stage := case
    when piece_status = 'generating' then 'doing'
    when piece_status in ('proposed', 'approved', 'issued') then 'done'
    else 'todo'
  end;
  next_column := public.task_column_of(task.org_id, stage);
  if next_column is distinct from task.column_id then
    update public.tasks set
      column_id = next_column,
      done_at = case when stage = 'done' then coalesce(done_at, now()) end,
      done_by = null,
      updated_at = now()
    where id = task.id;
    insert into public.task_events (org_id, task_id, actor_id, kind, data)
    values (task.org_id, task.id, null, 'one', jsonb_build_object('stage', stage, 'piece', piece_status));
  end if;
end;
$$;
revoke all on function public.task_follow_piece(uuid) from public, anon, authenticated;

create or replace function public.tasks_follow_pieces()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.piece_kind is distinct from 'inicial' and new.publication_id is not null then
    perform public.task_follow_piece(t.id)
    from public.tasks t
    join public.deadlines d on d.id = t.deadline_id
    where t.case_id = new.case_id and t.by_one and t.one_work = 'piece' and d.publication_id = new.publication_id;
  end if;
  return new;
end;
$$;
revoke all on function public.tasks_follow_pieces() from public, anon, authenticated;
create trigger tasks_follow_pieces after insert or update of status on public.case_drafts
  for each row execute function public.tasks_follow_pieces();

-- ---------- A person's work on a task ----------

/** Whether a person is of a firm. Internal. */
create or replace function public.is_member_of(target_org uuid, target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = target_user);
$$;
revoke all on function public.is_member_of(uuid, uuid) from public, anon, authenticated;

/**
 * Somebody of the firm writes a task (0320): a new one, or a change of its title, notes, owner, day or column. A new
 * one says where it came from (a case, a conversation, an opportunity of the funnel, or none) and may bring its
 * checklist. ONE's own task is never changed by hand but for its notes.
 */
create or replace function public.save_task(target_org uuid, target_task uuid, target_fields jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  existing public.tasks%rowtype;
  fields jsonb := coalesce(target_fields, '{}'::jsonb);
  label text := nullif(btrim(regexp_replace(coalesce(fields ->> 'title', ''), '\s+', ' ', 'g')), '');
  v_notes text := nullif(btrim(coalesce(fields ->> 'notes', '')), '');
  v_owner uuid;
  v_due date;
  v_column uuid;
  v_origin text := coalesce(fields ->> 'origin', 'internal');
  v_case uuid;
  v_conversation uuid;
  saved uuid;
  item jsonb;
  position_ integer := 0;
begin
  if caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  if not public.is_org_member(target_org) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if target_task is not null then
    select * into existing from public.tasks t where t.id = target_task and t.org_id = target_org for update;
    if existing.id is null then
      return jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
    if existing.by_one and (fields - 'notes') <> '{}'::jsonb then
      return jsonb_build_object('ok', false, 'code', 'one_moves');
    end if;
  end if;
  if (existing.id is null or fields ? 'title') and (label is null or char_length(label) not between 2 and 160 or label ~ '[[:cntrl:]]') then
    return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'title');
  end if;
  if v_notes is not null and char_length(v_notes) > 4000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'notes');
  end if;
  if fields ? 'owner_id' and fields ->> 'owner_id' is not null then
    v_owner := (fields ->> 'owner_id')::uuid;
    if not public.is_member_of(target_org, v_owner) then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'owner_id');
    end if;
  end if;
  if fields ? 'due_on' and fields ->> 'due_on' is not null then
    if (fields ->> 'due_on') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'due_on');
    end if;
    v_due := (fields ->> 'due_on')::date;
    if v_due not between date '2020-01-01' and date '2100-12-31' then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'due_on');
    end if;
  end if;
  if fields ? 'column_id' then
    select c.id into v_column from public.task_columns c
    where c.id::text = fields ->> 'column_id' and c.org_id = target_org and c.archived_at is null;
    if v_column is null then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'column_id');
    end if;
  end if;

  if existing.id is null then
    if v_origin not in ('case', 'conversation', 'opportunity', 'internal') then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'origin');
    end if;
    if v_origin = 'case' then
      select c.id into v_case from public.cases c where c.id::text = fields ->> 'case_id' and c.org_id = target_org;
      if v_case is null then
        return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'case_id');
      end if;
    elsif v_origin = 'conversation' then
      select w.id into v_conversation from public.wa_conversations w
      where w.id::text = fields ->> 'conversation_id' and w.org_id = target_org;
      if v_conversation is null then
        return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'conversation_id');
      end if;
    elsif v_origin = 'opportunity' and coalesce(char_length(btrim(fields ->> 'opportunity_label')), 0) not between 2 and 160 then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'opportunity_label');
    end if;
    if fields ? 'checklist' and (jsonb_typeof(fields -> 'checklist') <> 'array' or jsonb_array_length(fields -> 'checklist') > 30) then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'checklist');
    end if;
    insert into public.tasks (
      org_id, title, notes, column_id, position, owner_id, due_on, origin, case_id, conversation_id,
      opportunity_id, opportunity_label, created_by
    ) values (
      target_org, label, v_notes, coalesce(v_column, public.task_column_of(target_org, 'todo')),
      coalesce((select max(t.position) from public.tasks t where t.org_id = target_org), 0) + 1,
      case when fields ? 'owner_id' then v_owner else caller end, v_due, v_origin, v_case, v_conversation,
      case when v_origin = 'opportunity' and (fields ->> 'opportunity_id') ~ '^[0-9a-f-]{36}$' then (fields ->> 'opportunity_id')::uuid end,
      case when v_origin = 'opportunity' then btrim(fields ->> 'opportunity_label') end,
      caller
    ) returning id into saved;
    for item in select value from jsonb_array_elements(coalesce(fields -> 'checklist', '[]'::jsonb)) loop
      if jsonb_typeof(item) = 'string' and char_length(btrim(item #>> '{}')) between 1 and 200 then
        position_ := position_ + 1;
        insert into public.task_checklist_items (org_id, task_id, position, text)
        values (target_org, saved, position_, btrim(item #>> '{}'));
      end if;
    end loop;
    insert into public.task_events (org_id, task_id, actor_id, kind, data)
    values (target_org, saved, caller, 'created', jsonb_build_object('origin', v_origin));
    if v_case is not null then
      perform public.record_case_event(target_org, v_case, 'task.created', 'person', jsonb_build_object('title', label));
    end if;
    insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
    values (target_org, caller, 'task.created', 'task', saved::text, jsonb_build_object('origin', v_origin));
    return jsonb_build_object('ok', true, 'code', 'created', 'id', saved);
  end if;

  update public.tasks set
    title = case when fields ? 'title' then label else title end,
    notes = case when fields ? 'notes' then v_notes else notes end,
    owner_id = case when fields ? 'owner_id' then v_owner else owner_id end,
    due_on = case when fields ? 'due_on' then v_due else due_on end,
    updated_at = now()
  where id = existing.id;
  if fields ? 'owner_id' and v_owner is distinct from existing.owner_id then
    insert into public.task_events (org_id, task_id, actor_id, kind, data)
    values (target_org, existing.id, caller, 'owner', jsonb_build_object('from', existing.owner_id, 'to', v_owner));
  end if;
  if fields ? 'due_on' and v_due is distinct from existing.due_on then
    insert into public.task_events (org_id, task_id, actor_id, kind, data)
    values (target_org, existing.id, caller, 'due', jsonb_build_object('from', existing.due_on, 'to', v_due));
  end if;
  if fields ? 'title' and label is distinct from existing.title then
    insert into public.task_events (org_id, task_id, actor_id, kind, data)
    values (target_org, existing.id, caller, 'edited', '{}'::jsonb);
  end if;
  if v_column is not null and v_column is distinct from existing.column_id then
    perform public.move_task(existing.id, v_column, null);
  end if;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (target_org, caller, 'task.changed', 'task', existing.id::text,
          jsonb_build_object('fields', (select jsonb_agg(k) from jsonb_object_keys(fields) k)));
  return jsonb_build_object('ok', true, 'code', 'saved', 'id', existing.id);
end;
$$;
revoke all on function public.save_task(uuid, uuid, jsonb) from public, anon;
grant execute on function public.save_task(uuid, uuid, jsonb) to authenticated;

/**
 * Somebody of the firm moves a task to a column (0320), before another task of it or at its end: a column of the
 * stage `done` closes the task, any other opens it again. ONE's own task moves by itself only.
 */
create or replace function public.move_task(target_task uuid, target_column uuid, target_before uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  task public.tasks%rowtype;
  destination public.task_columns%rowtype;
  before_position double precision;
  previous_position double precision;
  new_position double precision;
begin
  if caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  select * into task from public.tasks t where t.id = target_task for update;
  if task.id is null or not public.is_org_member(task.org_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if task.by_one then
    return jsonb_build_object('ok', false, 'code', 'one_moves');
  end if;
  select * into destination from public.task_columns c
  where c.id = target_column and c.org_id = task.org_id and c.archived_at is null;
  if destination.id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'column_id');
  end if;
  if target_before is not null then
    select t.position into before_position from public.tasks t
    where t.id = target_before and t.column_id = destination.id and t.id <> task.id;
  end if;
  if before_position is not null then
    select max(t.position) into previous_position from public.tasks t
    where t.column_id = destination.id and t.position < before_position and t.id <> task.id;
    new_position := case when previous_position is null then before_position - 1 else (previous_position + before_position) / 2 end;
  else
    select coalesce(max(t.position), 0) + 1 into new_position from public.tasks t where t.column_id = destination.id and t.id <> task.id;
  end if;
  update public.tasks set
    column_id = destination.id,
    position = new_position,
    done_at = case when destination.stage = 'done' then coalesce(done_at, now()) end,
    done_by = case when destination.stage = 'done' then coalesce(done_by, caller) end,
    updated_at = now()
  where id = task.id;
  if destination.id is distinct from task.column_id then
    insert into public.task_events (org_id, task_id, actor_id, kind, data)
    values (task.org_id, task.id, caller,
      case when destination.stage = 'done' and task.done_at is null then 'done'
           when destination.stage <> 'done' and task.done_at is not null then 'reopened'
           else 'moved' end,
      jsonb_build_object('column', destination.name));
    if task.case_id is not null and destination.stage = 'done' and task.done_at is null then
      perform public.record_case_event(task.org_id, task.case_id, 'task.done', 'person', jsonb_build_object('title', task.title));
    end if;
    insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
    values (task.org_id, caller, 'task.moved', 'task', task.id::text, jsonb_build_object('column', destination.name));
  end if;
  return jsonb_build_object('ok', true, 'code', case when destination.stage = 'done' then 'done' else 'moved' end);
end;
$$;
revoke all on function public.move_task(uuid, uuid, uuid) from public, anon;
grant execute on function public.move_task(uuid, uuid, uuid) to authenticated;

/** Somebody of the firm marks a task done, or not done after all (0320): to the first column of its stage. */
create or replace function public.mark_task_done(target_task uuid, target_done boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  task public.tasks%rowtype;
begin
  select * into task from public.tasks t where t.id = target_task;
  if task.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return public.move_task(target_task, public.task_column_of(task.org_id, case when coalesce(target_done, false) then 'done' else 'todo' end), null);
end;
$$;
revoke all on function public.mark_task_done(uuid, boolean) from public, anon;
grant execute on function public.mark_task_done(uuid, boolean) to authenticated;

/** Who created a task, who it is of, or who decides for the firm takes it away (0320). ONE's own never. */
create or replace function public.delete_task(target_task uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  task public.tasks%rowtype;
begin
  if caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  select * into task from public.tasks t where t.id = target_task for update;
  if task.id is null or not public.is_org_member(task.org_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if task.by_one then
    return jsonb_build_object('ok', false, 'code', 'one_moves');
  end if;
  if not (task.created_by = caller or task.owner_id = caller or public.decides_for_firm(task.org_id)) then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  delete from public.tasks where id = task.id;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (task.org_id, caller, 'task.deleted', 'task', task.id::text, jsonb_build_object('title', task.title));
  return jsonb_build_object('ok', true, 'code', 'deleted');
end;
$$;
revoke all on function public.delete_task(uuid) from public, anon;
grant execute on function public.delete_task(uuid) to authenticated;

/** Somebody of the firm adds, ticks, renames or takes away an item of a task's checklist (0320). */
create or replace function public.save_task_checklist_item(
  target_task uuid, target_item uuid, target_text text, target_done boolean, target_remove boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  task public.tasks%rowtype;
  item public.task_checklist_items%rowtype;
  label text := nullif(btrim(regexp_replace(coalesce(target_text, ''), '\s+', ' ', 'g')), '');
  saved uuid;
begin
  if caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  select * into task from public.tasks t where t.id = target_task;
  if task.id is null or not public.is_org_member(task.org_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if target_item is not null then
    select * into item from public.task_checklist_items i where i.id = target_item and i.task_id = task.id for update;
    if item.id is null then
      return jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
    if coalesce(target_remove, false) then
      delete from public.task_checklist_items where id = item.id;
      return jsonb_build_object('ok', true, 'code', 'removed');
    end if;
    if target_text is not null and (label is null or char_length(label) > 200) then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'text');
    end if;
    update public.task_checklist_items set
      text = coalesce(label, text),
      done_at = case when target_done is null then done_at when target_done then coalesce(done_at, now()) end,
      done_by = case when target_done is null then done_by when target_done then coalesce(done_by, caller) end
    where id = item.id;
    saved := item.id;
  else
    if label is null or char_length(label) > 200 then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'text');
    end if;
    if (select count(*) from public.task_checklist_items i where i.task_id = task.id) >= 30 then
      return jsonb_build_object('ok', false, 'code', 'too_many');
    end if;
    insert into public.task_checklist_items (org_id, task_id, position, text)
    values (task.org_id, task.id, coalesce((select max(i.position) from public.task_checklist_items i where i.task_id = task.id), 0) + 1, label)
    returning id into saved;
  end if;
  update public.tasks set updated_at = now() where id = task.id;
  return jsonb_build_object('ok', true, 'code', 'saved', 'id', saved);
end;
$$;
revoke all on function public.save_task_checklist_item(uuid, uuid, text, boolean, boolean) from public, anon;
grant execute on function public.save_task_checklist_item(uuid, uuid, text, boolean, boolean) to authenticated;

/**
 * Somebody of the firm comments a task (0320), naming colleagues with @: the colleagues named who are of the firm come
 * back, for the backend to tell each by the bell.
 */
create or replace function public.add_task_comment(target_task uuid, target_body text, target_mentions uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  task public.tasks%rowtype;
  body text := btrim(coalesce(target_body, ''));
  named uuid[];
  saved uuid;
begin
  if caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  select * into task from public.tasks t where t.id = target_task;
  if task.id is null or not public.is_org_member(task.org_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if char_length(body) not between 1 and 2000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'body');
  end if;
  select coalesce(array_agg(distinct m.user_id), '{}') into named from public.memberships m
  where m.org_id = task.org_id and m.user_id = any (coalesce(target_mentions, '{}')) and m.user_id <> caller;
  insert into public.task_comments (org_id, task_id, author_id, body, mentions)
  values (task.org_id, task.id, caller, body, named)
  returning id into saved;
  update public.tasks set updated_at = now() where id = task.id;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (task.org_id, caller, 'task.commented', 'task', task.id::text, jsonb_build_object('mentions', cardinality(named)));
  return jsonb_build_object('ok', true, 'code', 'commented', 'id', saved, 'mentions', to_jsonb(named), 'title', task.title,
    'org_id', task.org_id);
end;
$$;
revoke all on function public.add_task_comment(uuid, text, uuid[]) from public, anon;
grant execute on function public.add_task_comment(uuid, text, uuid[]) to authenticated;

/**
 * Who decides for the firm writes the board's columns (0320): their names, their order and the stage of each, a
 * column taken away only when no task is in it, at least one column that closes and one that does not.
 */
create or replace function public.save_task_columns(target_org uuid, target_columns jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  entry jsonb;
  index integer := 0;
  kept uuid[] := '{}';
  saved uuid;
  label text;
begin
  if caller is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  if not public.is_org_member(target_org) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not public.decides_for_firm(target_org) then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  if target_columns is null or jsonb_typeof(target_columns) <> 'array' or jsonb_array_length(target_columns) not between 2 and 8 then
    return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'columns');
  end if;
  if not exists (select 1 from jsonb_array_elements(target_columns) c where c ->> 'stage' = 'done')
     or not exists (select 1 from jsonb_array_elements(target_columns) c where c ->> 'stage' in ('todo', 'doing', 'review')) then
    return jsonb_build_object('ok', false, 'code', 'stages_missing', 'field', 'columns');
  end if;
  for entry in select value from jsonb_array_elements(target_columns) loop
    index := index + 1;
    label := nullif(btrim(regexp_replace(coalesce(entry ->> 'name', ''), '\s+', ' ', 'g')), '');
    if label is null or char_length(label) not between 2 and 40 or coalesce(entry ->> 'stage', '') not in ('todo', 'doing', 'review', 'done') then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'columns', 'index', index);
    end if;
    saved := null;
    if entry ->> 'id' is not null then
      update public.task_columns set name = label, position = index, stage = entry ->> 'stage'
      where id::text = entry ->> 'id' and org_id = target_org and archived_at is null
      returning id into saved;
    end if;
    if saved is null then
      insert into public.task_columns (org_id, name, position, stage) values (target_org, label, index, entry ->> 'stage')
      returning id into saved;
    end if;
    kept := kept || saved;
  end loop;
  if exists (select 1 from public.tasks t join public.task_columns c on c.id = t.column_id
             where c.org_id = target_org and c.archived_at is null and not (c.id = any (kept))) then
    raise exception 'column_has_tasks' using errcode = 'P0001';
  end if;
  update public.task_columns set archived_at = now()
  where org_id = target_org and archived_at is null and not (id = any (kept));
  -- A task in a column whose stage changed follows it: done when it closes, open when it no longer does.
  update public.tasks t set
    done_at = case when c.stage = 'done' then coalesce(t.done_at, now()) end,
    done_by = case when c.stage = 'done' then t.done_by end
  from public.task_columns c
  where c.id = t.column_id and c.org_id = target_org and ((c.stage = 'done') <> (t.done_at is not null));
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (target_org, caller, 'task_columns.saved', 'organization', target_org::text, jsonb_build_object('columns', index));
  return jsonb_build_object('ok', true, 'code', 'saved');
exception
  when sqlstate 'P0001' then
    return jsonb_build_object('ok', false, 'code', 'column_has_tasks', 'field', 'columns');
end;
$$;
revoke all on function public.save_task_columns(uuid, jsonb) from public, anon;
grant execute on function public.save_task_columns(uuid, jsonb) to authenticated;

-- ---------- Reading the tasks ----------

/** A task as every list shows it (0320). Internal. */
create or replace function public.task_card(target_task public.tasks)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', target_task.id,
    'title', target_task.title,
    'column_id', target_task.column_id,
    'position', target_task.position,
    'owner_id', target_task.owner_id,
    'owner_name', (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = target_task.owner_id),
    'by_one', target_task.by_one,
    'one_work', target_task.one_work,
    'due_on', target_task.due_on,
    'origin', target_task.origin,
    'case_id', target_task.case_id,
    'case_seq', (select c.seq from public.cases c where c.id = target_task.case_id),
    'case_label', case when target_task.case_id is not null then public.case_client_name(target_task.case_id) end,
    'is_test', coalesce((select c.is_test from public.cases c where c.id = target_task.case_id), false),
    'conversation_id', target_task.conversation_id,
    'conversation_label', (select coalesce(nullif(btrim(w.saved_name), ''), nullif(btrim(w.contact_name), ''))
                           from public.wa_conversations w where w.id = target_task.conversation_id),
    'opportunity_id', target_task.opportunity_id,
    'opportunity_label', target_task.opportunity_label,
    'pop_name', (select p.name from public.pop_runs r join public.pops p on p.id = r.pop_id where r.id = target_task.pop_run_id),
    'step_position', target_task.step_position,
    'steps', (select jsonb_array_length(p.steps) from public.pop_runs r join public.pops p on p.id = r.pop_id where r.id = target_task.pop_run_id),
    'offset_code', target_task.offset_code,
    'waits_for', target_task.waits_for,
    'waits_open', (select w.done_at is null from public.tasks w where w.id = target_task.waits_for),
    'deadline_id', target_task.deadline_id,
    'checklist_total', (select count(*) from public.task_checklist_items i where i.task_id = target_task.id),
    'checklist_done', (select count(*) from public.task_checklist_items i where i.task_id = target_task.id and i.done_at is not null),
    'comments', (select count(*) from public.task_comments m where m.task_id = target_task.id),
    'done_at', target_task.done_at,
    'done_by', target_task.done_by,
    'one_since', case when target_task.by_one then (
      select e.at from public.task_events e where e.task_id = target_task.id order by e.at desc limit 1) end,
    'updated_at', target_task.updated_at
  );
$$;
revoke all on function public.task_card(public.tasks) from public, anon, authenticated;

/**
 * The firm's board (0320): its columns, the open tasks (the view's, its whole count said), the latest ones done, the
 * firm's people, and how many each view holds. Views: all, mine, late, week, one; a person's own (`target_owner`).
 */
create or replace function public.firm_task_board(target_org uuid, target_view text, target_owner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  view text := coalesce(nullif(target_view, ''), 'all');
  cap integer := 1000;
begin
  if caller is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'columns', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'stage', c.stage, 'position', c.position)
        order by c.position, c.id)
      from public.task_columns c where c.org_id = target_org and c.archived_at is null
    ), '[]'::jsonb),
    'open', coalesce((
      select jsonb_agg(public.task_card(t) order by t.position, t.id)
      from (
        select t.* from public.tasks t
        where t.org_id = target_org and t.done_at is null
          and (target_owner is null or t.owner_id = target_owner)
          and case view
            when 'mine' then t.owner_id = caller
            when 'late' then t.due_on < today and not t.by_one
            when 'week' then t.due_on between today and today + 6
            when 'one' then t.by_one
            else true end
        order by t.position, t.id
        limit cap
      ) t
    ), '[]'::jsonb),
    'open_total', (
      select count(*) from public.tasks t
      where t.org_id = target_org and t.done_at is null
        and (target_owner is null or t.owner_id = target_owner)
        and case view
          when 'mine' then t.owner_id = caller
          when 'late' then t.due_on < today and not t.by_one
          when 'week' then t.due_on between today and today + 6
          when 'one' then t.by_one
          else true end
    ),
    'done', coalesce((
      select jsonb_agg(public.task_card(t) order by t.done_at desc, t.id)
      from (
        select t.* from public.tasks t
        where t.org_id = target_org and t.done_at is not null
          and (target_owner is null or t.owner_id = target_owner)
          and (view <> 'mine' or t.owner_id = caller)
          and (view <> 'one' or t.by_one)
        order by t.done_at desc, t.id limit 5
      ) t
    ), '[]'::jsonb),
    'done_total', (
      select count(*) from public.tasks t
      where t.org_id = target_org and t.done_at is not null
        and (target_owner is null or t.owner_id = target_owner)
        and (view <> 'mine' or t.owner_id = caller)
        and (view <> 'one' or t.by_one)
    ),
    'views', jsonb_build_object(
      'all', (select count(*) from public.tasks t where t.org_id = target_org and t.done_at is null),
      'mine', (select count(*) from public.tasks t where t.org_id = target_org and t.done_at is null and t.owner_id = caller),
      'late', (select count(*) from public.tasks t where t.org_id = target_org and t.done_at is null and not t.by_one and t.due_on < today),
      'week', (select count(*) from public.tasks t where t.org_id = target_org and t.done_at is null and t.due_on between today and today + 6),
      'one', (select count(*) from public.tasks t where t.org_id = target_org and t.done_at is null and t.by_one)
    ),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.user_id, 'name', coalesce(nullif(btrim(p.display_name), ''), split_part(u.email, '@', 1)),
          'function', m.firm_function) order by coalesce(nullif(btrim(p.display_name), ''), u.email))
      from public.memberships m join public.profiles p on p.id = m.user_id join auth.users u on u.id = m.user_id
      where m.org_id = target_org
    ), '[]'::jsonb),
    'me', caller,
    'today', today,
    'can_edit_columns', public.decides_for_firm(target_org)
  );
end;
$$;
revoke all on function public.firm_task_board(uuid, text, uuid) from public, anon;
grant execute on function public.firm_task_board(uuid, text, uuid) to authenticated;

/**
 * The firm's tasks done, the latest first, a page at a time (0320): after the done moment and id of the page before,
 * the view's own (a person's, ONE's) kept.
 */
create or replace function public.firm_tasks_done(
  target_org uuid, target_view text, target_owner uuid, target_after_at timestamptz, target_after_id uuid, target_limit integer
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when auth.uid() is null or not public.is_org_member(target_org) then null else jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(public.task_card(t) order by t.done_at desc, t.id desc)
      from (
        select t.* from public.tasks t
        where t.org_id = target_org and t.done_at is not null
          and (target_owner is null or t.owner_id = target_owner)
          and (coalesce(target_view, 'all') <> 'mine' or t.owner_id = auth.uid())
          and (coalesce(target_view, 'all') <> 'one' or t.by_one)
          and (target_after_at is null or (t.done_at, t.id) < (target_after_at, target_after_id))
        order by t.done_at desc, t.id desc
        limit greatest(least(coalesce(target_limit, 50), 100), 1)
      ) t
    ), '[]'::jsonb)
  ) end;
$$;
revoke all on function public.firm_tasks_done(uuid, text, uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.firm_tasks_done(uuid, text, uuid, timestamptz, uuid, integer) to authenticated;

/**
 * The load of the team (0320): each person's open tasks, late, due this week and later or with no day, and the tasks
 * of nobody. ONE's own work is nobody's load.
 */
create or replace function public.firm_task_load(target_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with today as (select (now() at time zone 'America/Sao_Paulo')::date as d),
  open as (
    select t.owner_id, t.due_on from public.tasks t
    where t.org_id = target_org and t.done_at is null and not t.by_one
  )
  select case when auth.uid() is null or not public.is_org_member(target_org) then null else jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.user_id,
        'name', coalesce(nullif(btrim(p.display_name), ''), split_part(u.email, '@', 1)),
        'function', m.firm_function,
        'late', (select count(*) from open o, today where o.owner_id = m.user_id and o.due_on < today.d),
        'week', (select count(*) from open o, today where o.owner_id = m.user_id and o.due_on between today.d and today.d + 6),
        'later', (select count(*) from open o, today where o.owner_id = m.user_id and (o.due_on is null or o.due_on > today.d + 6)),
        'total', (select count(*) from open o where o.owner_id = m.user_id)
      ) order by (select count(*) from open o where o.owner_id = m.user_id) desc, coalesce(nullif(btrim(p.display_name), ''), u.email))
      from public.memberships m join public.profiles p on p.id = m.user_id join auth.users u on u.id = m.user_id
      where m.org_id = target_org
    ), '[]'::jsonb),
    'nobody', jsonb_build_object(
      'late', (select count(*) from open o, today where o.owner_id is null and o.due_on < today.d),
      'week', (select count(*) from open o, today where o.owner_id is null and o.due_on between today.d and today.d + 6),
      'later', (select count(*) from open o, today where o.owner_id is null and (o.due_on is null or o.due_on > today.d + 6)),
      'total', (select count(*) from open o where o.owner_id is null)
    )
  ) end;
$$;
revoke all on function public.firm_task_load(uuid) from public, anon;
grant execute on function public.firm_task_load(uuid) to authenticated;

/** One task whole (0320): the card, its notes, checklist, comments and history. */
create or replace function public.task_detail(target_task uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when t.id is null or auth.uid() is null or not public.is_org_member(t.org_id) then null else
    public.task_card(t) || jsonb_build_object(
      'notes', t.notes,
      'created_at', t.created_at,
      'created_by_name', (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = t.created_by),
      'deadline', (select jsonb_build_object('id', d.id, 'title', d.title, 'act_name', a.name, 'due_on', d.due_on, 'court', d.court)
                   from public.deadlines d left join public.deadline_acts a on a.slug = d.act where d.id = t.deadline_id),
      'waits_for_title', (select w.title from public.tasks w where w.id = t.waits_for),
      'checklist', coalesce((
        select jsonb_agg(jsonb_build_object('id', i.id, 'text', i.text, 'done_at', i.done_at) order by i.position, i.id)
        from public.task_checklist_items i where i.task_id = t.id
      ), '[]'::jsonb),
      'comments', coalesce((
        select jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'created_at', m.created_at, 'author_id', m.author_id,
            'author_name', (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = m.author_id),
            'mentions', to_jsonb(m.mentions)) order by m.created_at, m.id)
        from public.task_comments m where m.task_id = t.id
      ), '[]'::jsonb),
      'events', coalesce((
        select jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'data', e.data, 'actor_id', e.actor_id,
            'actor_name', (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = e.actor_id)) order by e.at, e.id)
        from public.task_events e where e.task_id = t.id
      ), '[]'::jsonb),
      'can_delete', not t.by_one and (t.created_by = auth.uid() or t.owner_id = auth.uid() or public.decides_for_firm(t.org_id))
    ) end
  from (select 1) one
  left join public.tasks t on t.id = target_task;
$$;
revoke all on function public.task_detail(uuid) from public, anon;
grant execute on function public.task_detail(uuid) to authenticated;

/** A case's tasks (0320): open first, then the last ones done, and the case's POPs. */
create or replace function public.case_tasks_read(target_case uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when c.id is null or auth.uid() is null or not public.is_org_member(c.org_id) then null else jsonb_build_object(
    'open', coalesce((
      select jsonb_agg(public.task_card(t) order by t.due_on nulls last, t.step_position nulls last, t.position, t.id)
      from public.tasks t where t.case_id = c.id and t.done_at is null
    ), '[]'::jsonb),
    'done', coalesce((
      select jsonb_agg(public.task_card(t) order by t.done_at desc, t.id)
      from (select * from public.tasks t where t.case_id = c.id and t.done_at is not null order by t.done_at desc, t.id limit 10) t
    ), '[]'::jsonb),
    'done_total', (select count(*) from public.tasks t where t.case_id = c.id and t.done_at is not null),
    'runs', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'pop_name', p.name, 'trigger', r.trigger, 'status', r.status,
          'applied_at', r.applied_at, 'applied_by_name', (select nullif(btrim(pr.display_name), '') from public.profiles pr where pr.id = r.applied_by))
        order by r.applied_at desc, r.id)
      from public.pop_runs r left join public.pops p on p.id = r.pop_id
      where r.case_id = c.id and r.status = 'applied'
    ), '[]'::jsonb),
    'responsible_id', c.responsible_id,
    'responsible_name', (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = c.responsible_id),
    -- The POPs a person may apply to the case by hand: every one in use but the team's own.
    'pops', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'steps', jsonb_array_length(p.steps)) order by p.name, p.id)
      from public.pops p
      where p.org_id = c.org_id and p.archived_at is null and p.trigger not in ('admission', 'exit')
    ), '[]'::jsonb),
    'columns', coalesce((
      select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'stage', k.stage) order by k.position, k.id)
      from public.task_columns k where k.org_id = c.org_id and k.archived_at is null
    ), '[]'::jsonb)
  ) end
  from (select 1) one
  left join public.cases c on c.id = target_case;
$$;
revoke all on function public.case_tasks_read(uuid) from public, anon;
grant execute on function public.case_tasks_read(uuid) to authenticated;

/** The open tasks of a person, or of a conversation (0320): for the card of the attendance screen. */
create or replace function public.open_tasks_of(target_org uuid, target_owner uuid, target_conversation uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when auth.uid() is null or not public.is_org_member(target_org) then null else coalesce((
    select jsonb_agg(public.task_card(t) order by t.due_on nulls last, t.position, t.id)
    from (
      select t.* from public.tasks t
      where t.org_id = target_org and t.done_at is null
        and (target_owner is null or t.owner_id = target_owner)
        and (target_conversation is null or t.conversation_id = target_conversation)
        and (target_owner is not null or target_conversation is not null)
      order by t.due_on nulls last, t.position, t.id
      limit 50
    ) t
  ), '[]'::jsonb) end;
$$;
revoke all on function public.open_tasks_of(uuid, uuid, uuid) from public, anon;
grant execute on function public.open_tasks_of(uuid, uuid, uuid) to authenticated;

/**
 * What the home and the bell say of the person's tasks (0320): their late tasks (how many, the oldest few), and the
 * ones due today (the first three and how many).
 */
create or replace function public.my_task_attention(target_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with today as (select (now() at time zone 'America/Sao_Paulo')::date as d)
  select case when auth.uid() is null or not public.is_org_member(target_org) then null else jsonb_build_object(
    'late_total', (select count(*) from public.tasks t, today
                   where t.org_id = target_org and t.owner_id = auth.uid() and t.done_at is null and t.due_on < today.d),
    'late', coalesce((
      select jsonb_agg(public.task_card(t) order by t.due_on, t.id)
      from (select t.* from public.tasks t, today
            where t.org_id = target_org and t.owner_id = auth.uid() and t.done_at is null and t.due_on < today.d
            order by t.due_on, t.id limit 5) t
    ), '[]'::jsonb),
    'today_total', (select count(*) from public.tasks t, today
                    where t.org_id = target_org and t.owner_id = auth.uid() and t.done_at is null and t.due_on = today.d),
    'today', coalesce((
      select jsonb_agg(public.task_card(t) order by t.position, t.id)
      from (select t.* from public.tasks t, today
            where t.org_id = target_org and t.owner_id = auth.uid() and t.done_at is null and t.due_on = today.d
            order by t.position, t.id limit 3) t
    ), '[]'::jsonb)
  ) end;
$$;
revoke all on function public.my_task_attention(uuid) from public, anon;
grant execute on function public.my_task_attention(uuid) to authenticated;

-- ---------- The agenda reads the tasks with a day ----------

/** The people of a task on the agenda (0320): its owner. Internal. */
create or replace function public.agenda_task_people(target_task uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_remove(array[t.owner_id], null), '{}') from public.tasks t where t.id = target_task;
$$;
revoke all on function public.agenda_task_people(uuid) from public, anon, authenticated;

/** What the agenda shows (0219, redefined): the tasks with a day too, never ONE's own (0320). */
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
    'duration_minutes', greatest(public.hearings_setting('duration_minutes', 60), 1)
  );
$$;
revoke all on function public.agenda_items(uuid, date, date, text) from public, anon, authenticated;

-- ---------- An area's script: the firm's work is a task ----------

/**
 * The work outside the lawsuit a case of an area takes from its script (0274, redefined): what the client does stays
 * on the case's card (`case_tasks`); what the firm does is a task of the board (0320), of who cares for the case.
 */
create or replace function public.case_tasks_from_script(target_case uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  made integer;
  more integer;
  current_case public.cases%rowtype;
begin
  select * into current_case from public.cases c where c.id = target_case and c.area_script_id is not null;
  if current_case.id is null then
    return 0;
  end if;
  insert into public.case_tasks (org_id, case_id, key, name, who, phase, position)
  select current_case.org_id, current_case.id, w.value ->> 'chave', btrim(w.value ->> 'nome'), w.value ->> 'quem', w.value ->> 'fase', w.ordinality
  from jsonb_array_elements(coalesce(public.case_area_script(current_case.id) -> 'tarefas', '[]'::jsonb))
    with ordinality as w (value, ordinality)
  where w.value ->> 'quem' = 'cliente'
    and (jsonb_array_length(coalesce(w.value -> 'tipos', '[]'::jsonb)) = 0 or (w.value -> 'tipos') ? current_case.case_type)
  on conflict (case_id, key) do nothing;
  get diagnostics made = row_count;
  insert into public.tasks (org_id, title, column_id, position, owner_id, origin, case_id, script_key)
  select current_case.org_id, left(btrim(w.value ->> 'nome'), 160), public.task_column_of(current_case.org_id, 'todo'),
    coalesce((select max(t.position) from public.tasks t where t.org_id = current_case.org_id), 0) + w.ordinality,
    current_case.responsible_id, 'case', current_case.id, w.value ->> 'chave'
  from jsonb_array_elements(coalesce(public.case_area_script(current_case.id) -> 'tarefas', '[]'::jsonb))
    with ordinality as w (value, ordinality)
  where w.value ->> 'quem' = 'escritorio'
    and char_length(btrim(w.value ->> 'nome')) >= 2
    and (jsonb_array_length(coalesce(w.value -> 'tipos', '[]'::jsonb)) = 0 or (w.value -> 'tipos') ? current_case.case_type)
  on conflict (case_id, script_key) where script_key is not null do nothing;
  get diagnostics more = row_count;
  return made + more;
end;
$$;
revoke all on function public.case_tasks_from_script(uuid) from public, anon, authenticated;

-- The firm's work of the scripts already in cases becomes tasks of the board, done where it was done.
insert into public.tasks (org_id, title, column_id, position, owner_id, origin, case_id, script_key, done_at, done_by, created_at)
select k.org_id, left(k.name, 160),
  public.task_column_of(k.org_id, case when k.done_at is null then 'todo' else 'done' end),
  k.position, c.responsible_id, 'case', k.case_id, k.key, k.done_at, k.done_by, k.created_at
from public.case_tasks k join public.cases c on c.id = k.case_id
where k.who = 'escritorio'
on conflict (case_id, script_key) where script_key is not null do nothing;
delete from public.case_tasks where who = 'escritorio';

-- ---------- The case follows its tasks ----------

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
       where t.person_id in (select cp.person_id from public.case_parties cp where cp.case_id = target_case))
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
