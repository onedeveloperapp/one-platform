begin;
create extension if not exists pgtap;
select plan(30);

-- ============================================================
-- How long a client waits for an answer, and who answered it (0326). A message of the firm is an answer or a notice;
-- a client's oldest unanswered message, or ONE's call for a person, opens a wait; the first answer of who holds the
-- conversation ends it; ONE reading with no answer, a call given back, a stop, a refused answer and the 24 hours drop
-- it. The firm reads its waits, not another firm's, without the simulator's number and its own people's.
--
-- Every person, firm, number and name here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3260000-0000-4000-8000-000000000001', 'ana@souza-esperas.invalid', 'Ana Souza'),
  ('a3260000-0000-4000-8000-000000000002', 'caio@rocha-esperas.invalid', 'Caio Rocha')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3260000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-esperas', 'a3260000-0000-4000-8000-000000000001'),
  ('b3260000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-esperas', 'a3260000-0000-4000-8000-000000000002');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3260000-0000-4000-8000-00000000000a', 'a3260000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3260000-0000-4000-8000-00000000000b', 'a3260000-0000-4000-8000-000000000002', 'owner', 'socio');
update public.profiles set whatsapp = '5562999990008' where id = 'a3260000-0000-4000-8000-000000000001';
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3260000-0000-4000-8000-00000000000a', 'b3260000-0000-4000-8000-00000000000a', 'whatsapp', 'sessao-326-a', 'WhatsApp A', 'connected'),
  ('d3260000-0000-4000-8000-00000000000c', 'b3260000-0000-4000-8000-00000000000a', 'whatsapp', 'sessao-326-s', 'Simulador A', 'connected'),
  ('d3260000-0000-4000-8000-00000000000b', 'b3260000-0000-4000-8000-00000000000b', 'whatsapp', 'sessao-326-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3260000-0000-4000-8000-00000000000a', 'b3260000-0000-4000-8000-00000000000a', 'd3260000-0000-4000-8000-00000000000a', 'meta', 'numero-326-a', 'conta-326-a', '5562900003261'),
  ('f3260000-0000-4000-8000-00000000000c', 'b3260000-0000-4000-8000-00000000000a', 'd3260000-0000-4000-8000-00000000000c', 'simulator', 'numero-326-s', 'conta-326-s', '5562900003263'),
  ('f3260000-0000-4000-8000-00000000000b', 'b3260000-0000-4000-8000-00000000000b', 'd3260000-0000-4000-8000-00000000000b', 'meta', 'numero-326-b', 'conta-326-b', '5562900003262');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name)
select ('c3260000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'b3260000-0000-4000-8000-00000000000a',
       case when n = 9 then 'f3260000-0000-4000-8000-00000000000c' else 'f3260000-0000-4000-8000-00000000000a' end::uuid,
       '55629999900' || lpad(n::text, 2, '0'), 'Contato ' || n
from generate_series(1, 12) as n where n <> 10;
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name) values
  ('c3260000-0000-4000-8000-000000000010', 'b3260000-0000-4000-8000-00000000000b', 'f3260000-0000-4000-8000-00000000000b', '5562999990010', 'Contato B');

create function pg_temp.conv(n integer) returns uuid language sql as
$$ select ('c3260000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid; $$;
create function pg_temp.ana() returns uuid language sql as $$ select 'a3260000-0000-4000-8000-000000000001'::uuid; $$;
create function pg_temp.caio() returns uuid language sql as $$ select 'a3260000-0000-4000-8000-000000000002'::uuid; $$;
-- A moment of the story: two hours ago, and so many seconds.
create function pg_temp.t(seconds integer) returns timestamptz language sql as
$$ select now() - interval '2 hours' + make_interval(secs => seconds); $$;

-- A message of the conversation at a moment: the client's (in), ONE's (out with nobody), a person's (out by who), a
-- notice (a template nobody sent), a reaction, or the firm's phone (origin app).
create function pg_temp.said(n integer, dir text, at timestamptz, who uuid default null, kind text default 'text',
                             template text default null, origin text default 'cloud') returns uuid language plpgsql as $$
declare
  c public.wa_conversations%rowtype;
  made uuid;
begin
  select * into c from public.wa_conversations where id = pg_temp.conv(n);
  insert into public.wa_messages (org_id, conversation_id, number_id, direction, origin, kind, body, template_name,
                                  status, sent_by, wa_timestamp, created_at)
  values (c.org_id, c.id, c.number_id, dir, origin, kind, 'texto', template,
          case when dir = 'in' then 'received' when origin = 'app' then 'sent' else 'queued' end, who, at, at)
  returning id into made;
  return made;
end;
$$;
-- ONE calls a person, or a person gives the conversation back, as call_person and set_conversation_agent do.
create function pg_temp.called(n integer, at timestamptz) returns void language plpgsql as $$
begin
  update public.wa_conversations set agent = 'person', called_reason = 'O cliente pediu uma pessoa.', called_at = at
  where id = pg_temp.conv(n);
  insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, created_at)
  select org_id, id, 'person_called', 'system', at from public.wa_conversations where id = pg_temp.conv(n);
end;
$$;
create function pg_temp.given_back(n integer, at timestamptz) returns void language plpgsql as $$
begin
  update public.wa_conversations set agent = 'one', called_reason = null, called_at = null where id = pg_temp.conv(n);
  insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type, actor_id, created_at)
  select org_id, id, 'returned_to_one', 'person', pg_temp.ana(), at from public.wa_conversations where id = pg_temp.conv(n);
end;
$$;
-- The waits of a conversation in order: how each opened, how it ended, by whom or why, and the seconds of an answer.
create function pg_temp.waits(n integer) returns text[] language sql as $$
  select coalesce(array_agg(
    w.opened_by || ':' || coalesce(w.outcome, 'open') || ':' || coalesce(w.answered_by, w.dropped_why, '-') || ':'
      || case when w.outcome = 'answered' then floor(extract(epoch from w.ended_at - w.started_at))::text else '-' end
    order by w.started_at, w.created_at, w.id), '{}')
  from public.wa_waits w where w.conversation_id = pg_temp.conv(n);
$$;

create temporary table res (key text primary key, value text);
grant all on res to authenticated;

-- ---------- An answer or a notice ----------

select pg_temp.said(1, 'in', pg_temp.t(0));
select pg_temp.said(1, 'in', pg_temp.t(10));
select is(pg_temp.waits(1), array['message:open:-:-'], 'the client''s first message opens a wait, and the next opens none');
select pg_temp.said(1, 'out', pg_temp.t(30));
select is(pg_temp.waits(1), array['message:answered:one:30'], 'ONE''s word in the conversation answers it, from the oldest message');
select pg_temp.said(1, 'in', pg_temp.t(60));
insert into res values ('notice', pg_temp.said(1, 'out', pg_temp.t(70), null, 'template', 'aviso_do_caso')::text);
insert into res values ('reaction', pg_temp.said(1, 'out', pg_temp.t(75), pg_temp.ana(), 'reaction')::text);
select is(
  (select array_agg(coalesce(reply::text, 'null') order by created_at) from public.wa_messages
   where id in ((select value from res where key = 'notice')::uuid, (select value from res where key = 'reaction')::uuid)),
  array['false', 'null'], 'a template nobody sent is a notice, and a reaction is neither'
);
select is(pg_temp.waits(1), array['message:answered:one:30', 'message:open:-:-'], 'and neither ends the wait');
select pg_temp.said(1, 'out', pg_temp.t(180), pg_temp.ana());
select is(pg_temp.waits(1), array['message:answered:one:30', 'message:answered:team:120'],
  'a person''s message answers it, as the team''s');
select is((select agent from public.wa_conversations where id = pg_temp.conv(1)), 'person', 'and takes the conversation, as before');
select pg_temp.said(1, 'in', pg_temp.t(200));
select pg_temp.said(1, 'out', pg_temp.t(210));
select is((pg_temp.waits(1))[3], 'message:open:-:-', 'what ONE writes never ends a wait of the team');
select pg_temp.said(1, 'out', pg_temp.t(500), pg_temp.ana());
select is((pg_temp.waits(1))[3], 'message:answered:team:300', 'the team''s answer does');
select is(
  (select array_agg(coalesce(reply::text, 'null') order by created_at) from public.wa_messages
   where conversation_id = pg_temp.conv(1) and direction = 'in'),
  array['null', 'null', 'null', 'null'], 'what the client wrote carries no mark'
);

-- The firm's phone answers as the team.
select pg_temp.said(11, 'in', pg_temp.t(0));
select pg_temp.said(11, 'out', pg_temp.t(40), null, 'text', null, 'app');
select is(pg_temp.waits(11), array['message:answered:team:40'], 'what the firm typed on its phone answers as the team');

-- ---------- ONE calls a person ----------

select pg_temp.said(2, 'in', pg_temp.t(0));
select pg_temp.said(2, 'out', pg_temp.t(5));
select pg_temp.called(2, pg_temp.t(6));
select is(pg_temp.waits(2), array['message:answered:one:5', 'call:open:-:-'],
  'a call with nothing unanswered opens a wait of the team');
select pg_temp.said(2, 'out', pg_temp.t(66), pg_temp.ana());
select is((pg_temp.waits(2))[2], 'call:answered:team:60', 'ended at the first message of the team');

select pg_temp.called(4, pg_temp.t(0));
select pg_temp.said(4, 'in', pg_temp.t(30));
select pg_temp.given_back(4, pg_temp.t(60));
select is(pg_temp.waits(4), array['call:dropped:returned:-', 'message:open:-:-'],
  'given back before anybody answered, the call''s wait is dropped, and what the client wrote meanwhile waits for ONE');
select is((select started_at from public.wa_waits where conversation_id = pg_temp.conv(4) and ended_at is null),
  pg_temp.t(30), 'from that message');

-- ---------- What drops a wait ----------

select pg_temp.said(3, 'in', pg_temp.t(0));
select pg_temp.said(3, 'in', pg_temp.t(20));
update public.wa_conversations set one_through = pg_temp.t(10) where id = pg_temp.conv(3);
select is(pg_temp.waits(3), array['message:dropped:no_reply:-', 'message:open:-:-'],
  'ONE read with no answer: dropped, and what the client wrote after what ONE read opens the next');
update public.wa_conversations set one_through = pg_temp.t(20) where id = pg_temp.conv(3);
select is(pg_temp.waits(3), array['message:dropped:no_reply:-', 'message:dropped:no_reply:-'], 'read whole, nothing waits');

select pg_temp.said(6, 'in', pg_temp.t(0));
insert into public.ai_runs (id, org_id, task, prompt_version_id, provider, model, input_hash, status, output, finished_at,
                            subject_type, subject_id)
select 'e3260000-0000-4000-8000-000000000006', 'b3260000-0000-4000-8000-00000000000a', 'atendimento.conversa', v.id,
       v.provider, v.model, repeat('a', 64), 'succeeded', '{"resposta": "Bom dia"}'::jsonb, now(),
       'wa_conversation', pg_temp.conv(6)::text
from public.prompt_versions v where v.task = 'atendimento.conversa' and v.is_active;
insert into public.approvals (id, org_id, run_id, task, approver_functions) values
  ('e3260000-0000-4000-8000-0000000000a6', 'b3260000-0000-4000-8000-00000000000a', 'e3260000-0000-4000-8000-000000000006',
   'atendimento.conversa', array['socio']::public.firm_function[]);
update public.wa_conversations set one_through = pg_temp.t(0) where id = pg_temp.conv(6);
select is(pg_temp.waits(6), array['message:open:-:-'], 'an answer of ONE waiting for a person keeps the wait');
update public.approvals set status = 'rejected', decided_at = now(), decided_by = pg_temp.ana(), decision_note = 'Não responder.'
where id = 'e3260000-0000-4000-8000-0000000000a6';
select is(pg_temp.waits(6), array['message:dropped:no_reply:-'], 'refused, ONE''s answer leaves no wait');

select pg_temp.said(5, 'in', pg_temp.t(0));
insert into public.wa_optouts (org_id, contact_wa_id, source) values ('b3260000-0000-4000-8000-00000000000a', '5562999990005', 'keyword');
select is(pg_temp.waits(5), array['message:dropped:stopped:-'], 'who asked to stop is owed no answer');

select pg_temp.said(7, 'in', now() - interval '30 hours');
insert into res values ('window-open', (select count(*)::text from public.wa_waits where conversation_id = pg_temp.conv(7) and ended_at is null));
select pg_temp.said(7, 'in', now() - interval '1 hour');
select is(pg_temp.waits(7), array['message:dropped:window:-', 'message:open:-:-'],
  'ONE held a wait past its 24 hours: dropped, and the new message opens one');

-- ---------- What the firm reads ----------

-- Ana's own WhatsApp, the simulator, a wait of the team still open, and firm B's client.
select pg_temp.said(8, 'in', pg_temp.t(0));
select pg_temp.said(8, 'out', pg_temp.t(9));
select pg_temp.said(9, 'in', pg_temp.t(0));
select pg_temp.said(12, 'in', pg_temp.t(0));
select pg_temp.said(12, 'out', pg_temp.t(10), pg_temp.ana());
select pg_temp.said(12, 'in', pg_temp.t(20));
select pg_temp.said(10, 'in', pg_temp.t(0));

select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.ana(), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into res
select 'ana-' || w.conversation_id || '-' || w.started_at, w.side || ':' || w.opened_by || ':' || coalesce(w.seconds::text, 'open')
from public.firm_reply_waits('b3260000-0000-4000-8000-00000000000a', now() - interval '3 days', now() + interval '1 hour') w;
insert into res values ('ana-sees-b', (select count(*)::text from public.wa_waits where org_id = 'b3260000-0000-4000-8000-00000000000b'));
reset role;

select is(
  (select array_agg(value order by value) from res where key like 'ana-%' and value like '%:message:%' and value not like '%open'
     and value like 'one:%'),
  array['one:message:30', 'one:message:5'], 'ONE''s answers, each with its seconds'
);
select is(
  (select array_agg(value order by value) from res where key like 'ana-%' and value like 'team:%' and value not like '%open'),
  array['team:call:60', 'team:message:10', 'team:message:120', 'team:message:300', 'team:message:40'],
  'the team''s, the phone''s and the call''s among them'
);
select is(
  (select array_agg(value order by value) from res where key like 'ana-%' and value like '%open'),
  array['one:message:open', 'one:message:open', 'team:message:open'],
  'and what waits now, with who owes the answer'
);
select is(
  (select count(*)::integer from res where key like 'ana-' || pg_temp.conv(8) || '%' or key like 'ana-' || pg_temp.conv(9) || '%'
     or key like 'ana-' || pg_temp.conv(10) || '%'),
  0, 'never the firm''s own people, the simulator, nor firm B''s client'
);
select is((select value from res where key = 'window-open'), '1', 'ONE''s wait past its 24 hours was still on the record');
select is(
  (select count(*)::integer from res where key like 'ana-' || pg_temp.conv(7) || '%'),
  1, 'but only the open one of the window is read'
);
select is((select value from res where key = 'ana-sees-b'), '0', 'Ana reads no wait of firm B');

select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.caio(), 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok(
  $$ select * from public.firm_reply_waits('b3260000-0000-4000-8000-00000000000a', now() - interval '1 day', now()) $$,
  '42501', 'not_authorized', 'Caio reads none of firm A''s'
);
select throws_ok(
  $$ select * from public.firm_reply_waits('b3260000-0000-4000-8000-00000000000b', now() - interval '93 days', now()) $$,
  '22023', 'invalid_period', 'and a period of 92 days at most'
);
reset role;

select ok(
  not has_function_privilege('authenticated', 'public.wa_waits_reopen(uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.wa_waits_one_read(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.wa_conversation_of_team(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.wa_conversation_answer_waits(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.firm_reply_waits(uuid, timestamptz, timestamptz)', 'execute'),
  'what keeps the waits is the database''s own'
);

select * from finish();
rollback;
