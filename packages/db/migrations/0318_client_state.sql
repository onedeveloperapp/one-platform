-- ============================================================
-- 0318 · O estado do cliente: ativo, inadimplente ou ex-cliente
--
-- M7, item H, of the plan (the owner, 2026-12-02 and 03): a client of the
-- firm is, by their cases and the firm's accounts, active, in default or a
-- former client, and never "at risk". Who is a client is the funnel's own
-- rule (`cliente`, 0148 and 0176): a power of attorney or a contract of a
-- case of theirs signed, or a lawsuit of it in court. Of a client:
--
--   inadimplente  a bill to receive of one of their cases is past due and
--                 not paid: open, due before today in São Paulo, less paid
--                 than owed. A case's bills are of whom answers for it, as
--                 `case_closings` (0146) and the case screen say it. A
--                 success fee ONE wrote from a release the firm received
--                 (0131) is no client's debt: that money is in the firm's
--                 hands;
--   ativo         otherwise, a case of theirs still going;
--   ex_cliente    otherwise.
--
-- The test cases count as the funnel counts them: while the firm has no real
-- case (0138). `people_client_states` answers for a firm's people, or some
-- of them; `client_state` for one person. Both are internal: Pessoas and the
-- conversation's card on the attendance screen (item A) read them inside
-- their own functions, where anybody of the firm reads the state. The state
-- says no amount: the books stay with who reads them (0126).
-- ============================================================

/** The state of each client of a firm, or of the people given (internal): ativo, inadimplente or ex_cliente. */
create or replace function public.people_client_states(target_org uuid, target_people uuid[] default null)
returns table (person_id uuid, state text)
language sql
stable
security definer
set search_path = public
as $$
  with knobs as materialized (
    select (now() at time zone 'America/Sao_Paulo')::date as today,
           not public.firm_has_real_case(target_org) as tests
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
  ), holders as materialized (
    -- Who answers for each case, among all its parties: the adult claimant with no guardian, then a guardian, then an
    -- adult, then anybody, the first one added.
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
  ), overdue as materialized (
    select distinct h.person_id
    from holders h
    join public.finance_bills b on b.case_id = h.case_id
    cross join knobs k
    where b.org_id = target_org and b.direction = 'receive' and b.status = 'open' and b.source <> 'success'
      and b.due_on < k.today and b.paid_cents < b.cents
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

/** The state of one person as a client of their firm (internal): ativo, inadimplente, ex_cliente, or null for who is none. */
create or replace function public.client_state(target_person uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select s.state
  from public.people p
  cross join lateral public.people_client_states(p.org_id, array[p.id]) s
  where p.id = target_person;
$$;

revoke all on function public.client_state(uuid) from public, anon, authenticated;
