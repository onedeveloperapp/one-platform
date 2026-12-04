-- ============================================================
-- 0329_team_rooms: the team's rooms in ONE (M7 of the plan, item A, round
-- 1; the canvas the owner approved on 2026-12-03).
--
-- The rooms of 0238 (`chatwoot_rooms`: a name and its people, made by who
-- administers the firm or a partner) now hold their messages in ONE
-- (`team_room_messages`), beside the firm's conversations. Only a room's
-- people read and write in it; a message may call some of them with @, and
-- the app tells who it calls on the bell and the browser. Each person's
-- last read of a room (`team_room_reads`) gives how many messages wait for
-- them there. An archived room keeps its messages and takes no new one. What
-- a room held in the panel stays in the panel.
--
-- `firm_inbox_pulse` (0327) is given again with the rooms of who reads, the
-- texts left for later (0328) and the open conversation's events, and reads
-- only the last 30 days of what moves.
-- ============================================================

-- ---------- What is written in a room ----------

create table public.team_room_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  room_id uuid not null,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null,
  -- Who of the room the message calls (each told by the app on the bell and the browser).
  mentions uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (org_id, room_id) references public.chatwoot_rooms (org_id, id) on delete cascade,
  constraint team_room_messages_body_check check (char_length(btrim(body)) between 1 and 2000),
  constraint team_room_messages_mentions_check check (cardinality(mentions) <= 20)
);

create index team_room_messages_room_idx on public.team_room_messages (room_id, created_at);
create index team_room_messages_org_idx on public.team_room_messages (org_id, created_at);

alter table public.team_room_messages enable row level security;
revoke all on table public.team_room_messages from public, anon, authenticated;
-- Read by the room's people only: who manages the rooms chooses who is in each, and reads none it is not in.
create policy "team_room_messages_select_member" on public.team_room_messages
  for select to authenticated using (public.is_org_member(org_id) and public.in_room(room_id));
grant select on table public.team_room_messages to authenticated;
create trigger guard_impersonation_team_room_messages after insert or update or delete on public.team_room_messages
  for each statement execute function public.guard_impersonation_readonly();

-- Each person's last read of each room they are in.
create table public.team_room_reads (
  room_id uuid not null,
  org_id uuid not null,
  user_id uuid not null,
  read_at timestamptz not null default now(),
  primary key (room_id, user_id),
  foreign key (org_id, room_id) references public.chatwoot_rooms (org_id, id) on delete cascade,
  -- Who leaves the firm leaves its rooms, and what they read.
  foreign key (org_id, user_id) references public.memberships (org_id, user_id) on delete cascade
);

alter table public.team_room_reads enable row level security;
revoke all on table public.team_room_reads from public, anon, authenticated;
create policy "team_room_reads_select_own" on public.team_room_reads
  for select to authenticated using (user_id = auth.uid());
grant select on table public.team_room_reads to authenticated;
create trigger guard_impersonation_team_room_reads after insert or update or delete on public.team_room_reads
  for each statement execute function public.guard_impersonation_readonly();

/**
 * A message in a room, by one of its people; the room in use. Who it calls must be of the room; answers the ones it
 * calls, but its author, for the app to tell them. What the author wrote is read by them. Never a support visit.
 */
create or replace function public.post_room_message(target_room uuid, target_body text, target_mentions uuid[] default '{}')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  room public.chatwoot_rooms%rowtype;
  message_body text := btrim(coalesce(target_body, ''));
  called uuid[];
  posted uuid;
begin
  if me is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.is_impersonated() then
    raise exception 'not_allowed_in_support_session' using errcode = '42501';
  end if;
  select * into room from public.chatwoot_rooms where id = target_room;
  if not found or not public.is_org_member(room.org_id)
     or not exists (select 1 from public.chatwoot_room_members m where m.room_id = room.id and m.user_id = me) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if room.archived_at is not null then
    return jsonb_build_object('ok', false, 'code', 'archived');
  end if;
  if char_length(message_body) = 0 then
    return jsonb_build_object('ok', false, 'code', 'empty');
  end if;
  if char_length(message_body) > 2000 then
    return jsonb_build_object('ok', false, 'code', 'too_long');
  end if;
  if coalesce(cardinality(target_mentions), 0) > 20 then
    return jsonb_build_object('ok', false, 'code', 'too_many_mentions');
  end if;
  if exists (
    select 1 from unnest(coalesce(target_mentions, '{}')) as wanted (id)
    where wanted.id <> me
      and not exists (select 1 from public.chatwoot_room_members m where m.room_id = room.id and m.user_id = wanted.id)
  ) then
    return jsonb_build_object('ok', false, 'code', 'person_not_found');
  end if;
  select coalesce(array_agg(distinct m.user_id), '{}') into called
  from public.chatwoot_room_members m
  where m.room_id = room.id and m.user_id = any (coalesce(target_mentions, '{}')) and m.user_id <> me;

  insert into public.team_room_messages (org_id, room_id, author_id, body, mentions)
  values (room.org_id, room.id, me, message_body, called)
  returning id into posted;
  insert into public.team_room_reads (room_id, org_id, user_id, read_at)
  values (room.id, room.org_id, me, now())
  on conflict (room_id, user_id) do update set read_at = excluded.read_at;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (room.org_id, me, 'atendimento.room_message', 'chatwoot_room', room.id::text,
          jsonb_build_object('message_id', posted, 'mentions', cardinality(called)));
  return jsonb_build_object('ok', true, 'code', 'posted', 'id', posted, 'mentions', to_jsonb(called));
end;
$$;

revoke all on function public.post_room_message(uuid, text, uuid[]) from public, anon;
grant execute on function public.post_room_message(uuid, text, uuid[]) to authenticated;

/** Who opened a room read what is in it. One of its people; a support visit leaves it as it found it. */
create or replace function public.mark_room_read(target_room uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  room public.chatwoot_rooms%rowtype;
begin
  if me is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into room from public.chatwoot_rooms where id = target_room;
  if not found or not public.is_org_member(room.org_id)
     or not exists (select 1 from public.chatwoot_room_members m where m.room_id = room.id and m.user_id = me) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if public.is_impersonated() then
    return jsonb_build_object('ok', true, 'code', 'unchanged');
  end if;
  insert into public.team_room_reads (room_id, org_id, user_id, read_at)
  values (room.id, room.org_id, me, now())
  on conflict (room_id, user_id) do update set read_at = greatest(public.team_room_reads.read_at, excluded.read_at);
  return jsonb_build_object('ok', true, 'code', 'read');
end;
$$;

revoke all on function public.mark_room_read(uuid) from public, anon;
grant execute on function public.mark_room_read(uuid) to authenticated;

/**
 * The rooms in use of who reads, by name, with how many messages of others wait for them in each and when the last
 * was written; whether they manage the firm's rooms. Anybody of the firm.
 */
create or replace function public.firm_team_rooms(target_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'manages', public.manages_rooms(target_org) and not public.is_impersonated(),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'name', r.name,
        'unread', (
          select count(*) from public.team_room_messages t
          where t.room_id = r.id and t.author_id is distinct from me
            and t.created_at > coalesce((select x.read_at from public.team_room_reads x where x.room_id = r.id and x.user_id = me),
                                        '-infinity'::timestamptz)),
        'last_at', (select max(t.created_at) from public.team_room_messages t where t.room_id = r.id)
      ) order by lower(r.name), r.id)
      from public.chatwoot_rooms r
      join public.chatwoot_room_members m on m.room_id = r.id and m.user_id = me
      where r.org_id = target_org and r.archived_at is null
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.firm_team_rooms(uuid) from public, anon;
grant execute on function public.firm_team_rooms(uuid) to authenticated;

-- ---------- The mark the screen follows ----------

/**
 * The mark the attendance screen follows: what its list, its open conversation and its rooms show (each conversation's
 * last message, unread count, holder and call, the open waits, the notes, the answers of ONE that wait, who asked to
 * stop, the quick replies, the texts left for later, the open conversation's messages with their status and its
 * events, and the messages of who reads's rooms with their reads), never a time of bookkeeping. Of what moves, the
 * last 30 days. Anybody of the firm.
 */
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
