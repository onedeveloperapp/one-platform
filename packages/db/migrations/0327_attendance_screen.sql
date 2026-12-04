-- ============================================================
-- 0327_attendance_screen: what ONE's own attendance screen reads and does
-- (M7 of the plan, item A, round 1; the canvas the owner approved on
-- 2026-12-03). The Chatwoot panel stays beside it for four weeks.
--
--   * Who holds a conversation: a person who takes it ("Assumir", or by
--     writing in it) holds it; it is passed to a colleague with a note for who
--     receives it (`pass_conversation`, event `passed`); given back to ONE,
--     nobody holds it. `wa_conversations.assigned_to` (0019) is written now.
--   * Internal notes (`wa_conversation_notes`): written in the conversation,
--     seen by the team only, never sent to the person; who is mentioned is told
--     by the app, on the bell and the browser.
--   * Quick replies (`wa_quick_replies`): the firm's texts, called by a short
--     word after a slash in the reply.
--   * The list (`firm_inbox`, replacing 0109's with the same views and more):
--     the tabs "Com o ONE" and "Esperando você" (what asks somebody of the
--     firm: a person wrote and the conversation is not with ONE, ONE called a
--     person, or an answer of ONE waits for "Enviar"; the ones passed to who
--     reads first), the long wait (the setting's hours, 2), "Só as minhas", and
--     the filters by who holds it and by area. Its search also reads the
--     messages. `firm_inbox_rows` gives each row's holder, wait, area, ad and
--     last author; the open waits are 0326's.
--   * `firm_inbox_pulse`: what the screen follows, as the other screens do.
--   * `conversation_contact`: the contact's card (the person, the client's
--     state of 0318, the funnel of 0148, the area, the channel, the origin, the
--     case and its lawyer).
-- ============================================================

insert into public.platform_settings (key, value)
values ('whatsapp', '{}'::jsonb)
on conflict (key) do nothing;
-- A wait this long or longer is a long wait on the screen.
update public.platform_settings set value = value || jsonb_build_object('long_wait_hours', 2)
where key = 'whatsapp' and not (value ? 'long_wait_hours');

-- ---------- Who holds a conversation ----------

alter table public.wa_conversations
  add column assigned_at timestamptz,
  add column assigned_by uuid references public.profiles (id) on delete set null;

alter table public.wa_conversation_events drop constraint wa_conversation_events_kind_check;
alter table public.wa_conversation_events add constraint wa_conversation_events_kind_check check (kind in (
  'case_opened', 'link_sent', 'person_called', 'taken_over', 'returned_to_one', 'declined', 'stopped',
  'document_joined', 'statement_joined', 'not_qualified', 'lead_followup', 'came_from_ad', 'routed', 'set_aside',
  'passed'
));

/**
 * A person who takes a conversation from ONE (by "Assumir" or by writing in it) holds it, unless it was passed to
 * somebody; given back to ONE, nobody holds it.
 */
create or replace function public.wa_conversations_holder()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.agent = 'one' then
    new.assigned_to := null;
    new.assigned_at := null;
    new.assigned_by := null;
  elsif old.agent = 'one' and new.assigned_to is null and new.agent_changed_by is not null then
    new.assigned_to := new.agent_changed_by;
    new.assigned_at := now();
    new.assigned_by := new.agent_changed_by;
  end if;
  return new;
end;
$$;

revoke all on function public.wa_conversations_holder() from public, anon, authenticated;

create trigger wa_conversations_holder before update of agent, assigned_to on public.wa_conversations
  for each row execute function public.wa_conversations_holder();

-- What a person holds already: who took it from ONE, while a person still answers there.
update public.wa_conversations set assigned_to = agent_changed_by, assigned_at = agent_changed_at, assigned_by = agent_changed_by
where agent = 'person' and agent_changed_by is not null and assigned_to is null
  and exists (select 1 from public.memberships m where m.org_id = wa_conversations.org_id and m.user_id = wa_conversations.agent_changed_by);

create index wa_conversations_assigned_idx on public.wa_conversations (org_id, assigned_to) where assigned_to is not null;
-- A message found by a search is told apart from a reminder of the firm's bills (0321) by its id.
create index bill_reminders_message_idx on public.bill_reminders (message_id) where message_id is not null;

/** Who reads takes the conversation: from ONE, or from the colleague who held it. Anybody of the firm; never a support visit. */
create or replace function public.take_conversation(target_conversation uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  conversation public.wa_conversations%rowtype;
begin
  if me is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  select * into conversation from public.wa_conversations where id = target_conversation for update;
  if not found or not public.is_org_member(conversation.org_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if conversation.agent = 'person' and conversation.assigned_to = me then
    return jsonb_build_object('ok', true, 'code', 'unchanged');
  end if;
  if conversation.agent = 'one' then
    perform public.withdraw_conversation_answers(conversation.id, 'Uma pessoa do escritório assumiu a conversa.');
  end if;
  update public.wa_conversations set
    agent = 'person', agent_changed_by = me, agent_changed_at = now(),
    assigned_to = me, assigned_at = now(), assigned_by = me
  where id = conversation.id;
  insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, actor_id, data)
  values (conversation.org_id, conversation.id, 'taken_over', 'person', me,
          jsonb_strip_nulls(jsonb_build_object('from', conversation.assigned_to)));
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (conversation.org_id, me, 'conversation.taken', 'wa_conversation', conversation.id::text,
          jsonb_strip_nulls(jsonb_build_object('from', conversation.assigned_to, 'from_one', conversation.agent = 'one')));
  return jsonb_build_object('ok', true, 'code', 'taken');
end;
$$;

revoke all on function public.take_conversation(uuid) from public, anon;
grant execute on function public.take_conversation(uuid) to authenticated;

/**
 * A conversation passed to a colleague of the firm, with a note for them: it leaves ONE and is theirs until somebody
 * gives it back. Answers who received it, for the app to tell them. Anybody of the firm; never a support visit.
 */
create or replace function public.pass_conversation(target_conversation uuid, target_person uuid, target_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  conversation public.wa_conversations%rowtype;
  note text := left(nullif(btrim(regexp_replace(coalesce(target_note, ''), '[[:cntrl:]]+', ' ', 'g')), ''), 500);
begin
  if me is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  select * into conversation from public.wa_conversations where id = target_conversation for update;
  if not found or not public.is_org_member(conversation.org_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if target_person is null or not exists (
    select 1 from public.memberships m where m.org_id = conversation.org_id and m.user_id = target_person
  ) then
    return jsonb_build_object('ok', false, 'code', 'person_not_found');
  end if;
  if conversation.agent = 'person' and conversation.assigned_to = target_person then
    return jsonb_build_object('ok', true, 'code', 'unchanged', 'person_id', target_person);
  end if;
  if conversation.agent = 'one' then
    perform public.withdraw_conversation_answers(conversation.id, 'A conversa passou para uma pessoa do escritório.');
  end if;
  update public.wa_conversations set
    agent = 'person', agent_changed_by = me, agent_changed_at = now(),
    assigned_to = target_person, assigned_at = now(), assigned_by = me
  where id = conversation.id;
  insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, actor_id, data)
  values (conversation.org_id, conversation.id, 'passed', 'person', me,
          jsonb_strip_nulls(jsonb_build_object('to', target_person, 'note', note)));
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (conversation.org_id, me, 'conversation.passed', 'wa_conversation', conversation.id::text,
          jsonb_build_object('to', target_person, 'with_note', note is not null));
  return jsonb_build_object('ok', true, 'code', 'passed', 'person_id', target_person);
end;
$$;

revoke all on function public.pass_conversation(uuid, uuid, text) from public, anon;
grant execute on function public.pass_conversation(uuid, uuid, text) to authenticated;

-- ---------- Internal notes ----------

create table public.wa_conversation_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  conversation_id uuid not null,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null,
  -- Who of the firm the note calls (each told by the app on the bell and the browser).
  mentions uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (conversation_id, org_id) references public.wa_conversations (id, org_id) on delete cascade,
  constraint wa_conversation_notes_body_check check (char_length(btrim(body)) between 1 and 2000),
  constraint wa_conversation_notes_mentions_check check (cardinality(mentions) <= 20)
);

create index wa_conversation_notes_conversation_idx on public.wa_conversation_notes (conversation_id, created_at);

alter table public.wa_conversation_notes enable row level security;
revoke all on table public.wa_conversation_notes from public, anon, authenticated;
create policy "wa_conversation_notes_select_member" on public.wa_conversation_notes
  for select to authenticated using (public.is_org_member(org_id));
grant select on table public.wa_conversation_notes to authenticated;
create trigger guard_impersonation_wa_conversation_notes after insert or update or delete on public.wa_conversation_notes
  for each statement execute function public.guard_impersonation_readonly();

/**
 * A note of the team in a conversation, never sent to the person. Who it mentions must be of the firm; answers the
 * ones it calls, but its author, for the app to tell them. Anybody of the firm; never a support visit.
 */
create or replace function public.add_conversation_note(
  target_conversation uuid,
  target_body text,
  target_mentions uuid[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  conversation public.wa_conversations%rowtype;
  note_body text := btrim(coalesce(target_body, ''));
  called uuid[];
  note uuid;
begin
  if me is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  select * into conversation from public.wa_conversations where id = target_conversation;
  if not found or not public.is_org_member(conversation.org_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if char_length(note_body) = 0 then
    return jsonb_build_object('ok', false, 'code', 'empty');
  end if;
  if char_length(note_body) > 2000 then
    return jsonb_build_object('ok', false, 'code', 'too_long');
  end if;
  if coalesce(cardinality(target_mentions), 0) > 20 then
    return jsonb_build_object('ok', false, 'code', 'too_many_mentions');
  end if;
  select coalesce(array_agg(distinct m.user_id), '{}') into called
  from public.memberships m
  where m.org_id = conversation.org_id and m.user_id = any (coalesce(target_mentions, '{}')) and m.user_id <> me;
  if coalesce(cardinality(target_mentions), 0) > 0 and exists (
    select 1 from unnest(target_mentions) as wanted (id)
    where wanted.id <> me and not exists (
      select 1 from public.memberships m where m.org_id = conversation.org_id and m.user_id = wanted.id)
  ) then
    return jsonb_build_object('ok', false, 'code', 'person_not_found');
  end if;
  insert into public.wa_conversation_notes (org_id, conversation_id, author_id, body, mentions)
  values (conversation.org_id, conversation.id, me, note_body, called)
  returning id into note;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (conversation.org_id, me, 'conversation.note_added', 'wa_conversation', conversation.id::text,
          jsonb_build_object('note_id', note, 'mentions', cardinality(called)));
  return jsonb_build_object('ok', true, 'code', 'added', 'note_id', note, 'mentions', to_jsonb(called));
end;
$$;

revoke all on function public.add_conversation_note(uuid, text, uuid[]) from public, anon;
grant execute on function public.add_conversation_note(uuid, text, uuid[]) to authenticated;

-- ---------- Quick replies ----------

create table public.wa_quick_replies (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- The word after the slash.
  shortcut text not null,
  body text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (id, org_id),
  constraint wa_quick_replies_shortcut_check check (shortcut ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  constraint wa_quick_replies_body_check check (char_length(btrim(body)) between 1 and 1000)
);

create unique index wa_quick_replies_shortcut_key on public.wa_quick_replies (org_id, shortcut) where archived_at is null;

alter table public.wa_quick_replies enable row level security;
revoke all on table public.wa_quick_replies from public, anon, authenticated;
create policy "wa_quick_replies_select_member" on public.wa_quick_replies
  for select to authenticated using (public.is_org_member(org_id));
grant select on table public.wa_quick_replies to authenticated;
create trigger guard_impersonation_wa_quick_replies after insert or update or delete on public.wa_quick_replies
  for each statement execute function public.guard_impersonation_readonly();

/** A quick reply of the firm, new (no id) or changed. Anybody of the firm; never a support visit. */
create or replace function public.save_quick_reply(
  target_org uuid,
  target_id uuid,
  target_shortcut text,
  target_body text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  wanted_shortcut text := lower(btrim(coalesce(target_shortcut, '')));
  wanted_body text := btrim(coalesce(target_body, ''));
  saved uuid;
begin
  if me is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  if not public.is_org_member(target_org) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  wanted_shortcut := regexp_replace(wanted_shortcut, '^/+', '');
  if wanted_shortcut !~ '^[a-z0-9][a-z0-9-]{1,39}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_shortcut');
  end if;
  if char_length(wanted_body) = 0 or char_length(wanted_body) > 1000 then
    return jsonb_build_object('ok', false, 'code', 'invalid_body');
  end if;
  if exists (
    select 1 from public.wa_quick_replies q
    where q.org_id = target_org and q.shortcut = wanted_shortcut and q.archived_at is null and q.id is distinct from target_id
  ) then
    return jsonb_build_object('ok', false, 'code', 'shortcut_taken');
  end if;
  if target_id is null then
    insert into public.wa_quick_replies (org_id, shortcut, body, created_by, updated_by)
    values (target_org, wanted_shortcut, wanted_body, me, me)
    returning id into saved;
  else
    update public.wa_quick_replies set shortcut = wanted_shortcut, body = wanted_body,
      updated_by = me, updated_at = now()
    where id = target_id and org_id = target_org and archived_at is null
    returning id into saved;
    if saved is null then
      return jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
  end if;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (target_org, me, case when target_id is null then 'quick_reply.created' else 'quick_reply.changed' end,
          'wa_quick_reply', saved::text, jsonb_build_object('shortcut', wanted_shortcut));
  return jsonb_build_object('ok', true, 'code', 'saved', 'id', saved);
end;
$$;

revoke all on function public.save_quick_reply(uuid, uuid, text, text) from public, anon;
grant execute on function public.save_quick_reply(uuid, uuid, text, text) to authenticated;

/** A quick reply taken out: its word is free again. Anybody of the firm; never a support visit. */
create or replace function public.archive_quick_reply(target_org uuid, target_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  if not public.is_org_member(target_org) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  update public.wa_quick_replies set archived_at = now(), updated_by = me, updated_at = now()
  where id = target_id and org_id = target_org and archived_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id)
  values (target_org, me, 'quick_reply.archived', 'wa_quick_reply', target_id::text);
  return jsonb_build_object('ok', true, 'code', 'archived');
end;
$$;

revoke all on function public.archive_quick_reply(uuid, uuid) from public, anon;
grant execute on function public.archive_quick_reply(uuid, uuid) to authenticated;

-- ---------- What a row of the list says ----------

/**
 * The waits of a firm open now (0326), with who owes the answer: ONE where it holds the conversation, the team where a
 * person does. ONE's past the 24 hours in which it may write are no longer open for it. Internal.
 */
create or replace function public.wa_open_waits(target_org uuid)
returns table (conversation_id uuid, started_at timestamptz, side text, opened_by text)
language sql
stable
security definer
set search_path = public
as $$
  select w.conversation_id, w.started_at, case when c.agent = 'one' then 'one' else 'team' end, w.opened_by
  from public.wa_waits w
  join public.wa_conversations c on c.id = w.conversation_id
  where w.org_id = target_org and w.ended_at is null
    and not (c.agent = 'one' and w.opened_by = 'message'
      and w.started_at < now() - make_interval(hours => coalesce((public.wa_setting('service_window_hours') #>> '{}')::integer, 24)));
$$;

revoke all on function public.wa_open_waits(uuid) from public, anon, authenticated;

/**
 * The area of the firm a conversation is of: the one ONE triages in it, its intake's case's, the one ONE routed it to,
 * or the area of the latest case of the person with its number (one going first). Internal.
 */
create or replace function public.wa_conversation_area(target_conversation uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select a.id from public.wa_conversations c
     join public.firm_areas a on a.org_id = c.org_id and a.id::text = c.area_intake ->> 'area_id'
     where c.id = target_conversation),
    (select k.area_id from public.wa_conversations c
     join public.cases k on k.id = c.intake_case_id
     where c.id = target_conversation),
    (select a.id from public.wa_conversations c
     join lateral (
       select e.data ->> 'area' as name from public.wa_conversation_events e
       where e.conversation_id = c.id and e.kind = 'routed' and e.data ? 'area'
       order by e.created_at desc limit 1
     ) r on true
     join public.firm_areas a on a.org_id = c.org_id and a.removed_at is null and lower(btrim(a.name)) = lower(btrim(r.name))
     where c.id = target_conversation
     limit 1),
    (select k.area_id from public.wa_conversations c
     join public.people p on p.org_id = c.org_id and p.phone = any (public.wa_phone_variants(c.contact_wa_id))
     join public.case_parties cp on cp.person_id = p.id
     join public.cases k on k.id = cp.case_id and k.org_id = c.org_id
     where c.id = target_conversation and k.area_id is not null
     order by (k.status not in ('closed', 'declined')) desc, k.created_at desc
     limit 1)
  );
$$;

revoke all on function public.wa_conversation_area(uuid) from public, anon, authenticated;

/**
 * The conversations of a firm (replaces 0109's: the same views and arguments, and more). Views: todas, com-one (ONE
 * answers alone: it holds the conversation and no answer of its waits for "Enviar"), esperando-voce (a person wrote
 * and a person holds it, ONE called a person, or an answer of ONE waits; the ones passed to who reads first, then the
 * longest wait), longa-espera (an open wait of the setting's hours or more), minhas (held by who reads), and 0109's:
 * esperando, fechando, chamou, resposta, com-pessoa, nao-lidas, falhou, pararam. Filters: the module, the person who
 * holds it, the area. The search reads the name, the number and the messages. Counts per view over the filtered
 * conversations. Anybody of the firm.
 */
drop function public.firm_inbox(uuid, text, text, text, text, integer);

create function public.firm_inbox(
  target_org uuid,
  target_view text default null,
  target_search text default null,
  target_module text default null,
  target_sort text default null,
  target_limit integer default 60,
  target_person uuid default null,
  target_area uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  wanted text := coalesce(nullif(btrim(coalesce(target_view, '')), ''), 'todas');
  sort_by text := coalesce(nullif(btrim(coalesce(target_sort, '')), ''), 'recent');
  size integer := least(greatest(coalesce(target_limit, 60), 1), 200);
  closing_hours integer := greatest(coalesce((public.wa_setting('closing_soon_hours') #>> '{}')::integer, 4), 1);
  long_hours integer := greatest(coalesce((public.wa_setting('long_wait_hours') #>> '{}')::integer, 2), 1);
  typed text := left(btrim(coalesce(target_search, '')), 120);
  digits text := regexp_replace(typed, '\D', '', 'g');
  -- What was typed with a letter in it is a name or words of a message: its words as `slugify` writes them.
  name_words text[] := case when typed ~ '[[:alpha:]]' then
    array(select w from regexp_split_to_table(public.slugify(typed), '-') as w where w <> '') end;
  -- The words of a message as typed, for a match inside it (no wildcard of the person's).
  phrase text := '%' || replace(replace(replace(lower(typed), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  -- A reminder of the firm's bills (0321) carries an amount and the firm's Pix: only who reads the books finds by it.
  books boolean := public.finance_reads(target_org);
  searching boolean;
  answer jsonb;
begin
  if me is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if wanted not in ('todas', 'com-one', 'esperando-voce', 'longa-espera', 'minhas', 'esperando', 'fechando', 'chamou',
                    'resposta', 'com-pessoa', 'nao-lidas', 'falhou', 'pararam') then
    raise exception 'invalid_view' using errcode = '22023';
  end if;
  if sort_by not in ('recent', 'oldest') then
    raise exception 'invalid_sort' using errcode = '22023';
  end if;
  searching := coalesce(cardinality(name_words), 0) > 0 or (name_words is null and digits <> '');

  with replies as (
    -- The answers of ONE that wait for a person's "Enviar", by the conversation they are of.
    select distinct r.subject_id::uuid as conversation_id
    from public.approvals a
    join public.ai_runs r on r.id = a.run_id
    where a.org_id = target_org and a.status = 'pending' and a.task = 'atendimento.conversa'
      and r.subject_type = 'wa_conversation'
      and r.subject_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ), failed as (
    select distinct m.conversation_id from public.wa_messages m
    where m.org_id = target_org and m.direction = 'out' and m.status = 'failed'
      and m.created_at > now() - interval '24 hours'
  ), waits as (
    select * from public.wa_open_waits(target_org)
  ), flagged as (
    select c.id, c.contact_wa_id, c.saved_name, c.contact_name, c.last_message_at, c.assigned_to,
           w.waiting,
           (w.waiting and public.wa_window_open(c.last_inbound_at)
             and public.wa_window_closes_at(c.last_inbound_at) < now() + make_interval(hours => closing_hours)) as closing,
           (c.called_reason is not null) as called,
           (rp.conversation_id is not null) as reply,
           (c.agent = 'person') as with_person,
           (c.agent = 'one' and rp.conversation_id is null) as with_one,
           ((ow.side = 'team') or rp.conversation_id is not null) as asks_team,
           (ow.started_at is not null and ow.started_at <= now() - make_interval(hours => long_hours)) as long_wait,
           (c.agent = 'person' and c.assigned_to = me) as mine,
           ow.started_at as wait_since,
           (c.unread_count > 0) as unread,
           (fl.conversation_id is not null) as send_failed,
           (o.contact_wa_id is not null) as stopped
    from public.wa_conversations c
    left join public.wa_numbers n on n.id = c.number_id
    cross join lateral (
      select (c.status = 'open' and c.last_message_direction = 'in' and n.status = 'active'
        and c.last_inbound_at is not null and c.last_inbound_at >= c.last_message_at) as waiting
    ) w
    left join waits ow on ow.conversation_id = c.id
    left join replies rp on rp.conversation_id = c.id
    left join failed fl on fl.conversation_id = c.id
    left join public.wa_optouts o on o.org_id = c.org_id and o.contact_wa_id = c.contact_wa_id
    where c.org_id = target_org
      and (target_module is null or public.conversation_in_module(c.org_id, c.contact_wa_id, target_module))
      and (target_person is null or (c.agent = 'person' and c.assigned_to = target_person))
      and (target_area is null or public.wa_conversation_area(c.id) = target_area)
  ), matched as (
    select f.* from flagged f
    where (
      case wanted
        when 'todas' then true
        when 'com-one' then f.with_one
        when 'esperando-voce' then f.asks_team
        when 'longa-espera' then f.long_wait
        when 'minhas' then f.mine
        when 'esperando' then f.waiting
        when 'fechando' then f.closing
        when 'chamou' then f.called
        when 'resposta' then f.reply
        when 'com-pessoa' then f.with_person
        when 'nao-lidas' then f.unread
        when 'falhou' then f.send_failed
        else f.stopped
      end
    ) and (
      not searching
      -- A name: every word in the name the firm's phone or WhatsApp has, or in the name of somebody of the firm
      -- with this number (with or without its ninth digit).
      or (name_words is not null and (
        not exists (
          select 1 from unnest(name_words) as word
          where position(word in public.slugify(coalesce(f.saved_name, '') || ' ' || coalesce(f.contact_name, ''))) = 0
        )
        or exists (
          select 1 from public.people p
          where p.org_id = target_org and p.phone is not null
            and p.phone = any (public.wa_phone_variants(f.contact_wa_id))
            and not exists (
              select 1 from unnest(name_words) as word where position(word in public.slugify(p.full_name)) = 0
            )
        )
        -- Or the words, as typed, in a message of the conversation.
        or exists (
          select 1 from public.wa_messages m
          where m.conversation_id = f.id and m.body is not null and lower(m.body) like phrase
            and (books or not exists (select 1 from public.bill_reminders br where br.message_id = m.id))
        )
      ))
      -- A number: its digits anywhere in the person's number.
      or (name_words is null and position(digits in f.contact_wa_id) > 0)
    )
  ), ordered as (
    -- The latest message first, or the oldest first. What asks the team: what was passed to who reads first, then
    -- the longest wait.
    select mt.id, row_number() over (
      order by
        case when wanted = 'esperando-voce' then (mt.assigned_to is not distinct from me) end desc nulls last,
        case when wanted in ('esperando-voce', 'longa-espera') and sort_by = 'recent' then mt.wait_since end asc nulls last,
        case when sort_by = 'oldest' then mt.last_message_at end asc nulls last,
        mt.last_message_at desc nulls last,
        mt.id
    ) as pos
    from matched mt
  )
  select jsonb_build_object(
    'counts', (
      select jsonb_build_object(
        'todas', count(*),
        'com-one', count(*) filter (where with_one),
        'esperando-voce', count(*) filter (where asks_team),
        'longa-espera', count(*) filter (where long_wait),
        'minhas', count(*) filter (where mine),
        'esperando', count(*) filter (where waiting),
        'fechando', count(*) filter (where closing),
        'chamou', count(*) filter (where called),
        'resposta', count(*) filter (where reply),
        'com-pessoa', count(*) filter (where with_person),
        'nao-lidas', count(*) filter (where unread),
        'falhou', count(*) filter (where send_failed),
        'pararam', count(*) filter (where stopped))
      from flagged
    ),
    'total', (select count(*) from matched),
    -- How long a wait is a long one, for the screen to name the view by it.
    'long_wait_hours', long_hours,
    'ids', coalesce((
      select jsonb_agg(p.id order by p.pos)
      from (select o.id, o.pos from ordered o order by o.pos limit size) p
    ), '[]'::jsonb)
  ) into answer;
  return answer;
end;
$$;

revoke all on function public.firm_inbox(uuid, text, text, text, text, integer, uuid, uuid) from public, anon;
grant execute on function public.firm_inbox(uuid, text, text, text, text, integer, uuid, uuid) to authenticated;

/**
 * What each row of the list says beyond the conversation's own columns: who holds it, its open wait (since when, who
 * owes the answer, whether it is long), its area, whether it came from an ad, and who wrote its last message (the
 * client, ONE, the firm's phone, or a person, by name). Anybody of the firm; rows of another firm are left out.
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

/**
 * The mark the attendance screen follows: what its list and its open conversation show (each conversation's last
 * message, unread count, holder and call, the open waits, the notes, the answers of ONE that wait, who asked to
 * stop, and the open conversation's messages with their status), never a time of bookkeeping. Anybody of the firm.
 */
create or replace function public.firm_inbox_pulse(target_org uuid, target_conversation uuid default null)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return md5(concat_ws('|',
    (select string_agg(concat_ws(':', c.id, c.last_message_at, c.last_message_direction, c.unread_count, c.agent,
                                 c.assigned_to, c.called_at, c.last_inbound_at), ',' order by c.id)
     from public.wa_conversations c where c.org_id = target_org),
    (select string_agg(concat_ws(':', w.id, w.ended_at), ',' order by w.id)
     from public.wa_waits w where w.org_id = target_org and (w.ended_at is null or w.ended_at > now() - interval '1 day')),
    (select count(*)::text || ':' || coalesce(max(n.created_at)::text, '')
     from public.wa_conversation_notes n where n.org_id = target_org),
    (select count(*)::text from public.approvals a
     where a.org_id = target_org and a.status = 'pending' and a.task = 'atendimento.conversa'),
    (select string_agg(o.contact_wa_id, ',' order by o.contact_wa_id) from public.wa_optouts o where o.org_id = target_org),
    (select count(*)::text || ':' || coalesce(max(q.updated_at)::text, '')
     from public.wa_quick_replies q where q.org_id = target_org),
    case when target_conversation is not null then (
      select string_agg(concat_ws(':', m.id, m.status, m.media_status), ',' order by m.created_at, m.id)
      from (
        select m.id, m.status, m.media_status, m.created_at from public.wa_messages m
        where m.conversation_id = target_conversation and m.org_id = target_org
        order by m.created_at desc
        limit 100
      ) m
    ) end
  ));
end;
$$;

revoke all on function public.firm_inbox_pulse(uuid, uuid) from public, anon;
grant execute on function public.firm_inbox_pulse(uuid, uuid) to authenticated;

-- ---------- The contact's card ----------

/**
 * The contact of a conversation, as its card shows: the person of the firm with its number (the intake's first), the
 * client's state (0318) and where they stand in the funnel (0148), the conversation's area, the channel, where they
 * came from (the case's origin, the ad, who referred them), their latest case (one going first) and its lawyer.
 * Anybody of the firm.
 */
create or replace function public.conversation_contact(target_conversation uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  conversation public.wa_conversations%rowtype;
  person public.people%rowtype;
  latest public.cases%rowtype;
  area uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into conversation from public.wa_conversations where id = target_conversation;
  if conversation.id is null or not public.is_org_member(conversation.org_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select p.* into person from public.people p
  where p.org_id = conversation.org_id and (
    p.id = conversation.intake_person_id
    or (p.phone is not null and p.phone = any (public.wa_phone_variants(conversation.contact_wa_id))))
  order by (p.id = conversation.intake_person_id) desc nulls last,
           exists (select 1 from public.case_parties cp where cp.person_id = p.id) desc,
           p.created_at, p.id
  limit 1;
  if person.id is not null then
    select k.* into latest from public.cases k
    join public.case_parties cp on cp.case_id = k.id and cp.person_id = person.id
    where k.org_id = conversation.org_id
    order by (k.status not in ('closed', 'declined')) desc, k.created_at desc
    limit 1;
  end if;
  if latest.id is null and conversation.intake_case_id is not null then
    select k.* into latest from public.cases k where k.id = conversation.intake_case_id;
  end if;
  area := public.wa_conversation_area(conversation.id);

  return jsonb_build_object(
    'ok', true,
    'person', case when person.id is not null then jsonb_strip_nulls(jsonb_build_object(
      'id', person.id, 'name', person.full_name, 'city', person.city, 'uf', person.uf)) end,
    'state', case when person.id is not null then
      (select s.state from public.people_client_states(conversation.org_id, array[person.id]) s limit 1) end,
    'funnel', case when person.id is not null then
      (select f.point from public.people_funnel(conversation.org_id) f where f.person_id = person.id limit 1) end,
    'area', (select jsonb_build_object('id', a.id, 'name', a.name) from public.firm_areas a where a.id = area),
    'channel', (select jsonb_strip_nulls(jsonb_build_object(
      'provider', n.provider, 'phone', n.display_phone_number, 'name', n.verified_name))
      from public.wa_numbers n where n.id = conversation.number_id),
    'origin', jsonb_strip_nulls(jsonb_build_object(
      'kind', coalesce(latest.origin, case when conversation.ad_referral is not null then 'ads' end),
      'ad', conversation.ad_referral ->> 'headline',
      'ad_at', conversation.ad_referral_at,
      'referred_by', person.referred_by)),
    'case', case when latest.id is not null then jsonb_strip_nulls(jsonb_build_object(
      'id', latest.id, 'seq', latest.seq, 'status', latest.status, 'module', latest.module,
      'incident', latest.incident, 'is_test', latest.is_test,
      'area', (select a.name from public.firm_areas a where a.id = latest.area_id))) end,
    'cases', case when person.id is not null then (
      select count(distinct cp.case_id) from public.case_parties cp
      join public.cases k on k.id = cp.case_id and k.org_id = conversation.org_id
      where cp.person_id = person.id) else 0 end,
    'lawyer', case when latest.responsible_id is not null then (
      select jsonb_build_object('id', p.id, 'name', p.display_name) from public.profiles p where p.id = latest.responsible_id) end
  );
end;
$$;

revoke all on function public.conversation_contact(uuid) from public, anon;
grant execute on function public.conversation_contact(uuid) to authenticated;
