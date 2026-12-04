-- ============================================================
-- 0326_reply_waits: how long a client waits for an answer, and who answered
-- it. M7 of the plan, item A, round 1 (the attendance screen), with one count
-- for the attendance screen and the Hoje, agreed with the session of the Hoje
-- on 2026-12-03.
--
-- A message of the firm is an answer or a notice (`wa_messages.reply`):
--   an answer  what the firm writes in the conversation itself: ONE's words in
--              its turn, a person's message from ONE's screen, the panel or
--              the firm's phone;
--   a notice   what a sweep sends on its own (a client's notice, a trip's day,
--              a welcome, a flight alert, a hearing's guide, a filing's ask,
--              later the payment reminders and the broadcasts): it answers
--              nobody. Its writer says so (`reply = false`); a template nobody
--              of the firm sent is one.
-- A reaction and WhatsApp's own notes are neither; what the client wrote and
-- the history brought in carry no mark.
--
-- A client's wait (`wa_waits`) starts at their oldest message nobody answered
-- (what they write meanwhile opens no second one), or when ONE calls a person
-- with nothing unanswered. A conversation has one open wait at most. While it
-- is open it is ONE's to answer when ONE holds the conversation, and the
-- team's when a person does. It ends at the first answer of who holds it: a
-- person's answer ends ONE's wait too, and ONE's answer never ends the team's.
-- It is dropped, and never counted, when ONE read it and chose not to answer
-- (its turn passed it with no answer of its own waiting for a person, or a
-- person refused that answer), when ONE called a person and was given the
-- conversation back before anybody answered, when the person asked to stop,
-- or when ONE held it past the 24 hours in which it may write.
--
-- `firm_reply_waits` gives the waits answered in a period, with who answered
-- and in how long, and the waits still open, with who owes the answer. It
-- leaves out the numbers of the simulator and the test, and the conversations
-- with the firm's own people (a member's WhatsApp, a hearing's attendee, the
-- firm's own number, a conversation ONE wrote a notice of the team to). The
-- Hoje reads its medians and what waits now; the attendance screen reads the
-- same open waits for "Esperando você", "Esperando há" and the long waits.
-- Time is elapsed time for now: the lawyers' hours come with front B.
-- ============================================================

-- ---------- An answer or a notice ----------

alter table public.wa_messages add column reply boolean;

create or replace function public.wa_messages_reply()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.direction <> 'out' or new.origin = 'history' or new.kind in ('reaction', 'system') then
    new.reply := null;
  elsif new.reply is null then
    -- A person's message (here, in the panel, on the firm's phone) or ONE's in the conversation answers; a
    -- template nobody of the firm sent is a sweep's notice.
    new.reply := new.origin = 'app' or new.ai_run_id is not null or new.sent_by is not null or new.template_name is null;
  end if;
  return new;
end;
$$;

revoke all on function public.wa_messages_reply() from public, anon, authenticated;

create trigger wa_messages_reply before insert on public.wa_messages
  for each row execute function public.wa_messages_reply();

-- What was written before, by the same rule; and what a notice's record points at is a notice, whoever the rule
-- would have taken it for.
update public.wa_messages
set reply = (origin = 'app' or ai_run_id is not null or sent_by is not null or template_name is null)
where direction = 'out' and origin <> 'history' and kind not in ('reaction', 'system');

update public.wa_messages m set reply = false
where m.reply and (
  exists (select 1 from public.client_notices n where n.message_id = m.id)
  or exists (select 1 from public.flight_alerts n where n.message_id = m.id)
  or exists (select 1 from public.trip_day_messages n where n.message_id = m.id)
  or exists (select 1 from public.passenger_welcomes n where n.message_id = m.id)
  or exists (select 1 from public.hearing_staff_messages n where n.message_id = m.id)
  or exists (select 1 from public.filing_waits_reminders n where n.message_id = m.id)
  or exists (select 1 from public.filing_batch_notices n where n.message_id = m.id)
  or exists (select 1 from public.filing_access_asks n where n.message_id = m.id)
  or exists (select 1 from public.filing_lookup_asks n where n.message_id = m.id)
);

-- ---------- A client's wait ----------

create table public.wa_waits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  conversation_id uuid not null,
  -- message: the client's oldest message nobody answered; call: ONE called a person with nothing unanswered.
  opened_by text not null,
  message_id uuid references public.wa_messages (id) on delete set null,
  started_at timestamptz not null,
  ended_at timestamptz,
  -- answered, by `answered_by` with `reply_message_id`; or dropped, for `dropped_why`, never counted.
  outcome text,
  answered_by text,
  reply_message_id uuid references public.wa_messages (id) on delete set null,
  dropped_why text,
  created_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (conversation_id, org_id) references public.wa_conversations (id, org_id) on delete cascade,
  constraint wa_waits_opened_by_check check (opened_by in ('message', 'call')),
  constraint wa_waits_end_check check (
    (ended_at is null and outcome is null and answered_by is null and dropped_why is null)
    or (ended_at >= started_at and outcome = 'answered' and answered_by in ('one', 'team') and dropped_why is null)
    or (ended_at >= started_at and outcome = 'dropped' and answered_by is null
        and dropped_why in ('no_reply', 'returned', 'stopped', 'window'))
  )
);

create unique index wa_waits_open_idx on public.wa_waits (conversation_id) where ended_at is null;
create index wa_waits_org_idx on public.wa_waits (org_id, ended_at);
create index wa_waits_reply_idx on public.wa_waits (reply_message_id) where reply_message_id is not null;

alter table public.wa_waits enable row level security;
revoke all on table public.wa_waits from public, anon, authenticated;
create policy "wa_waits_select_member" on public.wa_waits
  for select to authenticated using (public.is_org_member(org_id));
grant select on table public.wa_waits to authenticated;
create trigger guard_impersonation_wa_waits after insert or update or delete on public.wa_waits
  for each statement execute function public.guard_impersonation_readonly();

/** Whether an answer of ONE to a conversation waits for a person's "Enviar". Internal. */
create or replace function public.wa_conversation_answer_waits(target_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.approvals a
    join public.ai_runs r on r.id = a.run_id
    where a.status = 'pending' and a.task = 'atendimento.conversa'
      and r.subject_type = 'wa_conversation' and r.subject_id = target_conversation::text
  );
$$;

revoke all on function public.wa_conversation_answer_waits(uuid) from public, anon, authenticated;

/**
 * What the client wrote after a moment and nobody answered opens a wait, from the first such message, when no wait is
 * open. Internal.
 */
create or replace function public.wa_waits_reopen(target_conversation uuid, target_after timestamptz)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.wa_waits (org_id, conversation_id, opened_by, message_id, started_at)
  select m.org_id, m.conversation_id, 'message', m.id, least(coalesce(m.wa_timestamp, m.created_at), m.created_at)
  from public.wa_messages m
  where m.conversation_id = target_conversation and m.direction = 'in' and m.origin = 'cloud'
    and m.kind not in ('reaction', 'system')
    and least(coalesce(m.wa_timestamp, m.created_at), m.created_at) > coalesce(target_after, '-infinity'::timestamptz)
    and not exists (
      select 1 from public.wa_messages r
      where r.conversation_id = target_conversation and r.direction = 'out' and r.reply and r.created_at >= m.created_at
    )
  order by m.created_at, m.id
  limit 1
  on conflict (conversation_id) where ended_at is null do nothing;
$$;

revoke all on function public.wa_waits_reopen(uuid, timestamptz) from public, anon, authenticated;

/**
 * ONE read what waits in a conversation it holds and chose not to answer, with no answer of its own waiting for a
 * person: the wait is dropped, and what the client wrote after what ONE read opens the next one. Internal.
 */
create or replace function public.wa_waits_one_read(target_conversation uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  conversation public.wa_conversations%rowtype;
begin
  select * into conversation from public.wa_conversations where id = target_conversation;
  if conversation.id is null or conversation.agent <> 'one' or conversation.one_through is null
     or public.wa_conversation_answer_waits(target_conversation) then
    return;
  end if;
  update public.wa_waits set ended_at = greatest(now(), started_at), outcome = 'dropped', dropped_why = 'no_reply'
  where conversation_id = target_conversation and ended_at is null and opened_by = 'message'
    and started_at <= conversation.one_through;
  if found then
    perform public.wa_waits_reopen(target_conversation, conversation.one_through);
  end if;
end;
$$;

revoke all on function public.wa_waits_one_read(uuid) from public, anon, authenticated;

-- ---------- What opens and ends a wait ----------

/** A client's message opens a wait; an answer of who holds the conversation ends it. */
create or replace function public.wa_messages_waits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  moment timestamptz;
  holder text;
  open_wait public.wa_waits%rowtype;
  window_hours integer := coalesce((public.wa_setting('service_window_hours') #>> '{}')::integer, 24);
begin
  if new.direction = 'in' then
    if new.origin <> 'cloud' or new.kind in ('reaction', 'system') then
      return null;
    end if;
    moment := least(coalesce(new.wa_timestamp, new.created_at), new.created_at);
    select c.agent into holder from public.wa_conversations c where c.id = new.conversation_id;
    select * into open_wait from public.wa_waits w where w.conversation_id = new.conversation_id and w.ended_at is null
    for update;
    if open_wait.id is not null then
      -- ONE writes only inside the 24 hours: a wait it held past them is no longer its to answer.
      if holder = 'one' and open_wait.opened_by = 'message'
         and open_wait.started_at < moment - make_interval(hours => window_hours) then
        update public.wa_waits set ended_at = greatest(moment, started_at), outcome = 'dropped', dropped_why = 'window'
        where id = open_wait.id;
      else
        return null;
      end if;
    end if;
    insert into public.wa_waits (org_id, conversation_id, opened_by, message_id, started_at)
    values (new.org_id, new.conversation_id, 'message', new.id, moment)
    on conflict (conversation_id) where ended_at is null do nothing;
    return null;
  end if;

  if new.reply is not true then
    return null;
  end if;
  -- A person's answer ends any wait (their message takes the conversation over, 0048); ONE's, only its own.
  update public.wa_waits w set
    ended_at = greatest(new.created_at, w.started_at),
    outcome = 'answered',
    answered_by = case when new.by_one then 'one' else 'team' end,
    reply_message_id = new.id
  where w.conversation_id = new.conversation_id and w.ended_at is null and w.started_at <= new.created_at
    and (not new.by_one or exists (
      select 1 from public.wa_conversations c where c.id = new.conversation_id and c.agent = 'one'));
  return null;
end;
$$;

revoke all on function public.wa_messages_waits() from public, anon, authenticated;

create trigger wa_messages_waits after insert on public.wa_messages
  for each row execute function public.wa_messages_waits();

/** ONE calls a person: a wait of the team, unless the client's already runs. Given back first, the call's is dropped. */
create or replace function public.wa_conversation_events_waits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  since timestamptz;
begin
  if new.kind = 'person_called' then
    insert into public.wa_waits (org_id, conversation_id, opened_by, started_at)
    values (new.org_id, new.conversation_id, 'call', new.created_at)
    on conflict (conversation_id) where ended_at is null do nothing;
  elsif new.kind = 'returned_to_one' then
    update public.wa_waits set ended_at = greatest(new.created_at, started_at), outcome = 'dropped', dropped_why = 'returned'
    where conversation_id = new.conversation_id and ended_at is null and opened_by = 'call'
    returning started_at into since;
    if since is not null then
      -- What the client wrote while the call waited, and nobody answered, is ONE's to answer now.
      perform public.wa_waits_reopen(new.conversation_id, since);
    end if;
  end if;
  return null;
end;
$$;

revoke all on function public.wa_conversation_events_waits() from public, anon, authenticated;

create trigger wa_conversation_events_waits after insert on public.wa_conversation_events
  for each row execute function public.wa_conversation_events_waits();

/** ONE's turn passed what waits with no answer of its own: ONE chose not to answer. */
create or replace function public.wa_conversations_one_read()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.one_through is not null and new.one_through is distinct from old.one_through and new.agent = 'one' then
    perform public.wa_waits_one_read(new.id);
  end if;
  return null;
end;
$$;

revoke all on function public.wa_conversations_one_read() from public, anon, authenticated;

create trigger wa_conversations_one_read after update of one_through on public.wa_conversations
  for each row execute function public.wa_conversations_one_read();

/** A person of the firm refused ONE's answer: what it read is left with no answer of ONE. */
create or replace function public.approvals_one_answer_refused()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  conversation uuid;
begin
  if new.task = 'atendimento.conversa' and old.status = 'pending' and new.status = 'rejected' then
    select r.subject_id::uuid into conversation from public.ai_runs r
    where r.id = new.run_id and r.subject_type = 'wa_conversation'
      and r.subject_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    if conversation is not null then
      perform public.wa_waits_one_read(conversation);
    end if;
  end if;
  return null;
end;
$$;

revoke all on function public.approvals_one_answer_refused() from public, anon, authenticated;

create trigger approvals_one_answer_refused after update of status on public.approvals
  for each row execute function public.approvals_one_answer_refused();

/** The person asked to stop: nobody owes them an answer. */
create or replace function public.wa_optouts_waits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.wa_waits w set ended_at = greatest(now(), w.started_at), outcome = 'dropped', dropped_why = 'stopped'
  from public.wa_conversations c
  where c.id = w.conversation_id and c.org_id = new.org_id and c.contact_wa_id = new.contact_wa_id
    and w.ended_at is null;
  return null;
end;
$$;

revoke all on function public.wa_optouts_waits() from public, anon, authenticated;

create trigger wa_optouts_waits after insert on public.wa_optouts
  for each row execute function public.wa_optouts_waits();

-- ---------- The waits of what was written before ----------

-- Each conversation told again in the order it happened: who held it (ONE until a person took it or was called), what
-- the client wrote, who answered. What is still open at the end is weighed as the triggers weigh it now.
do $$
declare
  conversation record;
  item record;
  holder text;
  open_id uuid;
  open_start timestamptz;
  open_by text;
  unanswered_id uuid;
  unanswered_at timestamptz;
  window_hours integer := coalesce((public.wa_setting('service_window_hours') #>> '{}')::integer, 24);
begin
  for conversation in select c.id, c.org_id from public.wa_conversations c order by c.created_at, c.id loop
    holder := 'one';
    open_id := null;
    unanswered_id := null;
    for item in
      select x.* from (
        select m.created_at as happened_at, 0 as ord, 'message' as source, m.id, m.direction, m.origin, m.kind, m.reply, m.by_one,
               least(coalesce(m.wa_timestamp, m.created_at), m.created_at) as moment, null::text as event_kind
        from public.wa_messages m where m.conversation_id = conversation.id
        union all
        select e.created_at, 1, 'event', e.id, null, null, null, null, null, e.created_at, e.kind
        from public.wa_conversation_events e
        where e.conversation_id = conversation.id and e.kind in ('person_called', 'taken_over', 'returned_to_one', 'set_aside')
      ) x
      order by x.happened_at, x.ord, x.id
    loop
      if item.source = 'event' then
        if item.event_kind = 'person_called' then
          holder := 'person';
          if open_id is null then
            insert into public.wa_waits (org_id, conversation_id, opened_by, started_at, created_at)
            values (conversation.org_id, conversation.id, 'call', item.happened_at, item.happened_at)
            returning id into open_id;
            open_start := item.happened_at;
            open_by := 'call';
          end if;
        elsif item.event_kind in ('taken_over', 'set_aside') then
          holder := 'person';
        elsif item.event_kind = 'returned_to_one' then
          holder := 'one';
          if open_id is not null and open_by = 'call' then
            update public.wa_waits set ended_at = greatest(item.happened_at, started_at), outcome = 'dropped', dropped_why = 'returned'
            where id = open_id;
            open_id := null;
            if unanswered_id is not null and unanswered_at > open_start then
              insert into public.wa_waits (org_id, conversation_id, opened_by, message_id, started_at, created_at)
              values (conversation.org_id, conversation.id, 'message', unanswered_id, unanswered_at, item.happened_at)
              returning id into open_id;
              open_start := unanswered_at;
              open_by := 'message';
            end if;
          end if;
        end if;
      elsif item.direction = 'in' then
        if item.origin = 'cloud' and item.kind not in ('reaction', 'system') then
          if unanswered_id is null then
            unanswered_id := item.id;
            unanswered_at := item.moment;
          end if;
          if open_id is not null and holder = 'one' and open_by = 'message'
             and open_start < item.moment - make_interval(hours => window_hours) then
            update public.wa_waits set ended_at = greatest(item.moment, started_at), outcome = 'dropped', dropped_why = 'window'
            where id = open_id;
            open_id := null;
          end if;
          if open_id is null then
            insert into public.wa_waits (org_id, conversation_id, opened_by, message_id, started_at, created_at)
            values (conversation.org_id, conversation.id, 'message', item.id, item.moment, item.happened_at)
            returning id into open_id;
            open_start := item.moment;
            open_by := 'message';
          end if;
        end if;
      elsif item.reply then
        unanswered_id := null;
        if open_id is not null and item.happened_at >= open_start and (not item.by_one or holder = 'one') then
          update public.wa_waits set
            ended_at = greatest(item.happened_at, started_at), outcome = 'answered',
            answered_by = case when item.by_one then 'one' else 'team' end, reply_message_id = item.id
          where id = open_id;
          open_id := null;
        end if;
        if not item.by_one then
          holder := 'person';
        end if;
      end if;
    end loop;
  end loop;

  -- Who asked to stop is owed no answer; what ONE read and chose not to answer is dropped.
  update public.wa_waits w set ended_at = greatest(now(), w.started_at), outcome = 'dropped', dropped_why = 'stopped'
  from public.wa_conversations c
  where c.id = w.conversation_id and w.ended_at is null
    and exists (select 1 from public.wa_optouts o where o.org_id = c.org_id and o.contact_wa_id = c.contact_wa_id);
  perform public.wa_waits_one_read(w.conversation_id)
  from public.wa_waits w
  where w.ended_at is null and w.opened_by = 'message';
end;
$$;

-- ---------- Who the conversation is with ----------

/**
 * Whether a conversation is with the firm's own people: a member's WhatsApp, a hearing's attendee or the firm's own
 * number, or a conversation ONE wrote a notice of the team to (a hearing's guide, a filing's ask). Internal.
 */
create or replace function public.wa_conversation_of_team(target_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.wa_conversations c
    where c.id = target_conversation and (
      exists (
        select 1 from public.memberships m join public.profiles p on p.id = m.user_id
        where m.org_id = c.org_id and p.whatsapp = any (public.wa_phone_variants(c.contact_wa_id)))
      or exists (
        select 1 from public.hearing_contacts h
        where h.org_id = c.org_id and h.phone = any (public.wa_phone_variants(c.contact_wa_id)))
      or exists (
        select 1 from public.hearings h
        where h.org_id = c.org_id and h.attendee_phone = any (public.wa_phone_variants(c.contact_wa_id)))
      or exists (
        select 1 from public.wa_numbers n
        where n.org_id = c.org_id
          and regexp_replace(coalesce(n.display_phone_number, ''), '\D', '', 'g') = any (public.wa_phone_variants(c.contact_wa_id)))
      or exists (
        select 1 from public.wa_messages m
        where m.conversation_id = c.id and m.direction = 'out' and (
          exists (select 1 from public.hearing_staff_messages s where s.message_id = m.id)
          or exists (select 1 from public.filing_waits_reminders s where s.message_id = m.id)
          or exists (select 1 from public.filing_batch_notices s where s.message_id = m.id)
          or exists (select 1 from public.filing_access_asks s where s.message_id = m.id)
          or exists (select 1 from public.filing_lookup_asks s where s.message_id = m.id)))
    )
  );
$$;

revoke all on function public.wa_conversation_of_team(uuid) from public, anon, authenticated;

-- ---------- What the Hoje and the attendance screen read ----------

/**
 * The waits of a firm's clients: each answered in the period, with who answered (`one` or `team`), when and in how
 * many seconds, and each still open, with who owes the answer and no end. ONE's waits past the 24 hours in which it
 * may write are no longer open for it. The simulator's and the test's numbers and the conversations with the firm's
 * own people are left out. A period of 92 days at most. Anybody of the firm.
 */
create or replace function public.firm_reply_waits(target_org uuid, target_from timestamptz, target_to timestamptz)
returns table (
  conversation_id uuid,
  side text,
  opened_by text,
  started_at timestamptz,
  ended_at timestamptz,
  seconds integer,
  reply_message_id uuid
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  window_hours integer := coalesce((public.wa_setting('service_window_hours') #>> '{}')::integer, 24);
begin
  if auth.uid() is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if target_from is null or target_to is null or target_to <= target_from or target_to - target_from > interval '92 days' then
    raise exception 'invalid_period' using errcode = '22023';
  end if;
  return query
  select w.conversation_id,
         case when w.ended_at is not null then w.answered_by when c.agent = 'one' then 'one' else 'team' end,
         w.opened_by, w.started_at, w.ended_at,
         case when w.ended_at is not null then floor(extract(epoch from w.ended_at - w.started_at))::integer end,
         w.reply_message_id
  from public.wa_waits w
  join public.wa_conversations c on c.id = w.conversation_id
  join public.wa_numbers n on n.id = c.number_id
  where w.org_id = target_org
    and n.provider not in ('simulator', 'test')
    and (
      (w.outcome = 'answered' and w.ended_at >= target_from and w.ended_at < target_to)
      or (w.ended_at is null and not (
        c.agent = 'one' and w.opened_by = 'message' and w.started_at < now() - make_interval(hours => window_hours)))
    )
    and not public.wa_conversation_of_team(c.id)
  order by w.started_at, w.id;
end;
$$;

revoke all on function public.firm_reply_waits(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.firm_reply_waits(uuid, timestamptz, timestamptz) to authenticated;
