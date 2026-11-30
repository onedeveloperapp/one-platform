-- ============================================================
-- 0317 · The lawyer's extension: its version, and the lookup with no panel open (2026-11-30)
-- ============================================================
--
-- The owner, asked how ONE depends less on its operator (an extension loaded by hand never updates itself, and the
-- lookup of 0314 waited for the lawyer to open its panel): "sim, pode seguir como sugerido". Three parts, the first
-- in the app's code alone (ONE's server checks each plan of the robot before it reaches the extension); here:
--
-- - What each extension is (`extension_links.version`, said in every call from version 0.6.0), and the least version
--   ONE gives work to (`platform_settings.extension`, data): an extension below it, or one that says no version, takes
--   no batch and no lookup, its reports still taken, and ONE's screens say to update it.
-- - The lookup with no panel open, the lawyer's choice per extension (`extension_links.background_lookups`, on unless
--   they turn it off): while the lawyer works logged in at the court's system, their extension looks up there by
--   itself in a tab of its own, opened at the system's entry (`court_screen_systems.entry_path`) or, where none is
--   named, at the page the lawyer last opened there logged in with nothing after its path, which their browser keeps.
--   What it cannot do alone (a login, a code, a question of the screen) ends the lookup with `unattended_*`, which
--   leaves it to the panel at once and, twice in a day, ends the lookups with no panel for that filing that day.
-- - A filing that may be at the court and stays owed a lookup for a day is told once to the lawyer of its batch, on
--   the bell and on their WhatsApp (`filing_lookup_asks`, the template of `filing_batch_waits` of 0284).
--
-- Every person, number and text of its tests is invented.

-- ---------- What each extension is, and what it may do alone ----------

alter table public.extension_links add column version text;
alter table public.extension_links add column background_lookups boolean not null default true;
alter table public.extension_links add constraint extension_links_version_check
  check (version is null or version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$');

-- The columns a member reads are granted one by one (0263).
grant select (version, background_lookups) on public.extension_links to authenticated;

-- The least version ONE gives a batch or a lookup to: the first that says its version and checks each element before
-- it acts. Public: the member's settings compare with it.
insert into public.platform_settings (key, value, is_public)
values ('extension', jsonb_build_object('minimum_version', '0.6.0'), true)
on conflict (key) do nothing;

-- Where a tab of ONE's own opens at a system to look up a filing with no panel open, once a lawyer's tab there is
-- logged in. None: the page the lawyer last opened there logged in with nothing after its path (their browser keeps it,
-- never ONE); and with neither, no lookup with no panel open at that system.
alter table public.court_screen_systems add column entry_path text;
alter table public.court_screen_systems add constraint court_screen_systems_entry_check
  check (entry_path is null or entry_path ~ '^/[A-Za-z0-9/._-]{0,120}$');

/** The least version ONE gives work to, as `platform_settings.extension` says it. Internal. */
create or replace function public.extension_minimum_version()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select nullif(s.value ->> 'minimum_version', '')
  from public.platform_settings s
  where s.key = 'extension';
$$;

revoke all on function public.extension_minimum_version() from public, anon, authenticated;
grant execute on function public.extension_minimum_version() to service_role;

drop function public.extension_link_of(text);

/**
 * Who an extension is by its token (0263), now with the version it says (kept when it is one), whether it looks up
 * alone, and the least version ONE gives work to. Service role.
 */
create or replace function public.extension_link_of(target_token_hash text, target_version text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  link public.extension_links%rowtype;
  said text := case when target_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' then target_version end;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if target_token_hash is null or target_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;
  select * into link from public.extension_links
  where token_hash = target_token_hash and ended_at is null;
  if not found or not exists (
    select 1 from public.memberships m
    where m.org_id = link.org_id and m.user_id = link.user_id and m.firm_function in ('socio', 'advogado')
  ) then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;
  update public.extension_links set
    last_seen_at = case
      when last_seen_at is null or last_seen_at < now() - interval '1 minute' then now() else last_seen_at end,
    version = coalesce(said, version)
  where id = link.id
    and (last_seen_at is null or last_seen_at < now() - interval '1 minute' or version is distinct from coalesce(said, version));
  return jsonb_build_object(
    'ok', true, 'link_id', link.id, 'org_id', link.org_id, 'user_id', link.user_id,
    'background', link.background_lookups, 'minimum', public.extension_minimum_version());
end;
$$;

revoke all on function public.extension_link_of(text, text) from public, anon, authenticated;
grant execute on function public.extension_link_of(text, text) to service_role;

/**
 * Whether a lawyer's extension looks up alone, while they work logged in at the court's system: the lawyer's own
 * choice, from the extension's panel (the service role, for the link that calls) or from ONE (the lawyer themself).
 */
create or replace function public.set_extension_link_background(target_link uuid, target_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  link public.extension_links%rowtype;
begin
  if target_link is null or target_on is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_data');
  end if;
  select * into link from public.extension_links
  where id = target_link and linked_at is not null and ended_at is null
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if auth.role() is distinct from 'service_role' and (auth.uid() is null or auth.uid() <> link.user_id) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if link.background_lookups = target_on then
    return jsonb_build_object('ok', true, 'code', 'unchanged');
  end if;
  update public.extension_links set background_lookups = target_on where id = link.id;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (link.org_id, link.user_id, 'extension_link.background', 'extension_link', link.id::text,
          jsonb_build_object('on', target_on));
  return jsonb_build_object('ok', true, 'code', case when target_on then 'on' else 'off' end);
end;
$$;

revoke all on function public.set_extension_link_background(uuid, boolean) from public, anon;
grant execute on function public.set_extension_link_background(uuid, boolean) to authenticated, service_role;

-- ---------- What a lawyer's extension may look up, and whether alone ----------

drop function public.filing_lookups_owed(uuid, uuid);

/**
 * What a lawyer's extension may look up now (0314), and whether it may with no panel open (`unattended`): fewer than
 * two lookups of the filing ended in the last day by what no one was there to do. Such an end never holds the lookup
 * back from the panel, as a stop of the lawyer's own holds it for an hour. Service role.
 */
create or replace function public.filing_lookups_owed(target_org uuid, target_person uuid)
returns table (submission_id uuid, system_key text, case_seq integer, client text, sent_at timestamptz,
               unattended boolean)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, public.filing_lookup_system(s), k.seq,
         (select split_part(btrim(p.full_name), ' ', 1)
          from public.proceeding_parties pp
          join public.case_parties cp on cp.id = pp.party_id and cp.role = 'claimant'
          join public.people p on p.id = cp.person_id
          where pp.proceeding_id = s.proceeding_id
          order by cp.created_at, cp.id
          limit 1),
         s.sent_at,
         (select count(*) from public.filing_lookups l
          where l.submission_id = s.id and l.status = 'stopped' and l.error like 'unattended\_%'
            and l.finished_at > now() - interval '1 day') < 2
  from public.filing_submissions s
  join public.cases k on k.id = s.case_id and k.status not in ('closed', 'declined')
  where s.org_id = target_org
    and s.status = 'unknown'
    and public.filing_lookup_system(s) is not null
    and exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = target_person)
    and (
      exists (
        select 1 from public.proceeding_lawyers pl
        where pl.proceeding_id = s.proceeding_id and pl.user_id = target_person)
      or exists (select 1 from public.filing_batches b where b.id = s.batch_id and b.person_id = target_person)
    )
    and not exists (
      select 1 from public.filing_lookups l
      where l.submission_id = s.id and (
        (l.status = 'working' and l.claimed_at > now() - interval '10 minutes')
        or (l.status in ('not_found', 'unclear') and l.finished_at > now() - interval '1 day')
        or (l.status = 'stopped' and l.finished_at > now() - interval '1 hour'
            and coalesce(l.error, '') not like 'unattended\_%')
      ))
    and (select count(*) from public.filing_lookups l
         where l.submission_id = s.id and l.status in ('not_found', 'unclear')) < 3
  order by s.sent_at nulls last, s.id
  limit 20;
$$;

revoke all on function public.filing_lookups_owed(uuid, uuid) from public, anon, authenticated;
grant execute on function public.filing_lookups_owed(uuid, uuid) to service_role;

-- ---------- A filing owed a lookup for a day, told to its lawyer ----------

create table public.filing_lookup_asks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  submission_id uuid not null,
  case_id uuid not null references public.cases (id) on delete cascade,
  system_key text not null references public.court_screen_systems (key) on update cascade on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  phone text,
  status text not null,
  reason text,
  message_id uuid references public.wa_messages (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (submission_id, user_id),
  foreign key (submission_id, org_id) references public.filing_submissions (id, org_id) on delete cascade,
  constraint filing_lookup_asks_phone_check check (phone is null or phone ~ '^[0-9]{12,15}$'),
  constraint filing_lookup_asks_status_check check (status in ('sent', 'skipped')),
  constraint filing_lookup_asks_reason_check check ((status = 'skipped') = (reason is not null)
    and (reason is null or reason ~ '^[a-z][a-z_]{2,40}$'))
);

create index filing_lookup_asks_org_idx on public.filing_lookup_asks (org_id, created_at desc);
create index filing_lookup_asks_case_idx on public.filing_lookup_asks (case_id);
create index filing_lookup_asks_user_idx on public.filing_lookup_asks (user_id);

alter table public.filing_lookup_asks enable row level security;
create policy "filing_lookup_asks_select_member" on public.filing_lookup_asks
  for select to authenticated using (public.is_org_member(org_id));
revoke all on table public.filing_lookup_asks from public, anon, authenticated;
grant select on table public.filing_lookup_asks to authenticated;
create trigger guard_impersonation_filing_lookup_asks after insert or update or delete on public.filing_lookup_asks
  for each statement execute function public.guard_impersonation_readonly();

/**
 * Each filing that may be at the court and is still owed a lookup a day after it went (or was found unknown), with the
 * lawyer of its batch, not yet told; the oldest first, and one filing and one lawyer when asked for. Service role.
 */
create or replace function public.filing_lookup_asks_owed(
  target_limit integer default 50,
  target_submission uuid default null,
  target_user uuid default null
)
returns table (submission_id uuid, org_id uuid, case_id uuid, seq integer, system_key text, system_name text,
               user_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.org_id, s.case_id, k.seq, cs.key, cs.name, b.person_id
  from public.filing_submissions s
  join public.filing_batches b on b.id = s.batch_id
  join public.cases k on k.id = s.case_id
  join public.court_screen_systems cs on cs.key = public.filing_lookup_system(s)
  where auth.role() = 'service_role'
    and s.status = 'unknown'
    and b.person_id is not null
    and (target_submission is null or s.id = target_submission)
    and (target_user is null or b.person_id = target_user)
    and coalesce(s.sent_at, s.updated_at) < now() - interval '1 day'
    and exists (
      select 1 from public.filing_lookups_owed(s.org_id, b.person_id) o where o.submission_id = s.id)
    and not exists (
      select 1 from public.filing_lookup_asks a where a.submission_id = s.id and a.user_id = b.person_id)
  order by coalesce(s.sent_at, s.updated_at), s.id
  limit greatest(least(coalesce(target_limit, 50), 500), 1);
$$;

revoke all on function public.filing_lookup_asks_owed(integer, uuid, uuid) from public, anon, authenticated;
grant execute on function public.filing_lookup_asks_owed(integer, uuid, uuid) to service_role;

/**
 * Keeps ONE's word to a lawyer that a filing of theirs waits for a lookup (0317), once per filing and lawyer, while it
 * is still owed, and writes it to their WhatsApp as the firm's template of `filing_batch_waits`; what cannot go there
 * is kept as skipped with why, and the bell rings all the same. Answers the lawyer, the case and the message queued,
 * for the outbox. Service role.
 */
create or replace function public.reserve_filing_lookup_ask(
  target_submission uuid,
  target_user uuid,
  target_params text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  owed record;
  notice public.notice_kinds%rowtype;
  template public.wa_templates%rowtype;
  sender public.wa_numbers%rowtype;
  phone text;
  conversation uuid;
  message uuid;
  kept uuid;
  rendered text;
  skip text;
  answer jsonb;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if target_submission is null or target_user is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_data');
  end if;
  -- One word at a time per filing: two rounds never both write it.
  perform 1 from public.filing_submissions where id = target_submission for update;
  select * into owed from public.filing_lookup_asks_owed(1, target_submission, target_user);
  if owed.submission_id is null then
    return jsonb_build_object('ok', true, 'code', 'not_owed');
  end if;
  answer := jsonb_build_object('ok', true, 'user_id', owed.user_id, 'case_id', owed.case_id,
                               'system_key', owed.system_key);

  select p.whatsapp into phone from public.profiles p where p.id = owed.user_id;
  select * into notice from public.notice_kinds k where k.kind = 'filing_batch_waits';
  select t.* into template from public.wa_templates t
  join public.firm_notice_kinds k on k.template_id = t.id
  where k.org_id = owed.org_id and k.kind = 'filing_batch_waits' and k.enabled
    and t.status = 'approved' and t.category = 'utility';
  if found then
    select n.* into sender from public.wa_numbers n
    join public.connections cn on cn.id = n.connection_id and cn.status = 'connected'
    where n.org_id = owed.org_id and n.waba_id = template.waba_id and n.status = 'active' and n.provider <> 'test'
    order by n.connected_at
    limit 1;
  end if;

  skip := case
    when phone is null then 'no_phone'
    when exists (
      select 1 from public.wa_optouts o
      where o.org_id = owed.org_id and o.contact_wa_id = any (public.wa_phone_variants(phone))
    ) then 'opted_out'
    when template.id is null then 'no_template'
    when sender.id is null then 'no_number'
    when target_params is null or cardinality(target_params) <> cardinality(notice.params)
         or template.param_count <> cardinality(target_params)
         or array_position(target_params, null) is not null
         or exists (select 1 from unnest(target_params) as v(value)
                    where public.notice_value(v.value) is null or public.notice_value(v.value) <> v.value)
      then 'invalid_values'
  end;
  if skip is not null then
    insert into public.filing_lookup_asks (org_id, submission_id, case_id, system_key, user_id, phone, status, reason)
    values (owed.org_id, owed.submission_id, owed.case_id, owed.system_key, owed.user_id, phone, 'skipped', skip)
    on conflict (submission_id, user_id) do nothing
    returning id into kept;
    if kept is null then
      return jsonb_build_object('ok', true, 'code', 'already');
    end if;
    insert into public.audit_events (org_id, actor_id, actor_type, action, entity_type, entity_id, metadata)
    values (owed.org_id, null, 'system', 'filing_lookup.asked', 'filing_submission', owed.submission_id::text,
            jsonb_build_object('system', owed.system_key, 'whatsapp', skip));
    return answer || jsonb_build_object('code', 'skipped', 'reason', skip);
  end if;

  select wc.id into conversation from public.wa_conversations wc
  where wc.number_id = sender.id and wc.contact_wa_id = any (public.wa_phone_variants(phone))
  order by wc.last_inbound_at desc nulls last
  limit 1;
  if conversation is null then
    conversation := public.wa_open_conversation(owed.org_id, sender.id, phone, null);
  end if;

  rendered := public.notice_rendered(template.body, target_params);
  insert into public.wa_messages (
    org_id, conversation_id, number_id, direction, origin, kind, body, template_id, template_name, template_params, status
  ) values (
    owed.org_id, conversation, sender.id, 'out', 'cloud', 'template', rendered, template.id, template.name,
    to_jsonb(target_params), 'queued'
  )
  returning id into message;
  update public.wa_conversations set
    last_message_at = now(),
    last_message_preview = public.wa_preview('template', rendered),
    last_message_direction = 'out'
  where id = conversation
    and not (last_message_direction = 'in' and last_inbound_at is not null and last_inbound_at >= last_message_at);

  insert into public.filing_lookup_asks (org_id, submission_id, case_id, system_key, user_id, phone, status, message_id)
  values (owed.org_id, owed.submission_id, owed.case_id, owed.system_key, owed.user_id, phone, 'sent', message);
  insert into public.audit_events (org_id, actor_id, actor_type, action, entity_type, entity_id, metadata)
  values (owed.org_id, null, 'system', 'filing_lookup.asked', 'filing_submission', owed.submission_id::text,
          jsonb_build_object('system', owed.system_key, 'whatsapp', 'sent'));
  return answer || jsonb_build_object('code', 'queued', 'message_id', message);
end;
$$;

revoke all on function public.reserve_filing_lookup_ask(uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function public.reserve_filing_lookup_ask(uuid, uuid, text[]) to service_role;
