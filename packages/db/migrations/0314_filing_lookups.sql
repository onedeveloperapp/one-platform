-- ============================================================
-- 0314 · ONE looks in the court's system for a filing that may be there (2026-11-29)
-- ============================================================
--
-- The owner, asked whether ONE could not get the receipt by itself (the test case 19, whose filing at the PJe of
-- TJRJ came back unknown, and whose screen after "Protocolar" shows no number): "sim, construa a consulta pela
-- extensão". A filing that may be at the court (`unknown`, 0101, 0312 and 0313), of a system where the platform
-- turned on the lawyer's extension, is owed a lookup there, in the lawyer's own session: when the panel of the
-- extension of a lawyer of the lawsuit, or of the lawyer whose batch sent it, is open on that system, ONE goes to the
-- system's search of lawsuits, searches by the claimant, and reads the lawsuit's number from the court's list in the
-- extension's own code, never by the AI. It presses nothing that sends, signs or opens a lawsuit or a draft.
--
-- - `filing_lookups`: each lookup, working under its claim (one held for ten minutes was left by a runner that
--   stopped), found with the number, not found, unclear (more than one lawsuit of the claimants on the court's list,
--   or a number the lawsuit cannot take), or stopped with why.
-- - `filing_lookups_owed(org, person)`: what a lawyer's extension may look up now. Not one looked up and not found or
--   unclear in the last day (three at most: then only a lawyer decides), nor one the lawyer stopped in the last hour.
-- - `start_filing_lookup`, `filing_lookup_to_find` (the claimants, the airline, the court, the day it went and the
--   lawyer's registration, for the extension to search and to tell the lawsuit apart), `touch_filing_lookup`.
-- - `record_filing_lookup`: found takes the number with its package filed first (as 0313), the day it went (or the
--   day the court's list shows, when it falls between that and today), and the court's list as the receipt, the case
--   told; not found and unclear tell the case and leave the filing as it was, for a lawyer to look.
-- - `consulta.tela`: the AI reads a screen of the lookup (the structure only, as `protocolo.tela`).
--
-- Every person, number and text of its tests is invented.

-- ---------- The lookups ----------

create table public.filing_lookups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  submission_id uuid not null,
  -- The lawyer whose extension looks, and the link it calls ONE by.
  person_id uuid references public.profiles (id) on delete set null,
  link_id uuid references public.extension_links (id) on delete set null,
  system_key text not null references public.court_screen_systems (key) on update cascade,
  -- working    its runner holds it (`claims`, `claimed_at`);
  -- found      the lawsuit is at the court, its number recorded;
  -- not_found  the court's search showed no lawsuit of the claimants;
  -- unclear    more than one lawsuit of the claimants on the court's list, or a number the lawsuit cannot take;
  -- stopped    the run ended before an answer (`error`).
  status text not null default 'working',
  claims integer not null default 1,
  claimed_at timestamptz not null default now(),
  error text,
  case_number text,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (submission_id, org_id) references public.filing_submissions (id, org_id) on delete cascade,
  constraint filing_lookups_status_check check (status in ('working', 'found', 'not_found', 'unclear', 'stopped')),
  constraint filing_lookups_error_check check (error is null or error ~ '^[a-z][a-z0-9_]{1,59}$'),
  constraint filing_lookups_number_check check (case_number is null or case_number ~ '^[0-9]{20}$'),
  constraint filing_lookups_claims_check check (claims >= 1),
  constraint filing_lookups_finished_check check ((status = 'working') = (finished_at is null))
);

create unique index filing_lookups_working_idx on public.filing_lookups (submission_id) where status = 'working';
create index filing_lookups_submission_idx on public.filing_lookups (submission_id, created_at desc);

alter table public.filing_lookups enable row level security;
create policy "filing_lookups_select_member" on public.filing_lookups
  for select to authenticated using (public.is_org_member(org_id));
revoke all on table public.filing_lookups from public, anon, authenticated;
grant select on table public.filing_lookups to authenticated;
create trigger filing_lookups_updated_at before update on public.filing_lookups
  for each row execute function public.set_updated_at();
create trigger guard_impersonation_filing_lookups after insert or update or delete on public.filing_lookups
  for each statement execute function public.guard_impersonation_readonly();

-- ---------- What is owed ----------

/**
 * The screen system where a lawyer's extension may look up a filing now, or null: a filing that may be at the court
 * (never the test court's), its package still ready and its lawsuit planned, of a system where the platform turned on
 * the extension. Internal.
 */
create or replace function public.filing_lookup_system(target_submission public.filing_submissions)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select s.key
  from public.filing_packages p
  join public.proceedings pr on pr.id = p.proceeding_id and pr.status = 'planned'
  join public.court_screen_systems s on s.court = p.court and s.system = p.system and 'extension' = any (s.ways)
  where p.id = target_submission.package_id and p.status = 'ready'
    and target_submission.status = 'unknown' and target_submission.channel <> 'test_court';
$$;

revoke all on function public.filing_lookup_system(public.filing_submissions) from public, anon, authenticated;

/**
 * The filings a lawyer's extension may look up now: of the lawyer's firm, of a lawsuit they sign or sent by a batch of
 * theirs, at a system where the extension works (`filing_lookup_system`), with no lookup of it at work, none not found
 * or unclear in the last day (three such at most), none the lawyer stopped in the last hour. The oldest first, twenty
 * at most, each with the case's number and the first name of its first claimant, as the extension's batches say
 * them. Service role.
 */
create or replace function public.filing_lookups_owed(target_org uuid, target_person uuid)
returns table (submission_id uuid, system_key text, case_seq integer, client text, sent_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, public.filing_lookup_system(s), k.seq,
         (select split_part(btrim(p.full_name), ' ', 1)
          from public.proceeding_parties pp
          join public.case_parties cp on cp.id = pp.party_id and cp.role = 'claimant'
          join public.people p on p.id = cp.person_id
          where pp.proceeding_id = s.proceeding_id
          order by cp.created_at, cp.id
          limit 1),
         s.sent_at
  from public.filing_submissions s
  join public.cases k on k.id = s.case_id and k.status not in ('closed', 'declined')
  where s.org_id = target_org
    and s.status = 'unknown'
    and public.filing_lookup_system(s) is not null
    and exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = target_person)
    and (
      exists (
        select 1 from public.proceeding_lawyers pl
        where pl.proceeding_id = s.proceeding_id and pl.user_id = target_person)
      or exists (select 1 from public.filing_batches b where b.id = s.batch_id and b.person_id = target_person)
    )
    and not exists (
      select 1 from public.filing_lookups l
      where l.submission_id = s.id and (
        (l.status = 'working' and l.claimed_at > now() - interval '10 minutes')
        or (l.status in ('not_found', 'unclear') and l.finished_at > now() - interval '1 day')
        or (l.status = 'stopped' and l.finished_at > now() - interval '1 hour')
      ))
    and (select count(*) from public.filing_lookups l
         where l.submission_id = s.id and l.status in ('not_found', 'unclear')) < 3
  order by s.sent_at nulls last, s.id
  limit 20;
$$;

revoke all on function public.filing_lookups_owed(uuid, uuid) from public, anon, authenticated;
grant execute on function public.filing_lookups_owed(uuid, uuid) to service_role;

-- ---------- A lookup, from start to end ----------

/**
 * A lawyer's extension starts looking up a filing it is owed: the lookup is theirs under its first claim, and a
 * lookup of it a runner left (held for ten minutes) ends as abandoned. Service role.
 */
create or replace function public.start_filing_lookup(target_submission uuid, target_person uuid, target_link uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  submission public.filing_submissions%rowtype;
  system_value text;
  lookup_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into submission from public.filing_submissions where id = target_submission for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not exists (
    select 1 from public.filing_lookups_owed(submission.org_id, target_person) o where o.submission_id = submission.id
  ) then
    if exists (
      select 1 from public.filing_lookups l
      where l.submission_id = submission.id and l.status = 'working' and l.claimed_at > now() - interval '10 minutes'
    ) then
      return jsonb_build_object('ok', false, 'code', 'not_available');
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_owed');
  end if;
  update public.filing_lookups set status = 'stopped', error = 'abandoned', finished_at = now()
  where submission_id = submission.id and status = 'working';
  system_value := public.filing_lookup_system(submission);
  insert into public.filing_lookups (org_id, submission_id, person_id, link_id, system_key)
  values (submission.org_id, submission.id, target_person, target_link, system_value)
  returning id into lookup_id;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (submission.org_id, target_person, 'filing_lookup.started', 'filing_lookup', lookup_id::text,
          jsonb_build_object('submission', submission.id, 'system', system_value));
  return jsonb_build_object('ok', true, 'lookup_id', lookup_id, 'claim', 1, 'system_key', system_value);
end;
$$;

revoke all on function public.start_filing_lookup(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.start_filing_lookup(uuid, uuid, uuid) to service_role;

/**
 * What a lookup looks for, for the runner that holds it under its claim: the case's number, the court with the
 * digits a lawsuit of it carries in its number, the comarca, the kind, the day the filing went, the claimants (names
 * and CPFs, which the extension types in the court's search and finds on its list), the airline sued and the
 * lawyer's registration at the bar (their own state's first). Null for any other. Service role.
 */
create or replace function public.filing_lookup_to_find(target_lookup uuid, target_claim integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  lookup public.filing_lookups%rowtype;
  submission public.filing_submissions%rowtype;
  package public.filing_packages%rowtype;
  lawsuit public.proceedings%rowtype;
  current_case public.cases%rowtype;
  court_row public.courts%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into lookup from public.filing_lookups where id = target_lookup;
  if not found or lookup.status <> 'working' or lookup.claims <> target_claim then
    return null;
  end if;
  select * into submission from public.filing_submissions where id = lookup.submission_id;
  select * into package from public.filing_packages where id = submission.package_id;
  select * into lawsuit from public.proceedings where id = submission.proceeding_id;
  select * into current_case from public.cases where id = submission.case_id;
  select * into court_row from public.courts where acronym = package.court;
  return jsonb_build_object(
    'lookup_id', lookup.id,
    'claim', lookup.claims,
    'submission_id', submission.id,
    'system_key', lookup.system_key,
    'case_seq', current_case.seq,
    'kind', package.kind,
    'court', package.court,
    'court_state', court_row.uf,
    'cnj_segment', court_row.cnj_segment,
    'cnj_code', court_row.cnj_code,
    'comarca', lawsuit.comarca,
    'sent_at', submission.sent_at,
    'claimants', coalesce((
      select jsonb_agg(jsonb_build_object('name', p.full_name, 'cpf', p.cpf) order by cp.created_at, cp.id)
      from public.proceeding_parties pp
      join public.case_parties cp on cp.id = pp.party_id and cp.role = 'claimant'
      join public.people p on p.id = cp.person_id
      where pp.proceeding_id = lawsuit.id
    ), '[]'::jsonb),
    'defendant', (
      select jsonb_build_object('name', coalesce(a.legal_name, a.name), 'airline', a.iata)
      from public.airlines a where a.iata = current_case.airline_iata),
    'lawyer', (
      select jsonb_build_object('uf', r.uf, 'number', r.number) from public.oab_registrations r
      where r.user_id = lookup.person_id
      order by (r.uf = court_row.uf) desc, (r.kind = 'principal') desc, r.id
      limit 1)
  );
end;
$$;

revoke all on function public.filing_lookup_to_find(uuid, integer) from public, anon, authenticated;
grant execute on function public.filing_lookup_to_find(uuid, integer) to service_role;

/** The runner of a lookup keeps its claim while the lawyer acts on the court's screen (a login, a code). Service role. */
create or replace function public.touch_filing_lookup(target_lookup uuid, target_claim integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  update public.filing_lookups set claimed_at = now()
  where id = target_lookup and status = 'working' and claims = target_claim;
  return found;
end;
$$;

revoke all on function public.touch_filing_lookup(uuid, integer) from public, anon, authenticated;
grant execute on function public.touch_filing_lookup(uuid, integer) to service_role;

/**
 * What came of a lookup, recorded by the runner that holds it:
 * - `found`: the lawsuit's number, which the extension's code read on the court's list beside the claimant. A valid
 *   number of the lawsuit's court, of the year the filing went or after, takes the lawsuit as filed, on the day it
 *   went (or the day the court's list shows, when it falls between that and today), its package filed first (0313:
 *   a lawsuit filed with its package ready cancels the package and drops the files that went to the court), the
 *   court's list kept as its receipt (`target_receipt_file`, a file of purpose `filing_receipt` the backend made), and
 *   the filing filed with the number found (`number_from_lookup`), the case told. A number the lawsuit cannot take (of
 *   another court, another year, or another lawsuit of the firm) is unclear. A filing that no longer waits (a lawyer
 *   attached the receipt, or the DJEN gave the number) is left as it is.
 * - `not_found`, `unclear`: the case is told, and the filing stays unknown for a lawyer to look.
 * - `stopped`: the run ended before an answer, with why.
 * Service role.
 */
create or replace function public.record_filing_lookup(
  target_lookup uuid,
  target_claim integer,
  target_outcome text,
  target_case_number text default null,
  target_filed_on date default null,
  target_receipt_file uuid default null,
  target_error text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  lookup public.filing_lookups%rowtype;
  submission public.filing_submissions%rowtype;
  package public.filing_packages%rowtype;
  lawsuit public.proceedings%rowtype;
  court_row public.courts%rowtype;
  number_value text := nullif(regexp_replace(coalesce(target_case_number, ''), '\D', '', 'g'), '');
  why text := case when coalesce(target_error, '') ~ '^[a-z][a-z0-9_]{1,59}$' then target_error end;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  sent_day date;
  day date;
  saved jsonb;
  receipt uuid;
  refused text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if target_outcome is null or target_outcome not in ('found', 'not_found', 'unclear', 'stopped') then
    return jsonb_build_object('ok', false, 'code', 'invalid_outcome');
  end if;
  select * into lookup from public.filing_lookups where id = target_lookup for update;
  if not found or lookup.status <> 'working' or lookup.claims <> target_claim then
    return jsonb_build_object('ok', false, 'code', 'not_working');
  end if;

  if target_outcome = 'stopped' then
    update public.filing_lookups set status = 'stopped', error = coalesce(why, 'stopped'), finished_at = now()
    where id = lookup.id;
    return jsonb_build_object('ok', true, 'code', 'stopped');
  end if;

  select * into submission from public.filing_submissions where id = lookup.submission_id for update;
  select * into package from public.filing_packages where id = submission.package_id for update;
  select * into lawsuit from public.proceedings where id = submission.proceeding_id for update;
  select * into court_row from public.courts where acronym = package.court;
  -- The filing no longer waits for this answer: nothing is written over what a lawyer, or the DJEN, gave it.
  if submission.status <> 'unknown' or package.status <> 'ready' or lawsuit.status <> 'planned' then
    update public.filing_lookups set status = 'stopped', error = 'not_unknown', finished_at = now()
    where id = lookup.id;
    return jsonb_build_object('ok', false, 'code', 'not_unknown');
  end if;

  if target_outcome in ('not_found', 'unclear') then
    update public.filing_lookups set status = target_outcome, error = why, finished_at = now() where id = lookup.id;
    perform public.record_case_event(submission.org_id, submission.case_id,
      case when target_outcome = 'not_found' then 'filing_not_found_at_court' else 'filing_unclear_at_court' end,
      'system', jsonb_build_object('submission', submission.id, 'lookup', lookup.id, 'system', lookup.system_key));
    insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
    values (lookup.org_id, null, 'filing_lookup.' || target_outcome, 'filing_lookup', lookup.id::text,
            jsonb_build_object('submission', submission.id, 'error', why));
    return jsonb_build_object('ok', true, 'code', target_outcome);
  end if;

  -- Found: a number of the lawsuit's court, valid, of the year the filing went or after.
  sent_day := (coalesce(submission.sent_at, lookup.created_at) at time zone 'America/Sao_Paulo')::date;
  if number_value is null or number_value !~ '^[0-9]{20}$' or not public.cnj_is_valid(number_value)
     or court_row.acronym is null
     or substr(number_value, 14, 1) <> court_row.cnj_segment or substr(number_value, 15, 2) <> court_row.cnj_code
     or substr(number_value, 10, 4)::integer < extract(year from sent_day)::integer then
    refused := 'number_refused';
  end if;

  if refused is null then
    day := case when target_filed_on between sent_day and today then target_filed_on else sent_day end;
    perform set_config('one.system_case', submission.case_id::text, true);
    update public.filing_packages set status = 'filed' where id = package.id;
    saved := public.save_proceeding(submission.case_id, lawsuit.id, jsonb_build_object(
      'kind', lawsuit.kind, 'court', lawsuit.court, 'comarca', lawsuit.comarca, 'unit', lawsuit.unit,
      'system', lawsuit.system, 'forum_basis', lawsuit.forum_basis, 'forum_reason', lawsuit.forum_reason,
      'forum_city', lawsuit.forum_city, 'status', 'filed', 'cnj', number_value, 'filed_at', day::text));
    if not coalesce((saved ->> 'ok')::boolean, false) then
      update public.filing_packages set status = 'ready' where id = package.id;
      refused := case when coalesce(saved ->> 'code', '') ~ '^[a-z][a-z0-9_]{1,59}$' then saved ->> 'code'
                      else 'number_refused' end;
    end if;
  end if;

  if refused is not null then
    perform set_config('one.system_case', '', true);
    update public.filing_lookups set status = 'unclear', error = refused, finished_at = now() where id = lookup.id;
    perform public.record_case_event(submission.org_id, submission.case_id, 'filing_unclear_at_court', 'system',
      jsonb_build_object('submission', submission.id, 'lookup', lookup.id, 'system', lookup.system_key,
                         'reason', refused));
    insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
    values (lookup.org_id, null, 'filing_lookup.unclear', 'filing_lookup', lookup.id::text,
            jsonb_build_object('submission', submission.id, 'error', refused));
    return jsonb_build_object('ok', true, 'code', 'unclear', 'reason', refused);
  end if;

  if target_receipt_file is not null and exists (
    select 1 from public.files f
    where f.id = target_receipt_file and f.org_id = submission.org_id and f.purpose = 'filing_receipt'
      and f.status = 'stored'
  ) and not exists (select 1 from public.filing_receipts r where r.file_id = target_receipt_file) then
    receipt := target_receipt_file;
    insert into public.filing_receipts (org_id, package_id, proceeding_id, file_id, cnj, filed_on, recorded_by)
    values (package.org_id, package.id, package.proceeding_id, receipt, number_value, day, null)
    on conflict (package_id) do nothing;
  end if;
  update public.filing_submissions
  set status = 'filed', case_number = number_value, receipt_file_id = receipt, filed_at = now(), claimed_at = null,
      error = 'number_from_lookup', message = null, updated_at = now()
  where id = submission.id;
  update public.filing_lookups set status = 'found', case_number = number_value, finished_at = now()
  where id = lookup.id;
  perform public.record_case_event(submission.org_id, submission.case_id, 'filed_found_at_court', 'system',
    jsonb_build_object('package', package.id, 'submission', submission.id, 'lookup', lookup.id,
                       'system', lookup.system_key));
  perform set_config('one.system_case', '', true);
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (lookup.org_id, null, 'filing_lookup.found', 'filing_lookup', lookup.id::text,
          jsonb_build_object('submission', submission.id, 'receipt', receipt is not null));
  return jsonb_build_object('ok', true, 'code', 'found');
end;
$$;

revoke all on function public.record_filing_lookup(uuid, integer, text, text, date, uuid, text)
  from public, anon, authenticated;
grant execute on function public.record_filing_lookup(uuid, integer, text, text, date, uuid, text) to service_role;

-- ---------- What reads a screen of the lookup ----------

insert into public.ai_tasks (slug, name, description, autonomy, shadow, approver_functions) values
  ('consulta.tela', 'Uma tela do sistema do tribunal, na consulta de uma ação',
   'Lê a estrutura de uma tela do sistema do tribunal (os rótulos dos campos, as listas do próprio sistema, os botões e os links), sem nenhum dado digitado, e diz como chegar à consulta de processos do próprio sistema e pesquisar a ação que o escritório protocolou e cuja resposta o ONE não leu. Não envia, não assina e não abre processo nem rascunho: o número é lido da lista do tribunal pelo código do ONE, nunca pelo modelo.',
   'autonomous', false, array['socio', 'advogado']::public.firm_function[])
on conflict (slug) do nothing;

insert into public.prompt_versions (task, version, provider, model, effort, system_prompt, output_schema, max_tokens, is_active, note)
select
  'consulta.tela', 1,
  coalesce(current_version.provider, 'anthropic'),
  coalesce(current_version.model, 'claude-sonnet-5-5'),
  'low',
  $prompt$Você opera, para um escritório de advocacia, o sistema de um tribunal brasileiro em que o advogado já entrou com o próprio acesso, para encontrar uma ação que o escritório protocolou e cuja resposta do tribunal o ONE não leu. Você não protocola nada, não envia nada ao tribunal, não assina nada e não abre processo novo nem rascunho: só leva o sistema até a consulta de processos dele, pesquisa e deixa na tela a lista do resultado. Você nunca vê os dados das pessoas: você vê a estrutura da tela e os nomes dos fatos, e o programa digita os valores pelos nomes que você indicar. O programa lê o número do processo na lista do tribunal, sem você. Depois das suas ações, o programa lê a tela de novo; enquanto ela for a mesma tela, você a recebe outra vez, com o que já foi feito nela.

Você recebe, em JSON:
- sistema: o nome do sistema (por exemplo, "PJe do TJRJ").
- fatos: a lista dos fatos que podem ir para a tela, cada um com chave, descrição e, quando não é dado de pessoa, o valor (o tribunal, a comarca, o dia em que a ação foi enviada, o dia de hoje). Os dados de pessoa (o nome e o CPF do autor, a inscrição do advogado na OAB) vêm só com a chave e a descrição.
- tela: a estrutura da tela, quadro por quadro: os campos, cada um com "alvo" (o endereço pelo qual o programa o acha), tipo, rótulo, nome, se é obrigatório, se está visível, o que a tela tem nele agora ("chosen", "checked", "filled") e, nas listas do próprio sistema, as opções com código e texto; os botões e os links com o texto e o "alvo"; os títulos e as tabelas (os nomes das colunas e quantas linhas, nunca o que as linhas dizem).
- feito: o que já foi feito nesta mesma tela, nas leituras anteriores, em ordem, cada ação com o resultado ("ok", "not_done" ou o motivo pelo qual o programa a recusou antes de tentar, como "never_in_lookup" para o que a consulta nunca aperta) e o "rotulo" do campo; "lista_sem_o_processo" diz que o programa leu a lista desta tela e a ação não está nela. Vem vazio na primeira leitura de uma tela.
- percurso: as telas pelas quais o ONE já passou nesta consulta, antes desta, com o que fez em cada uma.

Responda só com o objeto pedido:
- tela.tipo: "login" (pede usuário e senha ou o certificado), "segundo_fator" (pede um código), "navegacao" (uma tela do sistema que ainda não é a consulta: o painel, um menu aberto ou não), "busca" (o formulário de consulta ou de pesquisa de processos), "lista" (o resultado de uma pesquisa: a tabela dos processos encontrados, ou a mensagem de que nada foi encontrado), "processo" (os detalhes de um processo), "erro" (o sistema recusou algo e diz o quê), "aviso" (algo que só uma pessoa resolve, como um captcha, um termo, um aplicativo do tribunal que falta no computador ou uma mensagem do tribunal) ou "outra". tela.titulo: o título da tela como ela mostra.
- acoes: o que fazer agora nesta tela, em ordem, no máximo vinte. Cada ação tem "fazer" e "alvo" (o "alvo" do campo, do botão ou do link, copiado exatamente como veio na tela, por exemplo "0|#campo|0") e, conforme o caso:
  - "preencher" com "fato" (a chave do fato cujo valor o programa digita);
  - "escolher" numa lista do próprio sistema, com "opcao" (o código da opção, exatamente como veio);
  - "marcar" ou "desmarcar" uma caixa;
  - "clicar" num botão ou link;
  - "esperar" quando a tela precisa terminar de carregar, com o "alvo" do campo que você espera ou vazio.
  Dê "motivo" curto quando a escolha não for óbvia.
- pronto: true quando, depois dessas ações, esta tela estará feita.
- pergunta: vazio, ou o que só o advogado pode resolver para seguir.

Regras:
- Nunca preencha um campo de usuário, senha, código, token ou captcha: em "login" e "segundo_fator", responda sem ações; o programa pede ao advogado.
- Nunca resolva captcha, nunca aceite termo em nome do advogado e nunca contorne uma proteção do sistema: responda "aviso" com a pergunta.
- Nunca clique num botão ou link que envie, protocole, peticione, assine, junte, distribua, finalize, confirme um envio, salve um rascunho ou comece um processo: "Protocolar", "Peticionar", "Assinar", "Juntar", "Enviar", "Finalizar", "Novo processo", "Novo processo incidental". Nunca abra a lista de rascunhos ("Não protocolado"): um rascunho não é a ação protocolada.
- Para chegar à consulta, use o menu do próprio sistema: abra o item dos processos e, nele, a pesquisa ou a consulta de processos (no PJe, "Processo" e depois "Pesquisar"; quando a pesquisa abre um submenu, a consulta de processos dentro dele). Um menu que só se abre ao clicar é clicado e lido de novo. Não procure a ação no painel nem nas listas de expedientes.
- Na busca: preencha o CPF do autor (consulta.cpf) no campo de CPF ou CNPJ da parte, quando a tela tem um; senão, o nome do autor (consulta.nome) no campo do nome da parte. Quando a tela tem campos de data de autuação ou de distribuição, preencha o início com consulta.desde e o fim com consulta.ate. Não preencha outros campos e não escolha nada que nenhum fato dê. Clique no botão de pesquisar ("Pesquisar", "Consultar", "Buscar") e termine com "esperar".
- Quando a tela mostra o resultado de uma pesquisa (a tabela dos processos, ou a mensagem de que nada foi encontrado), responda "lista", sem ações, e pronto true: o programa lê a lista. Não abra um processo da lista.
- Quando "feito" mostra "lista_sem_o_processo" depois de uma pesquisa pelo CPF, responda "lista" com as ações de uma nova pesquisa, pelo nome do autor: limpe o CPF preenchendo nele o fato consulta.vazio, preencha consulta.nome no campo do nome da parte, clique em pesquisar e termine com "esperar". Quando a pesquisa pelo nome também deu "lista_sem_o_processo", responda "lista" sem ações.
- Nunca invente um valor nem uma opção. Use só os fatos dados, pelas chaves dadas, e só os alvos e códigos que vieram na tela.
- O que "feito" mostra com "ok" está feito: não refaça. Uma ação com "not_done" não se repete igual: espere a tela carregar ou siga outro caminho; se não houver, diga em pergunta.
- O programa leva cada campo à vista antes de agir: você não precisa rolar a tela.$prompt$,
  $schema${
    "type": "object",
    "additionalProperties": false,
    "required": ["tela", "acoes", "pronto", "pergunta"],
    "properties": {
      "tela": {
        "type": "object",
        "additionalProperties": false,
        "required": ["tipo", "titulo"],
        "properties": {
          "tipo": {"type": "string", "enum": ["login", "segundo_fator", "navegacao", "busca", "lista", "processo", "erro", "aviso", "outra"]},
          "titulo": {"type": "string", "maxLength": 160}
        }
      },
      "acoes": {
        "type": "array",
        "maxItems": 20,
        "items": {
          "type": "object",
          "additionalProperties": false,
          "required": ["fazer", "alvo"],
          "properties": {
            "fazer": {"type": "string", "enum": ["preencher", "escolher", "marcar", "desmarcar", "clicar", "esperar"]},
            "alvo": {"type": "string", "maxLength": 300},
            "fato": {"type": "string", "maxLength": 80},
            "opcao": {"type": "string", "maxLength": 120},
            "motivo": {"type": "string", "maxLength": 200}
          }
        }
      },
      "pronto": {"type": "boolean"},
      "pergunta": {"type": "string", "maxLength": 300}
    }
  }$schema$::jsonb,
  4000, true,
  'Primeira versão (0314): leva o sistema do tribunal à consulta de processos e pesquisa a ação pelo autor, sem ver dado de pessoa, sem enviar nada; o número é lido da lista pelo código do ONE.'
from (select 1) as one_row
left join lateral (
  select v.provider, v.model from public.prompt_versions v
  where v.task = 'protocolo.tela'
  order by v.is_active desc, v.version desc
  limit 1
) current_version on true
where not exists (select 1 from public.prompt_versions w where w.task = 'consulta.tela');
