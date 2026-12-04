begin;
create extension if not exists pgtap;
select plan(22);

-- ============================================================
-- The month's payroll (0323). Firm Souza (Lia, owner and partner, who
-- reads and writes the books; Duda, attendance, who reads none of them)
-- has Joana (employee, Administrativo, with her CPF) and Bia (intern,
-- Direito do Passageiro) in its Time. Lia keeps what ONE read of the
-- accountant's report of November: Joana by her CPF, Bia by her name, and
-- Pedro, whom the Time does not have. The month does not close with Pedro
-- unanswered nor with Bia's benefits unread; Pedro is set aside, the
-- benefits typed, and the month closes: the bills to pay of November are
-- written by cost centre and add up to the payroll's cost, and the month
-- does not change again. In December Pedro joins the Time from the report.
-- Duda and firm Prado read nothing of it.
--
-- Every person, firm, name and fact here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3240000-0000-4000-8000-000000000001', 'lia@souza-folha.invalid', 'Lia Souza'),
  ('a3240000-0000-4000-8000-000000000002', 'duda@souza-folha.invalid', 'Duda Reis'),
  ('a3240000-0000-4000-8000-000000000003', 'caio@prado-folha.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by, finance_opened_on) values
  ('b3240000-0000-4000-8000-00000000000a', 'Souza Advocacia', 'souza-folha', 'a3240000-0000-4000-8000-000000000001', date '2026-01-01'),
  ('b3240000-0000-4000-8000-00000000000b', 'Prado Advogados', 'prado-folha', 'a3240000-0000-4000-8000-000000000003', date '2026-01-01');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3240000-0000-4000-8000-00000000000a', 'a3240000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3240000-0000-4000-8000-00000000000a', 'a3240000-0000-4000-8000-000000000002', 'member', 'atendimento'),
  ('b3240000-0000-4000-8000-00000000000b', 'a3240000-0000-4000-8000-000000000003', 'owner', 'socio');
insert into public.finance_categories (id, org_id, kind, name, code, dre_line, dfc_line, position) values
  ('c3240000-0000-4000-8000-0000000000ca', 'b3240000-0000-4000-8000-00000000000a', 'expense', 'Salários e encargos',
   'despesa.pessoal', 'despesa', 'operacional', 22);
insert into public.finance_cost_centers (id, org_id, name) values
  ('c3240000-0000-4000-8000-00000000000a', 'b3240000-0000-4000-8000-00000000000a', 'Administrativo'),
  ('c3240000-0000-4000-8000-00000000000b', 'b3240000-0000-4000-8000-00000000000a', 'Direito do Passageiro');
insert into public.team_people (id, org_id, name, cpf, bond, cost_center_id, admitted_on) values
  ('d3240000-0000-4000-8000-00000000000a', 'b3240000-0000-4000-8000-00000000000a', 'Joana Lima', '52998224725', 'empregado',
   'c3240000-0000-4000-8000-00000000000a', date '2026-03-01'),
  ('d3240000-0000-4000-8000-00000000000b', 'b3240000-0000-4000-8000-00000000000a', 'Bia Sales', null, 'estagiario',
   'c3240000-0000-4000-8000-00000000000b', date '2026-06-01');
insert into public.files (id, org_id, purpose, storage_path, name, declared_mime, declared_bytes, status, sha256, bytes, detected_mime, expires_at, confirmed_at) values
  ('e3240000-0000-4000-8000-00000000000a', 'b3240000-0000-4000-8000-00000000000a', 'payroll',
   'org/b3240000-0000-4000-8000-00000000000a/payroll/e3240000-0000-4000-8000-00000000000a',
   'folha-novembro.pdf', 'application/pdf', 100, 'stored', repeat('d', 64), 100, 'application/pdf', now() + interval '1 hour', now());

create temp table res (name text primary key, payload jsonb);
grant select, insert on res to anon, authenticated, service_role;
create function pg_temp.got(key text, field text) returns text language sql as $$
  select payload ->> field from res where name = key
$$;

-- 1-2. Duda reads no payroll and records none.
select set_config('request.jwt.claims', '{"sub":"a3240000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(public.firm_payroll('b3240000-0000-4000-8000-00000000000a', date '2026-11-01'), null, 'who does not read the books reads no payroll');
insert into res values ('read_duda', public.record_payroll_reading('b3240000-0000-4000-8000-00000000000a', date '2026-11-01', null,
  '[{"name":"Joana Lima","net_cents":100}]'::jsonb));
select is(pg_temp.got('read_duda', 'code'), 'not_allowed', 'nor records one');

-- 3-5. Lia keeps what ONE read: Joana by her CPF, Bia by her name, Pedro unmatched; the values read are marked.
select set_config('request.jwt.claims', '{"sub":"a3240000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
insert into res values ('read', public.record_payroll_reading('b3240000-0000-4000-8000-00000000000a', date '2026-11-14',
  'e3240000-0000-4000-8000-00000000000a', '[
    {"name":"JOANA LIMA","cpf":"529.982.247-25","gross_cents":480000,"charges_cents":163200,"benefits_cents":65000,"net_cents":398240},
    {"name":"Bia  Sales","cpf":null,"gross_cents":180000,"charges_cents":0,"benefits_cents":null,"net_cents":180000},
    {"name":"Pedro Alves","cpf":"111.444.777-35","gross_cents":250000,"charges_cents":85000,"benefits_cents":30000,"net_cents":220000}
  ]'::jsonb));
select ok(
  pg_temp.got('read', 'code') = 'read' and (pg_temp.got('read', 'lines'))::integer = 3 and (pg_temp.got('read', 'unmatched'))::integer = 1,
  'the report becomes the month''s lines, one of them of nobody in the Time'
);
select is(
  (select array_agg(coalesce(team_person_id::text, '-') order by position) from public.payroll_lines),
  array['d3240000-0000-4000-8000-00000000000a', 'd3240000-0000-4000-8000-00000000000b', '-'],
  'Joana is matched by her CPF, Bia by her name'
);
select is(
  (select read_fields from public.payroll_lines where report_name = 'Bia Sales'),
  array['gross', 'charges', 'net'],
  'each value ONE read is marked, and one it could not read is left empty'
);

-- 6-7. The month does not close with a name unanswered, nor with a value missing.
insert into res values ('close_unmatched', public.close_payroll('b3240000-0000-4000-8000-00000000000a', date '2026-11-01', date '2026-12-05'));
select is(pg_temp.got('close_unmatched', 'code'), 'unmatched', 'a name of the report the Time lacks is answered first');
insert into res values ('aside', public.save_payroll_line(
  (select id from public.payroll_lines where report_name = 'Pedro Alves'), '{"set_aside": true}'::jsonb));
insert into res values ('close_missing', public.close_payroll('b3240000-0000-4000-8000-00000000000a', date '2026-11-01', date '2026-12-05'));
select ok(
  pg_temp.got('aside', 'code') = 'saved' and pg_temp.got('close_missing', 'code') = 'values_missing',
  'a name set aside is answered, and a value missing still holds the month'
);

-- 8-9. Lia types Bia's benefits: the value is hers now, not ONE's.
insert into res values ('typed', public.save_payroll_line(
  (select id from public.payroll_lines where report_name = 'Bia Sales'), '{"benefits_cents": 22000}'::jsonb));
select is((select benefits_cents from public.payroll_lines where report_name = 'Bia Sales'), 22000::bigint, 'a value typed is kept');
insert into res values ('bad_value', public.save_payroll_line(
  (select id from public.payroll_lines where report_name = 'Bia Sales'), '{"net_cents": -5}'::jsonb));
select is(pg_temp.got('bad_value', 'field'), 'net_cents', 'a value below zero is refused');

-- 10-13. The month closes: its bills, by cost centre, add up to the payroll's cost.
insert into res values ('close', public.close_payroll('b3240000-0000-4000-8000-00000000000a', date '2026-11-01', date '2026-12-05'));
select ok(
  pg_temp.got('close', 'code') = 'closed' and (pg_temp.got('close', 'bills'))::integer = 5,
  'closing writes each net, and the charges and the benefits of each cost centre'
);
select is(
  (select sum(cents)::bigint from public.finance_bills where payroll_month_id is not null),
  (select total_cents from public.payroll_months where month = date '2026-11-01'),
  'the bills add up to the gross, the charges and the benefits'
);
select is(
  (select total_cents from public.payroll_months where month = date '2026-11-01'),
  (480000 + 163200 + 65000 + 180000 + 0 + 22000)::bigint,
  'the month''s cost leaves out who was set aside'
);
select ok(
  (select bool_and(direction = 'pay' and source = 'payroll' and competence_on = date '2026-11-01'
                   and category_id = 'c3240000-0000-4000-8000-0000000000ca')
   from public.finance_bills where payroll_month_id is not null)
  and (select due_on from public.finance_bills where description like 'Encargos%' and cost_center_id = 'c3240000-0000-4000-8000-00000000000a') = date '2026-12-20'
  and (select due_on from public.finance_bills where counterparty = 'Joana Lima') = date '2026-12-05',
  'the bills are of November, in Salários e encargos, the guides on the 20th and each net on the day of pay'
);

-- 14-16. A closed month does not change.
insert into res values ('close_again', public.close_payroll('b3240000-0000-4000-8000-00000000000a', date '2026-11-01', date '2026-12-05'));
insert into res values ('read_again', public.record_payroll_reading('b3240000-0000-4000-8000-00000000000a', date '2026-11-01', null,
  '[{"name":"Joana Lima","net_cents":100}]'::jsonb));
insert into res values ('line_again', public.save_payroll_line(
  (select id from public.payroll_lines where report_name = 'Bia Sales'), '{"net_cents": 1}'::jsonb));
select is(pg_temp.got('close_again', 'code'), 'month_closed', 'a closed month does not close again');
select is(pg_temp.got('read_again', 'code'), 'month_closed', 'nor is it read again');
select is(pg_temp.got('line_again', 'code'), 'month_closed', 'nor does a line of it change');

-- 17-18. In December Pedro joins the Time from the report.
insert into res values ('dec', public.record_payroll_reading('b3240000-0000-4000-8000-00000000000a', date '2026-12-01', null,
  '[{"name":"Pedro Alves","cpf":"11144477735","gross_cents":250000,"charges_cents":85000,"benefits_cents":30000,"net_cents":220000}]'::jsonb));
insert into res values ('include', public.save_payroll_line(
  (select l.id from public.payroll_lines l join public.payroll_months m on m.id = l.month_id where m.month = date '2026-12-01'),
  '{"include": true}'::jsonb));
select ok(
  pg_temp.got('include', 'code') = 'saved'
    and exists (select 1 from public.team_people where name = 'Pedro Alves' and bond = 'empregado' and user_id is null),
  'a name of the report joins the Time with no account, as an employee'
);
select ok(
  (select team_person_id is not null from public.payroll_lines l join public.payroll_months m on m.id = l.month_id where m.month = date '2026-12-01')
    and jsonb_array_length(public.firm_payroll('b3240000-0000-4000-8000-00000000000a', date '2026-12-01') -> 'closed') = 1,
  'the line is his, and December lists November closed'
);

-- 19. Who reads the books reads the report; Duda does not.
select ok(exists (select 1 from public.files where id = 'e3240000-0000-4000-8000-00000000000a'), 'who reads the books reads the report');
select set_config('request.jwt.claims', '{"sub":"a3240000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
select ok(
  not exists (select 1 from public.files where id = 'e3240000-0000-4000-8000-00000000000a')
    and not exists (select 1 from public.payroll_lines),
  'who does not read the books reads neither the report nor the lines'
);

-- 21-22. Nothing of Souza reaches Prado.
select set_config('request.jwt.claims', '{"sub":"a3240000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is(public.firm_payroll('b3240000-0000-4000-8000-00000000000a', date '2026-11-01'), null, 'another firm reads no payroll of it');
select is((select count(*)::integer from public.payroll_months), 0, 'nor any of its months');

select * from finish();
rollback;
