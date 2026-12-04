begin;
create extension if not exists pgtap;
select plan(22);

-- ============================================================
-- The firm's reminders of payment (0321). Firm Lima (Ana, partner; Rui,
-- lawyer) turned the reminder on, with its template approved and its
-- number; Ana says how the client pays (a Pix by CNPJ; a CPF that is no CPF
-- is refused). Of its bills to receive: one three days ahead, one due
-- today, one a week past its day already reminded, one paid, one not to be
-- reminded, one of nobody, one of a client who stopped the notices. The
-- ladder queues the first two to their client in the firm's name, with the
-- firm's Pix, tells the firm of the third, keeps the last two as skipped
-- with why, and owes nothing on a second round. Firm Prado's reminder is
-- off: nothing of it moves. Rui does not set a bill's reminder, nor reads
-- whom a bill reminded; nothing of Lima reaches Prado.
--
-- Every person, firm, name and fact here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3210000-0000-4000-8000-000000000001', 'ana@lima-lembrete.invalid', 'Ana Lima'),
  ('a3210000-0000-4000-8000-000000000002', 'rui@lima-lembrete.invalid', 'Rui Costa'),
  ('a3210000-0000-4000-8000-000000000003', 'caio@prado-lembrete.invalid', 'Caio Prado')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by, finance_opened_on) values
  ('b3210000-0000-4000-8000-00000000000a', 'Lima Advocacia', 'lima-lembrete', 'a3210000-0000-4000-8000-000000000001', current_date - 365),
  ('b3210000-0000-4000-8000-00000000000b', 'Prado Advogados', 'prado-lembrete', 'a3210000-0000-4000-8000-000000000003', current_date - 365);
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3210000-0000-4000-8000-00000000000a', 'a3210000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3210000-0000-4000-8000-00000000000a', 'a3210000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3210000-0000-4000-8000-00000000000b', 'a3210000-0000-4000-8000-000000000003', 'owner', 'socio');

-- Firm A's number of the official API (the simulator stands for it), its approved template and the kind on.
insert into public.connections (id, org_id, provider, external_id, label, status, connected_by, connected_at) values
  ('d3210000-0000-4000-8000-00000000000a', 'b3210000-0000-4000-8000-00000000000a', 'whatsapp', 'waba-lima-lembrete', 'WhatsApp',
   'connected', 'a3210000-0000-4000-8000-000000000001', now()),
  ('d3210000-0000-4000-8000-00000000000b', 'b3210000-0000-4000-8000-00000000000b', 'whatsapp', 'waba-prado-lembrete', 'WhatsApp',
   'connected', 'a3210000-0000-4000-8000-000000000003', now());
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number, mode) values
  ('e3210000-0000-4000-8000-00000000000a', 'b3210000-0000-4000-8000-00000000000a', 'd3210000-0000-4000-8000-00000000000a',
   'simulator', 'sim-lima-lembrete', 'waba-lima-lembrete', '5500900000321', 'coexistence'),
  ('e3210000-0000-4000-8000-00000000000b', 'b3210000-0000-4000-8000-00000000000b', 'd3210000-0000-4000-8000-00000000000b',
   'simulator', 'sim-prado-lembrete', 'waba-prado-lembrete', '5500900000322', 'coexistence');
insert into public.wa_templates (id, org_id, waba_id, name, language, category, status, body, footer_text, param_count) values
  ('93210000-0000-4000-8000-0000000000aa', 'b3210000-0000-4000-8000-00000000000a', 'waba-lima-lembrete',
   'one_lembrete_pagamento_1', 'pt_BR', 'utility', 'approved',
   (select body from public.notice_kinds where kind = 'bill_reminder'), 'Para não receber estes avisos, responda SAIR.', 6),
  ('93210000-0000-4000-8000-0000000000bb', 'b3210000-0000-4000-8000-00000000000b', 'waba-prado-lembrete',
   'one_lembrete_pagamento_1', 'pt_BR', 'utility', 'approved',
   (select body from public.notice_kinds where kind = 'bill_reminder'), 'Para não receber estes avisos, responda SAIR.', 6);
insert into public.firm_notice_kinds (org_id, kind, template_id, body, enabled, submitted_at, changed_at) values
  ('b3210000-0000-4000-8000-00000000000a', 'bill_reminder', '93210000-0000-4000-8000-0000000000aa',
   (select body from public.notice_kinds where kind = 'bill_reminder'), true, now(), now()),
  ('b3210000-0000-4000-8000-00000000000b', 'bill_reminder', '93210000-0000-4000-8000-0000000000bb',
   (select body from public.notice_kinds where kind = 'bill_reminder'), false, now(), now());
-- The notices go at any hour in this test.
insert into public.platform_settings (key, value) values ('notices', '{"send_from_hour": 0, "send_until_hour": 24}')
on conflict (key) do update set value = public.platform_settings.value || '{"send_from_hour": 0, "send_until_hour": 24}'::jsonb;

-- A case of Lima's with its client, a client who stopped the notices, and Prado's case.
insert into public.cases (id, org_id, seq, module, incident) values
  ('c3210000-0000-4000-8000-00000000000a', 'b3210000-0000-4000-8000-00000000000a', 1, 'direito-do-passageiro', 'delay'),
  ('c3210000-0000-4000-8000-00000000000b', 'b3210000-0000-4000-8000-00000000000b', 1, 'direito-do-passageiro', 'delay');
insert into public.people (id, org_id, full_name, phone) values
  ('f3210000-0000-4000-8000-00000000000a', 'b3210000-0000-4000-8000-00000000000a', 'Maria Teste Souza', '5562999983211'),
  ('f3210000-0000-4000-8000-00000000000c', 'b3210000-0000-4000-8000-00000000000a', 'Paulo Teste Mendes', '5562999983212'),
  ('f3210000-0000-4000-8000-00000000000b', 'b3210000-0000-4000-8000-00000000000b', 'Lucas Teste Prado', '5562999983213');
insert into public.case_parties (org_id, case_id, person_id, role) values
  ('b3210000-0000-4000-8000-00000000000a', 'c3210000-0000-4000-8000-00000000000a', 'f3210000-0000-4000-8000-00000000000a', 'claimant'),
  ('b3210000-0000-4000-8000-00000000000b', 'c3210000-0000-4000-8000-00000000000b', 'f3210000-0000-4000-8000-00000000000b', 'claimant');
insert into public.notice_stops (org_id, person_id, source, note) values
  ('b3210000-0000-4000-8000-00000000000a', 'f3210000-0000-4000-8000-00000000000c', 'firm', 'Pediu por telefone para parar');

insert into public.finance_bills (id, org_id, direction, status, counterparty, description, case_id, person_id, cents, paid_cents, due_on,
                                  competence_on, series_index, series_total, remind_off_at, remind_off_reason) values
  -- 1 three days ahead, 2 due today, 3 a week past its day, 4 paid, 5 not to be reminded, 6 of nobody, 7 a client who stopped.
  ('b3210000-0000-4000-8000-000000000001', 'b3210000-0000-4000-8000-00000000000a', 'receive', 'open', 'Maria Teste Souza',
   'Parcela dos honorários', 'c3210000-0000-4000-8000-00000000000a', null, 85000, 0, current_date + 3, current_date, 2, 6, null, null),
  ('b3210000-0000-4000-8000-000000000002', 'b3210000-0000-4000-8000-00000000000a', 'receive', 'open', 'Maria Teste Souza',
   'Entrada dos honorários', 'c3210000-0000-4000-8000-00000000000a', null, 120000, 20000, current_date, current_date, null, null, null, null),
  ('b3210000-0000-4000-8000-000000000003', 'b3210000-0000-4000-8000-00000000000a', 'receive', 'open', 'Maria Teste Souza',
   'Parcela dos honorários', 'c3210000-0000-4000-8000-00000000000a', null, 85000, 0, current_date - 8, current_date, 1, 6, null, null),
  ('b3210000-0000-4000-8000-000000000004', 'b3210000-0000-4000-8000-00000000000a', 'receive', 'paid', 'Maria Teste Souza',
   'Parcela dos honorários', 'c3210000-0000-4000-8000-00000000000a', null, 85000, 85000, current_date + 3, current_date, 3, 6, null, null),
  ('b3210000-0000-4000-8000-000000000005', 'b3210000-0000-4000-8000-00000000000a', 'receive', 'open', 'Maria Teste Souza',
   'Parcela dos honorários', 'c3210000-0000-4000-8000-00000000000a', null, 85000, 0, current_date, current_date, 4, 6,
   now(), 'O cliente combinou outra data'),
  ('b3210000-0000-4000-8000-000000000006', 'b3210000-0000-4000-8000-00000000000a', 'receive', 'open', 'Construtora Teste',
   'Consultoria', null, null, 300000, 0, current_date, current_date, null, null, null, null),
  ('b3210000-0000-4000-8000-000000000007', 'b3210000-0000-4000-8000-00000000000a', 'receive', 'open', 'Paulo Teste Mendes',
   'Consultoria', null, 'f3210000-0000-4000-8000-00000000000c', 40000, 0, current_date, current_date, null, null, null, null),
  ('b3210000-0000-4000-8000-00000000000b', 'b3210000-0000-4000-8000-00000000000b', 'receive', 'open', 'Lucas Teste Prado',
   'Parcela dos honorários', 'c3210000-0000-4000-8000-00000000000b', null, 85000, 0, current_date, current_date, 1, 6, null, null);
-- The bill a week past its day was reminded on its day.
insert into public.bill_reminders (org_id, bill_id, step, status, person_id, phone, created_at) values
  ('b3210000-0000-4000-8000-00000000000a', 'b3210000-0000-4000-8000-000000000003', 'due', 'sent',
   'f3210000-0000-4000-8000-00000000000a', '5562999983211', now() - interval '8 days');

create temp table res (name text primary key, payload jsonb);
grant select, insert on res to anon, authenticated, service_role;
create function pg_temp.got(key text, field text) returns text language sql as $$
  select payload ->> field from res where name = key
$$;

-- 1-3. How the client pays: a CPF that is no CPF is refused; Ana's Pix by CNPJ is kept as its digits; Rui is refused.
select set_config('request.jwt.claims', '{"sub":"a3210000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
insert into res values ('pix_bad', public.save_firm_payment_info('b3210000-0000-4000-8000-00000000000a',
  '{"pix_kind":"cpf","pix_key":"111.111.111-12"}'::jsonb));
select is(pg_temp.got('pix_bad', 'field'), 'pix_key', 'a key that is not of its kind is refused');
insert into res values ('pix', public.save_firm_payment_info('b3210000-0000-4000-8000-00000000000a',
  '{"pix_kind":"cnpj","pix_key":"12.345.678/0001-90","beneficiary":"Lima Advocacia"}'::jsonb));
select is(
  (select pix_key from public.firm_payment_info where org_id = 'b3210000-0000-4000-8000-00000000000a'),
  '12345678000190', 'who configures the books says the Pix, kept as the bank takes it'
);
select set_config('request.jwt.claims', '{"sub":"a3210000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
insert into res values ('pix_rui', public.save_firm_payment_info('b3210000-0000-4000-8000-00000000000a',
  '{"pix_kind":"email","pix_key":"rui@exemplo.invalid"}'::jsonb));
select is(pg_temp.got('pix_rui', 'code'), 'not_allowed', 'a lawyer who does not configure the books does not');

-- 4-5. Rui does not set a bill's reminder, nor read whom a bill reminded.
insert into res values ('set_rui', public.set_bill_reminder('b3210000-0000-4000-8000-000000000001', '{"remind": false, "reason": "Não lembrar"}'::jsonb));
select is(pg_temp.got('set_rui', 'code'), 'not_allowed', 'a lawyer who does not operate the books does not stop a reminder');
select is((select count(*)::integer from public.bill_reminders), 0, 'nor reads the reminders of the books');

-- 6-13. The ladder of firm A.
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(public.bill_reminder_firms(), array['b3210000-0000-4000-8000-00000000000a']::uuid[], 'only the firm whose reminder is on runs it');
insert into res values ('run', public.reserve_bill_reminders('b3210000-0000-4000-8000-00000000000a', 50));
select is(jsonb_array_length(pg_temp.got('run', 'messages')::jsonb), 2, 'two reminders are queued: three days ahead and today');
select is(
  (select array_agg(step || ':' || status order by step)
   from public.bill_reminders where bill_id in ('b3210000-0000-4000-8000-000000000001', 'b3210000-0000-4000-8000-000000000002')),
  array['before:sent', 'due:sent'], 'each to its step'
);
select is(
  (select m.template_params from public.wa_messages m join public.bill_reminders r on r.message_id = m.id
   where r.bill_id = 'b3210000-0000-4000-8000-000000000001'),
  jsonb_build_array('Maria', 'Lima Advocacia', 'parcela dos honorários (2 de 6)', 'R$ 850,00',
    to_char(current_date + 3, 'DD/MM/YYYY'), 'Pix 12.345.678/0001-90, em nome de Lima Advocacia'),
  'the reminder names the client, the firm, the bill, what is left of it, its day and the firm''s Pix'
);
select is(
  (select m.template_params ->> 3 from public.wa_messages m join public.bill_reminders r on r.message_id = m.id
   where r.bill_id = 'b3210000-0000-4000-8000-000000000002'),
  'R$ 1.000,00', 'what is left to pay, never the whole'
);
select ok(
  pg_temp.got('run', 'told')::jsonb @> '[{"bill_id": "b3210000-0000-4000-8000-000000000003"}]'::jsonb
    and (select status from public.bill_reminders where bill_id = 'b3210000-0000-4000-8000-000000000003' and step = 'after') = 'told',
  'a week after its day, the firm is told and nothing goes to the client'
);
select is(
  (select array_agg(bill_id::text || ':' || reason order by bill_id) from public.bill_reminders where status = 'skipped'),
  array['b3210000-0000-4000-8000-000000000006:no_client', 'b3210000-0000-4000-8000-000000000007:stopped'],
  'a bill of nobody and a client who stopped the notices are kept as skipped, with why'
);
select is(
  (select count(*)::integer from public.bill_reminders
   where bill_id in ('b3210000-0000-4000-8000-000000000004', 'b3210000-0000-4000-8000-000000000005')),
  0, 'a paid bill and one not to be reminded owe nothing'
);

-- 14-15. A second round owes nothing; Prado's, with the reminder off, owes nothing either.
insert into res values ('again', public.reserve_bill_reminders('b3210000-0000-4000-8000-00000000000a', 50));
select ok(
  jsonb_array_length(pg_temp.got('again', 'messages')::jsonb) = 0 and jsonb_array_length(pg_temp.got('again', 'told')::jsonb) = 0,
  'a second round owes nothing'
);
insert into res values ('prado', public.reserve_bill_reminders('b3210000-0000-4000-8000-00000000000b', 50));
select is(
  (select count(*)::integer from public.bill_reminders where org_id = 'b3210000-0000-4000-8000-00000000000b'),
  0, 'a firm whose reminder is off sends nothing'
);

-- 16. Who is told: who decides for the firm.
select is(public.bill_reminder_deciders('b3210000-0000-4000-8000-00000000000a'),
  array['a3210000-0000-4000-8000-000000000001']::uuid[], 'the partner is told');

-- 17-18. Ana reads the end of the ladder on the home, and stops a reminder with why.
reset role;
select set_config('request.jwt.claims', '{"sub":"a3210000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(
  (public.firm_finance_attention('b3210000-0000-4000-8000-00000000000a') -> 'reminders_ended' ->> 'count')::integer,
  1, 'the bill whose reminders ended is on the home of who decides for the firm'
);
insert into res values ('off', public.set_bill_reminder('b3210000-0000-4000-8000-000000000001',
  '{"remind": false, "reason": "O cliente combinou outra data"}'::jsonb));
select ok(
  pg_temp.got('off', 'code') = 'saved'
    and (select remind_off_reason from public.finance_bills where id = 'b3210000-0000-4000-8000-000000000001') = 'O cliente combinou outra data',
  'who operates the books stops a bill''s reminder, with why'
);

-- 19-20. Rui reads which messages are reminders, never their amount; Prado reads nothing of Lima's.
reset role;
insert into res values ('message_ids', (select jsonb_agg(id) from public.wa_messages where org_id = 'b3210000-0000-4000-8000-00000000000a'));
select set_config('request.jwt.claims', '{"sub":"a3210000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(
  cardinality(public.bill_reminder_messages('b3210000-0000-4000-8000-00000000000a',
    (select array_agg(value::uuid) from res, jsonb_array_elements_text(payload) where name = 'message_ids'))),
  2, 'anybody of the firm learns which of its messages are reminders of payment'
);
select set_config('request.jwt.claims', '{"sub":"a3210000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is(
  public.bill_reminder_messages('b3210000-0000-4000-8000-00000000000a',
    (select array_agg(value::uuid) from res, jsonb_array_elements_text(payload) where name = 'message_ids')),
  null, 'another firm learns nothing of them'
);

-- 21-22. Nothing of Lima reaches Prado.
select set_config('request.jwt.claims', '{"sub":"a3210000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::integer from public.bill_reminders), 0, 'Prado reads none of Lima''s reminders');
select is((select count(*)::integer from public.firm_payment_info), 0, 'nor how Lima is paid');

select * from finish();
rollback;
