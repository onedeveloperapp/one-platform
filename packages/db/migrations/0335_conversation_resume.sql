-- ============================================================
-- 0335 · The résumé a candidate sends in the WhatsApp conversation
--
-- Who writes on WhatsApp about a vacancy becomes a candidate with no résumé (0324,
-- `candidate_from_conversation`). When the same number then sends a PDF or a Word document in the
-- conversation, ONE's attendance hands it here: the backend copies its bytes into a file of the
-- hiring (so the résumé follows the hiring's rules, who reads it and when it is forgotten, and never
-- the conversation's), the candidate's card takes it, and ONE reads it as any résumé, without the
-- photo (`candidate_reading_due`, `lib/team/hiring-work.ts`).
--
-- `conversation_resume_candidate` says which candidate a file of the conversation is for, or why
-- none: not a résumé (a photo, a file too large), no candidate of that number on an open vacancy,
-- or every one of them already has a résumé. `candidate_resume_from_conversation` joins the copy,
-- checking again that it is the same bytes the person sent. Both backend only.
--
-- The history of the candidate says it in a line of its own (`resume`), and the line `added` of a
-- candidate who came by WhatsApp, which had no person to name, says so on the page.
-- ============================================================

alter table public.candidate_events drop constraint candidate_events_kind_check;
alter table public.candidate_events add constraint candidate_events_kind_check check (
  kind in ('applied', 'added', 'read', 'moved', 'mark_corrected', 'not_followed', 'bank_left', 'bank_reused', 'resume')
);

/**
 * Which candidate a file the person sent in the conversation is for (0335): a candidate of the firm with the
 * conversation's number (with or without the ninth digit), on an open vacancy, still followed and with no résumé,
 * the latest first. The file must have come in that conversation, from the person, and be what a résumé may be (the
 * hiring's types and size). Backend only.
 */
create or replace function public.conversation_resume_candidate(target_org uuid, target_conversation uuid, target_file uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  conv public.wa_conversations%rowtype;
  f public.files%rowtype;
  c public.candidates%rowtype;
begin
  select * into conv from public.wa_conversations x where x.id = target_conversation and x.org_id = target_org;
  if conv.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into f from public.files x
  where x.id = target_file and x.org_id = target_org and x.status = 'stored'
    and exists (
      select 1 from public.wa_messages m
      where m.conversation_id = conv.id and m.org_id = target_org and m.direction = 'in' and m.media_file_id = x.id
    );
  if f.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if public.file_reservation_problem(public.file_purpose_rule('hiring'), f.name, f.detected_mime, f.bytes) is not null then
    return jsonb_build_object('ok', false, 'code', 'not_a_resume');
  end if;
  select x.* into c from public.candidates x
  join public.vacancies v on v.id = x.vacancy_id and v.org_id = x.org_id and v.status = 'open'
  where x.org_id = target_org and x.phone = any (public.wa_phone_variants(conv.contact_wa_id)) and x.not_followed_at is null
  order by (x.resume_file_id is null) desc, x.created_at desc, x.id
  limit 1;
  if c.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_candidate');
  end if;
  if c.resume_file_id is not null then
    return jsonb_build_object('ok', false, 'code', 'already_has', 'candidate_id', c.id);
  end if;
  return jsonb_build_object('ok', true, 'code', 'candidate', 'candidate_id', c.id,
    'name', f.name, 'mime', f.detected_mime, 'storage_path', f.storage_path);
end;
$$;
revoke all on function public.conversation_resume_candidate(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.conversation_resume_candidate(uuid, uuid, uuid) to service_role;

/**
 * The copy of a résumé sent in the conversation joins its candidate (0335): a hiring file the backend kept, of nobody's
 * account, unused and with the same bytes as the file that came in a conversation of the candidate's number. ONE reads
 * it next. Backend only.
 */
create or replace function public.candidate_resume_from_conversation(
  target_org uuid,
  target_candidate uuid,
  target_file uuid,
  target_source_file uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.candidates%rowtype;
  kept public.files%rowtype;
  came public.files%rowtype;
begin
  select * into c from public.candidates x where x.id = target_candidate and x.org_id = target_org for update;
  if c.id is null or c.vacancy_id is null or c.not_followed_at is not null
     or not exists (select 1 from public.vacancies v where v.id = c.vacancy_id and v.status = 'open') then
    return jsonb_build_object('ok', false, 'code', 'not_candidate');
  end if;
  if c.resume_file_id is not null then
    return jsonb_build_object('ok', false, 'code', 'already_has');
  end if;
  select * into came from public.files x
  where x.id = target_source_file and x.org_id = target_org and x.status = 'stored'
    and exists (
      select 1 from public.wa_messages m
      join public.wa_conversations w on w.id = m.conversation_id and w.org_id = m.org_id
      where m.media_file_id = x.id and m.org_id = target_org and m.direction = 'in'
        and c.phone = any (public.wa_phone_variants(w.contact_wa_id))
    );
  if came.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into kept from public.files x
  where x.id = target_file and x.org_id = target_org and x.purpose = 'hiring' and x.status = 'stored'
    and x.uploaded_by is null and x.sha256 = came.sha256
    and not exists (select 1 from public.candidates y where y.resume_file_id = x.id);
  if kept.id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_data', 'field', 'file');
  end if;
  update public.candidates
  set resume_file_id = kept.id, reading = 'waiting', reading_attempts = 0, reading_claimed_at = null, read_at = null,
      updated_at = now()
  where id = c.id;
  insert into public.candidate_events (org_id, candidate_id, kind, data)
  values (c.org_id, c.id, 'resume', jsonb_build_object('source', 'whatsapp'));
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (c.org_id, null, 'candidate.resume_joined', 'candidate', c.id::text,
          jsonb_build_object('source', 'whatsapp', 'file_id', kept.id));
  return jsonb_build_object('ok', true, 'code', 'attached', 'candidate_id', c.id);
end;
$$;
revoke all on function public.candidate_resume_from_conversation(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.candidate_resume_from_conversation(uuid, uuid, uuid, uuid) to service_role;
