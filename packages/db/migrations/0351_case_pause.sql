-- ============================================================
-- What a case paused until a meeting stops asking (0351, M7's round 4,
-- item F; the owner's concordo on the canvas, 2026-12-04).
--
-- While a case is paused (`case_pauses` of 0350), ONE asks its client for
-- nothing that moves it on: no link, no paper to sign, no word that what
-- they sent arrived and what comes next, no link to sign in the chat, no
-- question of the chat's script, no check of their data, no question of the
-- account or of the interview (nor its reminder or its template), no fact of
-- the piece, no document asked again. Each function that says what is owed
-- leaves the paused case out, so what it owes is owed again, as it was, the
-- moment the pause ends. The notices of the lawsuit (a hearing, a word on
-- the lawsuit, a payment's warning, the lawsuit filed, a hearing's outcome)
-- go on: they are about the lawsuit, not asks. Each function below is the
-- latest definition, named, with the pause added and nothing else changed.
-- ============================================================

/**
 * Whether the person of a conversation has a case paused until a meeting (0351): the checks of the chat that are of
 * the conversation, not of one case, wait. Internal.
 */
create or replace function public.conversation_paused(target_org uuid, target_contact text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.case_pauses pa
    join public.case_parties cp on cp.case_id = pa.case_id
    join public.people p on p.id = cp.person_id
    where pa.org_id = target_org and pa.ended_at is null
      and p.org_id = target_org and p.phone = any (public.wa_phone_variants(target_contact))
  );
$$;
revoke all on function public.conversation_paused(uuid, text) from public, anon, authenticated;

-- ---------- case_advance_link_due (from 0046_client_link_by_one.sql, with the pause) ----------

create or replace function public.case_advance_link_due(target_case uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.cases k
    cross join lateral public.client_link_reach(k.org_id, k.id) r
    where k.id = target_case and r.reason is null
      and not public.case_paused(k.id)
  );
$$;
revoke all on function public.case_advance_link_due(uuid) from public, anon, authenticated;

-- ---------- case_papers_due (from 0181_signature_first.sql, with the pause) ----------

create or replace function public.case_papers_due(target_case uuid)
returns table (person_id uuid, kind text, template_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select l.person_id, k.kind, public.paper_template_for(c.org_id, k.kind)
  from public.cases c
  join public.client_links l on l.case_id = c.id
  cross join (values ('procuracao', 1), ('declaracao_residencia', 2), ('declaracao_hipossuficiencia', 3), ('contrato', 4))
    as k (kind, position)
  where c.id = target_case
    -- A case paused until a meeting asks nothing to sign (0351).
    and not public.case_paused(c.id)
    and c.status in ('intake', 'documents', 'signature', 'drafting', 'ready')
    and (l.finished_at is not null or c.status in ('drafting', 'ready')
         or (k.kind in ('procuracao', 'contrato') and public.paper_documents_accepted(c.id, l.person_id)))
    and l.revoked_at is null and l.expires_at > now()
    and public.firm_autonomy_mode(c.org_id, 'send_signature_papers') = 'auto'
    and public.paper_template_for(c.org_id, k.kind) is not null
    -- Somebody of the case, and an adult: who answers for a minor signs for them.
    and exists (select 1 from public.case_parties cp where cp.case_id = c.id and cp.person_id = l.person_id)
    and not exists (
      select 1 from public.people p
      where p.id = l.person_id and p.birth_date is not null
        and p.birth_date > (now() at time zone 'America/Sao_Paulo')::date - interval '18 years'
    )
    and not exists (
      select 1 from public.case_papers paper
      where paper.case_id = c.id and paper.person_id = l.person_id and paper.kind = k.kind
    )
    -- A declaration only of a bill in somebody else's name the firm accepted, once the person said who the holder
    -- is and nothing about the address waits for a person.
    and (k.kind <> 'declaracao_residencia' or exists (
      select 1 from public.residence_declarations d
      where d.case_id = c.id and d.person_id = l.person_id and d.status = 'open'
        and public.residence_declaration_blocker(c.id, l.person_id) = 'residence_declaration_unsigned'
    ))
    -- A declaration of hardship once everybody this person answers for in the civil court answered, and somebody
    -- of them asks (0125).
    and (k.kind <> 'declaracao_hipossuficiencia' or (
      exists (select 1 from public.free_justice_needs(c.id) n where n.answerer_id = l.person_id and n.asks)
      and not exists (select 1 from public.free_justice_needs(c.id) n where n.answerer_id = l.person_id and n.answer_id is null)
    ))
  group by l.person_id, k.kind, k.position, c.org_id
  order by l.person_id, k.position;
$$;
revoke all on function public.case_papers_due(uuid) from public, anon, authenticated;

-- ---------- case_received_owed (from 0057_papers_as_case_moves_on.sql, with the pause) ----------

create or replace function public.case_received_owed(target_case uuid)
returns table (person_id uuid, full_name text, phone text, conversation_id uuid, paper_waiting boolean)
language sql
stable
security definer
set search_path = public
as $$
  select l.person_id, p.full_name, p.phone, talk.id, public.notice_paper_waiting(c.id, l.person_id)
  from public.cases c
  join public.client_links l on l.case_id = c.id
  join public.people p on p.id = l.person_id
  cross join lateral (
    select wc.id, wc.agent, wc.last_inbound_at from public.wa_conversations wc
    join public.wa_numbers n on n.id = wc.number_id and n.status = 'active'
    join public.connections cn on cn.id = n.connection_id and cn.status = 'connected'
    where wc.org_id = c.org_id and p.phone is not null and wc.contact_wa_id = any (public.wa_phone_variants(p.phone))
    order by wc.last_inbound_at desc nulls last, wc.last_message_at desc nulls last, wc.id
    limit 1
  ) talk
  where c.id = target_case
    and not public.case_paused(c.id)
    and c.status in ('intake', 'documents', 'signature', 'drafting', 'ready')
    and l.revoked_at is null
    and (
      l.finished_at > now() - make_interval(days => greatest(public.notices_setting('received_days', 3), 1))
      or (l.finished_at is null and l.expires_at > now() and c.status in ('drafting', 'ready')
          and c.status_changed_at > now() - make_interval(days => greatest(public.notices_setting('received_days', 3), 1)))
    )
    and exists (select 1 from public.case_parties cp where cp.case_id = c.id and cp.person_id = l.person_id)
    and not (p.birth_date is not null
             and p.birth_date > ((now() at time zone 'America/Sao_Paulo')::date - interval '18 years')::date)
    and public.firm_autonomy_mode(c.org_id, 'reply_client') <> 'approval'
    and talk.agent = 'one'
    and public.wa_window_open(talk.last_inbound_at)
    and not exists (
      select 1 from public.wa_optouts x
      where x.org_id = c.org_id and x.contact_wa_id = any (public.wa_phone_variants(p.phone))
    )
    and not exists (
      select 1 from public.client_notices n
      where n.org_id = c.org_id and n.kind = 'case_received' and n.occurrence = 'r:' || c.id
        and (n.person_id = l.person_id or n.phone = any (public.wa_phone_variants(p.phone)))
    );
$$;
revoke all on function public.case_received_owed(uuid) from public, anon, authenticated;

-- ---------- signature_links_owed (from 0253_d4sign.sql, with the pause) ----------

create or replace function public.signature_links_owed(target_limit integer default 20)
returns table (org_id uuid, conversation_id uuid, case_id uuid, person_id uuid, full_name text, papers jsonb)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  with owed as (
    select cp.org_id, cp.case_id, cp.person_id, cp.id as paper_id, cp.kind, e.method,
           (select s ->> 'sign_url' from jsonb_array_elements(e.signers) s
            where (s ->> 'person_id')::uuid = cp.person_id limit 1) as sign_url,
           cp.created_at
    from public.case_papers cp
    join public.signature_envelopes e on e.id = cp.envelope_id and e.status = 'pending'
    join public.cases c on c.id = cp.case_id and c.status in ('intake', 'documents', 'signature')
      and not public.case_paused(c.id)
    where cp.told_in_chat_at is null and cp.created_at > now() - interval '7 days'
  ), ready as (
    select o.* from owed o where o.method = 'govbr' or (o.method in ('zapsign', 'd4sign') and o.sign_url is not null)
  ), talk as (
    select distinct on (r.org_id, r.case_id, r.person_id)
           r.org_id, r.case_id, r.person_id, wc.id as conversation_id, p.full_name
    from ready r
    join public.people p on p.id = r.person_id and p.phone is not null and p.erased_at is null
    join public.wa_conversations wc on wc.org_id = r.org_id and wc.contact_wa_id = any (public.wa_phone_variants(p.phone))
    join public.wa_numbers n on n.id = wc.number_id and n.status = 'active'
    where wc.agent = 'one'
      and public.wa_window_open(wc.last_inbound_at)
      and not exists (select 1 from public.wa_optouts x where x.org_id = wc.org_id and x.contact_wa_id = wc.contact_wa_id)
    order by r.org_id, r.case_id, r.person_id, wc.last_inbound_at desc
  )
  select t.org_id, t.conversation_id, t.case_id, t.person_id, t.full_name,
         (select jsonb_agg(jsonb_build_object('paper_id', r.paper_id, 'kind', r.kind, 'method', r.method, 'sign_url', r.sign_url)
                           order by case r.kind when 'procuracao' then 0 else 1 end, r.created_at)
          from ready r where r.case_id = t.case_id and r.person_id = t.person_id)
  from talk t
  limit greatest(least(coalesce(target_limit, 20), 100), 1);
end;
$$;


-- ---------- chat_questions_owed (from 0240_one_decides.sql, with the pause) ----------

create or replace function public.chat_questions_owed(target_limit integer default 20)
returns table (
  conversation_id uuid,
  org_id uuid,
  case_id uuid,
  kind text,
  party_id uuid,
  party_name text,
  own boolean,
  appeal boolean,
  wording text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  with talk as (
    select wc.id as conversation_id, wc.org_id, p.id as person_id, wc.last_inbound_at
    from public.wa_conversations wc
    join public.wa_numbers n on n.id = wc.number_id and n.status = 'active'
    join public.people p on p.org_id = wc.org_id and p.erased_at is null and p.phone is not null
      and wc.contact_wa_id = any (public.wa_phone_variants(p.phone))
    where wc.agent = 'one'
      and public.wa_window_open(wc.last_inbound_at)
      and coalesce(wc.chat_step ->> 'step', '') = ''
      and not public.conversation_account_waits(wc)
      and not exists (select 1 from public.wa_optouts o where o.org_id = wc.org_id and o.contact_wa_id = wc.contact_wa_id)
  ), cases_of as (
    select distinct t.conversation_id, t.org_id, t.person_id, t.last_inbound_at, c.id as case_id
    from talk t
    join public.case_parties cp on cp.person_id = t.person_id
    join public.cases c on c.id = cp.case_id and c.org_id = t.org_id and c.status not in ('closed', 'declined')
      and not public.case_paused(c.id)
  ), owed as (
    select co.conversation_id, co.org_id, co.case_id, 'residence'::text as kind,
           (select x.id from public.case_parties x where x.case_id = d.case_id and x.person_id = d.person_id
            order by (x.role = 'claimant') desc, x.created_at, x.id limit 1) as party_id,
           true as own, false as appeal, d.holder_name as wording, -2 as rank, co.last_inbound_at
    from cases_of co
    join public.residence_declarations d on d.case_id = co.case_id and d.person_id = co.person_id
      and d.status = 'open' and d.relation is null
    where not exists (
      select 1 from public.case_papers paper
      where paper.case_id = d.case_id and paper.person_id = d.person_id and paper.kind = 'declaracao_residencia'
    )
    union all
    select co.conversation_id, co.org_id, co.case_id, 'account'::text,
           (select x.id from public.case_parties x where x.case_id = co.case_id and x.person_id = co.person_id
            order by (x.role = 'claimant') desc, x.created_at, x.id limit 1),
           true, false, null::text, -1, co.last_inbound_at
    from cases_of co
    join public.cases c on c.id = co.case_id
    where c.status in ('intake', 'documents', 'signature')
      and public.case_account_state(c.id) = 'missing'
      and not public.case_waits_signature(c.id)
      and not exists (select 1 from public.case_interviews i where i.case_id = c.id)
      and not exists (select 1 from public.proceedings pr where pr.case_id = c.id)
    union all
    select co.conversation_id, co.org_id, co.case_id, 'leg'::text,
           (select x.id from public.case_parties x where x.case_id = co.case_id and x.person_id = co.person_id
            order by (x.role = 'claimant') desc, x.created_at, x.id limit 1),
           true, false, public.case_legs_words(c.id), 0, co.last_inbound_at
    from cases_of co
    join public.cases c on c.id = co.case_id
    where c.status in ('intake', 'documents', 'signature', 'drafting', 'ready')
      and c.incident not in ('baggage_lost', 'baggage_damaged', 'baggage_delayed')
      and public.case_legs_words(c.id) is not null
      and not exists (select 1 from public.flight_segments s where s.case_id = c.id and s.affected)
      and not exists (select 1 from public.case_events e where e.case_id = c.id and e.kind = 'leg_unknown_by_client')
    union all
    select co.conversation_id, co.org_id, co.case_id, 'free_justice'::text, n.party_id,
           n.answerer_id = (select x.person_id from public.case_parties x where x.id = n.party_id),
           public.lawsuit_appeal_open(n.proceeding_id), null::text, 1,
           co.last_inbound_at
    from cases_of co
    cross join lateral public.free_justice_needs(co.case_id) n
    where n.answerer_id = co.person_id and n.answer_id is null
    union all
    select co.conversation_id, co.org_id, co.case_id, 'civil_court', n.party_id,
           n.answerer_id = (select x.person_id from public.case_parties x where x.id = n.party_id),
           false, public.civil_court_wording(n.party_id), 2, co.last_inbound_at
    from cases_of co
    cross join lateral public.civil_court_needs(co.case_id) n
    where n.answerer_id = co.person_id and n.planned and n.answer_id is null
      and public.civil_court_wording(n.party_id) is not null
  )
  select distinct on (o.conversation_id)
         o.conversation_id, o.org_id, o.case_id, o.kind, o.party_id, pp.full_name, o.own, o.appeal, o.wording
  from owed o
  join public.case_parties cp on cp.id = o.party_id
  join public.people pp on pp.id = cp.person_id
  order by o.conversation_id, o.rank, o.party_id
  limit greatest(least(coalesce(target_limit, 20), 100), 1);
end;
$$;
revoke all on function public.chat_questions_owed(integer) from public, anon, authenticated;
grant execute on function public.chat_questions_owed(integer) to service_role;

-- ---------- chat_data_checks_owed (from 0235_chat_one_at_a_time.sql, with the pause) ----------

create or replace function public.chat_data_checks_owed(target_limit integer default 20)
returns table (conversation_id uuid, person jsonb)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  select x.id, x.data
  from (
    select wc.id, public.conversation_person_data(wc) as data, wc.last_inbound_at
    from public.wa_conversations wc
    join public.wa_numbers n on n.id = wc.number_id and n.status = 'active'
    where wc.agent = 'one'
      and public.wa_window_open(wc.last_inbound_at)
      and coalesce(wc.chat_step ->> 'step', '') = ''
      and not public.conversation_account_waits(wc)
      and not public.conversation_paused(wc.org_id, wc.contact_wa_id)
      and not exists (select 1 from public.wa_optouts o where o.org_id = wc.org_id and o.contact_wa_id = wc.contact_wa_id)
  ) x
  where x.data is not null and (x.data ->> 'documents_in')::boolean and not (x.data ->> 'checked')::boolean
    and not (x.data ->> 'minor')::boolean
  order by x.last_inbound_at
  limit greatest(least(coalesce(target_limit, 20), 100), 1);
end;
$$;
revoke all on function public.chat_data_checks_owed(integer) from public, anon, authenticated;
grant execute on function public.chat_data_checks_owed(integer) to service_role;

-- ---------- account_asks_owed (from 0235_chat_one_at_a_time.sql, with the pause) ----------

create or replace function public.account_asks_owed(target_limit integer default 20, target_statement uuid default null)
returns table (statement_id uuid, org_id uuid, case_id uuid, conversation_id uuid, first_name text, questions text[])
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  select s.id, s.org_id, s.case_id, talk.id,
         initcap(lower(split_part(btrim(p.full_name), ' ', 1))), s.questions
  from public.case_statements s
  join public.cases c on c.id = s.case_id
  join public.people p on p.id = public.statement_person(s.id)
  cross join lateral (
    select wc.id, wc.agent, wc.last_inbound_at, wc.chat_step from public.wa_conversations wc
    join public.wa_numbers n on n.id = wc.number_id and n.status = 'active'
    join public.connections cn on cn.id = n.connection_id and cn.status = 'connected'
    where wc.org_id = c.org_id and p.phone is not null and wc.contact_wa_id = any (public.wa_phone_variants(p.phone))
    order by wc.last_inbound_at desc nulls last, wc.last_message_at desc nulls last, wc.id
    limit 1
  ) talk
  where (target_statement is null or s.id = target_statement)
    and s.chronology_status in ('approved', 'confirmed') and s.work is null
    and cardinality(s.missing_topics) > 0 and cardinality(s.questions) > 0
    and s.rounds < greatest(public.statements_setting('max_rounds', 3), 0)
    and s.asked_round is distinct from s.rounds
    and c.status not in ('filed', 'closed', 'declined')
    and not public.case_paused(c.id)
    and public.firm_autonomy_mode(c.org_id, 'reply_client') <> 'approval'
    and talk.agent = 'one'
    and coalesce(talk.chat_step ->> 'step', '') = ''
    and public.wa_window_open(talk.last_inbound_at)
    and not exists (
      select 1 from public.wa_optouts x
      where x.org_id = c.org_id and x.contact_wa_id = any (public.wa_phone_variants(p.phone))
    )
  order by s.created_at, s.id
  limit greatest(least(coalesce(target_limit, 20), 100), 1);
end;
$$;
revoke all on function public.account_asks_owed(integer, uuid) from public, anon, authenticated;

-- ---------- interviews_to_start (from 0099_piece_asks_what_it_lacks.sql, with the pause) ----------

create or replace function public.interviews_to_start(target_limit integer default 20)
returns setof uuid
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  select c.id from public.cases c
  where c.status not in ('filed', 'closed', 'declined')
    and not public.case_paused(c.id)
    and c.incident in ('delay', 'cancellation', 'overbooking', 'missed_connection', 'downgrade', 'other')
    and not exists (select 1 from public.case_interviews i where i.case_id = c.id and i.status <> 'done')
    and (
      (c.status in ('intake', 'documents', 'signature')
       and not exists (select 1 from public.case_interviews i where i.case_id = c.id)
       and public.interview_owed(c.id))
      or (exists (select 1 from public.case_drafts d
                  where d.case_id = c.id and d.status = 'proposed' and d.mode = 'ai' and d.work is null)
          and cardinality(public.piece_interview_scope(c.id)) > 0)
    )
  order by c.created_at, c.id
  limit greatest(least(coalesce(target_limit, 20), 100), 1);
end;
$$;
revoke all on function public.interviews_to_start(integer) from public, anon, authenticated;

-- ---------- interviews_open (from 0095_case_interview.sql, with the pause) ----------

create or replace function public.interviews_open(target_limit integer default 50)
returns setof uuid
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  select i.id from public.case_interviews i
  join public.cases c on c.id = i.case_id and c.status not in ('filed', 'closed', 'declined')
    and not public.case_paused(c.id)
  where i.status = 'open'
  order by coalesce(i.asked_at, i.started_at), i.id
  limit greatest(least(coalesce(target_limit, 50), 200), 1);
end;
$$;
revoke all on function public.interviews_open(integer) from public, anon, authenticated;

-- ---------- interview_resumes_owed (from 0099_piece_asks_what_it_lacks.sql, with the pause) ----------

create or replace function public.interview_resumes_owed(target_limit integer default 20)
returns table (interview_id uuid, org_id uuid, first_name text, firm text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  every integer := greatest(public.interview_setting('resume_hours', 24), 1);
  most integer := greatest(public.interview_setting('max_resumes', 2), 0);
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  select i.id, i.org_id, initcap(lower(split_part(btrim(p.full_name), ' ', 1))), o.name
  from public.case_interviews i
  join public.cases c on c.id = i.case_id and c.status not in ('filed', 'closed', 'declined')
    and not public.case_paused(c.id)
  join public.people p on p.id = i.person_id
  join public.organizations o on o.id = i.org_id
  cross join lateral (select (public.interview_conversation(i.id)).*) talk
  where i.status = 'open'
    and i.resumes < most
    and (i.resumed_at is null or i.resumed_at < now() - make_interval(hours => every))
    and talk.id is not null and talk.agent = 'one'
    and talk.last_inbound_at is not null and not public.wa_window_open(talk.last_inbound_at)
    and public.notice_person_blocker(i.org_id, i.person_id) is null
    and exists (
      select 1 from public.firm_notice_kinds k join public.wa_templates t on t.id = k.template_id
      where k.org_id = i.org_id and k.kind = 'case_questions' and k.enabled and t.status = 'approved' and t.category = 'utility'
    )
  order by i.resumed_at nulls first, i.started_at
  limit greatest(least(coalesce(target_limit, 20), 100), 1);
end;
$$;
revoke all on function public.interview_resumes_owed(integer) from public, anon, authenticated;

-- ---------- piece_fact_messages_owed (from 0182_piece_facts.sql, with the pause) ----------

create or replace function public.piece_fact_messages_owed(target_limit integer default 20)
returns table (check_id uuid, conversation_id uuid, first_name text, kind text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  hours integer := greatest(public.drafts_setting('facts_remind_hours', 24), 1);
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  select f.id, talk.id, initcap(lower(split_part(btrim(pe.full_name), ' ', 1))),
         case when f.told_at is null then 'asked' else 'reminder' end
  from public.piece_fact_checks f
  join public.cases c on c.id = f.case_id
  cross join lateral (
    select l.person_id from public.client_links l
    join public.case_parties cp on cp.case_id = l.case_id and cp.person_id = l.person_id
    where l.case_id = c.id and l.revoked_at is null and l.expires_at > now()
    order by l.created_at desc limit 1
  ) who
  join public.people pe on pe.id = who.person_id
  cross join lateral (
    select wc.id, wc.agent, wc.last_inbound_at from public.wa_conversations wc
    join public.wa_numbers n on n.id = wc.number_id and n.status = 'active'
    join public.connections cn on cn.id = n.connection_id and cn.status = 'connected'
    where wc.org_id = c.org_id and pe.phone is not null and wc.contact_wa_id = any (public.wa_phone_variants(pe.phone))
    order by wc.last_inbound_at desc nulls last, wc.last_message_at desc nulls last, wc.id
    limit 1
  ) talk
  where f.status = 'asked'
    and (f.told_at is null or (f.reminded_at is null and f.asked_at < now() - make_interval(hours => hours)))
    and c.status not in ('filed', 'closed', 'declined')
    and not public.case_paused(c.id)
    and public.firm_autonomy_mode(c.org_id, 'reply_client') <> 'approval'
    and talk.agent = 'one'
    and public.wa_window_open(talk.last_inbound_at)
    and not exists (
      select 1 from public.wa_optouts x
      where x.org_id = c.org_id and x.contact_wa_id = any (public.wa_phone_variants(pe.phone))
    )
  order by f.asked_at, f.id
  limit greatest(least(coalesce(target_limit, 20), 100), 1);
end;
$$;
revoke all on function public.piece_fact_messages_owed(integer) from public, anon, authenticated;
grant execute on function public.piece_fact_messages_owed(integer) to service_role;

-- ---------- reserve_client_notices (from 0038_client_notices.sql, with the pause) ----------

create or replace function public.reserve_client_notices(target_org uuid, target_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  from_hour integer := least(greatest(public.notices_setting('send_from_hour', 8), 0), 23);
  early_hour integer := least(greatest(public.notices_setting('same_day_from_hour', 6), 0), 23);
  until_hour integer := least(greatest(public.notices_setting('send_until_hour', 20), 1), 24);
  urgent integer := greatest(public.notices_setting('urgent_room', 25), 0);
  most integer := least(greatest(coalesce(target_limit, 50), 1), 500);
  room integer;
  item record;
  template public.wa_templates%rowtype;
  sender public.wa_numbers%rowtype;
  conversation uuid;
  message uuid;
  rendered text;
  reserved uuid[] := '{}';
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('client_notices:' || target_org::text, 0));
  room := greatest(public.notices_setting('daily_max', 250), 0)
    - (select count(*)::integer from public.client_notices n where n.org_id = target_org and n.reserved_at > now() - interval '24 hours');
  if room <= 0 then
    return jsonb_build_object('ok', true, 'reserved', 0, 'messages', '[]'::jsonb, 'room', 0);
  end if;

  for item in
    select c.* from public.notice_candidates(target_org, null) c
    where c.blocker is null and c.phone is not null and array_position(c.params, null) is null
      -- A case paused until a meeting is not asked again for a document (0351).
      and not (c.kind = 'document_refused' and public.case_paused(c.case_id))
      and extract(hour from now() at time zone c.zone) >= case when c.early then least(early_hour, from_hour) else from_hour end
      and extract(hour from now() at time zone c.zone) < until_hour
    order by c.priority, c.about_at nulls last, c.opens
    limit least(room, most)
  loop
    -- The room kept for what is about a hearing: the word on a lawsuit and the warning go while more is left.
    if item.priority > 2 and room - cardinality(reserved) <= urgent then
      continue;
    end if;
    -- What this run reserved before counts as it would on the next run: a change stands for the reminder of its
    -- moment, a word on a lawsuit waits after anything else of it, one warning is enough, a phone is told once.
    if public.notice_already_told(target_org, item.kind, item.occurrence, item.person_id, item.phone, item.hearing_id,
         item.proceeding_id, item.about_at, item.opens, item.since) then
      continue;
    end if;
    select t.* into template from public.wa_templates t
    join public.firm_notice_kinds k on k.template_id = t.id
    where k.org_id = target_org and k.kind = item.kind;
    if template.param_count <> cardinality(item.params) then
      continue;
    end if;
    -- The number: one of the template's account the person already talks to, or the oldest one of it; never one
    -- whose connection failed.
    select n.* into sender from public.wa_numbers n
    join public.connections cn on cn.id = n.connection_id and cn.status = 'connected'
    left join public.wa_conversations wc on wc.number_id = n.id and wc.contact_wa_id = any (public.wa_phone_variants(item.phone))
    where n.org_id = target_org and n.waba_id = template.waba_id and n.status = 'active'
    order by (wc.id is not null) desc, wc.last_inbound_at desc nulls last, n.connected_at
    limit 1;
    if sender.id is null then
      continue;
    end if;
    select wc.id into conversation from public.wa_conversations wc
    where wc.number_id = sender.id and wc.contact_wa_id = any (public.wa_phone_variants(item.phone))
    order by wc.last_inbound_at desc nulls last
    limit 1;
    if conversation is null then
      conversation := public.wa_open_conversation(target_org, sender.id, item.phone, null);
    end if;
    rendered := public.notice_rendered(template.body, item.params);

    insert into public.wa_messages (
      org_id, conversation_id, number_id, direction, origin, kind, body, template_id, template_name, template_params, status
    ) values (
      target_org, conversation, sender.id, 'out', 'cloud', 'template', rendered, template.id, template.name,
      to_jsonb(item.params), 'queued'
    )
    returning id into message;

    update public.wa_conversations set
      last_message_at = now(),
      last_message_preview = public.wa_preview('template', rendered),
      last_message_direction = 'out'
    where id = conversation
      and not (last_message_direction = 'in' and last_inbound_at is not null and last_inbound_at >= last_message_at);

    -- The moment each notice was written, never the run's: what a person was told last is read by it.
    if item.notice_id is null then
      insert into public.client_notices (
        org_id, case_id, person_id, phone, proceeding_id, hearing_id, publication_id, document_id, kind, occurrence,
        about_at, params, message_id, reserved_at
      ) values (
        target_org, item.case_id, item.person_id, item.phone, item.proceeding_id, item.hearing_id, item.publication_id,
        item.document_id, item.kind, item.occurrence, item.about_at, to_jsonb(item.params), message, clock_timestamp()
      );
    else
      -- Tried again as it is now: a word on a lawsuit names the hearing it names today.
      update public.client_notices set
        message_id = message, attempts = attempts + 1, params = to_jsonb(item.params), phone = item.phone,
        case_id = item.case_id, proceeding_id = item.proceeding_id, hearing_id = item.hearing_id,
        publication_id = item.publication_id, document_id = item.document_id, about_at = item.about_at,
        reserved_at = clock_timestamp()
      where id = item.notice_id;
    end if;
    reserved := reserved || message;
    conversation := null;
    sender := null;
  end loop;

  return jsonb_build_object('ok', true, 'reserved', cardinality(reserved), 'messages', to_jsonb(reserved),
                            'room', room - cardinality(reserved));
end;
$$;
revoke all on function public.reserve_client_notices(uuid, integer) from public, anon, authenticated;

-- ---------- filing_package_hold (from 0288_package_hold.sql, with the pause) ----------

/**
 * What holds a package of a lawsuit still to be filed, or null: built for the lawsuit as it was (`package_outdated`,
 * while asked for or ready), what holds the lawsuit (`filing_blocker`), or, ready, a contact the court's screen asks
 * and the case lacks (`contact_missing`). Null too for a lawsuit no longer planned. Internal.
 *
 * 0351: a case paused until a meeting holds its packages (`case_paused`), after what holds the lawsuit itself: the
 * queue of /protocolo says it held, and neither ONE nor a lawyer's batch files it until the pause ends. A receipt of a
 * lawsuit a lawyer filed by hand is still taken (`filing_blocker` knows nothing of the pause): what reached the court
 * is never refused.
 */
create or replace function public.filing_package_hold(target_package public.filing_packages)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not exists (
      select 1 from public.proceedings p where p.id = target_package.proceeding_id and p.status = 'planned'
    ) then null
    when target_package.status in ('requested', 'ready') and public.filing_package_outdated(target_package)
      then 'package_outdated'
    else coalesce(
      public.filing_blocker(target_package.proceeding_id),
      case when public.case_paused(target_package.case_id) then 'case_paused' end,
      case when target_package.status = 'ready' and public.filing_package_lacks_contact(target_package)
        then 'contact_missing' end)
  end;
$$;

revoke all on function public.filing_package_hold(public.filing_packages) from public, anon, authenticated;
