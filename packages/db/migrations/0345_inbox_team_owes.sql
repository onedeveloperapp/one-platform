-- ============================================================
-- 0345_inbox_team_owes: the attendance screen's "Esperando você" read from
-- the one rule the bell and the Hoje read (`wa_team_owes`, 0332).
--
-- `firm_inbox` (0327) decided by itself which conversations wait for a
-- person of the firm: an open wait on the team's side, or an answer of ONE
-- waiting for "Enviar". UI's Hoje (0332) wrote that rule once, as
-- `wa_team_owes`, so the bell, the Hoje and this screen say one number; the
-- screen now reads it, and its list of what waits is in the order the bell
-- lists them: since the wait opened or ONE's answer waits, whichever first
-- (a conversation passed to who reads still comes first). Nothing else of
-- the function changes: its arguments, views, counts and answer are 0327's.
-- ============================================================

/**
 * The conversations of a firm (0327's, its "Esperando você" read from `wa_team_owes` since 0345). Views: todas,
 * com-one (ONE answers alone: it holds the conversation and no answer of its waits for "Enviar"), esperando-voce (what
 * `wa_team_owes` says waits for a person of the firm: a person wrote and a person holds it, ONE called a person, or
 * an answer of ONE waits; the ones passed to who reads first, then the longest wait), longa-espera (an open wait of
 * the setting's hours or more), minhas (held by who reads), and 0109's: esperando, fechando, chamou, resposta,
 * com-pessoa, nao-lidas, falhou, pararam. Filters: the module, the person who holds it, the area. The search reads the
 * name, the number and the messages. Counts per view over the filtered conversations. Anybody of the firm.
 */
create or replace function public.firm_inbox(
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
  ), owes as (
    -- What waits for a person of the firm now, by the one rule the bell and the Hoje read too (0332).
    select o.conversation_id, o.since from public.wa_team_owes(target_org) o
  ), flagged as (
    select c.id, c.contact_wa_id, c.saved_name, c.contact_name, c.last_message_at, c.assigned_to,
           w.waiting,
           (w.waiting and public.wa_window_open(c.last_inbound_at)
             and public.wa_window_closes_at(c.last_inbound_at) < now() + make_interval(hours => closing_hours)) as closing,
           (c.called_reason is not null) as called,
           (rp.conversation_id is not null) as reply,
           (c.agent = 'person') as with_person,
           (c.agent = 'one' and rp.conversation_id is null) as with_one,
           (tw.conversation_id is not null) as asks_team,
           (ow.started_at is not null and ow.started_at <= now() - make_interval(hours => long_hours)) as long_wait,
           (c.agent = 'person' and c.assigned_to = me) as mine,
           ow.started_at as wait_since,
           tw.since as owes_since,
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
    left join owes tw on tw.conversation_id = c.id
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
    -- the longest wait, since the wait opened or ONE's answer waits for "Enviar", as the bell lists them (0332).
    select mt.id, row_number() over (
      order by
        case when wanted = 'esperando-voce' then (mt.assigned_to is not distinct from me) end desc nulls last,
        case when wanted = 'esperando-voce' and sort_by = 'recent' then mt.owes_since end asc nulls last,
        case when wanted = 'longa-espera' and sort_by = 'recent' then mt.wait_since end asc nulls last,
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
