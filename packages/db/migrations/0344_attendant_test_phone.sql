-- ============================================================
-- The Atendente page's test phone (0344, M7's round 3, item B; the operator's
-- concordo on the canvas, 2026-12-04; CLAUDE.md: "it simulates the
-- conversation alone, and never opens a case nor sends anything").
--
-- Who manages the attendant writes as somebody would and reads what the
-- attendant would answer, by the firm's own AI: the reading of the subject of a
-- new contact, or the conversation of a client of one of the firm's cases. Each
-- run is recorded and priced as any (subject `attendant_test`), and nothing else
-- is written: no conversation, no case, no referral, no message.
--
--   * `approvals_skip_attendant_test`: an answer of a test never waits in the
--     queue of approvals, whatever the firm chose for ONE's answers: nothing of it
--     goes to anybody.
--   * `attendant_test_cases(org)`: the open cases the phone may play a client of,
--     the latest first, each with its client's first name.
--   * `attendant_test_case(org, case)`: what that client's link shows of the case
--     (0342's `case_course_facts`), the facts the conversation would be given.
-- ============================================================

-- ---------- An answer of a test asks nobody ----------

create or replace function public.approvals_skip_attendant_test()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.ai_runs r where r.id = new.run_id and r.subject_type = 'attendant_test') then
    new.status := 'withdrawn';
    new.decided_at := now();
    new.decision_note := 'Nada a decidir: o celular de teste do Atendente só simula, e nada dele é enviado.';
  end if;
  return new;
end;
$$;
revoke all on function public.approvals_skip_attendant_test() from public, anon, authenticated;

create trigger approvals_skip_attendant_test before insert on public.approvals
  for each row execute function public.approvals_skip_attendant_test();

-- ---------- The client the phone plays ----------

/** The firm's open cases the test phone may play a client of, the latest first, each with the client's first name. */
create or replace function public.attendant_test_cases(target_org uuid)
returns table (case_id uuid, seq integer, client text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_impersonated() or not public.manages_attendant(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  select k.id, k.seq, first_client.name
  from public.cases k
  cross join lateral (
    select split_part(btrim(p.full_name), ' ', 1) as name
    from public.case_parties cp join public.people p on p.id = cp.person_id
    where cp.case_id = k.id and cp.role <> 'guardian'
    order by cp.created_at, cp.id
    limit 1
  ) first_client
  where k.org_id = target_org and k.status not in ('closed', 'declined')
  order by k.created_at desc, k.id
  limit 30;
end;
$$;
revoke all on function public.attendant_test_cases(uuid) from public, anon;
grant execute on function public.attendant_test_cases(uuid) to authenticated;

/**
 * What the test phone's client would be told of their case: the client's first name and what their own link shows
 * (0342), for the first claimant of an open case of the firm. Null for a case of another firm or closed.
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
    'o_que_o_link_mostra', public.case_course_facts(target_case, client.person_id)
  );
end;
$$;
revoke all on function public.attendant_test_case(uuid, uuid) from public, anon;
grant execute on function public.attendant_test_case(uuid, uuid) to authenticated;
