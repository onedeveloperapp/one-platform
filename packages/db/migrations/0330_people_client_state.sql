-- ============================================================
-- 0330 · Pessoas diz o estado de cada cliente
--
-- M7, item H: the owner approved on 2026-12-03 the canvas "ONE · Estado do
-- cliente em Pessoas" (https://claude.ai/artifact/3DhNGFetpqWNgix3W8ceVK),
-- in default in coral, and the "i" of a person's page saying the case and
-- the day of the bill past due, never its amount.
--
--   people_overdue_bills   the bills to receive past due and not paid of the
--                          cases each person answers for: what puts a client
--                          in default (0318), now said once, for the state
--                          and for the "i";
--   people_client_states   redefined over it, the same signature and answer;
--   firm_people            each row says `client_state`, with three views
--                          counted: clientes-ativos, inadimplentes,
--                          ex-clientes;
--   firm_person            says `client_state`, the oldest bill past due of
--                          a client in default (its case and day) and
--                          whether the reader reads the books.
-- ============================================================

/**
 * The bills to receive past due and not paid of the cases each person answers for (internal): open, due before today
 * in São Paulo, less paid than owed, never a success fee ONE wrote from a release the firm received (0131). A case's
 * bills are of whom answers for it among all its parties, as `case_closings` (0146) reads the holder: the adult
 * claimant with no guardian, then a guardian, then an adult, then anybody, the first one added. The test cases count
 * while the firm has no real case (0138).
 */
create or replace function public.people_overdue_bills(target_org uuid, target_people uuid[] default null)
returns table (person_id uuid, case_id uuid, due_on date)
language sql
stable
security definer
set search_path = public
as $$
  with knobs as materialized (
    select (now() at time zone 'America/Sao_Paulo')::date as today,
           not public.firm_has_real_case(target_org) as tests
  ), cases_of as materialized (
    select distinct cp.case_id
    from public.case_parties cp
    join public.cases c on c.id = cp.case_id
    cross join knobs k
    where c.org_id = target_org and cp.role in ('claimant', 'guardian') and (k.tests or not c.is_test)
      and (target_people is null or cp.person_id = any (target_people))
  ), holders as materialized (
    select distinct on (cp.case_id) cp.case_id, cp.person_id
    from public.case_parties cp
    join public.people p on p.id = cp.person_id
    cross join knobs k
    where cp.case_id in (select co.case_id from cases_of co) and cp.role in ('claimant', 'guardian')
    order by cp.case_id,
      case
        when cp.role = 'claimant' and cp.guardian_id is null
          and not (p.birth_date is not null and p.birth_date <= k.today
                   and p.birth_date > (k.today - interval '18 years')::date) then 1
        when cp.role = 'guardian' then 2
        when not (p.birth_date is not null and p.birth_date <= k.today
                  and p.birth_date > (k.today - interval '18 years')::date) then 3
        else 4
      end,
      cp.created_at, cp.id
  )
  select h.person_id, b.case_id, b.due_on
  from holders h
  join public.finance_bills b on b.case_id = h.case_id
  cross join knobs k
  where b.org_id = target_org and b.direction = 'receive' and b.status = 'open' and b.source <> 'success'
    and b.due_on < k.today and b.paid_cents < b.cents
    and (target_people is null or h.person_id = any (target_people));
$$;

revoke all on function public.people_overdue_bills(uuid, uuid[]) from public, anon, authenticated;

/** The state of each client of a firm, or of the people given (internal, 0318): ativo, inadimplente or ex_cliente. */
create or replace function public.people_client_states(target_org uuid, target_people uuid[] default null)
returns table (person_id uuid, state text)
language sql
stable
security definer
set search_path = public
as $$
  with knobs as materialized (
    select not public.firm_has_real_case(target_org) as tests
  ), cases_of as materialized (
    -- The cases of each person, as the funnel reads them (0176): as a claimant or a guardian.
    select cp.person_id, c.id as case_id, c.status
    from public.case_parties cp
    join public.cases c on c.id = cp.case_id
    cross join knobs k
    where c.org_id = target_org and cp.role in ('claimant', 'guardian') and (k.tests or not c.is_test)
      and (target_people is null or cp.person_id = any (target_people))
  ), signed as materialized (
    -- A client, as the funnel's `cliente`: a power of attorney or a contract signed, or a lawsuit in court.
    select co.person_id
    from cases_of co
    join public.case_closings(target_org, (select coalesce(array_agg(distinct x.case_id), '{}'::uuid[]) from cases_of x)) done
      on done.case_id = co.case_id
    where done.signed_at is not null
    union
    select co.person_id
    from cases_of co
    join public.proceedings p on p.case_id = co.case_id
    where p.status in ('filed', 'closed')
  ), overdue as materialized (
    select distinct o.person_id from public.people_overdue_bills(target_org, target_people) o
  )
  select s.person_id,
    case
      when exists (select 1 from overdue o where o.person_id = s.person_id) then 'inadimplente'
      when exists (select 1 from cases_of co where co.person_id = s.person_id and co.status not in ('closed', 'declined'))
        then 'ativo'
      else 'ex_cliente'
    end
  from (select distinct x.person_id from signed x) s;
$$;

revoke all on function public.people_client_states(uuid, uuid[]) from public, anon, authenticated;

/** The firm's people (0134, 0148), with where each stands in the funnel and, of a client, their state (0318). */
create or replace function public.firm_people(target_org uuid, target_view text default 'todos', target_search text default null,
  target_limit integer default 50, target_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  typed text := left(btrim(coalesce(target_search, '')), 120);
  digits text := regexp_replace(typed, '\D', '', 'g');
  name_words text[] := case when typed ~ '[[:alpha:]]' then
    array(select w from regexp_split_to_table(public.slugify(typed), '-') as w where w <> '') end;
  view_wanted text := coalesce(nullif(btrim(coalesce(target_view, '')), ''), 'todos');
begin
  if auth.uid() is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return (
    with f as (
      select x.*, p.cpf, p.created_at, fu.point, fu.reasons, cs.state as client_state
      from public.people_facts(target_org) x
      join public.people p on p.id = x.person_id
      join public.people_funnel(target_org) fu on fu.person_id = x.person_id
      -- Of a client, active, in default or a former client (0318).
      left join public.people_client_states(target_org) cs on cs.person_id = x.person_id
      where (name_words is null and digits = '')
         or (name_words is not null and not exists (
               select 1 from unnest(name_words) as word where position(word in public.slugify(x.full_name)) = 0))
         or (name_words is null and char_length(digits) = 11 and p.cpf = digits)
         or (name_words is null and char_length(digits) >= 8
             and right(regexp_replace(coalesce(x.phone, ''), '\D', '', 'g'), 8) = right(digits, 8))
    ),
    shown as (
      select * from f
      where case view_wanted
        when 'ativos' then active
        when 'sem-caso-ativo' then not active
        when 'sem-marketing' then marketing_off
        when 'leads' then point = 'lead'
        when 'clientes' then point = 'cliente'
        when 'nao-qualificados' then point = 'nao_qualificado'
        when 'contatos' then point = 'contato'
        when 'clientes-ativos' then client_state = 'ativo'
        when 'inadimplentes' then client_state = 'inadimplente'
        when 'ex-clientes' then client_state = 'ex_cliente'
        else true end
    )
    select jsonb_build_object(
      'counts', jsonb_build_object(
        'todos', (select count(*) from f),
        'ativos', (select count(*) from f where active),
        'sem-caso-ativo', (select count(*) from f where not active),
        'sem-marketing', (select count(*) from f where marketing_off),
        'leads', (select count(*) from f where point = 'lead'),
        'clientes', (select count(*) from f where point = 'cliente'),
        'nao-qualificados', (select count(*) from f where point = 'nao_qualificado'),
        'contatos', (select count(*) from f where point = 'contato'),
        'clientes-ativos', (select count(*) from f where client_state = 'ativo'),
        'inadimplentes', (select count(*) from f where client_state = 'inadimplente'),
        'ex-clientes', (select count(*) from f where client_state = 'ex_cliente')),
      'total', (select count(*) from shown),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', s.person_id, 'name', s.full_name, 'cpf', s.cpf, 'city', s.city, 'uf', s.uf, 'phone', s.phone,
          'active', s.active, 'has_case', s.has_case, 'adult', s.adult, 'marketing_off', s.marketing_off, 'erased', s.erased,
          'point', s.point, 'reasons', to_jsonb(s.reasons), 'client_state', s.client_state
        ) order by s.full_name, s.person_id)
        from (select * from shown order by full_name, person_id
              limit least(greatest(coalesce(target_limit, 50), 1), 100) offset greatest(coalesce(target_offset, 0), 0)) s
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.firm_people(uuid, text, text, integer, integer) from public, anon;
grant execute on function public.firm_people(uuid, text, text, integer, integer) to authenticated;


/** Everything of a person of the firm, for its page (0133), with, of a client, their state and the bill past due (0318). */
create or replace function public.firm_person(target_org uuid, target_person uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  person public.people%rowtype;
  state text;
begin
  if auth.uid() is null or not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into person from public.people where id = target_person and org_id = target_org;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  state := public.client_state(person.id);
  return jsonb_build_object(
    'ok', true,
    'person', to_jsonb(person) - 'cpf_registry_result' - 'updated_via' - 'created_by',
    'minor', public.person_minor(person.id),
    'active', public.person_active(person.id),
    -- Of a client, active, in default or a former client (0318); in default, the oldest bill past due and its case, never
    -- the amount, which the books keep for who reads them.
    'client_state', state,
    'overdue', case when state = 'inadimplente' then (
      select jsonb_build_object('case_id', c.id, 'case_seq', c.seq, 'due_on', o.due_on)
      from public.people_overdue_bills(target_org, array[person.id]) o
      join public.cases c on c.id = o.case_id
      order by o.due_on, c.seq
      limit 1) end,
    'cases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'seq', c.seq, 'status', c.status, 'incident', c.incident, 'module', c.module, 'origin', c.origin,
        'airline', c.airline_iata, 'created_at', c.created_at, 'is_test', c.is_test, 'roles', roles.list
      ) order by c.created_at desc)
      from public.cases c
      join lateral (select array_agg(distinct cp.role) as list from public.case_parties cp
                    where cp.case_id = c.id and cp.person_id = person.id) roles on roles.list is not null
      where c.org_id = target_org
    ), '[]'::jsonb),
    'lawsuits', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pr.id, 'case_id', pr.case_id, 'case_seq', c.seq, 'cnj', pr.cnj, 'court', pr.court, 'kind', pr.kind,
        'status', pr.status, 'filed_at', pr.filed_at
      ) order by c.seq, pr.created_at)
      from public.proceedings pr
      join public.cases c on c.id = pr.case_id
      where pr.org_id = target_org and exists (
        select 1 from public.case_parties cp where cp.case_id = pr.case_id and cp.person_id = person.id)
    ), '[]'::jsonb),
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'case_id', d.case_id, 'case_seq', c.seq, 'kind', d.kind, 'status', d.status, 'source', d.source,
        'created_at', d.created_at
      ) order by d.created_at desc)
      from public.case_documents d join public.cases c on c.id = d.case_id
      where d.org_id = target_org and d.party_id in (select cp.id from public.case_parties cp where cp.person_id = person.id) and d.status <> 'uploading'
    ), '[]'::jsonb),
    'conversations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id, 'name', w.contact_name, 'number', w.contact_wa_id, 'last_message_at', w.last_message_at,
        'preview', w.last_message_preview
      ) order by w.last_message_at desc nulls last)
      from public.wa_conversations w
      where w.org_id = target_org and person.phone is not null
        and w.contact_wa_id = any (public.wa_phone_variants(person.phone))
    ), '[]'::jsonb),
    'notices', coalesce((
      select jsonb_agg(jsonb_build_object('kind', n.kind, 'case_id', n.case_id, 'at', n.reserved_at) order by n.reserved_at desc)
      from (select * from public.client_notices n where n.org_id = target_org and n.person_id = person.id
            order by n.reserved_at desc limit 10) n
    ), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'kind', r.kind, 'how', r.how, 'status', r.status, 'refusal', r.refusal, 'requested_at', r.requested_at,
        'decided_at', r.decided_at
      ) order by r.requested_at desc)
      from public.person_data_requests r where r.person_id = person.id and public.decides_for_firm(target_org)
    ), '[]'::jsonb),
    'may', jsonb_build_object(
      'data', public.decides_for_firm(target_org) and not public.is_impersonated(),
      'marketing', not public.is_impersonated(),
      -- Who reads the books is offered the way to the bills to charge.
      'finance', public.finance_reads(target_org)
    )
  );
end;
$$;

revoke all on function public.firm_person(uuid, uuid) from public, anon;
grant execute on function public.firm_person(uuid, uuid) to authenticated;
