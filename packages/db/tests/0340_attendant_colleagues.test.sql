begin;
create extension if not exists pgtap;
select plan(34);

-- ============================================================
-- The attendant's name, and the colleagues ONE refers (0340). A partner names firm A's attendant and registers a
-- colleague for an area firm A does not attend; a lawyer of the firm who manages nothing may do neither, and firm B
-- reads nothing of A's. A colleague is never registered for an area the firm attends (its own, or the passengers' of
-- the module it contracted), nor without a contact or the firm's word that they know. The backend refers the colleague
-- in a conversation it holds, once per area, keeping what was said, and the way 'referred' is a way of the routing.
-- The subject's reading in force reads the city the person said, never asking it of a model's older answers.
-- The conversation's messages come in three groups, with the new one of the referral.
--
-- Every person, firm, number and name here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}',
       jsonb_build_object('display_name', name), now(), now()
from (values
  ('a3400000-0000-4000-8000-000000000001', 'ana@souza-colegas.invalid', 'Ana Souza'),
  ('a3400000-0000-4000-8000-000000000002', 'caio@rocha-colegas.invalid', 'Caio Rocha'),
  ('a3400000-0000-4000-8000-000000000003', 'bia@souza-colegas.invalid', 'Bia Lima')
) as u (id, email, name);
insert into public.organizations (id, name, slug, created_by) values
  ('b3400000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-colegas', 'a3400000-0000-4000-8000-000000000001'),
  ('b3400000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-colegas', 'a3400000-0000-4000-8000-000000000002');
insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b3400000-0000-4000-8000-00000000000a', 'a3400000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b3400000-0000-4000-8000-00000000000a', 'a3400000-0000-4000-8000-000000000003', 'member', 'advogado'),
  ('b3400000-0000-4000-8000-00000000000b', 'a3400000-0000-4000-8000-000000000002', 'owner', 'socio');
insert into public.firm_areas (org_id, law_area, name, source) values
  ('b3400000-0000-4000-8000-00000000000a', 'trabalhista', 'Trabalhista', 'person'),
  ('b3400000-0000-4000-8000-00000000000b', 'familia', 'Família', 'person');
insert into public.firm_modules (org_id, module_key) values
  ('b3400000-0000-4000-8000-00000000000a', 'direito-do-passageiro')
on conflict do nothing;
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d3400000-0000-4000-8000-00000000000a', 'b3400000-0000-4000-8000-00000000000a', 'whatsapp', 'sessao-340-a', 'WhatsApp A', 'connected'),
  ('d3400000-0000-4000-8000-00000000000b', 'b3400000-0000-4000-8000-00000000000b', 'whatsapp', 'sessao-340-b', 'WhatsApp B', 'connected');
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f3400000-0000-4000-8000-00000000000a', 'b3400000-0000-4000-8000-00000000000a', 'd3400000-0000-4000-8000-00000000000a', 'openwa', 'sessao-340-a', 'sessao-340-a', '5562900003401'),
  ('f3400000-0000-4000-8000-00000000000b', 'b3400000-0000-4000-8000-00000000000b', 'd3400000-0000-4000-8000-00000000000b', 'openwa', 'sessao-340-b', 'sessao-340-b', '5562900003402');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id, contact_name, last_inbound_at, last_message_at, last_message_direction) values
  ('c3400000-0000-4000-8000-00000000000a', 'b3400000-0000-4000-8000-00000000000a', 'f3400000-0000-4000-8000-00000000000a', '5562999993401', 'Contato A', now(), now(), 'in'),
  ('c3400000-0000-4000-8000-00000000000b', 'b3400000-0000-4000-8000-00000000000b', 'f3400000-0000-4000-8000-00000000000b', '5562999993402', 'Contato B', now(), now(), 'in');
update public.wa_conversations set one_claimed_at = now(), one_claims = 1
where id in ('c3400000-0000-4000-8000-00000000000a', 'c3400000-0000-4000-8000-00000000000b');

create function pg_temp.sign_in(who uuid, level text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', level)::text, true); $$;

create temporary table colleague (key text primary key, id uuid);
grant all on colleague to authenticated, service_role;

-- ---------- The attendant's name ----------

select pg_temp.sign_in('a3400000-0000-4000-8000-000000000001');
set local role authenticated;

select is(public.set_attendant_name('b3400000-0000-4000-8000-00000000000a', '  Clara  ') ->> 'name', 'Clara',
  'a partner names the attendant, the spaces around it gone');
select is(public.set_attendant_name('b3400000-0000-4000-8000-00000000000a', 'Clara 2') ->> 'code', 'invalid_name',
  'a name with a digit is refused');
select is(public.set_attendant_name('b3400000-0000-4000-8000-00000000000a', 'ligue: 5562') ->> 'code', 'invalid_name',
  'and one with a symbol');
select is((select name from public.firm_attendants where org_id = 'b3400000-0000-4000-8000-00000000000a'), 'Clara',
  'the name refused leaves the name kept');
select is(public.manages_attendant('b3400000-0000-4000-8000-00000000000a'), true, 'the partner manages the attendant');

-- ---------- A colleague ----------

insert into colleague
select 'renata', (public.save_firm_colleague('b3400000-0000-4000-8000-00000000000a', null, jsonb_build_object(
  'name', 'Renata Lins', 'oab', 'OAB/GO 99.101', 'city', 'Goiânia', 'phone', '(62) 90000-0190',
  'areas', jsonb_build_array('familia', 'previdenciario'), 'aware', true)) ->> 'id')::uuid;
select isnt((select id from colleague where key = 'renata'), null, 'a partner registers a colleague');
select is(
  (select array[oab_uf, oab_number, phone, position::text] from public.firm_colleagues where id = (select id from colleague where key = 'renata')),
  array['GO', '99101', '62900000190', '0'], 'the registration as the bar keeps it, the phone''s digits, first on the list'
);
select is(
  (select array_agg(law_area order by law_area) from public.firm_colleague_areas where colleague_id = (select id from colleague where key = 'renata')),
  array['familia', 'previdenciario'], 'with the areas the firm refers them in'
);
insert into colleague
select 'tiago', (public.save_firm_colleague('b3400000-0000-4000-8000-00000000000a', null, jsonb_build_object(
  'name', 'Tiago Moreira', 'oab', 'df 99202', 'city', 'Brasília', 'email', 'Tiago.Moreira@Exemplo.adv.br',
  'areas', jsonb_build_array('familia'), 'aware', true)) ->> 'id')::uuid;
select is(
  (select array[email, coalesce(phone, '-'), position::text] from public.firm_colleagues where id = (select id from colleague where key = 'tiago')),
  array['tiago.moreira@exemplo.adv.br', '-', '1'], 'an e-mail alone is a contact, and the next colleague goes last'
);
select is(
  public.save_firm_colleague('b3400000-0000-4000-8000-00000000000a', null, jsonb_build_object(
    'name', 'Sílvia Prates', 'oab', 'GO 99.303', 'city', 'Anápolis', 'phone', '62900000277',
    'areas', jsonb_build_array('trabalhista'), 'aware', true)) ->> 'code',
  'area_attended', 'never for an area the firm attends'
);
select is(
  public.save_firm_colleague('b3400000-0000-4000-8000-00000000000a', null, jsonb_build_object(
    'name', 'Sílvia Prates', 'oab', 'GO 99.303', 'city', 'Anápolis', 'phone', '62900000277',
    'areas', jsonb_build_array('passageiro'), 'aware', true)) ->> 'code',
  'area_attended', 'nor for the passengers, whose module the firm contracted'
);
select is(
  public.save_firm_colleague('b3400000-0000-4000-8000-00000000000a', null, jsonb_build_object(
    'name', 'Sílvia Prates', 'oab', 'GO 99.303', 'city', 'Anápolis',
    'areas', jsonb_build_array('criminal'), 'aware', true)) ->> 'code',
  'no_contact', 'never without a contact'
);
select is(
  public.save_firm_colleague('b3400000-0000-4000-8000-00000000000a', null, jsonb_build_object(
    'name', 'Sílvia Prates', 'oab', 'GO 99.303', 'city', 'Anápolis', 'phone', '62900000277',
    'areas', jsonb_build_array('criminal'), 'aware', false)) ->> 'code',
  'not_aware', 'nor without the firm''s word that the colleague knows'
);
select is(
  public.save_firm_colleague('b3400000-0000-4000-8000-00000000000a', null, jsonb_build_object(
    'name', 'Sílvia Prates', 'oab', 'XX 99.303', 'city', 'Anápolis', 'phone', '62900000277',
    'areas', jsonb_build_array('criminal'), 'aware', true)) ->> 'code',
  'invalid_oab', 'nor with a registration of no section of the bar'
);
select is(
  public.save_firm_colleague('b3400000-0000-4000-8000-00000000000a', null, jsonb_build_object(
    'name', 'Outra Pessoa', 'oab', 'GO 99101', 'city', 'Goiânia', 'phone', '62900000191',
    'areas', jsonb_build_array('criminal'), 'aware', true)) ->> 'code',
  'already_registered', 'a registration already on the list is refused'
);
select is(
  public.move_firm_colleague('b3400000-0000-4000-8000-00000000000a', (select id from colleague where key = 'tiago'), 'up') ->> 'code',
  'moved', 'a colleague goes up the list'
);
select is(
  (select array_agg(name order by position, created_at) from public.firm_colleagues where org_id = 'b3400000-0000-4000-8000-00000000000a'),
  array['Tiago Moreira', 'Renata Lins'], 'and is first'
);
select is(
  public.save_firm_colleague('b3400000-0000-4000-8000-00000000000a', (select id from colleague where key = 'renata'), jsonb_build_object(
    'name', 'Renata Lins', 'oab', 'GO 99.101', 'city', 'Goiânia', 'phone', '62900000190',
    'areas', jsonb_build_array('familia'), 'aware', true)) ->> 'code',
  'saved', 'a colleague changed'
);
select is(
  (select array_agg(law_area) from public.firm_colleague_areas where colleague_id = (select id from colleague where key = 'renata')),
  array['familia'], 'an area taken off is no longer theirs'
);

-- ---------- Who may not ----------

select pg_temp.sign_in('a3400000-0000-4000-8000-000000000003');
select is(public.manages_attendant('b3400000-0000-4000-8000-00000000000a'), false, 'a lawyer who manages nothing does not manage the attendant');
select throws_ok(
  $$ select public.set_attendant_name('b3400000-0000-4000-8000-00000000000a', 'Outra') $$,
  '42501', 'not_authorized', 'and may not name it'
);
select is((select count(*)::integer from public.firm_colleagues), 2, 'but reads the firm''s colleagues');

select pg_temp.sign_in('a3400000-0000-4000-8000-000000000001', 'aal1');
select throws_ok(
  $$ select public.set_attendant_name('b3400000-0000-4000-8000-00000000000a', 'Outra') $$,
  null, null, 'the partner without the second factor may not either'
);

select pg_temp.sign_in('a3400000-0000-4000-8000-000000000002');
select is(
  (select count(*)::integer from public.firm_colleagues) + (select count(*)::integer from public.firm_attendants)
    + (select count(*)::integer from public.firm_colleague_areas),
  0, 'firm B reads nothing of A''s'
);
select throws_ok(
  $$ select public.remove_firm_colleague('b3400000-0000-4000-8000-00000000000a', (select id from colleague where key = 'renata')) $$,
  '42501', 'not_authorized', 'nor removes A''s colleague'
);

reset role;

-- ---------- A referral, by the backend ----------

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

select is(
  public.record_colleague_referral('c3400000-0000-4000-8000-00000000000a', 1, (select id from colleague where key = 'renata'), 'familia', 'city') ->> 'code',
  'referred', 'the backend refers a colleague of the area in a conversation it holds'
);
select is(
  public.record_colleague_referral('c3400000-0000-4000-8000-00000000000a', 1, (select id from colleague where key = 'tiago'), 'familia', 'first') ->> 'code',
  'already', 'once per conversation and area'
);
select is(
  (select array[colleague_name, colleague_oab, chosen_by] from public.firm_referrals where conversation_id = 'c3400000-0000-4000-8000-00000000000a'),
  array['Renata Lins', 'OAB/GO 99101', 'city'], 'keeping what was said and why this colleague'
);
select is(
  public.record_colleague_referral('c3400000-0000-4000-8000-00000000000b', 1, (select id from colleague where key = 'tiago'), 'familia', 'first') ->> 'code',
  'not_referable', 'never a colleague of another firm'
);
select is(
  public.record_conversation_route('c3400000-0000-4000-8000-00000000000a', 1, '{}', 'referred', 'Família') ->> 'code',
  'kept', 'the way ''referred'' is a way of the routing'
);

reset role;

-- ---------- The subject's reading ----------

select is(
  (select count(*)::integer from public.prompt_versions where task = 'atendimento.assunto' and is_active),
  1, 'one version of the subject''s reading in force'
);
select ok(
  (select output_schema #> '{properties,cidade}' is not null and output_schema #> '{properties,vaga}' is not null
          and not ((output_schema -> 'required') ? 'cidade')
   from public.prompt_versions where task = 'atendimento.assunto' and is_active),
  'it reads the city the person said, never required, and still the vacancy'
);

-- ---------- The conversation's messages ----------

select is(
  (select array_agg(key order by position) from public.one_messages where stage = 'first_contact'),
  array['greeting', 'ask_summary', 'colleague_referral', 'not_attended', 'vacancy_received', 'vacancy_which'],
  'the first contact''s messages, the referral before the refusal with no colleague'
);
select is(
  (select array[(select count(*) from public.one_messages where stage = 'case_opens'), (select count(*) from public.one_messages where stage = 'fees_doubts')]::integer[]),
  array[5, 2], 'and the other two groups'
);

select * from finish();
rollback;
