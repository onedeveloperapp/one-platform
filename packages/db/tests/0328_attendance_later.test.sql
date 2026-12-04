begin;
create extension if not exists pgtap;
select plan(44);

-- ============================================================
-- What the attendance screen sends later, the browser's notices and ONE's suggestion (0328). A text left for later
-- takes the conversation from ONE, waits a minute at least and 30 days at most, and is taken back by its author or by
-- who decides for the firm. The clock writes each due text once, as its author's message, or settles it as not sent
-- with why: the window closed, the number cut, the person asked to stop after it was left, its author left the firm.
-- A device takes one person's notices at a time, ten at most each. What ONE reads to suggest an answer. Firm B reads
-- none of firm A's.
--
-- Every person, firm, number and name here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3280000-0000-4000-8000-000000000001', 'ana@souza-depois.invalid', 'Ana Souza'),
  ('a3280000-0000-4000-8000-000000000002', 'bia@souza-depois.invalid', 'Bia Lopes'),
  ('a3280000-0000-4000-8000-000000000003', 'caio@rocha-depois.invalid', 'Caio Rocha'),
  ('a3280000-0000-4000-8000-000000000004', 'davi@souza-depois.invalid', 'Davi Melo')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3280000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-depois', 'a3280000-0000-4000-8000-000000000001'),
  ('b3280000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-depois', 'a3280000-0000-4000-8000-000000000003');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3280000-0000-4000-8000-00000000000a', 'a3280000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3280000-0000-4000-8000-00000000000a', 'a3280000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3280000-0000-4000-8000-00000000000a', 'a3280000-0000-4000-8000-000000000004', 'member', 'atendimento'),
  ('b3280000-0000-4000-8000-00000000000b', 'a3280000-0000-4000-8000-000000000003', 'owner', 'socio');
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3280000-0000-4000-8000-00000000000a', 'b3280000-0000-4000-8000-00000000000a', 'whatsapp', 'sessao-328-a', 'WhatsApp A', 'connected'),
  ('d3280000-0000-4000-8000-00000000000b', 'b3280000-0000-4000-8000-00000000000b', 'whatsapp', 'sessao-328-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number, verified_name) values
  ('f3280000-0000-4000-8000-00000000000a', 'b3280000-0000-4000-8000-00000000000a', 'd3280000-0000-4000-8000-00000000000a', 'meta', 'numero-328-a', 'conta-328-a', '5562900003281', 'Souza Advogados'),
  ('f3280000-0000-4000-8000-00000000000b', 'b3280000-0000-4000-8000-00000000000b', 'd3280000-0000-4000-8000-00000000000b', 'meta', 'numero-328-b', 'conta-328-b', '5562900003282', 'Rocha Advocacia');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name)
select ('c3280000-0000-4000-8000-00000000000' || n)::uuid, 'b3280000-0000-4000-8000-00000000000a', 'f3280000-0000-4000-8000-00000000000a',
       '556299992280' || n, 'Contato ' || n
from generate_series(1, 5) as n;
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name) values
  ('c3280000-0000-4000-8000-00000000000b', 'b3280000-0000-4000-8000-00000000000b', 'f3280000-0000-4000-8000-00000000000b', '5562999922809', 'Contato B');

create function pg_temp.conv(n text) returns uuid language sql as
$$ select ('c3280000-0000-4000-8000-00000000000' || n)::uuid; $$;
create function pg_temp.ana() returns uuid language sql as $$ select 'a3280000-0000-4000-8000-000000000001'::uuid; $$;
create function pg_temp.bia() returns uuid language sql as $$ select 'a3280000-0000-4000-8000-000000000002'::uuid; $$;
create function pg_temp.caio() returns uuid language sql as $$ select 'a3280000-0000-4000-8000-000000000003'::uuid; $$;
create function pg_temp.davi() returns uuid language sql as $$ select 'a3280000-0000-4000-8000-000000000004'::uuid; $$;
create function pg_temp.firm() returns uuid language sql as $$ select 'b3280000-0000-4000-8000-00000000000a'::uuid; $$;
create function pg_temp.said(n text, at timestamptz) returns uuid language plpgsql as $$
declare
  c public.wa_conversations%rowtype;
  made uuid;
begin
  select * into c from public.wa_conversations where id = pg_temp.conv(n);
  insert into public.wa_messages (org_id, conversation_id, number_id, direction, origin, kind, body, status, wa_timestamp, created_at)
  values (c.org_id, c.id, c.number_id, 'in', 'cloud', 'text', 'Perdi uma reunião por causa do atraso', 'received', at, at)
  returning id into made;
  update public.wa_conversations set last_message_at = at, last_message_direction = 'in', last_inbound_at = at,
    unread_count = unread_count + 1
  where id = c.id;
  return made;
end;
$$;
-- What a member gets back from a function, as jsonb.
create function pg_temp.as_member(who uuid, query text) returns jsonb language plpgsql as $$
declare
  answer jsonb;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute query into answer;
  reset role;
  return answer;
end;
$$;
create function pg_temp.backend(call text) returns jsonb language plpgsql as $$
declare
  answer jsonb;
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
  execute call into answer;
  execute 'reset role';
  return answer;
end;
$$;

-- The story: 1 wrote ten minutes ago and ONE holds it; 2 wrote 23 hours and a half ago; 3 never wrote; 4 wrote a
-- minute ago; B's contact wrote five minutes ago.
select pg_temp.said('1', now() - interval '10 minutes');
select pg_temp.said('2', now() - interval '23 hours 30 minutes');
select pg_temp.said('4', now() - interval '1 minute');
update public.wa_conversations set last_inbound_at = now() - interval '5 minutes', last_message_at = now() - interval '5 minutes'
where id = pg_temp.conv('b');

-- ---------- Left for later ----------

select is(
  pg_temp.as_member(pg_temp.bia(),
    $$ select public.schedule_wa_message('c3280000-0000-4000-8000-000000000001', '  Bom dia, Contato. Pode me enviar o comprovante da reunião?  ', now() + interval '1 hour') $$)
    - array['id', 'send_at', 'window_closes_at'],
  '{"ok": true, "code": "scheduled"}'::jsonb,
  'Bia leaves a text to go in an hour'
);
-- Called once: a `between` would run the call twice.
create temporary table later_answer as
select pg_temp.as_member(pg_temp.bia(),
  $$ select public.schedule_wa_message('c3280000-0000-4000-8000-000000000001', 'Outra mensagem', now() + interval '2 hours') $$) as answer;
select ok(
  (select (answer ->> 'window_closes_at')::timestamptz from later_answer)
    between now() + interval '23 hours' and now() + interval '24 hours',
  'and the screen is told when the window closes'
);
select is(
  (select array[agent, assigned_to::text] from public.wa_conversations where id = pg_temp.conv('1')),
  array['person', pg_temp.bia()::text], 'leaving a text takes the conversation from ONE, as writing does'
);
select is(
  (select body from public.wa_scheduled_messages where conversation_id = pg_temp.conv('1') order by send_at limit 1),
  'Bom dia, Contato. Pode me enviar o comprovante da reunião?', 'the text is kept trimmed'
);
select is(
  pg_temp.as_member(pg_temp.bia(),
    $$ select public.schedule_wa_message('c3280000-0000-4000-8000-000000000001', 'Agora', now() + interval '20 seconds') $$) ->> 'code',
  'too_soon', 'a text for less than a minute ahead is sent now, not left'
);
select is(
  pg_temp.as_member(pg_temp.bia(),
    $$ select public.schedule_wa_message('c3280000-0000-4000-8000-000000000001', 'Daqui a pouco', now() + interval '31 days') $$) ->> 'code',
  'too_far', 'nor one for more than 30 days ahead'
);
select is(
  pg_temp.as_member(pg_temp.bia(),
    $$ select public.schedule_wa_message('c3280000-0000-4000-8000-000000000001', '   ', now() + interval '1 hour') $$) ->> 'code',
  'empty', 'nor an empty one'
);
select is(
  pg_temp.as_member(pg_temp.caio(),
    $$ select public.schedule_wa_message('c3280000-0000-4000-8000-000000000001', 'Oi', now() + interval '1 hour') $$) ->> 'code',
  'not_found', 'firm B leaves nothing in a conversation of firm A'
);
select is(
  pg_temp.as_member(pg_temp.davi(),
    $$ select to_jsonb(count(*)) from public.wa_scheduled_messages $$),
  '2'::jsonb, 'the team sees what is to go, whoever left it'
);
select is(
  pg_temp.as_member(pg_temp.caio(),
    $$ select to_jsonb(count(*)) from public.wa_scheduled_messages $$),
  '0'::jsonb, 'and firm B sees none of it'
);
select is(
  (select count(*)::integer from public.audit_events where action = 'conversation.message_scheduled' and org_id = pg_temp.firm()),
  2, 'each text left is on the record'
);

-- ---------- Taken back ----------

create temporary table marks (key text primary key, id uuid);
insert into marks select 'later', id from public.wa_scheduled_messages
where conversation_id = pg_temp.conv('1') order by send_at desc limit 1;
grant select on marks to authenticated, service_role;

select is(
  pg_temp.as_member(pg_temp.davi(),
    format($$ select public.cancel_wa_scheduled_message(%L) $$, (select id from marks where key = 'later'))) ->> 'code',
  'not_authorized', 'a colleague who neither left it nor decides for the firm does not take it back'
);
select is(
  pg_temp.as_member(pg_temp.ana(),
    format($$ select public.cancel_wa_scheduled_message(%L) $$, (select id from marks where key = 'later'))) ->> 'code',
  'cancelled', 'the partner takes it back'
);
select is(
  pg_temp.as_member(pg_temp.bia(),
    format($$ select public.cancel_wa_scheduled_message(%L) $$, (select id from marks where key = 'later'))) ->> 'code',
  'not_scheduled', 'and it cannot be taken back twice'
);
select is(
  pg_temp.as_member(pg_temp.caio(),
    format($$ select public.cancel_wa_scheduled_message(%L) $$, (select id from marks where key = 'later'))) ->> 'code',
  'not_found', 'firm B takes back nothing of firm A'
);

-- ---------- The clock sends what is due ----------

-- What is due now, written by the backend as the clock would find it: 1 (the window open), 3 (it never wrote), 4
-- (asked to stop after the text was left), 2 by Caio (who is not of firm A), B's (its number cut), and 4 again for
-- tomorrow.
update public.wa_scheduled_messages set send_at = now() - interval '1 minute' where conversation_id = pg_temp.conv('1') and status = 'scheduled';
insert into public.wa_scheduled_messages (org_id, conversation_id, author_id, body, send_at, created_at) values
  (pg_temp.firm(), pg_temp.conv('3'), pg_temp.bia(), 'Oi, tudo bem?', now() - interval '1 minute', now() - interval '2 hours'),
  (pg_temp.firm(), pg_temp.conv('4'), pg_temp.bia(), 'Seguimos amanhã.', now() - interval '1 minute', now() - interval '2 hours'),
  (pg_temp.firm(), pg_temp.conv('2'), pg_temp.caio(), 'Oi', now() - interval '1 minute', now() - interval '2 hours'),
  ('b3280000-0000-4000-8000-00000000000b', pg_temp.conv('b'), pg_temp.caio(), 'Oi', now() - interval '1 minute', now() - interval '2 hours'),
  (pg_temp.firm(), pg_temp.conv('4'), pg_temp.bia(), 'Amanhã', now() + interval '1 day', now() - interval '2 hours');
insert into public.wa_optouts (org_id, contact_wa_id, source, opted_out_at) values
  (pg_temp.firm(), '5562999922804', 'keyword', now() - interval '1 hour');
update public.wa_numbers set status = 'disconnected', disconnected_at = now() where id = 'f3280000-0000-4000-8000-00000000000b';

create temporary table sent_now (answer jsonb);
grant select, insert on sent_now to service_role;
insert into sent_now select pg_temp.backend($$ select public.send_due_wa_messages(20) $$);

select is(
  (select jsonb_agg(item ->> 'code' order by item ->> 'code') from sent_now, jsonb_array_elements(answer) as item),
  '["author_left", "number_disconnected", "opted_out", "sent", "window_closed"]'::jsonb,
  'the clock settles each text due: one sent, and why each other did not go'
);
select is(
  (select array[m.direction, m.origin, m.kind, m.status, m.sent_by::text, m.body]
   from public.wa_scheduled_messages s join public.wa_messages m on m.id = s.message_id
   where s.conversation_id = pg_temp.conv('1') and s.status = 'sent'),
  array['out', 'cloud', 'text', 'queued', pg_temp.bia()::text, 'Bom dia, Contato. Pode me enviar o comprovante da reunião?'],
  'the one sent is Bia''s message in the outbox, for the backend to send'
);
select is(
  (select array[last_message_direction, last_message_preview] from public.wa_conversations where id = pg_temp.conv('1')),
  array['out', 'Bom dia, Contato. Pode me enviar o comprovante da reunião?'],
  'and the list says it was the last message'
);
select is(
  (select array[outcome, answered_by] from public.wa_waits where conversation_id = pg_temp.conv('1')),
  array['answered', 'team'], 'it answers the contact''s wait, as the team''s reply'
);
select is(
  (select outcome_code from public.wa_scheduled_messages where conversation_id = pg_temp.conv('3')),
  'window_closed', 'a text for who never wrote does not go: the 24 hours are not open'
);
select is(
  (select array_agg(status order by send_at) from public.wa_scheduled_messages where conversation_id = pg_temp.conv('4')),
  array['not_sent', 'scheduled'], 'who asked to stop after it was left gets nothing, and tomorrow''s waits'
);
select is(
  (select outcome_code from public.wa_scheduled_messages where conversation_id = pg_temp.conv('2')),
  'author_left', 'a text of somebody no longer of the firm does not go in its name'
);
select is(
  (select count(*)::integer from public.wa_messages where conversation_id in (pg_temp.conv('2'), pg_temp.conv('3'), pg_temp.conv('4'), pg_temp.conv('b'))
     and direction = 'out'),
  0, 'and nothing of what did not go reaches the outbox'
);
select is(
  pg_temp.backend($$ select public.send_due_wa_messages(20) $$),
  '[]'::jsonb, 'the clock running again sends nothing twice'
);
select throws_ok(
  $$ select pg_temp.as_member('a3280000-0000-4000-8000-000000000001', 'select public.send_due_wa_messages(20)') $$,
  '42501', null, 'a person does not run the clock''s half'
);

-- ---------- The browser's notices ----------

select is(
  pg_temp.as_member(pg_temp.bia(),
    $$ select public.save_push_subscription('https://push.example.invalid/envio/aparelho-1', 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U', 'tBHItJI5svbpez7KI4CCXg') $$) ->> 'code',
  'saved', 'Bia''s device takes her notices'
);
select is(
  pg_temp.as_member(pg_temp.bia(),
    $$ select public.save_push_subscription('http://push.example.invalid/envio/aparelho-2', 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U', 'tBHItJI5svbpez7KI4CCXg') $$) ->> 'code',
  'invalid', 'a push service that is not https is refused'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select to_jsonb(count(*)) from public.push_subscriptions $$),
  '0'::jsonb, 'nobody sees another person''s devices'
);
select is(
  pg_temp.as_member(pg_temp.ana(),
    $$ select public.save_push_subscription('https://push.example.invalid/envio/aparelho-1', 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U', 'tBHItJI5svbpez7KI4CCXg') $$) ->> 'code',
  'saved', 'Ana signs in on the same device'
);
select is(
  (select user_id from public.push_subscriptions where endpoint = 'https://push.example.invalid/envio/aparelho-1'),
  pg_temp.ana(), 'and the device takes her notices, no longer Bia''s'
);
select is(
  (select count(*)::integer from (
    select pg_temp.as_member(pg_temp.bia(), format(
      $$ select public.save_push_subscription('https://push.example.invalid/envio/b-%s', 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U', 'tBHItJI5svbpez7KI4CCXg') $$, n))
    from generate_series(1, 12) as n) saved),
  12, 'Bia saves twelve devices'
);
select is(
  (select count(*)::integer from public.push_subscriptions where user_id = pg_temp.bia()),
  10, 'and keeps the ten newest'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.drop_push_subscription('https://push.example.invalid/envio/b-12') $$) ->> 'code',
  'dropped', 'a device stops taking her notices'
);
select is(
  pg_temp.as_member(pg_temp.caio(), $$ select public.drop_push_subscription('https://push.example.invalid/envio/b-11') $$) ->> 'code',
  'unchanged', 'and nobody else drops her devices'
);
select is(
  (select count(*)::integer from (
    select pg_temp.backend(format($$ select public.settle_push_subscription(%L, 'failed') $$, p.id))
    from public.push_subscriptions p, generate_series(1, 10)
    where p.endpoint = 'https://push.example.invalid/envio/b-11') settled),
  10, 'ten notices fail on a device'
);
select is(
  (select count(*)::integer from public.push_subscriptions where endpoint = 'https://push.example.invalid/envio/b-11'),
  0, 'and the device leaves'
);
select is(
  (select count(*)::integer from (
    select pg_temp.backend(format($$ select public.settle_push_subscription(%L, 'gone') $$, p.id))
    from public.push_subscriptions p where p.endpoint = 'https://push.example.invalid/envio/b-10') settled),
  1, 'the push service no longer knows a device'
);
select is(
  (select count(*)::integer from public.push_subscriptions where endpoint = 'https://push.example.invalid/envio/b-10'),
  0, 'and it leaves at once'
);

-- ---------- What ONE reads to suggest an answer ----------

select pg_temp.as_member(pg_temp.bia(),
  $$ select public.add_conversation_note('c3280000-0000-4000-8000-000000000001', 'Ela perdeu uma reunião de trabalho.') $$);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.conversation_suggest_context('c3280000-0000-4000-8000-000000000001') $$)
    - array['org_id', 'case'],
  jsonb_build_object(
    'ok', true, 'firm', 'Souza Advogados', 'contact', 'Contato 1',
    'messages', jsonb_build_array(
      jsonb_build_object('who', 'client', 'kind', 'text', 'text', 'Perdi uma reunião por causa do atraso'),
      jsonb_build_object('who', 'firm', 'kind', 'text', 'text', 'Bom dia, Contato. Pode me enviar o comprovante da reunião?')),
    'notes', jsonb_build_array('Ela perdeu uma reunião de trabalho.')),
  'ONE reads the firm, the contact, the messages and the team''s notes, oldest first'
);
select is(
  pg_temp.as_member(pg_temp.caio(), $$ select public.conversation_suggest_context('c3280000-0000-4000-8000-000000000001') $$) ->> 'code',
  'not_found', 'firm B reads nothing of it'
);
-- A reminder of the firm's bills (0321) reaches the suggestion in full only for who reads the books.
insert into public.finance_bills (id, org_id, direction, status, counterparty, description, cents, paid_cents, due_on, competence_on)
values ('b3281000-0000-4000-8000-00000000000a', 'b3280000-0000-4000-8000-00000000000a', 'receive', 'open', 'Contato 1',
        'Parcela dos honorários', 85000, 0, current_date, current_date);
insert into public.wa_messages (id, org_id, conversation_id, number_id, direction, origin, kind, body, status, created_at)
values ('e3281000-0000-4000-8000-00000000000a', 'b3280000-0000-4000-8000-00000000000a', 'c3280000-0000-4000-8000-000000000001',
        'f3280000-0000-4000-8000-00000000000a', 'out', 'cloud', 'template',
        'A parcela de R$ 850,00 vence hoje. Pix: chave-teste-328', 'queued', now() + interval '1 second');
insert into public.bill_reminders (org_id, bill_id, step, status, message_id)
values ('b3280000-0000-4000-8000-00000000000a', 'b3281000-0000-4000-8000-00000000000a', 'due', 'sent',
        'e3281000-0000-4000-8000-00000000000a');
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.conversation_suggest_context('c3280000-0000-4000-8000-000000000001') $$)
    -> 'messages' -> -1 ->> 'text',
  'A parcela de R$ 850,00 vence hoje. Pix: chave-teste-328', 'a partner''s suggestion reads a reminder of the bills'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.conversation_suggest_context('c3280000-0000-4000-8000-000000000001') $$)
    -> 'messages' -> -1 ->> 'text',
  'Lembrete de pagamento enviado.', 'who does not read the books has ONE read only that it went'
);
select is(
  (select count(*)::integer from public.prompt_versions v join public.ai_tasks t on t.slug = v.task
   where v.task = 'atendimento.sugestao' and v.is_active and t.autonomy = 'autonomous'),
  1, 'the task of the suggestion has its instructions in force'
);

select ok(
  not has_function_privilege('authenticated', 'public.send_due_wa_messages(integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.settle_push_subscription(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.schedule_wa_message(uuid, text, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.save_push_subscription(text, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.conversation_suggest_context(uuid)', 'execute')
  and not has_table_privilege('authenticated', 'public.wa_scheduled_messages', 'insert')
  and not has_table_privilege('authenticated', 'public.push_subscriptions', 'insert'),
  'what the clock and the backend do is theirs, and a session writes only through the functions'
);

select * from finish();
rollback;
