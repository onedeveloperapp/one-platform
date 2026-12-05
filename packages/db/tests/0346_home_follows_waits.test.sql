begin;
create extension if not exists pgtap;
select plan(9);

-- ============================================================
-- The Hoje follows who waits for the team (0346). The home's mark reads the team's waits by their one rule: a meeting
-- held that nobody decided moves it once it owes (the end of the day after it, in Brasília), not before, and once
-- decided the mark is again what it was. Firm B's waits never move firm A's mark. The Hoje's numbers count the
-- meetings booked in the period beside the span before, never one called off nor another firm's.
--
-- Every person, firm and number here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3460000-0000-4000-8000-000000000001', 'ana@souza-pulso-espera.invalid', 'Ana Souza'),
  ('a3460000-0000-4000-8000-000000000002', 'caio@rocha-pulso-espera.invalid', 'Caio Rocha'),
  ('a3460000-0000-4000-8000-000000000004', 'davi@souza-pulso-espera.invalid', 'Davi Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3460000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-pulso-espera', 'a3460000-0000-4000-8000-000000000001'),
  ('b3460000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-pulso-espera', 'a3460000-0000-4000-8000-000000000002');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3460000-0000-4000-8000-00000000000a', 'a3460000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3460000-0000-4000-8000-00000000000a', 'a3460000-0000-4000-8000-000000000004', 'member', 'advogado'),
  ('b3460000-0000-4000-8000-00000000000b', 'a3460000-0000-4000-8000-000000000002', 'owner', 'socio');
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3460000-0000-4000-8000-00000000000a', 'b3460000-0000-4000-8000-00000000000a', 'whatsapp', 'waba-346-a', 'WhatsApp A', 'connected'),
  ('d3460000-0000-4000-8000-00000000000b', 'b3460000-0000-4000-8000-00000000000b', 'whatsapp', 'waba-346-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3460000-0000-4000-8000-00000000000a', 'b3460000-0000-4000-8000-00000000000a', 'd3460000-0000-4000-8000-00000000000a', 'simulator', 'pn-346-a', 'waba-346-a', '5562900003461'),
  ('f3460000-0000-4000-8000-00000000000b', 'b3460000-0000-4000-8000-00000000000b', 'd3460000-0000-4000-8000-00000000000b', 'simulator', 'pn-346-b', 'waba-346-b', '5562900003462');
-- Lúcia's conversation at firm A, Pedro's at firm B; nobody wrote anything yet.
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name, saved_name) values
  ('c3460000-0000-4000-8000-00000000000a', 'b3460000-0000-4000-8000-00000000000a', 'f3460000-0000-4000-8000-00000000000a', '5562999993461', 'Lu', 'Lúcia Andrade'),
  ('c3460000-0000-4000-8000-00000000000b', 'b3460000-0000-4000-8000-00000000000b', 'f3460000-0000-4000-8000-00000000000b', '5562999993462', 'Pedro', null);

create temporary table res (name text primary key, stamp text);
grant select, insert on res to authenticated;

create function pg_temp.sign_in(who uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', 'aal2')::text, true); $$;
create function pg_temp.got(name text) returns text language sql as $$ select stamp from res where res.name = got.name; $$;
-- The mark of a firm, as its owner reads it.
create function pg_temp.mark(label text, owner uuid, org uuid) returns void language plpgsql as $$
begin
  perform pg_temp.sign_in(owner);
  set local role authenticated;
  insert into res values (label, public.firm_pulse(org) ->> 'stamp');
  reset role;
end;
$$;

select ok(
  has_function_privilege('authenticated', 'public.firm_pulse(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.firm_pulse(uuid)', 'EXECUTE'),
  'the home''s mark is a member''s, never anybody''s'
);

select pg_temp.mark('a_before', 'a3460000-0000-4000-8000-000000000001', 'b3460000-0000-4000-8000-00000000000a');
select pg_temp.mark('b_before', 'a3460000-0000-4000-8000-000000000002', 'b3460000-0000-4000-8000-00000000000b');

-- Lúcia's meeting with Davi, held an hour ago: nobody owes it yet, it waits on the case's card alone.
insert into public.client_meetings (id, org_id, conversation_id, lawyer_id, status, starts_at, ends_at, mode, booked_by_one, booked_at)
values ('e3460000-0000-4000-8000-0000000000a1', 'b3460000-0000-4000-8000-00000000000a', 'c3460000-0000-4000-8000-00000000000a',
        'a3460000-0000-4000-8000-000000000004', 'scheduled', now() - interval '1 hour', now() - interval '30 minutes', 'office', true,
        now() - interval '2 hours');
select pg_temp.mark('a_held', 'a3460000-0000-4000-8000-000000000001', 'b3460000-0000-4000-8000-00000000000a');
select is(pg_temp.got('a_held'), pg_temp.got('a_before'),
  'a meeting held that does not owe yet leaves the home''s mark as it was');

-- The same meeting as it stands three days later, still not decided: past the end of the day after it, it owes.
update public.client_meetings
   set starts_at = now() - interval '3 days', ends_at = now() - interval '3 days' + interval '30 minutes'
 where id = 'e3460000-0000-4000-8000-0000000000a1';
select pg_temp.mark('a_owed', 'a3460000-0000-4000-8000-000000000001', 'b3460000-0000-4000-8000-00000000000a');
select isnt(pg_temp.got('a_owed'), pg_temp.got('a_held'),
  'once the meeting owes, the home''s mark moves, read from who waits for the team');
select pg_temp.mark('a_owed_again', 'a3460000-0000-4000-8000-000000000001', 'b3460000-0000-4000-8000-00000000000a');
select is(pg_temp.got('a_owed_again'), pg_temp.got('a_owed'), 'and reads the same while nothing else changed');

select pg_temp.mark('b_after', 'a3460000-0000-4000-8000-000000000002', 'b3460000-0000-4000-8000-00000000000b');
select is(pg_temp.got('b_after'), pg_temp.got('b_before'), 'what waits at firm A leaves firm B''s mark as it was');

-- Davi decides: the case goes on. Nothing waits, and the mark is what it was before the meeting owed.
update public.client_meetings
   set status = 'done', outcome = 'seguir', decided_by = 'a3460000-0000-4000-8000-000000000004', decided_at = now()
 where id = 'e3460000-0000-4000-8000-0000000000a1';
select pg_temp.mark('a_decided', 'a3460000-0000-4000-8000-000000000001', 'b3460000-0000-4000-8000-00000000000a');
select is(pg_temp.got('a_decided'), pg_temp.got('a_before'),
  'once decided, nothing waits and the home''s mark is again what it was');

-- ---------- The meetings booked, among the Hoje's numbers ----------

-- Firm A: Lúcia's next meeting, booked 30 hours ago (the day before), and one she called off, booked an hour ago.
-- Firm B: Pedro's, booked an hour ago.
insert into public.client_meetings (id, org_id, conversation_id, lawyer_id, status, starts_at, ends_at, mode, booked_by_one,
                                    booked_at, cancelled_at, cancel_reason) values
  ('e3460000-0000-4000-8000-0000000000a2', 'b3460000-0000-4000-8000-00000000000a', 'c3460000-0000-4000-8000-00000000000a',
   'a3460000-0000-4000-8000-000000000004', 'scheduled', now() + interval '2 days', now() + interval '2 days 30 minutes', 'video', true,
   now() - interval '30 hours', null, null),
  ('e3460000-0000-4000-8000-0000000000a3', 'b3460000-0000-4000-8000-00000000000a', 'c3460000-0000-4000-8000-00000000000a',
   'a3460000-0000-4000-8000-000000000004', 'cancelled', now() + interval '1 day', now() + interval '1 day 30 minutes', 'call', true,
   now() - interval '1 hour', now(), 'client'),
  ('e3460000-0000-4000-8000-0000000000b1', 'b3460000-0000-4000-8000-00000000000b', 'c3460000-0000-4000-8000-00000000000b',
   null, 'scheduled', now() + interval '3 days', now() + interval '3 days 30 minutes', 'call', true,
   now() - interval '1 hour', null, null);

select pg_temp.sign_in('a3460000-0000-4000-8000-000000000001');
set local role authenticated;
select is(
  public.firm_home_numbers('b3460000-0000-4000-8000-00000000000a', now() - interval '1 day', now(), 1) -> 'meetings',
  '{"now": 1, "before": 1}'::jsonb,
  'the Hoje counts the meetings booked in the day beside the day before, the one held and decided too, never one called off'
);
select is(
  public.firm_home_numbers('b3460000-0000-4000-8000-00000000000a', now() - interval '7 days', now(), 7) -> 'meetings',
  '{"now": 2, "before": 0}'::jsonb,
  'seven days hold both, and the seven before none'
);
reset role;
select pg_temp.sign_in('a3460000-0000-4000-8000-000000000002');
set local role authenticated;
select is(
  public.firm_home_numbers('b3460000-0000-4000-8000-00000000000b', now() - interval '1 day', now(), 1) -> 'meetings',
  '{"now": 1, "before": 0}'::jsonb,
  'firm B counts its own meeting only'
);
reset role;

select * from finish();
rollback;
