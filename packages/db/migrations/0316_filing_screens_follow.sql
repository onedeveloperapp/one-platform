-- ============================================================
-- 0316 · /protocolo and the case's filing follow what ONE and the lawyer do
--
-- The audit of /protocolo (the owner, 2026-11-30, as the case's of
-- 2026-11-25) found the page following only the batches in course, by
-- their state and last change:
--
--   the packages              ONE building one, a package held or let go
--                             by its case, its files signed, the receipt
--                             attached: the queue said it only on a reload;
--   each filing of a batch    filed one by one, they never touch their
--                             batch: "O ONE está protocolando: 0 de 3" stood
--                             still until the batch ended;
--   the home's tile           "Prontos para protocolar" counted the packages
--                             by the rule of 0025, while /protocolo lists
--                             them by the rule of 0288 and leaves out the
--                             ones with ONE: the tile opened a list of
--                             another size.
--
-- And the case screen never moved for the batch its filing is in: the
-- court's code asked of the lawyer, the lawyer's extension awaited, nor for
-- a lookup in the court's system (0314). So:
--
--   filing_pulse(org)         the mark of everything /protocolo shows: the
--                             packages it lists with what holds each, their
--                             filings and those of the batches in course,
--                             the batches in course and those that ended in
--                             the last day, the firm's way and the person's
--                             own ways at the courts' screens. Anybody of
--                             the firm; the page asks it every few seconds
--                             while ONE works and reads itself again when it
--                             moves.
--   case_pulse(case)          as in 0298, and the batches of the case's
--                             filings and the lookups of them.
--   firm_today(org)           as in 0038, the packages ready counted by the
--                             rule of /protocolo: nothing holds it, and no
--                             filing of it is with ONE, filed or maybe at
--                             the court.
-- ============================================================

-- ---------- The mark of /protocolo ----------

/**
 * The mark of the firm's filing as /protocolo shows it (0316): it changes whenever the queue, a filing of it or of a
 * batch in course, a batch, or a way to file the page offers changes. Anybody of the firm; nothing but the mark.
 */
create or replace function public.filing_pulse(target_org uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  stamp text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not public.is_org_member(target_org) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select md5(concat_ws('|',
    -- The packages the queue lists, whole, and what holds each by its one rule (0288).
    (select md5(coalesce(string_agg(concat_ws(',', p::text, public.filing_package_hold(p)), ';' order by p.id), ''))
       from public.filing_packages p
       where p.org_id = target_org and p.status in ('requested', 'ready', 'failed')),
    -- Their filings, and those of the batches in course: each filed one moves the batch's count.
    -- What each says, never `updated_at`: a runner's claim renewed while it works moves nothing on the screen.
    (select md5(coalesce(string_agg(concat_ws(',', s.id, s.status, s.error, s.summary_file_id, s.confirmed_at,
        s.filed_at), ';' order by s.id), ''))
       from public.filing_submissions s
       where s.org_id = target_org
         and (s.package_id in (select p.id from public.filing_packages p
                               where p.org_id = target_org and p.status in ('requested', 'ready', 'failed'))
              or s.batch_id in (select b.id from public.filing_batches b
                                where b.org_id = target_org and b.status not in ('done', 'stopped')))),
    -- The batches in course, and those that ended in the last day (why one stopped is said for a day): what each
    -- says, never `updated_at`, which the runner's touch moves every few seconds (`touch_filing_batch`).
    (select md5(coalesce(string_agg(concat_ws(',', b.id, b.status, b.person_id, b.code_kind, b.code_asked_at,
        b.error, b.finished_at), ';' order by b.id), ''))
       from public.filing_batches b
       where b.org_id = target_org
         and (b.status not in ('done', 'stopped') or b.finished_at > now() - interval '24 hours')),
    -- The way the firm files on the courts' screens, and the person's own at each: what the page offers them.
    (select w::text from public.firm_filing_ways w where w.org_id = target_org),
    (select md5(coalesce(string_agg(w::text, ';' order by w.system_key), ''))
       from public.lawyer_filing_ways w
       where w.org_id = target_org and w.user_id = auth.uid())
  )) into stamp;
  return stamp;
end;
$$;

revoke all on function public.filing_pulse(uuid) from public, anon;
grant execute on function public.filing_pulse(uuid) to authenticated;

create index if not exists filing_submissions_org_idx on public.filing_submissions (org_id);

-- ---------- The case follows the batch its filing is in ----------

/**
 * What the case screen follows to read itself again (replaces 0298's): everything its cards show, with the batch
 * each filing on a court's screen is in and the lookups of a filing that may be at the court (0316).
 */
create or replace function public.case_pulse(target_case uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  current_case public.cases%rowtype;
  advance public.case_advances%rowtype;
  stale integer := greatest(public.case_advance_setting('stale_minutes', 15), 1);
  stamp text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into current_case from public.cases where id = target_case;
  if not found or not public.is_org_member(current_case.org_id) then
    raise exception 'case_not_found' using errcode = 'P0002';
  end if;
  select * into advance from public.case_advances where case_id = target_case;

  select md5(concat_ws('|',
    current_case::text,
    (select concat(count(*), '/', max(e.at)) from public.case_events e where e.case_id = target_case),
    (select concat(a.waiting, '/', a.checked_at, '/', a.waiting_since, '/', a.claimed_at, '/', a.woken_at, '/', a.after)
       from public.case_advances a where a.case_id = target_case),
    -- Where the data ONE asks the passenger in the chat stands (0280): asked, to ask, or later.
    (select coalesce(string_agg(concat_ws(',', d.person_id, d.state), ';'), '') from public.case_chat_data(target_case) d),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_parties t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.people t
       where t.id in (select cp.person_id from public.case_parties cp where cp.case_id = target_case)),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.flight_segments t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.flight_checks t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_documents t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_statements t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_interviews t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_interview_answers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.client_links t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.client_consents t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.signature_envelopes t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_papers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.civil_court_answers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.residence_declarations t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.free_justice_answers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.piece_fact_checks t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_document_answers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.proceedings t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t::text), '')) from public.proceeding_parties t
       where t.proceeding_id in (select p.id from public.proceedings p where p.case_id = target_case)),
    (select md5(coalesce(string_agg(t::text, ',' order by t::text), '')) from public.proceeding_lawyers t
       where t.proceeding_id in (select p.id from public.proceedings p where p.case_id = target_case)),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.proceeding_tracking t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_drafts t where t.case_id = target_case),
    (select concat(count(*), '/', max(v.created_at)) from public.case_draft_versions v
       where v.draft_id in (select d.id from public.case_drafts d where d.case_id = target_case)),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.filing_packages t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.dossiers t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.deadlines t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.hearings t where t.case_id = target_case),
    -- The sessions of judgment and the limit the backend counts of each (0219).
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.judgment_sessions t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.client_notices t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.admin_complaints t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.lawsuit_facts t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.case_costs t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ','), '')) from public.case_fees t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.money_shares t where t.case_id = target_case),
    -- Of a publication, only what a member reads of it: never the AI's word in the shadow.
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.category, t.triaged_at, t.active, t.cancel_seen_at,
        t.review_due, t.judgment, t.judgment_source, t.ack_owed, t.acked_at), ';' order by t.id), ''))
       from public.publications t where t.case_id = target_case),
    (select md5(coalesce(string_agg(concat_ws(',', r.publication_id, r.kind, r.status, r.reason, r.updated_at), ';'
        order by r.publication_id, r.kind), ''))
       from public.publication_readings r
       where r.publication_id in (select p.id from public.publications p where p.case_id = target_case)),
    -- What follows the screen reads too, and no change of it moved the mark until 0298.
    -- ONE's own filing of a package (0101), step by step: the top says "o ONE envia ao tribunal" from it.
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.status, t.claimed_at, t.attempts, t.retry_after, t.sent_at,
        t.filed_at, t.protocol, t.error), ';' order by t.id), ''))
       from public.filing_submissions t where t.case_id = target_case),
    -- Whether ONE still triages each publication nobody triaged (0104), as a member reads it: never the AI's word.
    (select coalesce(string_agg(concat_ws(',', s.publication_id, s.state), ';' order by s.publication_id), '')
       from public.publication_triage_states(
         array(select p.id from public.publications p where p.case_id = target_case and p.category is null)) s),
    -- What ONE read a publication asks of the firm and of the client (0186), and where that reading stands.
    (select md5(coalesce(string_agg(concat_ws(',', t.publication_id, t.status, t.claimed_at, t.attempts, t.action,
        t.done_at, md5(coalesce(t.firm_summary, '')), md5(coalesce(t.client_summary, '')), md5(t.pending::text)), ';'
        order by t.publication_id), ''))
       from public.publication_actions t where t.case_id = target_case),
    -- ONE's reading of the history of a lawsuit filed before the case was in ONE (0286).
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.status, t.claimed_at, t.attempts, t.read_at, t.kept,
        t.error), ';' order by t.id), ''))
       from public.proceeding_history_reads t where t.case_id = target_case),
    -- The guide of each hearing (0187): that it was made and sent, never its words.
    (select md5(coalesce(string_agg(concat_ws(',', t.hearing_id, t.made_at, t.emailed_at), ';' order by t.hearing_id), ''))
       from public.hearing_briefs t where t.case_id = target_case),
    -- The way after a judgment (0185) and what a condemnation comes to (0184).
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.judgment_paths t where t.case_id = target_case),
    (select md5(coalesce(string_agg(t::text, ',' order by t.id), '')) from public.lawsuit_amounts t where t.case_id = target_case),
    -- The tasks of a case of an area of the firm (0274).
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.position, t.done_at, t.done_by), ';' order by t.id), ''))
       from public.case_tasks t where t.case_id = target_case),
    -- Who the fees are split with (0159).
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.percent, t.ended_at), ';' order by t.id), ''))
       from public.case_fee_splits t where t.case_id = target_case),
    -- The batch each filing of the case on a court's screen is in (0264): whose turn it is there, the court's code
    -- asked of the lawyer, the lawyer's extension awaited, the confirmation of ONE's first filing (0316).
    (select md5(coalesce(string_agg(concat_ws(',', b.id, b.status, b.person_id, b.code_kind, b.code_asked_at,
        b.error, b.finished_at), ';' order by b.id), ''))
       from public.filing_batches b
       where b.id in (select s.batch_id from public.filing_submissions s
                      where s.case_id = target_case and s.batch_id is not null)),
    -- The lookups in the court's system of a filing that may be there (0314), and what each found (0316); never
    -- `updated_at`, which the extension's keeping of a lookup at work moves.
    (select md5(coalesce(string_agg(concat_ws(',', l.id, l.status, l.error, l.case_number, l.finished_at), ';'
        order by l.id), ''))
       from public.filing_lookups l
       where l.submission_id in (select s.id from public.filing_submissions s where s.case_id = target_case)),
    -- The notices stopped for the people of the case (0088).
    (select md5(coalesce(string_agg(concat_ws(',', t.id, t.source, t.ended_at), ';' order by t.id), ''))
       from public.notice_stops t
       where t.person_id in (select cp.person_id from public.case_parties cp where cp.case_id = target_case))
  )) into stamp;

  return jsonb_build_object(
    'stamp', stamp,
    'advance', jsonb_build_object(
      'running', coalesce(advance.claimed_at is not null and advance.claimed_at > now() - make_interval(mins => stale), false),
      'due', coalesce(advance.woken_at is not null
        and (advance.checked_at is null or advance.woken_at > advance.checked_at)
        and (advance.after is null or advance.after <= now()), false),
      'waiting_since', advance.waiting_since,
      'checked_at', advance.checked_at
    )
  );
end;
$$;

revoke all on function public.case_pulse(uuid) from public, anon;
grant execute on function public.case_pulse(uuid) to authenticated;

-- ---------- The home counts what /protocolo lists ----------

/**
 * What needs somebody of the firm today (replaces the one of 0038; 0316 counts the packages ready to file by the
 * rule of /protocolo, so the home's tile opens a list of the size it says), with the
 * hearings in the next days whose client will not be told of them: the firm
 * reminds clients of hearings, and somebody of the lawsuit has no WhatsApp,
 * did not agree or asked to stop, or the reminder cannot go at all.
 */
create or replace function public.firm_today(target_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  my_function public.firm_function;
  late_hours integer := greatest(public.publications_setting('late_hours', 24), 1);
  left_days integer := greatest(public.publications_setting('left_out_days', 7), 1);
  closing_hours integer := greatest(coalesce((public.wa_setting('closing_soon_hours') #>> '{}')::integer, 4), 1);
  soon integer := greatest(public.deadlines_setting('soon_days', 3), 0);
  watch integer := greatest(public.deadlines_setting('watch_days', 30), 1);
  hearing_soon integer := greatest(public.hearings_setting('soon_days', 7), 0);
  hearing_ends interval := make_interval(mins => greatest(public.hearings_setting('duration_minutes', 60), 1));
  today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select m.firm_function into my_function
  from public.memberships m where m.org_id = target_org and m.user_id = auth.uid();
  if not found then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'approvals_mine', (
      select count(*) from public.approvals a
      where a.org_id = target_org and a.status = 'pending' and my_function = any (a.approver_functions)
    ),
    'approvals_waiting', (
      select count(*) from public.approvals a where a.org_id = target_org and a.status = 'pending'
    ),
    'conversations_waiting', (
      select count(*) from public.wa_conversations c
      join public.wa_numbers n on n.id = c.number_id
      where c.org_id = target_org and c.status = 'open' and c.last_message_direction = 'in' and n.status = 'active'
        and c.last_inbound_at is not null and c.last_inbound_at >= c.last_message_at
    ),
    'conversations_closing', (
      select count(*) from public.wa_conversations c
      join public.wa_numbers n on n.id = c.number_id
      where c.org_id = target_org and c.status = 'open' and c.last_message_direction = 'in' and n.status = 'active'
        and c.last_inbound_at is not null and c.last_inbound_at >= c.last_message_at
        and public.wa_window_open(c.last_inbound_at)
        and public.wa_window_closes_at(c.last_inbound_at) < now() + make_interval(hours => closing_hours)
    ),
    'sends_failed', (
      select count(*) from public.wa_messages m
      where m.org_id = target_org and m.direction = 'out' and m.status = 'failed'
        and m.created_at > now() - interval '24 hours'
    ),
    'documents_to_review', (
      select count(*) from public.case_documents d where d.org_id = target_org and d.status = 'received'
    ),
    'clients_finished', (
      select count(distinct l.case_id) from public.client_links l
      join public.cases c on c.id = l.case_id
      where l.org_id = target_org and l.finished_at is not null and l.revoked_at is null
        and c.status in ('intake', 'documents', 'signature')
    ),
    'chronologies_contested', (
      select count(distinct s.case_id) from public.case_statements s
      join public.cases c on c.id = s.case_id
      where s.org_id = target_org and s.chronology_status = 'contested'
        and c.status not in ('closed', 'declined')
    ),
    'complaints_overdue', (
      select count(distinct a.case_id) from public.admin_complaints a
      join public.cases c on c.id = a.case_id
      where a.org_id = target_org and a.outcome = 'pending'
        and a.answer_due_on < today
        and c.status not in ('closed', 'declined')
    ),
    'filings_ready', (
      select count(*) from public.filing_packages p
      join public.cases c on c.id = p.case_id
      where p.org_id = target_org and p.status = 'ready' and c.status not in ('closed', 'declined')
        -- What /protocolo says ready to file (0316): nothing holds it (0288, the one rule of a hold), and no filing
        -- of it is with ONE, filed or maybe at the court already; one the court refused, or ONE could not send, is
        -- the lawyer's to file again.
        and public.filing_package_hold(p) is null
        and not exists (
          select 1 from public.filing_submissions s
          where s.package_id = p.id and s.status not in ('refused', 'failed'))
    ),
    'drafts_waiting', (
      select count(*) from public.case_drafts d
      join public.cases c on c.id = d.case_id
      join public.proceedings p on p.id = d.proceeding_id
      where d.org_id = target_org and c.status not in ('closed', 'declined') and p.status = 'planned'
        and (
          -- A text the AI is rewriting as a lawyer asked waits for nobody yet.
          (d.status = 'proposed' and d.work is distinct from 'revise' and not exists (
            select 1 from public.approvals a where a.run_id = d.run_id and a.status = 'pending'
          ))
          or d.status = 'failed'
          or (d.status = 'approved' and d.work is null)
        )
    ),
    'publications_new', (
      select count(*) from public.publications p
      where p.org_id = target_org and p.category is null and p.active
    ),
    'publications_cancelled', (
      select count(*) from public.publications p where p.org_id = target_org and p.cancel_pending
    ),
    'publications_to_review', (
      select count(*) from public.publications p where p.org_id = target_org and p.review_due and p.active
    ),
    'djen_late', (
      select count(*) from public.djen_captures c
      where c.org_id = target_org and c.active
        and coalesce(c.captured_at, c.created_at) < now() - make_interval(hours => late_hours)
    ) + (
      -- A registration no sweep has seen for that long: the reading itself is not running.
      select count(*) from public.oab_registrations r
      join public.memberships m on m.user_id = r.user_id
      where m.org_id = target_org
        and greatest(r.created_at, m.created_at) < now() - make_interval(hours => late_hours)
        and not exists (
          select 1 from public.djen_captures c where c.org_id = m.org_id and c.uf = r.uf and c.number = r.number
        )
    ),
    'djen_incomplete', (
      select count(*) from public.djen_captures c
      where c.org_id = target_org and c.active and c.last_skipped > 0
        and c.skipped_at > now() - make_interval(days => left_days)
    ),
    'djen_stopped', (
      select count(*) from public.djen_captures c
      where c.org_id = target_org and not c.active and c.user_id is not null
        and exists (
          select 1 from public.proceeding_lawyers pl
          join public.proceedings p on p.id = pl.proceeding_id
          where pl.org_id = c.org_id and pl.user_id = c.user_id and p.status = 'filed'
        )
    ),
    'movements_new', (
      select count(*) from public.proceeding_tracking t
      join public.cases c on c.id = t.case_id
      where t.org_id = target_org and t.status <> 'off' and t.unseen_count > 0 and c.status not in ('closed', 'declined')
    ),
    'tracking_failed', (
      select count(*) from public.proceeding_tracking t
      join public.cases c on c.id = t.case_id
      where t.org_id = target_org and t.status = 'failed' and t.unseen_count = 0 and c.status not in ('closed', 'declined')
    ),
    'deadlines_to_confirm', (
      select count(*) from public.deadlines d where d.org_id = target_org and d.status = 'proposed'
    ),
    'deadlines_soon', (
      select count(*) from public.deadlines d
      where d.org_id = target_org and d.status in ('proposed', 'confirmed')
        and public.deadline_urgent_on(d.status, d.due_on, d.computed_due_on, d.computed_revision, d.revision,
          d.confirmed_against) between today and today + soon
    ),
    'deadlines_overdue', (
      select count(*) from public.deadlines d
      where d.org_id = target_org and d.status in ('proposed', 'confirmed')
        and public.deadline_urgent_on(d.status, d.due_on, d.computed_due_on, d.computed_revision, d.revision,
          d.confirmed_against) < today
    ),
    'deadlines_review', (
      select count(*) from public.deadlines d
      where d.org_id = target_org and d.status in ('proposed', 'confirmed')
        and cardinality(public.deadline_review_reasons_of(d.status, d.publication_id, d.confirmed_at,
          d.confirmed_revision, d.revision, d.computed_revision, d.computed_due_on, d.confirmed_against, d.due_on,
          d.count_error, d.count_claimed_at, d.count_attempts)) > 0
    ),
    'publications_without_deadline', (
      select count(*) from public.publications p
      where p.org_id = target_org and p.active and p.category = 'prazo'
        and public.publication_watched_since(p.available_on, p.triaged_at, p.captured_at) >= today - watch
        and public.publication_owes_deadline(p.id)
    ),
    'hearings_soon', (
      select count(*) from public.hearings h
      where h.org_id = target_org and h.status = 'scheduled'
        and h.starts_at + hearing_ends >= now() and h.starts_at < now() + make_interval(days => hearing_soon)
    ),
    'hearings_unresolved', (
      select count(*) from public.hearings h
      where h.org_id = target_org and h.status = 'scheduled' and h.starts_at + hearing_ends < now()
    ),
    'calendar_lost', (
      select count(*) from public.firm_calendars f where f.org_id = target_org and f.status = 'lost'
    ),
    'hearings_unwarned', (
      select count(*) from public.hearings h
      where h.org_id = target_org and h.status = 'scheduled'
        and h.starts_at > now() and h.starts_at < now() + make_interval(days => hearing_soon)
        and public.hearing_unwarned(target_org, h.proceeding_id)
    ),
    -- Publications triaged as a hearing that still owe it (0037): what ONE left to a person, or a person did not write.
    'publications_without_hearing', (
      select count(*) from public.publications p
      where p.org_id = target_org and p.active and p.category = 'audiencia'
        and public.publication_watched_since(p.available_on, p.triaged_at, p.captured_at) >= today - watch
        and public.publication_owes_hearing(p.id)
    ),
    -- Cases a claimant said no to the civil court for (0025): a lawsuit planned there waits on the firm.
    'civil_court_declined', (
      select count(distinct a.case_id) from public.civil_court_answers a
      join public.cases c on c.id = a.case_id
      where a.org_id = target_org and a.replaced_at is null and not a.accepted
        and a.person_id is not distinct from public.civil_court_answerer(a.party_id)
        and c.status not in ('closed', 'declined')
        and exists (
          select 1 from public.proceeding_parties pp
          join public.proceedings p on p.id = pp.proceeding_id
          where pp.party_id = a.party_id and p.status = 'planned' and p.kind = 'comum'
        )
    ),
    'whatsapp', case
      when exists (select 1 from public.wa_numbers n where n.org_id = target_org and n.status = 'active') then 'active'
      when exists (select 1 from public.wa_numbers n where n.org_id = target_org) then 'disconnected'
      else 'none'
    end
  );
end;
$$;

revoke all on function public.firm_today(uuid) from public, anon;
grant execute on function public.firm_today(uuid) to authenticated;
