-- ============================================================
-- "Como está o meu processo?" (0342, M7's round 3, item B; the operator's
-- concordo on the canvas, 2026-12-04).
--
-- Until now ONE answered nothing of a lawsuit's course in the conversation:
-- the instructions of `atendimento.conversa` told it never to invent it, and a
-- person was called. Now the client who asks, on the number registered as theirs
-- in the case, is answered with what their own link already shows them (the
-- stage of the case, the lawsuit's court, its unit, the day it was filed, the
-- next hearing, the last five movements), and nothing else; the rest goes to the
-- case's lawyer.
--
--   * `case_course_facts(case, person)`: what that person's link shows of the
--     case, in words, as `client_link_course` (0038) reads it: the lawsuits the
--     person, or a minor they answer for, is a party of. A movement that tells of
--     a decision (a judgment, an agreement, an appeal) is given as "a decision the
--     lawyer explains", never its words: ONE never tells a client of a judgment by
--     itself. Internal.
--   * `conversation_case_course(conversation, claim)`: those facts for each open
--     case of the person whose phone is the conversation's (as the turn's context
--     of 0048 finds them). Service role, for the worker that holds the turn.
--   * A new version of `atendimento.conversa`, given the facts as
--     `o_que_o_link_mostra` and the attendant's name (0340), and the passenger
--     module's new published version with it: every conversation from now on.
-- ============================================================

-- ---------- What the client's link shows, in words ----------

create or replace function public.case_course_facts(target_case uuid, target_person uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with parties as (
    select cp.id
    from public.case_parties cp
    where cp.case_id = target_case
      and (
        cp.person_id = target_person
        or cp.guardian_id in (
          select g.id from public.case_parties g
          where g.case_id = target_case and g.person_id = target_person and g.role = 'guardian'
        )
      )
  )
  select jsonb_build_object(
    'etapa', case k.status
      when 'intake' then 'o escritório avalia o caso'
      when 'documents' then 'o escritório espera os dados e os documentos pelo link'
      when 'signature' then 'o escritório espera a assinatura dos documentos'
      when 'drafting' then 'o escritório prepara a ação'
      when 'ready' then 'o escritório prepara a ação'
      when 'filed' then 'a ação foi protocolada'
      else null end,
    'advogado', nullif(btrim(coalesce(pr_lawyer.display_name, '')), ''),
    'processos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'numero', pr.cnj,
        'tribunal', pr.court,
        'comarca', pr.comarca,
        'vara', pr.unit,
        'encerrado', pr.status = 'closed',
        'distribuido_em', case when pr.filed_at is not null
          then to_char(pr.filed_at at time zone zone.tz, 'DD/MM/YYYY') end,
        'proxima_audiencia', (
          select jsonb_build_object(
            'tipo', case h.kind
              when 'conciliacao' then 'audiência de conciliação'
              when 'instrucao' then 'audiência de instrução'
              when 'una' then 'audiência una'
              else 'audiência' end,
            'quando', to_char(h.starts_at at time zone h.time_zone, 'DD/MM/YYYY "às" HH24:MI'),
            'como', case h.mode
              when 'presencial' then 'presencial'
              when 'videoconferencia' then 'por videoconferência'
              else 'presencial ou por videoconferência' end
          )
          from public.hearings h
          where h.proceeding_id = pr.id and h.status = 'scheduled' and h.starts_at > now()
            and not public.hearing_publication_cancelled(h.id, h.publication_id)
          order by h.starts_at limit 1
        ),
        'movimentacoes', coalesce((
          select jsonb_agg(jsonb_build_object(
            'dia', to_char(mv.occurred_at at time zone zone.tz, 'DD/MM/YYYY'),
            'o_que', case when mv.decision then 'Uma decisão no processo, que o advogado do caso explica' else mv.title end,
            'decisao', mv.decision
          ) order by mv.occurred_at desc)
          from (
            select m.occurred_at, left(m.title, 200) as title,
                   lower(m.title) ~ '(senten|julg|proced|acord|homolog|decis|recurs|condena|extin|transit)' as decision
            from public.movements m
            where m.proceeding_id = pr.id
            order by m.occurred_at desc
            limit 5
          ) mv
        ), '[]'::jsonb)
      ) order by pr.filed_at desc nulls last)
      from public.proceedings pr
      cross join lateral (
        select coalesce((select c.time_zone from public.courts c where c.acronym = pr.court), 'America/Sao_Paulo') as tz
      ) zone
      where pr.case_id = k.id and pr.status in ('filed', 'closed') and pr.cnj is not null
        and exists (select 1 from public.proceeding_parties pp where pp.proceeding_id = pr.id and pp.party_id in (select id from parties))
    ), '[]'::jsonb)
  )
  from public.cases k
  left join public.profiles pr_lawyer on pr_lawyer.id = k.responsible_id
  where k.id = target_case
    and exists (select 1 from parties);
$$;
revoke all on function public.case_course_facts(uuid, uuid) from public, anon, authenticated;

/**
 * For the worker that holds a conversation's turn: what the link of the person whose phone is the conversation's
 * shows of each of their open cases, by the case's number. Only that person's cases, only what their link shows.
 * Service role only.
 */
create or replace function public.conversation_case_course(target_conversation uuid, target_claim integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  conversation public.wa_conversations%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into conversation from public.conversation_held(target_conversation, target_claim);
  if conversation.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_working');
  end if;
  return jsonb_build_object('ok', true, 'cases', coalesce((
    select jsonb_agg(jsonb_build_object('numero', c.seq, 'o_que_o_link_mostra', c.facts) order by c.seq desc)
    from (
      select distinct on (k.id) k.seq, public.case_course_facts(k.id, p.id) as facts
      from public.people p
      join public.case_parties cp on cp.person_id = p.id
      join public.cases k on k.id = cp.case_id
      where p.org_id = conversation.org_id and k.org_id = conversation.org_id
        and p.phone = any (public.wa_phone_variants(conversation.contact_wa_id))
        and k.status not in ('closed', 'declined')
      order by k.id, p.id
    ) c
    where c.facts is not null
  ), '[]'::jsonb));
end;
$$;
revoke all on function public.conversation_case_course(uuid, integer) from public, anon, authenticated;
grant execute on function public.conversation_case_course(uuid, integer) to service_role;

-- ---------- The conversation answers the case's course ----------

insert into public.prompt_versions (task, version, provider, model, effort, system_prompt, output_schema, max_tokens, is_active, note)
select
  v.task,
  (select max(w.version) + 1 from public.prompt_versions w where w.task = v.task),
  v.provider, v.model, v.effort,
  v.system_prompt || chr(10) || chr(10) ||
    $rule$Quando vier atendente, é o nome do assistente virtual do escritório: se a pessoa perguntar com quem fala, diga esse nome e que é o assistente virtual do escritório. Com ou sem nome, você é o assistente virtual do escritório e nunca diz que é uma pessoa da equipe.

Um caso pode trazer o_que_o_link_mostra: a etapa do caso, o advogado do caso e os processos, cada um com o tribunal, a comarca, a vara, o dia em que foi distribuído, a próxima audiência e as últimas movimentações. É o que o link da pessoa já mostra a ela, e só vem quando o número da conversa é o dela no caso. Quando a pessoa perguntar como está o caso ou o processo, responda só com o que está em o_que_o_link_mostra, em palavras simples: nunca diga o que uma movimentação significa para o resultado, nunca preveja o que vem depois e nunca dê prazo. Uma movimentação marcada com decisao é dita só como uma decisão que o advogado do caso explica, e você preenche chamar_pessoa. Quando o caso não traz o_que_o_link_mostra, ou a pergunta pede o que não está nele (quanto vai receber, quando termina, se vai ganhar, o que uma decisão quer dizer), diga que quem responde é o advogado do caso, pelo nome quando vier, que ele já foi avisado e responde por esta conversa, e preencha chamar_pessoa dizendo que a pessoa pergunta do processo.$rule$,
  v.output_schema, v.max_tokens, false,
  'Responde como está o caso só com o que o link do cliente mostra, e se apresenta pelo nome do atendente (0342).'
from public.prompt_versions v
where v.task = 'atendimento.conversa' and v.is_active
  and strpos(v.system_prompt, 'o_que_o_link_mostra') = 0;

update public.prompt_versions as v set is_active = false
where v.task = 'atendimento.conversa' and v.is_active
  and strpos(v.system_prompt, 'o_que_o_link_mostra') = 0
  and exists (
    select 1 from public.prompt_versions w
    where w.task = v.task and w.version > v.version and strpos(w.system_prompt, 'o_que_o_link_mostra') > 0
  );
update public.prompt_versions as v set is_active = true
where v.task = 'atendimento.conversa'
  and v.version = (select max(w.version) from public.prompt_versions w where w.task = v.task)
  and strpos(v.system_prompt, 'o_que_o_link_mostra') > 0;

-- In the module's new version: every conversation from now on (a conversation takes the latest published, 0212).
delete from public.module_versions v
where v.status = 'draft'
  and exists (select 1 from public.product_modules m where m.key = v.module and 'atendimento.conversa' = any (m.version_tasks));

insert into public.module_versions (module, version, status, manifest, note, published_at)
select latest.module,
       (select max(o.version) from public.module_versions o where o.module = latest.module) + 1,
       'published',
       jsonb_set(latest.manifest, '{prompts,atendimento.conversa}', to_jsonb(conversa.version)),
       'O ONE responde como está o caso só com o que o link do cliente mostra, e se apresenta pelo nome do atendente (0342).',
       now()
from (
  select distinct on (v.module) v.module, v.manifest
  from public.module_versions v
  join public.product_modules m on m.key = v.module and m.retired_at is null and 'atendimento.conversa' = any (m.version_tasks)
  where v.status = 'published'
  order by v.module, v.version desc
) latest
cross join (select w.version from public.prompt_versions w where w.task = 'atendimento.conversa' and w.is_active) conversa
where (latest.manifest #>> '{prompts,atendimento.conversa}')::integer is distinct from conversa.version;
