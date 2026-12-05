-- The lead's follow-up waits for the meeting (M7's round 4, item F, a defect of 0350): when a person asks to talk to
-- the lawyer during the intake, before any case, ONE offers times or books the meeting, and its confirmation is the
-- conversation's last message. The follow-up of 0207 knew nothing of meetings: three hours later it asked the
-- intake's next question again, of a person who had just said they would only go on after talking to the lawyer.
--
-- No follow-up is owed while ONE waits for the person to choose a time (an offer, or a person of the firm agreeing
-- one), nor while a meeting that stops the rest (`blocks`) is booked and the lawyer has not said what follows. A
-- meeting that stops nothing leaves the intake going on, as the plan says ("dá pra marcar uma conversa?" does not
-- stop it), and so its follow-up. Everything else is 0207's rule, unchanged.

create or replace function public.lead_followups_owed(target_limit integer default 20)
returns table (conversation_id uuid, org_id uuid, followups integer, intake jsonb, contact_name text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  hours integer[] := coalesce(
    (select array_agg(x::integer order by ord) from public.platform_settings s,
       jsonb_array_elements_text(s.value -> 'followup_hours') with ordinality as t(x, ord)
     where s.key = 'crm'),
    array[3, 20]
  );
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
  select wc.id, wc.org_id, wc.followups, wc.intake, wc.contact_name
  from public.wa_conversations wc
  join public.wa_numbers n on n.id = wc.number_id and n.status = 'active'
  where wc.agent = 'one'
    and wc.intake_at is not null and wc.intake_case_id is null and wc.intake_person_id is null
    and wc.intake ? 'problema'
    and wc.followups < coalesce(array_length(hours, 1), 0)
    and wc.last_message_direction = 'out'
    and wc.last_message_at <= now() - make_interval(hours => hours[wc.followups + 1])
    and public.wa_window_open(wc.last_inbound_at)
    and public.firm_autonomy_mode(wc.org_id, 'reply_client') <> 'approval'
    and not exists (select 1 from public.wa_optouts x
                    where x.org_id = wc.org_id and x.contact_wa_id = wc.contact_wa_id)
    and not exists (select 1 from public.client_meetings m
                    where m.conversation_id = wc.id and m.org_id = wc.org_id
                      and (m.status in ('offered', 'to_person') or (m.status = 'scheduled' and m.blocks)))
  order by wc.last_message_at
  limit greatest(least(coalesce(target_limit, 20), 100), 1);
end;
$$;
revoke all on function public.lead_followups_owed(integer) from public, anon, authenticated;
grant execute on function public.lead_followups_owed(integer) to service_role;
