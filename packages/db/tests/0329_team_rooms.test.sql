begin;
create extension if not exists pgtap;
select plan(24);

-- ============================================================
-- The team's rooms in ONE (0329). Only a room's people write and read in it; a message calls people of the room
-- only; an archived room takes no new message. Each person sees how many messages of others wait for them in each
-- of their rooms, until they open it. The mark the attendance screen follows moves with a room's message and with a
-- text left for later. Firm B reads none of firm A's.
--
-- Every person, firm, number and name here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3290000-0000-4000-8000-000000000001', 'ana@souza-salas.invalid', 'Ana Souza'),
  ('a3290000-0000-4000-8000-000000000002', 'bia@souza-salas.invalid', 'Bia Lopes'),
  ('a3290000-0000-4000-8000-000000000003', 'caio@rocha-salas.invalid', 'Caio Rocha'),
  ('a3290000-0000-4000-8000-000000000004', 'davi@souza-salas.invalid', 'Davi Melo')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3290000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-salas', 'a3290000-0000-4000-8000-000000000001'),
  ('b3290000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-salas', 'a3290000-0000-4000-8000-000000000003');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3290000-0000-4000-8000-00000000000a', 'a3290000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3290000-0000-4000-8000-00000000000a', 'a3290000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b3290000-0000-4000-8000-00000000000a', 'a3290000-0000-4000-8000-000000000004', 'member', 'atendimento'),
  ('b3290000-0000-4000-8000-00000000000b', 'a3290000-0000-4000-8000-000000000003', 'owner', 'socio');
-- Geral: Ana and Bia. Audiências: Bia alone. Antiga: archived, Bia in it.
insert into public.chatwoot_rooms (id, org_id, name, created_by, archived_at, archive_reason) values
  ('e3290000-0000-4000-8000-000000000001', 'b3290000-0000-4000-8000-00000000000a', 'Geral', 'a3290000-0000-4000-8000-000000000001', null, null),
  ('e3290000-0000-4000-8000-000000000002', 'b3290000-0000-4000-8000-00000000000a', 'Audiências da semana', 'a3290000-0000-4000-8000-000000000001', null, null),
  ('e3290000-0000-4000-8000-000000000003', 'b3290000-0000-4000-8000-00000000000a', 'Antiga', 'a3290000-0000-4000-8000-000000000001', now(), 'Não usamos mais.');
insert into public.chatwoot_room_members (room_id, org_id, user_id) values
  ('e3290000-0000-4000-8000-000000000001', 'b3290000-0000-4000-8000-00000000000a', 'a3290000-0000-4000-8000-000000000001'),
  ('e3290000-0000-4000-8000-000000000001', 'b3290000-0000-4000-8000-00000000000a', 'a3290000-0000-4000-8000-000000000002'),
  ('e3290000-0000-4000-8000-000000000002', 'b3290000-0000-4000-8000-00000000000a', 'a3290000-0000-4000-8000-000000000002'),
  ('e3290000-0000-4000-8000-000000000003', 'b3290000-0000-4000-8000-00000000000a', 'a3290000-0000-4000-8000-000000000002');
-- A conversation of firm A, for the mark the screen follows.
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3290000-0000-4000-8000-00000000000a', 'b3290000-0000-4000-8000-00000000000a', 'whatsapp', 'sessao-329-a', 'WhatsApp A', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number, verified_name) values
  ('f3290000-0000-4000-8000-00000000000a', 'b3290000-0000-4000-8000-00000000000a', 'd3290000-0000-4000-8000-00000000000a', 'meta', 'numero-329-a', 'conta-329-a', '5562900003291', 'Souza Advogados');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name, last_inbound_at, last_message_at, last_message_direction) values
  ('c3290000-0000-4000-8000-000000000001', 'b3290000-0000-4000-8000-00000000000a', 'f3290000-0000-4000-8000-00000000000a',
   '5562999922901', 'Contato 1', now() - interval '5 minutes', now() - interval '5 minutes', 'in');

create function pg_temp.ana() returns uuid language sql as $$ select 'a3290000-0000-4000-8000-000000000001'::uuid; $$;
create function pg_temp.bia() returns uuid language sql as $$ select 'a3290000-0000-4000-8000-000000000002'::uuid; $$;
create function pg_temp.caio() returns uuid language sql as $$ select 'a3290000-0000-4000-8000-000000000003'::uuid; $$;
create function pg_temp.davi() returns uuid language sql as $$ select 'a3290000-0000-4000-8000-000000000004'::uuid; $$;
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
create temporary table marks (key text primary key, value jsonb);

-- ---------- Writing in a room ----------

select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.post_room_message('e3290000-0000-4000-8000-000000000001', '  Bom dia, time.  ') $$)
    - array['id'],
  '{"ok": true, "code": "posted", "mentions": []}'::jsonb,
  'Bia writes in a room she is in'
);
select is(
  pg_temp.as_member(pg_temp.bia(), format(
    $$ select public.post_room_message('e3290000-0000-4000-8000-000000000001', '@Ana Souza a audiência de amanhã mudou de sala.', array[%L, %L]::uuid[]) $$,
    pg_temp.ana(), pg_temp.bia())) -> 'mentions',
  jsonb_build_array(pg_temp.ana()), 'and calls Ana, who is in it: never herself'
);
select is(
  pg_temp.as_member(pg_temp.bia(), format(
    $$ select public.post_room_message('e3290000-0000-4000-8000-000000000001', '@Davi Melo veja isto', array[%L]::uuid[]) $$,
    pg_temp.davi())) ->> 'code',
  'person_not_found', 'a message calls nobody outside the room'
);
select is(
  pg_temp.as_member(pg_temp.davi(), $$ select public.post_room_message('e3290000-0000-4000-8000-000000000001', 'Oi') $$) ->> 'code',
  'not_found', 'who is not in the room does not write in it'
);
select is(
  pg_temp.as_member(pg_temp.caio(), $$ select public.post_room_message('e3290000-0000-4000-8000-000000000001', 'Oi') $$) ->> 'code',
  'not_found', 'nor anybody of firm B'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.post_room_message('e3290000-0000-4000-8000-000000000003', 'Oi') $$) ->> 'code',
  'archived', 'an archived room takes no new message'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.post_room_message('e3290000-0000-4000-8000-000000000001', '   ') $$) ->> 'code',
  'empty', 'nor an empty one'
);
select is(
  pg_temp.as_member(pg_temp.bia(), format($$ select public.post_room_message('e3290000-0000-4000-8000-000000000001', %L) $$, repeat('a', 2001))) ->> 'code',
  'too_long', 'nor one over 2,000 characters'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.post_room_message('e3290000-0000-4000-8000-000000000002', 'Pauta da semana.') $$) ->> 'code',
  'posted', 'Bia writes in the room only she is in'
);
select is(
  -- Every message of this test has the same moment (one transaction): the first is told by its words.
  (select body from public.team_room_messages where room_id = 'e3290000-0000-4000-8000-000000000001' and body like '%Bom dia%'),
  'Bom dia, time.', 'a message is kept trimmed'
);

-- ---------- Who reads it ----------

select is(
  pg_temp.as_member(pg_temp.ana(), $$ select to_jsonb(count(*)) from public.team_room_messages $$),
  '2'::jsonb, 'Ana reads the room she is in, and not the one she manages but is not in'
);
select is(
  pg_temp.as_member(pg_temp.davi(), $$ select to_jsonb(count(*)) from public.team_room_messages $$),
  '0'::jsonb, 'who is in no room reads none'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.firm_team_rooms('b3290000-0000-4000-8000-00000000000a') $$)
    #- '{rooms,0,last_at}',
  jsonb_build_object('manages', true, 'rooms', jsonb_build_array(
    jsonb_build_object('id', 'e3290000-0000-4000-8000-000000000001', 'name', 'Geral', 'unread', 2))),
  'Ana''s rooms: Geral, with two messages of Bia waiting for her'
);
select is(
  pg_temp.as_member(pg_temp.bia(), $$ select public.firm_team_rooms('b3290000-0000-4000-8000-00000000000a') $$)
    #- '{rooms,0,last_at}' #- '{rooms,1,last_at}',
  jsonb_build_object('manages', false, 'rooms', jsonb_build_array(
    jsonb_build_object('id', 'e3290000-0000-4000-8000-000000000002', 'name', 'Audiências da semana', 'unread', 0),
    jsonb_build_object('id', 'e3290000-0000-4000-8000-000000000001', 'name', 'Geral', 'unread', 0))),
  'Bia''s rooms in use, by name: what she wrote does not wait for her, and the archived one is not listed'
);

-- The mark the screen follows, before Ana opens the room.
insert into marks values ('before', pg_temp.as_member(pg_temp.ana(),
  $$ select to_jsonb(public.firm_inbox_pulse('b3290000-0000-4000-8000-00000000000a')) $$));
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.mark_room_read('e3290000-0000-4000-8000-000000000001') $$) ->> 'code',
  'read', 'Ana opens the room'
);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select public.firm_team_rooms('b3290000-0000-4000-8000-00000000000a') $$) #>> '{rooms,0,unread}',
  '0', 'and nothing waits for her there'
);
select isnt(
  pg_temp.as_member(pg_temp.ana(), $$ select to_jsonb(public.firm_inbox_pulse('b3290000-0000-4000-8000-00000000000a')) $$),
  (select value from marks where key = 'before'),
  'the mark moves with what she read'
);
update marks set value = pg_temp.as_member(pg_temp.ana(),
  $$ select to_jsonb(public.firm_inbox_pulse('b3290000-0000-4000-8000-00000000000a')) $$) where key = 'before';
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select to_jsonb(public.firm_inbox_pulse('b3290000-0000-4000-8000-00000000000a')) $$),
  (select value from marks where key = 'before'),
  'and stays while nothing changes'
);
select pg_temp.as_member(pg_temp.bia(), $$ select public.post_room_message('e3290000-0000-4000-8000-000000000002', 'Só para mim.') $$);
select is(
  pg_temp.as_member(pg_temp.ana(), $$ select to_jsonb(public.firm_inbox_pulse('b3290000-0000-4000-8000-00000000000a')) $$),
  (select value from marks where key = 'before'),
  'a message in a room Ana is not in does not move her mark'
);
select pg_temp.as_member(pg_temp.bia(), $$ select public.post_room_message('e3290000-0000-4000-8000-000000000001', 'Pronto.') $$);
select isnt(
  pg_temp.as_member(pg_temp.ana(), $$ select to_jsonb(public.firm_inbox_pulse('b3290000-0000-4000-8000-00000000000a')) $$),
  (select value from marks where key = 'before'),
  'one in her room does'
);
update marks set value = pg_temp.as_member(pg_temp.ana(),
  $$ select to_jsonb(public.firm_inbox_pulse('b3290000-0000-4000-8000-00000000000a')) $$) where key = 'before';
select pg_temp.as_member(pg_temp.bia(),
  $$ select public.schedule_wa_message('c3290000-0000-4000-8000-000000000001', 'Amanhã cedo eu te ligo.', now() + interval '1 hour') $$);
select isnt(
  pg_temp.as_member(pg_temp.ana(), $$ select to_jsonb(public.firm_inbox_pulse('b3290000-0000-4000-8000-00000000000a')) $$),
  (select value from marks where key = 'before'),
  'and so does a text left for later'
);

select throws_ok(
  $$ select pg_temp.as_member('a3290000-0000-4000-8000-000000000003', 'select public.firm_team_rooms(''b3290000-0000-4000-8000-00000000000a'')') $$,
  '42501', 'not_authorized', 'firm B reads no rooms of firm A'
);
select is(
  (select count(*)::integer from public.audit_events where action = 'atendimento.room_message' and org_id = 'b3290000-0000-4000-8000-00000000000a'),
  5, 'each message is on the record'
);
select ok(
  not has_function_privilege('anon', 'public.post_room_message(uuid, text, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.firm_team_rooms(uuid)', 'execute')
  and not has_table_privilege('authenticated', 'public.team_room_messages', 'insert')
  and not has_table_privilege('authenticated', 'public.team_room_reads', 'insert'),
  'a session writes in a room only through its functions'
);

select * from finish();
rollback;
