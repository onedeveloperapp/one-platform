-- ============================================================
-- The firm's reminders of payment (0321), item K of M7, the owner's
-- decisions of 2026-12-02 and 03 (the line of the money, CLAUDE.md), agreed
-- on the canvas "Tarefas, cobrança e Equipe, antes e depois" on 2026-12-03:
--
--   * a kind of notice of its own (`bill_reminder`), in the mould of 0038: a
--     utility template of the firm's own account, turned on by who manages
--     the firm with the second factor, and sent only through the official
--     API (a number of the WhatsApp Web, OpenWA, never sends it);
--   * the ladder: three days before the due day and on the due day, to the
--     client the bill is of, in the firm's name, with the Pix or the link the
--     firm already uses; seven days after, nothing more to the client, and
--     who decides for the firm and reads the books is told (the home's line
--     of the books, `firm_finance_attention`);
--   * the payment read in the statement (0155) settles the bill, and a bill
--     that is no longer open owes no step; a person may say a bill is not to
--     be reminded, with why;
--   * ONE never creates the charge, never holds, receives, passes on or
--     splits money: the message carries the firm's own way to pay.
--
-- The client of a bill is the person the firm chose for it, or the first
-- claimant of its case (as its counterparty, 0131). Whom a bill reminded and
-- when (`bill_reminders`) is the books' to read.
-- ============================================================

-- ---------- The kind of notice ----------

alter table public.notice_kinds drop constraint notice_kinds_kind_check;
alter table public.notice_kinds add constraint notice_kinds_kind_check check (kind in (
  'hearing_reminder', 'hearing_change', 'lawsuit_update', 'payment_alert', 'document_refused', 'flight_problem',
  'case_received', 'lawsuit_filed', 'case_questions', 'trip_departure', 'trip_arrival', 'welcome',
  'hearing_brief', 'hearing_result', 'hearing_outcome', 'filing_waits', 'filing_batch_waits', 'bill_reminder'
));
alter table public.notice_kinds drop constraint notice_kinds_params_check;
alter table public.notice_kinds add constraint notice_kinds_params_check check (
  cardinality(params) between 1 and 9 and cardinality(examples) = cardinality(params)
  and params <@ array['first_name', 'firm', 'hearing', 'lawsuit', 'moment', 'how', 'change', 'status', 'document', 'reason',
                      'flight', 'what', 'assistance', 'next', 'court', 'outcome', 'amount', 'due_day', 'how_to_pay']
);

insert into public.notice_kinds (kind, position, template_base, body, footer, params, examples) values
  ('bill_reminder', 18, 'one_lembrete_pagamento',
   'Olá, {{1}}. O escritório {{2}} lembra do pagamento de {{3}}, no valor de {{4}}, com vencimento em {{5}}. Para pagar: {{6}}. Se já pagou, desconsidere esta mensagem.',
   'Para não receber estes avisos, responda SAIR.',
   array['first_name', 'firm', 'what', 'amount', 'due_day', 'how_to_pay'],
   array['Maria', 'Souza Advogados', 'parcela dos honorários (2 de 6)', 'R$ 850,00', '10/12/2099',
         'Pix 12.345.678/0001-90, em nome de Souza Advogados'])
on conflict (kind) do nothing;

-- The test chats on now get the new kind too (0055).
do $$
declare
  chat record;
begin
  for chat in select c.org_id, c.number_id from public.test_chats c where c.status = 'active' loop
    perform public.test_chat_templates(chat.org_id, chat.number_id);
  end loop;
end;
$$;

-- ---------- How the client pays the firm ----------

create table public.firm_payment_info (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  pix_kind text,
  pix_key text,
  -- The name the bank shows the client, so they check the Pix is the firm's.
  beneficiary text,
  -- A link of payment the firm already uses for every account (its bank's, its own page).
  link text,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint firm_payment_info_pix_check check (
    (pix_kind is null) = (pix_key is null)
    and (pix_kind is null or pix_kind in ('cnpj', 'cpf', 'email', 'phone', 'random'))
    and (pix_key is null or char_length(pix_key) between 4 and 120)
  ),
  constraint firm_payment_info_beneficiary_check check (beneficiary is null or char_length(beneficiary) between 2 and 120),
  constraint firm_payment_info_link_check check (link is null or (link ~ '^https://[^\s]{4,300}$')),
  constraint firm_payment_info_some_check check (pix_key is not null or link is not null)
);

alter table public.firm_payment_info enable row level security;
revoke all on table public.firm_payment_info from public, anon, authenticated;
create policy "firm_payment_info_select" on public.firm_payment_info
  for select to authenticated using (
    public.finance_reads(org_id) or public.has_org_role(org_id, array['owner', 'admin']::public.org_role[])
  );
grant select on table public.firm_payment_info to authenticated;
create trigger guard_impersonation_firm_payment_info after insert or update or delete on public.firm_payment_info
  for each statement execute function public.guard_impersonation_readonly();

/**
 * Who configures the books says how the client pays the firm (0321): the Pix key (of its kind, checked), the name the
 * bank shows, and a link the firm already uses. Nothing of it moves money: the reminder only writes it.
 */
create or replace function public.save_firm_payment_info(target_org uuid, fields jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  refusal text := public.finance_write_refusal(target_org, 'configure', false);
  kind_value text := nullif(btrim(coalesce(fields ->> 'pix_kind', '')), '');
  key_value text := nullif(btrim(coalesce(fields ->> 'pix_key', '')), '');
  name_value text := nullif(btrim(regexp_replace(coalesce(fields ->> 'beneficiary', ''), '\s+', ' ', 'g')), '');
  link_value text := nullif(btrim(coalesce(fields ->> 'link', '')), '');
  digits text;
begin
  if refusal is not null then
    return jsonb_build_object('ok', false, 'code', refusal);
  end if;
  if key_value is null and link_value is null then
    -- Nothing given: the firm takes its way to pay away, and the reminders stop for want of it.
    delete from public.firm_payment_info where org_id = target_org;
    insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id)
    values (target_org, auth.uid(), 'firm_payment_info.removed', 'organization', target_org::text);
    return jsonb_build_object('ok', true, 'code', 'removed');
  end if;
  if key_value is not null then
    digits := regexp_replace(key_value, '[^0-9]', '', 'g');
    if kind_value is null or kind_value not in ('cnpj', 'cpf', 'email', 'phone', 'random') then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'pix_kind');
    end if;
    if (kind_value = 'cnpj' and digits !~ '^[0-9]{14}$')
       or (kind_value = 'cpf' and not public.cpf_is_valid(digits))
       or (kind_value = 'email' and key_value !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
       or (kind_value = 'phone' and digits !~ '^(55)?[0-9]{10,11}$')
       or (kind_value = 'random' and lower(key_value) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'pix_key');
    end if;
    -- A key as the bank's app takes it: the digits of a CNPJ, a CPF or a phone, the rest as given.
    key_value := case kind_value
      when 'cnpj' then digits
      when 'cpf' then digits
      when 'phone' then '+' || case when char_length(digits) in (10, 11) then '55' || digits else digits end
      when 'email' then lower(key_value)
      else lower(key_value) end;
  else
    kind_value := null;
  end if;
  if name_value is not null and char_length(name_value) not between 2 and 120 then
    return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'beneficiary');
  end if;
  if link_value is not null and link_value !~ '^https://[^\s]{4,300}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'link');
  end if;
  insert into public.firm_payment_info as f (org_id, pix_kind, pix_key, beneficiary, link, updated_by, updated_at)
  values (target_org, kind_value, key_value, name_value, link_value, auth.uid(), now())
  on conflict (org_id) do update set
    pix_kind = excluded.pix_kind, pix_key = excluded.pix_key, beneficiary = excluded.beneficiary,
    link = excluded.link, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (target_org, auth.uid(), 'firm_payment_info.saved', 'organization', target_org::text,
          jsonb_build_object('pix', kind_value, 'link', link_value is not null));
  return jsonb_build_object('ok', true, 'code', 'saved');
end;
$$;
revoke all on function public.save_firm_payment_info(uuid, jsonb) from public, anon;
grant execute on function public.save_firm_payment_info(uuid, jsonb) to authenticated;

-- ---------- Whom a bill reminds ----------

alter table public.finance_bills
  add column person_id uuid,
  add column pay_link text,
  add column remind_off_at timestamptz,
  add column remind_off_reason text,
  add column remind_off_by uuid references public.profiles (id) on delete set null,
  add constraint finance_bills_person_fkey foreign key (person_id, org_id)
    references public.people (id, org_id) on delete set null (person_id),
  add constraint finance_bills_pay_link_check check (pay_link is null or pay_link ~ '^https://[^\s]{4,300}$'),
  add constraint finance_bills_remind_off_check check (
    (remind_off_at is null) = (remind_off_reason is null)
    and (remind_off_reason is null or char_length(remind_off_reason) between 3 and 300)
  );
create index finance_bills_person_idx on public.finance_bills (person_id) where person_id is not null;
create index finance_bills_reminders_idx on public.finance_bills (org_id, due_on)
  where status = 'open' and direction = 'receive';

/** The client a bill reminds (0321): the person chosen for it, or the first claimant of its case. Internal. */
create or replace function public.bill_client_person(target_bill uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(b.person_id, (
    select cp.person_id from public.case_parties cp
    where cp.case_id = b.case_id and cp.role = 'claimant'
    order by cp.created_at, cp.id limit 1))
  from public.finance_bills b where b.id = target_bill;
$$;
revoke all on function public.bill_client_person(uuid) from public, anon, authenticated;

create table public.bill_reminders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  bill_id uuid not null,
  -- before  three days before the due day, to the client;
  -- due     on the due day, to the client;
  -- after   seven days after, to who decides for the firm: nothing more to the client.
  step text not null,
  status text not null,
  reason text,
  person_id uuid,
  phone text,
  message_id uuid references public.wa_messages (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (bill_id, step),
  foreign key (bill_id, org_id) references public.finance_bills (id, org_id) on delete cascade,
  foreign key (person_id, org_id) references public.people (id, org_id) on delete set null (person_id),
  constraint bill_reminders_step_check check (step in ('before', 'due', 'after')),
  constraint bill_reminders_status_check check (status in ('sent', 'skipped', 'told')),
  constraint bill_reminders_reason_check check ((status = 'skipped') = (reason is not null)
    and (reason is null or reason ~ '^[a-z][a-z_]{2,40}$')),
  constraint bill_reminders_told_check check ((status = 'told') = (step = 'after')),
  constraint bill_reminders_phone_check check (phone is null or phone ~ '^[0-9]{12,15}$')
);
create index bill_reminders_org_idx on public.bill_reminders (org_id, created_at desc);

alter table public.bill_reminders enable row level security;
revoke all on table public.bill_reminders from public, anon, authenticated;
create policy "bill_reminders_select_books" on public.bill_reminders
  for select to authenticated using (public.finance_reads(org_id));
grant select on table public.bill_reminders to authenticated;
create trigger guard_impersonation_bill_reminders after insert or update or delete on public.bill_reminders
  for each statement execute function public.guard_impersonation_readonly();

/**
 * Which of the firm's messages are reminders of payment (0321), for anybody of the firm: their ids alone, never the
 * amount, so the attendance screen writes "Lembrete de pagamento enviado" in their place to who does not read the books
 * (the reminders themselves are only theirs to read). At most two thousand ids at a time.
 */
create or replace function public.bill_reminder_messages(target_org uuid, target_ids uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select case when auth.uid() is null or not public.is_org_member(target_org) then null else coalesce((
    select array_agg(r.message_id order by r.message_id)
    from public.bill_reminders r
    where r.org_id = target_org and r.message_id is not null
      and cardinality(coalesce(target_ids, '{}')) <= 2000
      and r.message_id = any (coalesce(target_ids, '{}'))
  ), '{}') end;
$$;
revoke all on function public.bill_reminder_messages(uuid, uuid[]) from public, anon;
grant execute on function public.bill_reminder_messages(uuid, uuid[]) to authenticated;

/**
 * Who operates the books says whom a bill reminds and how it is paid (0321): the client (a person of the firm), a link
 * of this bill (a boleto or a page the firm made elsewhere), or that it is not to be reminded, with why; and back.
 */
create or replace function public.set_bill_reminder(target_bill uuid, fields jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  bill public.finance_bills%rowtype;
  refusal text;
  person uuid;
  link_value text := nullif(btrim(coalesce(fields ->> 'pay_link', '')), '');
  why text := nullif(btrim(regexp_replace(coalesce(fields ->> 'reason', ''), '\s+', ' ', 'g')), '');
begin
  select * into bill from public.finance_bills b where b.id = target_bill for update;
  if bill.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  refusal := public.finance_write_refusal(bill.org_id, 'operate');
  if refusal is not null then
    return jsonb_build_object('ok', false, 'code', refusal);
  end if;
  if bill.direction <> 'receive' then
    return jsonb_build_object('ok', false, 'code', 'not_receivable');
  end if;
  if fields ? 'person_id' then
    if fields ->> 'person_id' is not null then
      select p.id into person from public.people p where p.id::text = fields ->> 'person_id' and p.org_id = bill.org_id;
      if person is null then
        return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'person_id');
      end if;
    end if;
    update public.finance_bills set person_id = person where id = bill.id;
  end if;
  if fields ? 'pay_link' then
    if link_value is not null and link_value !~ '^https://[^\s]{4,300}$' then
      return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'pay_link');
    end if;
    update public.finance_bills set pay_link = link_value where id = bill.id;
  end if;
  if fields ? 'remind' then
    if (fields ->> 'remind')::boolean then
      update public.finance_bills set remind_off_at = null, remind_off_reason = null, remind_off_by = null where id = bill.id;
    else
      if why is null or char_length(why) not between 3 and 300 then
        return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'reason');
      end if;
      update public.finance_bills set remind_off_at = now(), remind_off_reason = why, remind_off_by = auth.uid()
      where id = bill.id;
    end if;
  end if;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (bill.org_id, auth.uid(), 'finance_bill.reminder_set', 'finance_bill', bill.id::text,
          jsonb_build_object('fields', (select jsonb_agg(k) from jsonb_object_keys(fields) k)));
  return jsonb_build_object('ok', true, 'code', 'saved');
end;
$$;
revoke all on function public.set_bill_reminder(uuid, jsonb) from public, anon;
grant execute on function public.set_bill_reminder(uuid, jsonb) to authenticated;

-- ---------- The ladder ----------

/**
 * The step of the ladder a bill owes today (0321), or none: three days to one before its due day, `before`; on it,
 * `due`; seven to fourteen days after, `after`, once the client was reminded and the bill is still open. A bill
 * settled, cancelled, renegotiated, written off or paid in full owes nothing, nor one not to be reminded. Internal.
 */
create or replace function public.bill_reminder_step(target_bill public.finance_bills, target_today date)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when target_bill.status <> 'open' or target_bill.direction <> 'receive'
         or target_bill.paid_cents >= target_bill.cents or target_bill.remind_off_at is not null then null
    when target_today between target_bill.due_on - 3 and target_bill.due_on - 1
         and not exists (select 1 from public.bill_reminders r where r.bill_id = target_bill.id and r.step = 'before') then 'before'
    when target_today = target_bill.due_on
         and not exists (select 1 from public.bill_reminders r where r.bill_id = target_bill.id and r.step = 'due') then 'due'
    when target_today between target_bill.due_on + 7 and target_bill.due_on + 14
         and exists (select 1 from public.bill_reminders r where r.bill_id = target_bill.id and r.status = 'sent')
         and not exists (select 1 from public.bill_reminders r where r.bill_id = target_bill.id and r.step = 'after') then 'after'
  end;
$$;
revoke all on function public.bill_reminder_step(public.finance_bills, date) from public, anon, authenticated;

/** The firms whose reminder of payment is turned on (0321). For the backend. */
create or replace function public.bill_reminder_firms()
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(k.org_id order by k.org_id), '{}')
  from public.firm_notice_kinds k
  where k.kind = 'bill_reminder' and k.enabled;
$$;
revoke all on function public.bill_reminder_firms() from public, anon, authenticated;
grant execute on function public.bill_reminder_firms() to service_role;

/** How a bill is paid, as the reminder writes it: the bill's own link, else the firm's Pix and link. Internal. */
create or replace function public.bill_how_to_pay(target_bill public.finance_bills)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when target_bill.pay_link is not null then 'o link ' || target_bill.pay_link
    when f.pix_key is not null then
      'Pix ' || case f.pix_kind
        when 'cnpj' then regexp_replace(f.pix_key, '^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$', '\1.\2.\3/\4-\5')
        when 'cpf' then regexp_replace(f.pix_key, '^(\d{3})(\d{3})(\d{3})(\d{2})$', '\1.\2.\3-\4')
        else f.pix_key end
      || case when f.beneficiary is not null then ', em nome de ' || f.beneficiary else '' end
      || case when f.link is not null then ', ou o link ' || f.link else '' end
    when f.link is not null then 'o link ' || f.link
  end
  from (select 1) one
  left join public.firm_payment_info f on f.org_id = target_bill.org_id;
$$;
revoke all on function public.bill_how_to_pay(public.finance_bills) from public, anon, authenticated;

/**
 * The reminders a firm owes now (0321), claimed and queued in one statement each, a few at a time: for each open bill
 * to receive whose step is due today, the client's reminder through the firm's approved template, from its number of
 * the official API (a test case's through the test chat's number, 0220), within the hours of the notices and the room
 * of the day shared with the other notices; what cannot go is kept as skipped with why (no client, no WhatsApp, the
 * client stopped the notices, no way to pay, no template, no official number). The seventh day after tells the firm
 * (`told`), nothing to the client. Answers what was queued, for the backend to deliver, and what was told.
 */
create or replace function public.reserve_bill_reminders(target_org uuid, target_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  from_hour integer := least(greatest(public.notices_setting('send_from_hour', 8), 0), 23);
  until_hour integer := least(greatest(public.notices_setting('send_until_hour', 20), 1), 24);
  now_hour integer := extract(hour from now() at time zone 'America/Sao_Paulo')::integer;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  most integer := least(greatest(coalesce(target_limit, 50), 1), 200);
  room integer;
  kind_on boolean;
  template public.wa_templates%rowtype;
  notice public.notice_kinds%rowtype;
  firm_name text;
  bill public.finance_bills%rowtype;
  due_step text;
  testing boolean;
  sender public.wa_numbers%rowtype;
  person uuid;
  person_row public.people%rowtype;
  skip text;
  params text[];
  conversation uuid;
  message uuid;
  rendered text;
  queued uuid[] := '{}';
  told jsonb := '[]'::jsonb;
  skipped integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('bill_reminders'), hashtext(target_org::text));
  select k.enabled into kind_on from public.firm_notice_kinds k where k.org_id = target_org and k.kind = 'bill_reminder';
  if not coalesce(kind_on, false) then
    return jsonb_build_object('ok', true, 'messages', '[]'::jsonb, 'told', '[]'::jsonb, 'skipped', 0);
  end if;
  select * into notice from public.notice_kinds k where k.kind = 'bill_reminder';
  select t.* into template from public.wa_templates t
  join public.firm_notice_kinds k on k.template_id = t.id
  where k.org_id = target_org and k.kind = 'bill_reminder' and k.enabled
    and t.status = 'approved' and t.category = 'utility';
  select o.name into firm_name from public.organizations o where o.id = target_org;
  room := greatest(public.notices_setting('daily_max', 250), 0)
    - (select count(*)::integer from public.client_notices n where n.org_id = target_org and n.reserved_at > now() - interval '24 hours')
    - (select count(*)::integer from public.bill_reminders r where r.org_id = target_org and r.status = 'sent'
       and r.created_at > now() - interval '24 hours');

  for bill in
    select b.* from public.finance_bills b
    where b.org_id = target_org and b.status = 'open' and b.direction = 'receive'
      and b.due_on between today - 14 and today + 3
      and public.bill_reminder_step(b, today) is not null
    order by b.due_on, b.id
    limit most
    for update skip locked
  loop
    due_step := public.bill_reminder_step(bill, today);
    if due_step = 'after' then
      insert into public.bill_reminders (org_id, bill_id, step, status) values (target_org, bill.id, 'after', 'told')
      on conflict (bill_id, step) do nothing;
      told := told || jsonb_build_object('bill_id', bill.id, 'counterparty', bill.counterparty,
        'cents', bill.cents - bill.paid_cents, 'due_on', bill.due_on);
      continue;
    end if;
    -- The messages wait for the hours of the notices and the room of the day; what is skipped is kept at once.
    person := public.bill_client_person(bill.id);
    select * into person_row from public.people p where p.id = person and p.org_id = target_org;
    testing := coalesce((select c.is_test from public.cases c where c.id = bill.case_id), false)
      and not public.is_test_firm(target_org);
    sender := null;
    if template.id is not null then
      select n.* into sender from public.wa_numbers n
      join public.connections cn on cn.id = n.connection_id and cn.status = 'connected'
      where n.org_id = target_org and n.waba_id = template.waba_id and n.status = 'active'
        -- The official API only (the simulator stands where it stands, 0019); never a number of the WhatsApp Web.
        and case when testing then n.provider = 'test' else n.provider in ('meta', 'simulator') end
      order by n.connected_at
      limit 1;
    end if;
    skip := case
      when person_row.id is null then 'no_client'
      when public.notice_person_blocker(target_org, person_row.id) is not null
        then public.notice_person_blocker(target_org, person_row.id)
      when public.bill_how_to_pay(bill) is null then 'no_way_to_pay'
      when template.id is null then 'no_template'
      when sender.id is null then 'no_official_number'
    end;
    if skip is not null then
      insert into public.bill_reminders (org_id, bill_id, step, status, reason, person_id, phone)
      values (target_org, bill.id, due_step, 'skipped', skip, person_row.id, person_row.phone)
      on conflict (bill_id, step) do nothing;
      skipped := skipped + 1;
      continue;
    end if;
    if now_hour < from_hour or now_hour >= until_hour or room - cardinality(queued) <= 0 then
      continue;
    end if;
    params := array[
      public.notice_value(split_part(btrim(person_row.full_name), ' ', 1)),
      public.notice_value(firm_name),
      public.notice_value(
        lower(left(coalesce(bill.description, 'conta do escritório'), 1)) || substr(coalesce(bill.description, 'conta do escritório'), 2)
        || case when coalesce(bill.series_total, 1) > 1 then ' (' || bill.series_index || ' de ' || bill.series_total || ')' else '' end),
      public.notice_value(public.brl_from_cents(bill.cents - bill.paid_cents)),
      public.notice_value(to_char(bill.due_on, 'DD/MM/YYYY')),
      public.notice_value(public.bill_how_to_pay(bill))
    ];
    if array_position(params, null) is not null or template.param_count <> cardinality(params) then
      insert into public.bill_reminders (org_id, bill_id, step, status, reason, person_id, phone)
      values (target_org, bill.id, due_step, 'skipped', 'invalid_values', person_row.id, person_row.phone)
      on conflict (bill_id, step) do nothing;
      skipped := skipped + 1;
      continue;
    end if;
    select wc.id into conversation from public.wa_conversations wc
    where wc.number_id = sender.id and wc.contact_wa_id = any (public.wa_phone_variants(person_row.phone))
    order by wc.last_inbound_at desc nulls last
    limit 1;
    if conversation is null then
      conversation := public.wa_open_conversation(target_org, sender.id, person_row.phone, person_row.full_name);
    end if;
    rendered := public.notice_rendered(template.body, params);
    insert into public.wa_messages (
      org_id, conversation_id, number_id, direction, origin, kind, body, template_id, template_name, template_params, status
    ) values (
      target_org, conversation, sender.id, 'out', 'cloud', 'template', rendered, template.id, template.name,
      to_jsonb(params), 'queued'
    )
    returning id into message;
    update public.wa_conversations set
      last_message_at = now(),
      last_message_preview = public.wa_preview('template', rendered),
      last_message_direction = 'out'
    where id = conversation
      and not (last_message_direction = 'in' and last_inbound_at is not null and last_inbound_at >= last_message_at);
    insert into public.bill_reminders (org_id, bill_id, step, status, person_id, phone, message_id)
    values (target_org, bill.id, due_step, 'sent', person_row.id, person_row.phone, message);
    queued := queued || message;
  end loop;

  if cardinality(queued) > 0 or jsonb_array_length(told) > 0 or skipped > 0 then
    insert into public.audit_events (org_id, actor_id, actor_type, action, entity_type, entity_id, metadata)
    values (target_org, null, 'system', 'bill_reminders.reserved', 'organization', target_org::text,
            jsonb_build_object('queued', cardinality(queued), 'told', jsonb_array_length(told), 'skipped', skipped));
  end if;
  return jsonb_build_object('ok', true, 'messages', to_jsonb(queued), 'told', told, 'skipped', skipped);
end;
$$;
revoke all on function public.reserve_bill_reminders(uuid, integer) from public, anon, authenticated;
grant execute on function public.reserve_bill_reminders(uuid, integer) to service_role;

/**
 * Who is told the seventh day after (0321): who decides for the firm (a partner, or who manages a firm with none), who
 * reads its books by that very standing (`finance_level`). For the backend.
 */
create or replace function public.bill_reminder_deciders(target_org uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(m.user_id order by m.user_id), '{}')
  from public.memberships m
  where m.org_id = target_org
    and (m.firm_function = 'socio'
         or (m.role in ('owner', 'admin') and not exists (
               select 1 from public.memberships s where s.org_id = target_org and s.firm_function = 'socio')));
$$;
revoke all on function public.bill_reminder_deciders(uuid) from public, anon, authenticated;
grant execute on function public.bill_reminder_deciders(uuid) to service_role;

-- ---------- The end of the ladder on the home ----------

/** What waits in the books (0135, redefined): the bills whose reminders ended with nothing paid too (0321). */
create or replace function public.firm_finance_attention(target_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with books as (
    select o.finance_opened_on as opened, (now() at time zone 'America/Sao_Paulo')::date as today,
      public.finance_setting('statement_late_days', 10) as late_days
    from public.organizations o
    where o.id = target_org and o.finance_opened_on is not null and public.finance_reads(target_org)
  ),
  last_statement as (
    select s.account_id, max(coalesce(s.ends_on, (s.imported_at at time zone 'America/Sao_Paulo')::date)) as last_on
    from public.finance_statements s
    where s.org_id = target_org and s.status <> 'removed'
    group by s.account_id
  )
  select case when not exists (select 1 from books) then null else jsonb_build_object(
    'level', public.finance_level(target_org),
    'lines', (
      select jsonb_build_object('count', count(*), 'accounts', count(distinct l.account_id), 'oldest', min(l.posted_on))
      from public.finance_statement_lines l
      where l.org_id = target_org and l.state = 'pending'
    ),
    'late', coalesce((
      select jsonb_agg(jsonb_build_object('account_id', a.id, 'name', a.name, 'kind', a.kind, 'last_on', ls.last_on)
                       order by ls.last_on nulls first, a.name)
      from public.finance_accounts a
      cross join books b
      left join last_statement ls on ls.account_id = a.id
      where a.org_id = target_org and a.archived_at is null and a.kind in ('bank', 'card', 'receiving', 'custody')
        and coalesce(ls.last_on, greatest(b.opened, (a.created_at at time zone 'America/Sao_Paulo')::date))
            < b.today - b.late_days
    ), '[]'::jsonb),
    'bills', (
      select jsonb_build_object(
        'pay_soon', count(*) filter (where bl.direction = 'pay' and bl.due_on between b.today and b.today + soon),
        'pay_soon_cents', coalesce(sum(bl.cents - bl.paid_cents) filter (
          where bl.direction = 'pay' and bl.due_on between b.today and b.today + soon), 0),
        'pay_late', count(*) filter (where bl.direction = 'pay' and bl.due_on < b.today),
        'pay_late_cents', coalesce(sum(bl.cents - bl.paid_cents) filter (
          where bl.direction = 'pay' and bl.due_on < b.today), 0),
        'receive_late', count(*) filter (where bl.direction = 'receive' and bl.due_on < b.today),
        'receive_late_cents', coalesce(sum(bl.cents - bl.paid_cents) filter (
          where bl.direction = 'receive' and bl.due_on < b.today), 0),
        -- A receivable near the five years in which fees may be charged (Estatuto da Advocacia, art. 25).
        'receive_old', count(*) filter (where bl.direction = 'receive'
          and bl.due_on < (b.today - make_interval(years => old_years) + interval '6 months')::date)
      )
      from public.finance_bills bl
      cross join books b
      cross join (select public.finance_setting('bill_soon_days', 7) as soon,
                         public.finance_setting('bill_old_years', 5) as old_years) s
      where bl.org_id = target_org and bl.status = 'open'
    ),
    -- The cases in court with no fees set (0131), before any release.
    'fees_missing', (
      select count(*) from public.cases c
      where c.org_id = target_org and c.status = 'filed' and not c.is_test
        and not exists (select 1 from public.case_fees f where f.case_id = c.id)
    ),
    -- The clients' parts (0135): passed on late, held for a partner, a minor's waiting for the judge.
    'money', (
      select jsonb_build_object(
        'late', count(*) filter (where s.status = 'owed' and s.due_on < b.today),
        'late_cents', coalesce(sum(s.payable_cents) filter (where s.status = 'owed' and s.due_on < b.today), 0),
        'held', count(*) filter (where s.status = 'held' and s.hold_decision is distinct from 'resent'),
        'minor', count(*) filter (where s.status = 'minor' and s.minor_order is null))
      from public.money_shares s cross join books b
      where s.org_id = target_org
    ),
    'apart', (
      select jsonb_build_object('count', count(*), 'cents', coalesce(sum(e.cents), 0), 'oldest', min(e.occurred_on))
      from public.finance_entries e
      join public.finance_accounts a on a.id = e.account_id
      where e.org_id = target_org and e.kind = 'client_money' and e.cents > 0 and e.cancelled_at is null
        and e.apart_at is null and a.kind <> 'custody'
    ),
    -- The bills whose reminders ended with nothing paid (0321): seven days after their due day, for who decides for
    -- the firm, who acts on them (calls the client, renegotiates, writes them off). The oldest few, and how many.
    'reminders_ended', case when public.decides_for_firm(target_org) then (
      select jsonb_build_object(
        'count', count(*),
        'cents', coalesce(sum(bl.cents - bl.paid_cents), 0),
        'bills', coalesce(jsonb_agg(jsonb_build_object('id', bl.id, 'counterparty', bl.counterparty,
          'cents', bl.cents - bl.paid_cents, 'due_on', bl.due_on) order by bl.due_on, bl.id)
          filter (where bl.rank <= 5), '[]'::jsonb))
      from (
        select b.*, row_number() over (order by b.due_on, b.id) as rank
        from public.finance_bills b
        where b.org_id = target_org and b.status = 'open' and b.direction = 'receive' and b.paid_cents < b.cents
          and exists (select 1 from public.bill_reminders r where r.bill_id = b.id and r.step = 'after')
      ) bl
    ) end
  ) end;
$$;

revoke all on function public.firm_finance_attention(uuid) from public, anon;
grant execute on function public.firm_finance_attention(uuid) to authenticated;
