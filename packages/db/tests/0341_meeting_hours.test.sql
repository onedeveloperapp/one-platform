begin;
create extension if not exists pgtap;
select plan(20);

-- ============================================================
-- Each lawyer's hours for meetings (0341). A lawyer of firm A sets their own; a partner sets anybody's; a lawyer
-- never sets a colleague's, nor anybody's hours for a member who is no lawyer; firm B reads nothing of A's and sets
-- nothing there. Spans that overlap, shorter than a meeting, or out of the clock are refused and keep what was
-- there. The areas a colleague may be referred for are those the firm does not attend.
--
-- Every person, firm and name here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3410000-0000-4000-8000-000000000001', 'ana@souza-horas.invalid', 'Ana Souza'),
  ('a3410000-0000-4000-8000-000000000002', 'caio@souza-horas.invalid', 'Caio Rocha'),
  ('a3410000-0000-4000-8000-000000000003', 'paulo@souza-horas.invalid', 'Paulo Sena'),
  ('a3410000-0000-4000-8000-000000000004', 'rita@souza-horas.invalid', 'Rita Alves'),
  ('a3410000-0000-4000-8000-000000000005', 'beto@rocha-horas.invalid', 'Beto Lima')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3410000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-horas', 'a3410000-0000-4000-8000-000000000001'),
  ('b3410000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-horas', 'a3410000-0000-4000-8000-000000000005');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000003', 'member', 'advogado'),
  ('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000004', 'member', 'atendimento'),
  ('b3410000-0000-4000-8000-00000000000b', 'a3410000-0000-4000-8000-000000000005', 'owner', 'socio');
insert into public.firm_areas (org_id, law_area, name, source) values
  ('b3410000-0000-4000-8000-00000000000a', 'trabalhista', 'Trabalhista', 'person');

create function pg_temp.sign_in(who uuid, level text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', level)::text, true); $$;

-- ---------- A lawyer's own hours ----------

select pg_temp.sign_in('a3410000-0000-4000-8000-000000000002');
set local role authenticated;

select is(public.set_meeting_hours('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000002',
  '{"minutos": 45, "intervalo": 15, "horarios": [{"dia": 1, "de": "09:00", "ate": "12:00"}, {"dia": 1, "de": "14:00", "ate": "18:00"}, {"dia": 3, "de": "09:00", "ate": "12:00"}]}'
) ->> 'code', 'saved', 'a lawyer sets their own hours');
select is((select count(*)::integer from public.meeting_hours where user_id = 'a3410000-0000-4000-8000-000000000002'), 3,
  'with each span of the day kept');
select is(
  (select array[meeting_minutes, gap_minutes] from public.meeting_settings where user_id = 'a3410000-0000-4000-8000-000000000002'),
  array[45, 15], 'how long a meeting lasts and the interval after it');
select is(public.set_meeting_hours('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000002',
  '{"minutos": 45, "intervalo": 15, "horarios": [{"dia": 1, "de": "09:00", "ate": "12:00"}, {"dia": 1, "de": "11:00", "ate": "13:00"}]}'
) ->> 'code', 'overlapping_hours', 'two spans of one day that overlap are refused');
select is(public.set_meeting_hours('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000002',
  '{"minutos": 45, "intervalo": 0, "horarios": [{"dia": 2, "de": "09:00", "ate": "09:30"}]}'
) ->> 'code', 'span_too_short', 'and a span shorter than one meeting');
select is(public.set_meeting_hours('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000002',
  '{"minutos": 45, "intervalo": 0, "horarios": [{"dia": 2, "de": "25:00", "ate": "26:00"}]}'
) ->> 'code', 'invalid_hours', 'and one out of the clock');
select is(public.set_meeting_hours('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000002',
  '{"minutos": 40, "intervalo": 0, "horarios": []}'
) ->> 'code', 'invalid_minutes', 'and a length of meeting the screen does not offer');
select is((select count(*)::integer from public.meeting_hours where user_id = 'a3410000-0000-4000-8000-000000000002'), 3,
  'what was refused leaves the hours kept');
select throws_ok(
  $$ select public.set_meeting_hours('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000003',
       '{"minutos": 30, "intervalo": 0, "horarios": []}') $$,
  '42501', 'not_authorized', 'a lawyer never sets a colleague''s hours');

select pg_temp.sign_in('a3410000-0000-4000-8000-000000000002', 'aal1');
select throws_ok(
  $$ select public.set_meeting_hours('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000002',
       '{"minutos": 30, "intervalo": 0, "horarios": []}') $$,
  '42501', null, 'and their own only with the second factor');

-- ---------- A partner sets anybody's ----------

select pg_temp.sign_in('a3410000-0000-4000-8000-000000000001');
select is(public.set_meeting_hours('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000003',
  '{"minutos": 30, "intervalo": 0, "horarios": [{"dia": 5, "de": "08:00", "ate": "12:00"}]}'
) ->> 'code', 'saved', 'a partner sets a lawyer''s hours');
select is(public.set_meeting_hours('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000003',
  '{"minutos": 30, "intervalo": 0, "horarios": []}'
) ->> 'spans', '0', 'and takes them away: no hours, no meeting offered');
select is((select count(*)::integer from public.meeting_hours where user_id = 'a3410000-0000-4000-8000-000000000003'), 0,
  'with nothing of the old spans kept');
select is(public.set_meeting_hours('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000004',
  '{"minutos": 30, "intervalo": 0, "horarios": []}'
) ->> 'code', 'not_lawyer', 'a member of the attendance takes no meetings as a lawyer');
select is(
  (select audit.action from public.audit_events audit
   where audit.org_id = 'b3410000-0000-4000-8000-00000000000a' and audit.entity_id = 'a3410000-0000-4000-8000-000000000003'
   order by audit.created_at desc limit 1),
  'firm.meeting_hours_set', 'each change on the record');

-- ---------- The areas a colleague may be referred for ----------

select ok(
  not exists (select 1 from public.firm_referable_areas('b3410000-0000-4000-8000-00000000000a') r where r.key = 'trabalhista'),
  'an area the firm attends is no area to refer');
select ok(
  exists (select 1 from public.firm_referable_areas('b3410000-0000-4000-8000-00000000000a') r where r.key = 'familia'),
  'one it does not attend is');

-- ---------- Firm B ----------

select pg_temp.sign_in('a3410000-0000-4000-8000-000000000005');
select is((select count(*)::integer from public.meeting_hours where org_id = 'b3410000-0000-4000-8000-00000000000a'), 0,
  'firm B reads nothing of firm A''s hours');
select throws_ok(
  $$ select public.set_meeting_hours('b3410000-0000-4000-8000-00000000000a', 'a3410000-0000-4000-8000-000000000002',
       '{"minutos": 30, "intervalo": 0, "horarios": []}') $$,
  '42501', 'not_authorized', 'and sets nothing there');
select throws_ok(
  $$ select * from public.firm_referable_areas('b3410000-0000-4000-8000-00000000000a') $$,
  '42501', 'not_authorized', 'nor reads its areas to refer');

reset role;
select * from finish();
rollback;
