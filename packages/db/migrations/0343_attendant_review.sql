-- ============================================================
-- 0343_attendant_review: what a review of M7's round 3 (0340 to 0344) found,
-- put right before the round is published.
--
--   * What a client's link shows (`case_course_facts`, 0342) gives each
--     movement's own words, and the code decides which tell of a decision
--     (`@flyee/rules/outcome`, `lawyerExplains`): the list of 0342 folded no
--     accent, so "Acórdão", "Deferida a liminar" or "Dado provimento" would have
--     been told to the client as any movement. It takes every person the
--     conversation's number is of in the case (a parent and a minor with the
--     parent's phone are one family: both their lawsuits), names the case's
--     lawyer only when that person is a lawyer or a partner of the firm today,
--     says the hearing's place as the link does, and no longer the unit, which
--     the link does not show. The form of one person stays, as the list of one:
--     0344 calls it, and on a new database 0344 comes after this migration.
--   * `conversation_case_course` gives, beside each case's facts, who the case's
--     lawyer is, so the person ONE calls for a question about the lawsuit is told
--     too: the conversation says the case's lawyer was warned, and now is true.
--   * `move_firm_colleague` moves a colleague within an area's list: the screen
--     draws one list per area, and a move among the firm's whole list often
--     changed nothing there.
--   * `firm_colleague_referrals`: how many referrals each colleague had, counted
--     in the database (the page read the last 500 and counted those).
--   * `attendant_test_gate`: the test phone runs the firm's paid AI, so it asks
--     what naming the attendant asks (a partner or who manages the firm, the
--     second factor, never in a support visit) and holds a firm to a number of
--     runs an hour (`attendant_test_runs_per_hour` of the WhatsApp settings).
-- ============================================================

-- ---------- What a client's link shows, for every person of the number ----------


/**
 * What the link shows of a case to the people given (the persons the conversation's number is of), in words: the
 * stage, the lawsuits any of them or a minor they answer for is a party of, each with its court, comarca, the day it
 * was filed, the next hearing and the last five movements in their own words (`titulo`). Which movement tells of a
 * decision is the code's to say (`lawyerExplains` of `@flyee/rules/outcome`), never the model's. The case's lawyer is
 * named only when they are a lawyer or a partner of the firm today. Null when none of the people is of the case.
 * Internal.
 */
create or replace function public.case_course_facts(target_case uuid, target_people uuid[])
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with parties as (
    select cp.id
    from public.case_parties cp
    where cp.case_id = target_case
      and (
        cp.person_id = any (target_people)
        or cp.guardian_id in (
          select g.id from public.case_parties g
          where g.case_id = target_case and g.person_id = any (target_people) and g.role = 'guardian'
        )
      )
  )
  select jsonb_build_object(
    'etapa', case k.status
      when 'intake' then 'o escritório avalia o caso'
      when 'documents' then 'o escritório espera os dados e os documentos pelo link'
      when 'signature' then 'o escritório espera a assinatura dos documentos'
      when 'drafting' then 'o escritório prepara a ação'
      when 'ready' then 'o escritório prepara a ação'
      when 'filed' then 'a ação foi protocolada'
      else null end,
    'advogado', (
      select nullif(btrim(coalesce(pf.display_name, '')), '')
      from public.memberships m
      join public.profiles pf on pf.id = m.user_id
      where m.org_id = k.org_id and m.user_id = k.responsible_id and m.firm_function in ('advogado', 'socio')
      limit 1
    ),
    'processos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'numero', pr.cnj,
        'tribunal', pr.court,
        'comarca', pr.comarca,
        'encerrado', pr.status = 'closed',
        'distribuido_em', case when pr.filed_at is not null
          then to_char(pr.filed_at at time zone zone.tz, 'DD/MM/YYYY') end,
        'proxima_audiencia', (
          select jsonb_build_object(
            'tipo', case h.kind
              when 'conciliacao' then 'audiência de conciliação'
              when 'instrucao' then 'audiência de instrução'
              when 'una' then 'audiência una'
              else 'audiência' end,
            'quando', to_char(h.starts_at at time zone h.time_zone, 'DD/MM/YYYY "às" HH24:MI'),
            'como', case h.mode
              when 'presencial' then 'presencial'
              when 'videoconferencia' then 'por videoconferência'
              else 'presencial ou por videoconferência' end,
            'onde', nullif(btrim(coalesce(h.place, '')), '')
          )
          from public.hearings h
          where h.proceeding_id = pr.id and h.status = 'scheduled' and h.starts_at > now()
            and not public.hearing_publication_cancelled(h.id, h.publication_id)
          order by h.starts_at limit 1
        ),
        'movimentacoes', coalesce((
          select jsonb_agg(jsonb_build_object(
            'dia', to_char(mv.occurred_at at time zone zone.tz, 'DD/MM/YYYY'),
            'titulo', mv.title
          ) order by mv.occurred_at desc)
          from (
            select m.occurred_at, left(m.title, 200) as title
            from public.movements m
            where m.proceeding_id = pr.id
            order by m.occurred_at desc
            limit 5
          ) mv
        ), '[]'::jsonb)
      ) order by pr.filed_at desc nulls last)
      from public.proceedings pr
      cross join lateral (
        select coalesce((select c.time_zone from public.courts c where c.acronym = pr.court), 'America/Sao_Paulo') as tz
      ) zone
      where pr.case_id = k.id and pr.status in ('filed', 'closed') and pr.cnj is not null
        and exists (select 1 from public.proceeding_parties pp where pp.proceeding_id = pr.id and pp.party_id in (select id from parties))
    ), '[]'::jsonb)
  )
  from public.cases k
  where k.id = target_case
    and exists (select 1 from parties);
$$;
revoke all on function public.case_course_facts(uuid, uuid[]) from public, anon, authenticated;

/**
 * The form of one person, as 0342 had it: the list of one. Kept because 0344, numbered after this migration, calls it
 * on a new database; on a database where 0344 came first, `attendant_test_case` below reads the list directly.
 */
create or replace function public.case_course_facts(target_case uuid, target_person uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.case_course_facts(target_case, array[target_person]);
$$;
revoke all on function public.case_course_facts(uuid, uuid) from public, anon, authenticated;

/**
 * For the worker that holds a conversation's turn: what the link shows of each open case of the people whose phone is
 * the conversation's, by the case's number, all of them in one case together; and who the case's lawyer is
 * (`responsavel`, a lawyer or a partner of the firm today), told when ONE calls a person for a question about the
 * lawsuit. Never given to the model. Service role only.
 */
create or replace function public.conversation_case_course(target_conversation uuid, target_claim integer)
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
  return jsonb_build_object('ok', true, 'cases', coalesce((
    select jsonb_agg(jsonb_build_object(
      'numero', c.seq,
      'o_que_o_link_mostra', c.facts,
      'responsavel', c.lawyer
    ) order by c.seq desc)
    from (
      select k.seq,
             public.case_course_facts(k.id, array_agg(distinct p.id)) as facts,
             (select m.user_id from public.memberships m
              where m.org_id = k.org_id and m.user_id = k.responsible_id and m.firm_function in ('advogado', 'socio')
              limit 1) as lawyer
      from public.people p
      join public.case_parties cp on cp.person_id = p.id
      join public.cases k on k.id = cp.case_id
      where p.org_id = conversation.org_id and k.org_id = conversation.org_id
        and p.phone = any (public.wa_phone_variants(conversation.contact_wa_id))
        and k.status not in ('closed', 'declined')
      group by k.id, k.seq, k.org_id, k.responsible_id
    ) c
    where c.facts is not null
  ), '[]'::jsonb));
end;
$$;
revoke all on function public.conversation_case_course(uuid, integer) from public, anon, authenticated;
grant execute on function public.conversation_case_course(uuid, integer) to service_role;

/**
 * What the test phone's client would be told of their case (0344): the client's first name and what their own link
 * shows, for the first claimant of an open case of the firm. Null for a case of another firm or closed.
 */
create or replace function public.attendant_test_case(target_org uuid, target_case uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  client record;
begin
  if auth.uid() is null or public.is_impersonated() or not public.manages_attendant(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select k.seq, k.status, p.id as person_id, split_part(btrim(p.full_name), ' ', 1) as first_name into client
  from public.cases k
  join public.case_parties cp on cp.case_id = k.id and cp.role <> 'guardian'
  join public.people p on p.id = cp.person_id
  where k.id = target_case and k.org_id = target_org and k.status not in ('closed', 'declined')
  order by cp.created_at, cp.id
  limit 1;
  if client.person_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'numero', client.seq,
    'etapa', client.status,
    'cliente', client.first_name,
    'o_que_o_link_mostra', public.case_course_facts(target_case, array[client.person_id])
  );
end;
$$;
revoke all on function public.attendant_test_case(uuid, uuid) from public, anon;
grant execute on function public.attendant_test_case(uuid, uuid) to authenticated;

-- ---------- A colleague moves within an area's list ----------

drop function public.move_firm_colleague(uuid, uuid, text);

/**
 * A colleague one place up or down the list of an area (`target_area`, as the screen draws one list per area), the
 * first being who ONE refers when neither the city nor the state tells the area's colleagues apart. The colleague and
 * the nearest one of that area above (or below) trade places: the lower of the two goes right above the other in the
 * firm's list, everybody else keeping their order, so another area's list changes only where the one who moved is
 * in it too. With no area, the firm's whole list, as 0340 did.
 */
create or replace function public.move_firm_colleague(
  target_org uuid,
  target_colleague uuid,
  target_direction text,
  target_area text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := public.attendant_guard(target_org);
  current_row public.firm_colleagues%rowtype;
  neighbour public.firm_colleagues%rowtype;
  lower_id uuid;
  upper_id uuid;
begin
  if target_direction not in ('up', 'down') then
    return jsonb_build_object('ok', false, 'code', 'invalid_direction');
  end if;
  -- The firm's list is locked whole: its order is rewritten below.
  perform 1 from public.firm_colleagues c where c.org_id = target_org and c.removed_at is null for update;
  select * into current_row from public.firm_colleagues c
  where c.id = target_colleague and c.org_id = target_org and c.removed_at is null
    and (target_area is null or exists (
      select 1 from public.firm_colleague_areas a where a.colleague_id = c.id and a.law_area = target_area));
  if current_row.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if target_direction = 'up' then
    select * into neighbour from public.firm_colleagues c
    where c.org_id = target_org and c.removed_at is null and c.id <> current_row.id
      and (target_area is null or exists (
        select 1 from public.firm_colleague_areas a where a.colleague_id = c.id and a.law_area = target_area))
      and (c.position, c.created_at, c.id) < (current_row.position, current_row.created_at, current_row.id)
    order by c.position desc, c.created_at desc, c.id desc limit 1;
    lower_id := current_row.id;
    upper_id := neighbour.id;
  else
    select * into neighbour from public.firm_colleagues c
    where c.org_id = target_org and c.removed_at is null and c.id <> current_row.id
      and (target_area is null or exists (
        select 1 from public.firm_colleague_areas a where a.colleague_id = c.id and a.law_area = target_area))
      and (c.position, c.created_at, c.id) > (current_row.position, current_row.created_at, current_row.id)
    order by c.position, c.created_at, c.id limit 1;
    lower_id := neighbour.id;
    upper_id := current_row.id;
  end if;
  if neighbour.id is null then
    return jsonb_build_object('ok', true, 'code', 'unchanged');
  end if;
  -- The firm's list numbered again from 0, the lower of the two placed right above the other.
  with others as (
    select c.id, row_number() over (order by c.position, c.created_at, c.id) as place
    from public.firm_colleagues c
    where c.org_id = target_org and c.removed_at is null and c.id <> lower_id
  ),
  upper_place as (
    select o.place from others o where o.id = upper_id
  ),
  placed as (
    select o.id, case when o.place >= (select u.place from upper_place u) then o.place + 1 else o.place end as place
    from others o
    union all
    select lower_id, (select u.place from upper_place u)
  )
  update public.firm_colleagues c set position = p.place - 1, updated_at = now()
  from placed p
  where p.id = c.id and c.position is distinct from p.place - 1;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (target_org, caller, 'firm.colleague_moved', 'firm_colleague', current_row.id::text,
          jsonb_build_object('direction', target_direction, 'area', target_area));
  return jsonb_build_object('ok', true, 'code', 'moved');
end;
$$;
revoke all on function public.move_firm_colleague(uuid, uuid, text, text) from public, anon;
grant execute on function public.move_firm_colleague(uuid, uuid, text, text) to authenticated;

-- ---------- How many referrals each colleague had ----------

/** Each colleague of the firm with the referrals ONE made to them, counted whole. Anybody of the firm. */
create or replace function public.firm_colleague_referrals(target_org uuid)
returns table (colleague_id uuid, referrals bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  select r.colleague_id, count(*)
  from public.firm_referrals r
  where r.org_id = target_org and r.colleague_id is not null
  group by r.colleague_id;
end;
$$;
revoke all on function public.firm_colleague_referrals(uuid) from public, anon;
grant execute on function public.firm_colleague_referrals(uuid) to authenticated;

-- ---------- The test phone asks what naming the attendant asks ----------

update public.platform_settings set value = value || jsonb_build_object('attendant_test_runs_per_hour', 120)
where key = 'whatsapp' and not (value ? 'attendant_test_runs_per_hour');

/**
 * Whether the person may run the test phone now (0344): a partner or who manages the firm, with the second factor,
 * never in a support visit (`attendant_guard`, which raises), and the firm under its runs of the last hour
 * (`attendant_test_runs_per_hour`, 120 when unset). Answers `{ok}` or `{ok: false, code: 'too_many'}`.
 */
create or replace function public.attendant_test_gate(target_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  setting jsonb := public.wa_setting('attendant_test_runs_per_hour');
  most integer := greatest(
    case when jsonb_typeof(setting) = 'number' then floor((setting #>> '{}')::numeric)::integer else 120 end, 1);
begin
  perform public.attendant_guard(target_org);
  if (select count(*) from public.ai_runs r
      where r.org_id = target_org and r.subject_type = 'attendant_test'
        and r.started_at > now() - interval '1 hour') >= most then
    return jsonb_build_object('ok', false, 'code', 'too_many');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.attendant_test_gate(uuid) from public, anon;
grant execute on function public.attendant_test_gate(uuid) to authenticated;
