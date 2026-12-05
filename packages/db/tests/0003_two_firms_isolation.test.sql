begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

-- ============================================================
-- Two firms in one database never see each other (every migration).
--
-- The check is made from the catalog, so a table added later is covered
-- without anybody remembering this file:
--   * every table that carries `org_id` must have a row of BOTH firms in the
--     fixture below (the first assertion fails when a new one has none);
--   * a person of one firm reads zero rows of the other, in every such table;
--   * what a person reads of their OWN firm is an explicit list, per role.
-- Then the same for the tables keyed by person, for direct writes, and for
-- every function that takes the firm as an argument.
--
-- Every person, firm and number here is invented.
-- ============================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('a1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'ana@souza.invalid', '', now(), '{}', '{"display_name":"Ana Souza"}', now(), now()),
  ('a1000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'bruno@souza.invalid', '', now(), '{}', '{"display_name":"Bruno Lima"}', now(), now()),
  ('a1000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'davi@rocha.invalid', '', now(), '{}', '{"display_name":"Davi Rocha"}', now(), now()),
  ('a1000000-0000-4000-8000-000000000009', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'operador@one.invalid', '', now(), '{}', '{"display_name":"Operador"}', now(), now());

update public.profiles set is_superadmin = true where id = 'a1000000-0000-4000-8000-000000000009';

-- Firm A: Ana (owner) and Bruno (a plain member). Firm B: Davi (owner).
insert into public.organizations (id, name, slug, created_by) values
  ('b1000000-0000-4000-8000-00000000000a', 'Souza Advogados', 'souza-advogados', 'a1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-00000000000b', 'Rocha Advocacia', 'rocha-advocacia', 'a1000000-0000-4000-8000-000000000004');

insert into public.memberships (org_id, user_id, role, firm_function) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'owner', 'socio'),
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000002', 'member', 'advogado'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'owner', 'socio');

-- One row of each firm in every table that carries the firm. (subscriptions
-- came with the firm: the floor plan follows every new one.)
insert into public.ai_spend (org_id, feature, provider, model) values
  ('b1000000-0000-4000-8000-00000000000a', 'other', 'anthropic', 'modelo-de-teste'),
  ('b1000000-0000-4000-8000-00000000000b', 'other', 'anthropic', 'modelo-de-teste');
insert into public.audit_events (org_id, actor_id, action) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'teste.evento'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'teste.evento');
insert into public.billing_operations (org_id, actor_id, kind, idempotency_key, status) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'checkout', gen_random_uuid(), 'completed'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'checkout', gen_random_uuid(), 'completed');
insert into public.consent_acceptances (term_id, org_id, user_id)
select t.id, m.org_id, m.user_id
from public.consent_terms t cross join public.memberships m
where t.slug = 'newsletter';
insert into public.entitlement_grants (org_id, kind, limits, source, note) values
  ('b1000000-0000-4000-8000-00000000000a', 'comp', '{"assentos_max": 5}', 'admin', 'teste'),
  ('b1000000-0000-4000-8000-00000000000b', 'comp', '{"assentos_max": 5}', 'admin', 'teste');
insert into public.firm_invitations (org_id, email, firm_function, token_hash, expires_at) values
  ('b1000000-0000-4000-8000-00000000000a', 'convite@souza.invalid', 'advogado', repeat('a', 64), now() + interval '7 days'),
  ('b1000000-0000-4000-8000-00000000000b', 'convite@rocha.invalid', 'advogado', repeat('b', 64), now() + interval '7 days');
insert into public.invoices (org_id, provider, provider_invoice_id, amount_cents, status, paid_at) values
  ('b1000000-0000-4000-8000-00000000000a', 'asaas', 'pay_teste_a', 1000, 'paid', now()),
  ('b1000000-0000-4000-8000-00000000000b', 'asaas', 'pay_teste_b', 2000, 'paid', now());
insert into public.meta_attribution (org_id) values
  ('b1000000-0000-4000-8000-00000000000a'), ('b1000000-0000-4000-8000-00000000000b');
insert into public.onboarding_state (user_id, org_id, flow) values
  ('a1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-00000000000a', 'firma'),
  ('a1000000-0000-4000-8000-000000000004', 'b1000000-0000-4000-8000-00000000000b', 'firma');
insert into public.product_events (org_id, actor_id, event_name) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'firm.created'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'firm.created');
insert into public.purchase_attributions (org_id, invoice_key, amount_cents, currency, paid_at) values
  ('b1000000-0000-4000-8000-00000000000a', 'asaas:pay_teste_a', 1000, 'BRL', now()),
  ('b1000000-0000-4000-8000-00000000000b', 'asaas:pay_teste_b', 2000, 'BRL', now());
insert into public.signup_attribution (org_id, origem) values
  ('b1000000-0000-4000-8000-00000000000a', 'teste'), ('b1000000-0000-4000-8000-00000000000b', 'teste');
insert into public.ai_runs (id, org_id, task, prompt_version_id, provider, model, input_hash, status, output, finished_at)
select firm.run_id, firm.org_id, 'plataforma.verificacao', version.id, version.provider, version.model,
       repeat('a', 64), 'succeeded', '{"resposta": "teste"}'::jsonb, now()
from (values
  ('c1000000-0000-4000-8000-00000000000a'::uuid, 'b1000000-0000-4000-8000-00000000000a'::uuid),
  ('c1000000-0000-4000-8000-00000000000b'::uuid, 'b1000000-0000-4000-8000-00000000000b'::uuid)
) as firm (run_id, org_id)
cross join (
  select id, provider, model from public.prompt_versions where task = 'plataforma.verificacao' and is_active
) as version;
insert into public.approvals (org_id, run_id, task, approver_functions) values
  ('b1000000-0000-4000-8000-00000000000a', 'c1000000-0000-4000-8000-00000000000a', 'plataforma.verificacao', array['socio', 'advogado']::public.firm_function[]),
  ('b1000000-0000-4000-8000-00000000000b', 'c1000000-0000-4000-8000-00000000000b', 'plataforma.verificacao', array['socio', 'advogado']::public.firm_function[]);
insert into public.connections (id, org_id, provider, external_id, label, status) values
  ('d1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'whatsapp', 'waba-a', 'WhatsApp A', 'connected'),
  ('d1000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'whatsapp', 'waba-b', 'WhatsApp B', 'connected');
insert into public.connection_secrets (connection_id, org_id, key_version, iv, ciphertext, auth_tag) values
  ('d1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 1, 'AAAAAAAAAAAAAAAA', 'c2VncmVkbw==', 'AAAAAAAAAAAAAAAAAAAAAA=='),
  ('d1000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 1, 'BBBBBBBBBBBBBBBB', 'c2VncmVkbw==', 'BBBBBBBBBBBBBBBBBBBBBA==');
insert into public.files (id, org_id, purpose, storage_path, name, declared_mime, declared_bytes, status, sha256, bytes, detected_mime, expires_at, confirmed_at) values
  ('e1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'issued', 'org/b1000000-0000-4000-8000-00000000000a/issued/e1000000-0000-4000-8000-00000000000a',
   'documento-a.pdf', 'application/pdf', 100, 'stored', repeat('a', 64), 100, 'application/pdf', now() + interval '1 hour', now()),
  ('e1000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'issued', 'org/b1000000-0000-4000-8000-00000000000b/issued/e1000000-0000-4000-8000-00000000000b',
   'documento-b.pdf', 'application/pdf', 100, 'stored', repeat('b', 64), 100, 'application/pdf', now() + interval '1 hour', now());
insert into public.issued_documents (org_id, kind, title, status, verify_code, file_id, content_hash, idempotency_key, issued_at) values
  ('b1000000-0000-4000-8000-00000000000a', 'procuracao', 'Documento A', 'issued', 'ABCDEFGHJKMN', 'e1000000-0000-4000-8000-00000000000a', repeat('a', 64), 'teste-chave-a', now()),
  ('b1000000-0000-4000-8000-00000000000b', 'procuracao', 'Documento B', 'issued', 'BCDEFGHJKMNP', 'e1000000-0000-4000-8000-00000000000b', repeat('b', 64), 'teste-chave-b', now());
insert into public.wa_numbers (id, org_id, connection_id, provider, phone_number_id, waba_id, display_phone_number) values
  ('f1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'd1000000-0000-4000-8000-00000000000a', 'simulator', 'sim-iso-a', 'waba-a', '5562900000001'),
  ('f1000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'd1000000-0000-4000-8000-00000000000b', 'simulator', 'sim-iso-b', 'waba-b', '5562900000002');
insert into public.wa_contacts (number_id, org_id, contact_wa_id, saved_name) values
  ('f1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', '5562999990001', 'Contato A'),
  ('f1000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', '5562999990002', 'Contato B');
insert into public.wa_conversations (id, org_id, number_id, contact_wa_id) values
  ('f2000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'f1000000-0000-4000-8000-00000000000a', '5562999990001'),
  ('f2000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'f1000000-0000-4000-8000-00000000000b', '5562999990002');
insert into public.wa_messages (org_id, conversation_id, number_id, direction, kind, body, status) values
  ('b1000000-0000-4000-8000-00000000000a', 'f2000000-0000-4000-8000-00000000000a', 'f1000000-0000-4000-8000-00000000000a', 'in', 'text', 'teste', 'received'),
  ('b1000000-0000-4000-8000-00000000000b', 'f2000000-0000-4000-8000-00000000000b', 'f1000000-0000-4000-8000-00000000000b', 'in', 'text', 'teste', 'received');
insert into public.wa_conversation_events (org_id, conversation_id, kind, actor_type) values
  ('b1000000-0000-4000-8000-00000000000a', 'f2000000-0000-4000-8000-00000000000a', 'link_sent', 'system'),
  ('b1000000-0000-4000-8000-00000000000b', 'f2000000-0000-4000-8000-00000000000b', 'link_sent', 'system');
insert into public.wa_templates (org_id, waba_id, name, category, status, body) values
  ('b1000000-0000-4000-8000-00000000000a', 'waba-a', 'modelo_teste', 'utility', 'approved', 'Texto do modelo.'),
  ('b1000000-0000-4000-8000-00000000000b', 'waba-b', 'modelo_teste', 'utility', 'approved', 'Texto do modelo.');
insert into public.wa_optouts (org_id, contact_wa_id, source) values
  ('b1000000-0000-4000-8000-00000000000a', '5562999990009', 'manual'),
  ('b1000000-0000-4000-8000-00000000000b', '5562999990008', 'manual');
insert into public.people (id, org_id, full_name) values
  ('a2000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'Cliente Teste A'),
  ('a2000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'Cliente Teste B');
insert into public.cases (id, org_id, seq, incident) values
  ('a3000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 1, 'delay'),
  ('a3000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 1, 'cancellation');
insert into public.case_parties (id, org_id, case_id, person_id, role) values
  ('a4000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a2000000-0000-4000-8000-00000000000a', 'claimant'),
  ('a4000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a2000000-0000-4000-8000-00000000000b', 'claimant');
insert into public.flight_segments (org_id, case_id, flight_number, origin_iata, destination_iata) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'G31234', 'GYN', 'GRU'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'AD4512', 'VCP', 'REC');
insert into public.proceedings (id, org_id, case_id, kind, court) values
  ('a5000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'juizado', 'TJGO'),
  ('a5000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'juizado', 'TJSP');
insert into public.proceeding_parties (proceeding_id, party_id, org_id) values
  ('a5000000-0000-4000-8000-00000000000a', 'a4000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a'),
  ('a5000000-0000-4000-8000-00000000000b', 'a4000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b');
insert into public.proceeding_lawyers (proceeding_id, user_id, org_id) values
  ('a5000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-00000000000a'),
  ('a5000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'b1000000-0000-4000-8000-00000000000b');
insert into public.case_events (org_id, case_id, kind, actor_type) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'created', 'person'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'created', 'person');
insert into public.client_links (id, org_id, case_id, person_id, token_hash, expires_at) values
  ('a6000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a2000000-0000-4000-8000-00000000000a', repeat('1', 64), now() + interval '30 days'),
  ('a6000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a2000000-0000-4000-8000-00000000000b', repeat('2', 64), now() + interval '30 days');
insert into public.files (id, org_id, purpose, storage_path, name, declared_mime, declared_bytes, status, sha256, bytes, detected_mime, expires_at, confirmed_at) values
  ('e2000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'client', 'org/b1000000-0000-4000-8000-00000000000a/client/e2000000-0000-4000-8000-00000000000a',
   'identidade-a.pdf', 'application/pdf', 100, 'stored', repeat('c', 64), 100, 'application/pdf', now() + interval '1 hour', now()),
  ('e2000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'client', 'org/b1000000-0000-4000-8000-00000000000b/client/e2000000-0000-4000-8000-00000000000b',
   'identidade-b.pdf', 'application/pdf', 100, 'stored', repeat('d', 64), 100, 'application/pdf', now() + interval '1 hour', now());
insert into public.case_documents (org_id, case_id, file_id, kind, source, status) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'e2000000-0000-4000-8000-00000000000a', 'identity', 'client', 'received'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'e2000000-0000-4000-8000-00000000000b', 'identity', 'client', 'received');
insert into public.files (id, org_id, purpose, storage_path, name, declared_mime, declared_bytes, status, sha256, bytes, detected_mime, expires_at, confirmed_at) values
  ('e3000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'upload', 'org/b1000000-0000-4000-8000-00000000000a/upload/e3000000-0000-4000-8000-00000000000a',
   'procuracao-a.pdf', 'application/pdf', 100, 'stored', repeat('e', 64), 100, 'application/pdf', now() + interval '1 hour', now()),
  ('e3000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'upload', 'org/b1000000-0000-4000-8000-00000000000b/upload/e3000000-0000-4000-8000-00000000000b',
   'procuracao-b.pdf', 'application/pdf', 100, 'stored', repeat('f', 64), 100, 'application/pdf', now() + interval '1 hour', now());
insert into public.case_documents (id, org_id, case_id, file_id, kind, source, status) values
  ('a7000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'e3000000-0000-4000-8000-00000000000a', 'power_of_attorney', 'firm', 'received'),
  ('a7000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'e3000000-0000-4000-8000-00000000000b', 'power_of_attorney', 'firm', 'received');
insert into public.signature_envelopes (org_id, case_id, document_id, method, status, signers) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a7000000-0000-4000-8000-00000000000a', 'govbr', 'pending',
   '[{"position": 1, "person_id": "a2000000-0000-4000-8000-00000000000a", "name": "Cliente Teste A"}]'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a7000000-0000-4000-8000-00000000000b', 'govbr', 'pending',
   '[{"position": 1, "person_id": "a2000000-0000-4000-8000-00000000000b", "name": "Cliente Teste B"}]');
insert into public.client_consents (org_id, case_id, person_id, term_id, term_slug, term_version, term_title)
select f.org_id, f.case_id, f.person_id, t.id, t.slug, t.version, t.title
from (select * from public.consent_terms where slug = 'newsletter' limit 1) as t
cross join (values
  ('b1000000-0000-4000-8000-00000000000a'::uuid, 'a3000000-0000-4000-8000-00000000000a'::uuid, 'a2000000-0000-4000-8000-00000000000a'::uuid),
  ('b1000000-0000-4000-8000-00000000000b'::uuid, 'a3000000-0000-4000-8000-00000000000b'::uuid, 'a2000000-0000-4000-8000-00000000000b'::uuid)
) as f (org_id, case_id, person_id);
insert into public.case_weather (org_id, case_id, icao, observed_at, raw) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'SBGO', now(), 'METAR SBGO 201000Z 09008KT 9999 SCT030 27/18 Q1016'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'SBGR', now(), 'METAR SBGR 201000Z 15006KT 9999 FEW020 20/14 Q1020');
insert into public.case_statements (org_id, case_id, source, transcript) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'firm', 'O voo da cliente do escritório A atrasou seis horas.'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'firm', 'O voo do cliente do escritório B foi cancelado.');
insert into public.case_interviews (id, org_id, case_id) values
  ('a3900000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a'),
  ('a3900000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b');
insert into public.case_interview_answers (org_id, interview_id, case_id, question, status, answer, source) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3900000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'aviso_local', 'answered', 'Já estava no aeroporto.', 'chat'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3900000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'aviso_local', 'answered', 'Soube pelo aplicativo.', 'chat');
insert into public.admin_complaints (org_id, case_id, channel) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'anac_passageiro'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'consumidor_gov');
insert into public.proceedings (id, org_id, case_id, kind, court, system) values
  ('a8000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'juizado', 'TJGO', 'projudi'),
  ('a8000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'juizado', 'TJGO', 'projudi');
insert into public.filing_packages (id, org_id, case_id, proceeding_id, court, system, kind, status, petition_document_id) values
  ('a9000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a8000000-0000-4000-8000-00000000000a', 'TJGO', 'projudi', 'juizado', 'filed', 'a7000000-0000-4000-8000-00000000000a'),
  ('a9000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a8000000-0000-4000-8000-00000000000b', 'TJGO', 'projudi', 'juizado', 'filed', 'a7000000-0000-4000-8000-00000000000b');
insert into public.filing_package_items (org_id, package_id, position, name, file_id, document_id, bytes) values
  ('b1000000-0000-4000-8000-00000000000a', 'a9000000-0000-4000-8000-00000000000a', 1, '01-peticao-inicial.pdf', 'e3000000-0000-4000-8000-00000000000a', 'a7000000-0000-4000-8000-00000000000a', 1000),
  ('b1000000-0000-4000-8000-00000000000b', 'a9000000-0000-4000-8000-00000000000b', 1, '01-peticao-inicial.pdf', 'e3000000-0000-4000-8000-00000000000b', 'a7000000-0000-4000-8000-00000000000b', 1000);
insert into public.filing_receipts (org_id, package_id, proceeding_id, file_id, cnj, filed_on) values
  ('b1000000-0000-4000-8000-00000000000a', 'a9000000-0000-4000-8000-00000000000a', 'a8000000-0000-4000-8000-00000000000a', 'e3000000-0000-4000-8000-00000000000a', '50002023920998090051', current_date),
  ('b1000000-0000-4000-8000-00000000000b', 'a9000000-0000-4000-8000-00000000000b', 'a8000000-0000-4000-8000-00000000000b', 'e3000000-0000-4000-8000-00000000000b', '50003037620998090051', current_date);
insert into public.filing_submissions (org_id, case_id, proceeding_id, package_id, channel, status, protocol) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a8000000-0000-4000-8000-00000000000a', 'a9000000-0000-4000-8000-00000000000a', 'test_court', 'filed', 'TESTE-A'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a8000000-0000-4000-8000-00000000000b', 'a9000000-0000-4000-8000-00000000000b', 'test_court', 'filed', 'TESTE-B');
-- A reminder to a lawyer of a package that waits to be filed (0269), skipped where they have no WhatsApp.
insert into public.filing_waits_reminders (org_id, package_id, user_id, round, status, reason) values
  ('b1000000-0000-4000-8000-00000000000a', 'a9000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 1, 'skipped', 'no_phone'),
  ('b1000000-0000-4000-8000-00000000000b', 'a9000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 1, 'skipped', 'no_phone');
-- How each firm files on the courts' screens (0263): its way, a lawyer's way and an extension being linked; and a
-- batch with the code a court asked and the opening of a login (0264).
insert into public.firm_filing_ways (org_id, way) values
  ('b1000000-0000-4000-8000-00000000000a', 'hand'),
  ('b1000000-0000-4000-8000-00000000000b', 'hand');
insert into public.lawyer_filing_ways (org_id, user_id, system_key, way) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'eproc-tjsp', 'hand'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'eproc-tjsp', 'hand');
insert into public.extension_links (org_id, user_id, code_hash, code_expires_at) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', repeat('a', 64), now() + interval '10 minutes'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', repeat('b', 64), now() + interval '10 minutes');
insert into public.filing_batches (id, org_id, person_id, system_key, way, status) values
  ('f2640000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'eproc-tjsp', 'extension', 'done'),
  ('f2640000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'eproc-tjsp', 'extension', 'done');
insert into public.filing_batch_codes (batch_id, org_id, key_version, iv, ciphertext, auth_tag, expires_at) values
  ('f2640000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 1, 'AAAAAAAAAAAAAAAA', 'MTIzNDU2', 'AAAAAAAAAAAAAAAAAAAAAA==', now() + interval '2 minutes'),
  ('f2640000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 1, 'AAAAAAAAAAAAAAAA', 'MTIzNDU2', 'AAAAAAAAAAAAAAAAAAAAAA==', now() + interval '2 minutes');
-- A stop of a batch told to its lawyer (0284), skipped where they have no WhatsApp.
insert into public.filing_batch_notices (org_id, batch_id, kind, subject, user_id, status, reason) values
  ('b1000000-0000-4000-8000-00000000000a', 'f2640000-0000-4000-8000-00000000000a', 'stopped', 'f2640000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'skipped', 'no_phone'),
  ('b1000000-0000-4000-8000-00000000000b', 'f2640000-0000-4000-8000-00000000000b', 'stopped', 'f2640000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'skipped', 'no_phone');
-- ONE's ask of a lawyer's access at a court's screen (0304), skipped where they have no WhatsApp.
insert into public.filing_access_asks (org_id, case_id, proceeding_id, system_key, user_id, status, reason) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a8000000-0000-4000-8000-00000000000a', 'projudi-tjgo', 'a1000000-0000-4000-8000-000000000001', 'skipped', 'no_phone'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a8000000-0000-4000-8000-00000000000b', 'projudi-tjgo', 'a1000000-0000-4000-8000-000000000004', 'skipped', 'no_phone');
-- A lookup of a filing in the court's system by a lawyer's extension (0314), ended as not found.
insert into public.filing_lookups (org_id, submission_id, person_id, system_key, status, finished_at)
select s.org_id, s.id,
       case when s.org_id = 'b1000000-0000-4000-8000-00000000000a' then 'a1000000-0000-4000-8000-000000000001'::uuid
            else 'a1000000-0000-4000-8000-000000000004'::uuid end,
       'eproc-tjsp', 'not_found', now()
from public.filing_submissions s
where s.package_id in ('a9000000-0000-4000-8000-00000000000a', 'a9000000-0000-4000-8000-00000000000b');
-- ONE's word to a lawyer that a filing of theirs waits for a lookup (0317), skipped where they have no WhatsApp.
insert into public.filing_lookup_asks (org_id, submission_id, case_id, system_key, user_id, status, reason)
select s.org_id, s.id, s.case_id, 'eproc-tjsp',
       case when s.org_id = 'b1000000-0000-4000-8000-00000000000a' then 'a1000000-0000-4000-8000-000000000001'::uuid
            else 'a1000000-0000-4000-8000-000000000004'::uuid end,
       'skipped', 'no_phone'
from public.filing_submissions s
where s.package_id in ('a9000000-0000-4000-8000-00000000000a', 'a9000000-0000-4000-8000-00000000000b');
-- A lawsuit of the DJEN ONE reads to open its case (0287).
insert into public.djen_case_reads (org_id, cnj) values
  ('b1000000-0000-4000-8000-00000000000a', '28710091020998090051'),
  ('b1000000-0000-4000-8000-00000000000b', '28710091020998090051');
-- The history of a lawsuit filed before its case was in ONE, owed to the DJEN's reading (0286).
insert into public.proceeding_history_reads (org_id, proceeding_id, case_id) values
  ('b1000000-0000-4000-8000-00000000000a', 'a5000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a'),
  ('b1000000-0000-4000-8000-00000000000b', 'a5000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b');
insert into public.court_login_uses (org_id, person_id, batch_id, system_key) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'f2640000-0000-4000-8000-00000000000a', 'eproc-tjsp'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'f2640000-0000-4000-8000-00000000000b', 'eproc-tjsp');
insert into public.proceeding_tracking (org_id, case_id, proceeding_id, cnj, source, status) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a8000000-0000-4000-8000-00000000000a', '50002023920998090051', 'projudi', 'tracked'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a8000000-0000-4000-8000-00000000000b', '50003037620998090051', 'projudi', 'tracked');
insert into public.import_batches (id, org_id, file_name) values
  ('aa000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'carteira-a.xlsx'),
  ('aa000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'carteira-b.xlsx');
insert into public.import_rows (org_id, batch_id, row_number, cnj) values
  ('b1000000-0000-4000-8000-00000000000a', 'aa000000-0000-4000-8000-00000000000a', 2, '50002023920998090051'),
  ('b1000000-0000-4000-8000-00000000000b', 'aa000000-0000-4000-8000-00000000000b', 2, '50003037620998090051');
insert into public.movements (org_id, case_id, proceeding_id, source, source_id, occurred_at, title) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a8000000-0000-4000-8000-00000000000a', 'projudi', '900000001', now(), 'Processo Distribuído'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a8000000-0000-4000-8000-00000000000b', 'projudi', '900000002', now(), 'Processo Distribuído');
insert into public.certificate_inventory (org_id, user_id, system, kind) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'projudi', 'a3_token'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'projudi', 'a1');
insert into public.deadlines (org_id, cnj, court, case_id, proceeding_id, title, trigger, trigger_on, days, counting) values
  ('b1000000-0000-4000-8000-00000000000a', '50002023920998090051', 'TJGO', 'a3000000-0000-4000-8000-00000000000a',
   'a8000000-0000-4000-8000-00000000000a', 'Manifestação sobre documentos', 'day', current_date, 15, 'business'),
  ('b1000000-0000-4000-8000-00000000000b', '50003037620998090051', 'TJGO', 'a3000000-0000-4000-8000-00000000000b',
   'a8000000-0000-4000-8000-00000000000b', 'Recurso inominado', 'day', current_date, 10, 'business');
insert into public.hearings (org_id, case_id, proceeding_id, kind, starts_at, time_zone, mode) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a8000000-0000-4000-8000-00000000000a',
   'conciliacao', now() + interval '20 days', 'America/Sao_Paulo', 'videoconferencia'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a8000000-0000-4000-8000-00000000000b',
   'una', now() + interval '30 days', 'America/Sao_Paulo', 'presencial');
-- The brief of each hearing and what who went reported of it (0187), and the value each firm settles for.
insert into public.hearing_briefs (org_id, case_id, hearing_id, body)
select h.org_id, h.case_id, h.id, 'Resumo de teste para a audiência.' from public.hearings h
where h.org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b');
insert into public.hearing_reports (org_id, case_id, hearing_id, result)
select h.org_id, h.case_id, h.id, 'nao_sei' from public.hearings h
where h.org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b');
insert into public.hearing_staff_messages (org_id, hearing_id, kind, status, reason)
select h.org_id, h.id, 'hearing_result', 'skipped', 'no_phone' from public.hearings h
where h.org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b');
-- Each firm's own words of a message of ONE's (0191).
insert into public.firm_message_texts (org_id, key, version, body) values
  ('b1000000-0000-4000-8000-00000000000a', 'declined', 1, 'Tudo bem, {nome}. Volte quando quiser.'),
  ('b1000000-0000-4000-8000-00000000000b', 'declined', 1, 'Tudo bem, {nome}. Volte quando quiser.');
-- Each firm's attendee from outside (0251).
insert into public.hearing_contacts (org_id, name, phone) values
  ('b1000000-0000-4000-8000-00000000000a', 'Rui Teste', '5500977770001'),
  ('b1000000-0000-4000-8000-00000000000b', 'Rui Teste', '5500977770002');
insert into public.firm_settlement_floors (org_id, incident, cents) values
  ('b1000000-0000-4000-8000-00000000000a', 'delay', 300000),
  ('b1000000-0000-4000-8000-00000000000b', 'delay', 300000);
insert into public.firm_calendars (org_id, connection_id, calendar_id, name) values
  ('b1000000-0000-4000-8000-00000000000a', 'd1000000-0000-4000-8000-00000000000a', 'agenda-a@group.calendar.invalid', 'Audiências A'),
  ('b1000000-0000-4000-8000-00000000000b', 'd1000000-0000-4000-8000-00000000000b', 'agenda-b@group.calendar.invalid', 'Audiências B');
-- The backend's own list of events to take out: no session reads it, of either firm.
insert into public.hearing_event_removals (hearing_id, org_id, calendar_id) values
  ('a9100000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'agenda-a@group.calendar.invalid'),
  ('a9100000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'agenda-b@group.calendar.invalid');
insert into public.firm_notice_kinds (org_id, kind) values
  ('b1000000-0000-4000-8000-00000000000a', 'hearing_reminder'),
  ('b1000000-0000-4000-8000-00000000000b', 'hearing_reminder');
-- A partner of each firm (0069): the firm reads that it has the partnership, and who manages it the invitations it
-- sent; never the partner's people.
insert into public.partners (id, name) values
  ('f3000000-0000-4000-8000-00000000000a', 'Viagens Sol'),
  ('f3000000-0000-4000-8000-00000000000b', 'Turismo Mar');
insert into public.partner_links (id, partner_id, org_id, module_key) values
  ('f4000000-0000-4000-8000-00000000000a', 'f3000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'direito-do-passageiro'),
  ('f4000000-0000-4000-8000-00000000000b', 'f3000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'direito-do-passageiro');
insert into public.partner_invitations (org_id, module_key, partner_name, email, role, token_hash, expires_at) values
  ('b1000000-0000-4000-8000-00000000000a', 'direito-do-passageiro', 'Viagens Lua', 'lua@viagens.invalid', 'owner', repeat('e', 64), now() + interval '7 days'),
  ('b1000000-0000-4000-8000-00000000000b', 'direito-do-passageiro', 'Turismo Rio', 'rio@turismo.invalid', 'owner', repeat('f', 64), now() + interval '7 days');
-- What each agency keeps of its passengers (0070): of the firm the partnership is with, read by the agency's people
-- only. The firm reads none of it until a case is opened from it.
insert into public.pax_travelers (id, partner_id, partnership_id, org_id, full_name) values
  ('f5000000-0000-4000-8000-00000000000a', 'f3000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'Passageira Sol'),
  ('f5000000-0000-4000-8000-00000000000b', 'f3000000-0000-4000-8000-00000000000b', 'f4000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'Passageiro Mar');
insert into public.pax_trips (partner_id, partnership_id, org_id, holder_id) values
  ('f3000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-00000000000a'),
  ('f3000000-0000-4000-8000-00000000000b', 'f4000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'f5000000-0000-4000-8000-00000000000b');
insert into public.files (id, org_id, partner_id, purpose, storage_path, name, declared_mime, declared_bytes, status, sha256, bytes, detected_mime, expires_at, confirmed_at) values
  ('f6000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'f3000000-0000-4000-8000-00000000000a', 'pax_document',
   'org/b1000000-0000-4000-8000-00000000000a/pax_document/f6000000-0000-4000-8000-00000000000a',
   'rg-sol.pdf', 'application/pdf', 100, 'stored', repeat('c', 64), 100, 'application/pdf', now() + interval '1 hour', now()),
  ('f6000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'f3000000-0000-4000-8000-00000000000b', 'pax_document',
   'org/b1000000-0000-4000-8000-00000000000b/pax_document/f6000000-0000-4000-8000-00000000000b',
   'rg-mar.pdf', 'application/pdf', 100, 'stored', repeat('d', 64), 100, 'application/pdf', now() + interval '1 hour', now());
insert into public.pax_documents (partner_id, org_id, traveler_id, kind, file_id, source, reading) values
  ('f3000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-00000000000a', 'identity', 'f6000000-0000-4000-8000-00000000000a', 'partner', 'pending'),
  ('f3000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'f5000000-0000-4000-8000-00000000000b', 'identity', 'f6000000-0000-4000-8000-00000000000b', 'partner', 'pending');
insert into public.pax_confirm_links (partner_id, partnership_id, org_id, holder_id, token_hash, expires_at) values
  ('f3000000-0000-4000-8000-00000000000a', 'f4000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-00000000000a', repeat('1', 64), now() + interval '30 days'),
  ('f3000000-0000-4000-8000-00000000000b', 'f4000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'f5000000-0000-4000-8000-00000000000b', repeat('2', 64), now() + interval '30 days');
insert into public.pax_consents (partner_id, org_id, traveler_id, given_by, wording, answer) values
  ('f3000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-00000000000a',
   'Concordo que a agência envie meus dados ao escritório.', 'agreed'),
  ('f3000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'f5000000-0000-4000-8000-00000000000b', 'f5000000-0000-4000-8000-00000000000b',
   'Concordo que a agência envie meus dados ao escritório.', 'agreed');
insert into public.notice_optins (person_id, org_id, phone, source, wording) values
  ('a2000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', '5562999990001', 'client',
   'Quero receber os avisos do meu processo.'),
  ('a2000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', '5562999990002', 'client',
   'Quero receber os avisos do meu processo.');
insert into public.notice_stops (person_id, org_id, source) values
  ('a2000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'client'),
  ('a2000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'client');
insert into public.client_notices (org_id, case_id, person_id, phone, kind, occurrence, params, message_id)
select m.org_id, c.id, p.id, '5500999990001', 'payment_alert', 'p:teste', '[]'::jsonb, m.id
from public.wa_messages m
join public.cases c on c.org_id = m.org_id
join public.people p on p.org_id = m.org_id
where m.org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b');
insert into public.civil_court_answers (org_id, case_id, party_id, person_id, accepted, wording, version, source) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a4000000-0000-4000-8000-00000000000a',
   'a2000000-0000-4000-8000-00000000000a', true, 'Aceito que a minha ação seja proposta na vara cível, com custas.', 1, 'client'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a4000000-0000-4000-8000-00000000000b',
   'a2000000-0000-4000-8000-00000000000b', false, 'Aceito que a minha ação seja proposta na vara cível, com custas.', 1, 'client');
-- A closing goal of each firm (0113).
insert into public.closing_goals (org_id, starts_on, ends_on, target) values
  ('b1000000-0000-4000-8000-00000000000a', date '2026-11-01', date '2026-11-30', 10),
  ('b1000000-0000-4000-8000-00000000000b', date '2026-11-01', date '2026-11-30', 20);
-- A declaration of residence each firm owes for a bill in somebody else's name (0123).
insert into public.residence_declarations (org_id, case_id, person_id, document_id, holder_name, holder_read)
select d.org_id, d.case_id, cp.person_id, d.id, 'Joana Teste', 'JOANA TESTE'
from public.case_documents d join public.case_parties cp on cp.case_id = d.case_id
where d.org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b')
  and d.id = (select x.id from public.case_documents x where x.org_id = d.org_id order by x.created_at, x.id limit 1)
  and cp.id = (select y.id from public.case_parties y where y.case_id = d.case_id order by y.created_at, y.id limit 1);
-- A claimant's word on free justice of each firm (0125).
insert into public.free_justice_answers (org_id, case_id, party_id, person_id, asks, source)
select cp.org_id, cp.case_id, cp.id, cp.person_id, true, 'client'
from public.case_parties cp
where cp.org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b')
  and cp.id = (select y.id from public.case_parties y where y.org_id = cp.org_id order by y.created_at, y.id limit 1);
-- The books of each firm (0126): an account, a category, a cost centre, an entry, a statement with its line, a rule,
-- and what one person reads of them.
insert into public.finance_accounts (id, org_id, kind, name) values
  ('f9000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'bank', 'Conta de A'),
  ('f9000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'bank', 'Conta de B');
insert into public.finance_categories (id, org_id, kind, name) values
  ('f9100000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'expense', 'Despesa de A'),
  ('f9100000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'expense', 'Despesa de B');
insert into public.finance_cost_centers (org_id, name) values
  ('b1000000-0000-4000-8000-00000000000a', 'Centro de A'),
  ('b1000000-0000-4000-8000-00000000000b', 'Centro de B');
insert into public.finance_statements (id, org_id, account_id, file_name, file_sha256) values
  ('f9200000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'f9000000-0000-4000-8000-00000000000a', 'a.ofx', repeat('a', 64)),
  ('f9200000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'f9000000-0000-4000-8000-00000000000b', 'b.ofx', repeat('b', 64));
insert into public.finance_statement_lines (org_id, account_id, statement_id, posted_on, cents, memo, line_key) values
  ('b1000000-0000-4000-8000-00000000000a', 'f9000000-0000-4000-8000-00000000000a', 'f9200000-0000-4000-8000-00000000000a', date '2026-11-01', -100, 'A', 'a'),
  ('b1000000-0000-4000-8000-00000000000b', 'f9000000-0000-4000-8000-00000000000b', 'f9200000-0000-4000-8000-00000000000b', date '2026-11-01', -100, 'B', 'b');
insert into public.finance_entries (org_id, account_id, kind, cents, category_id, occurred_on, competence_on) values
  ('b1000000-0000-4000-8000-00000000000a', 'f9000000-0000-4000-8000-00000000000a', 'expense', -100, 'f9100000-0000-4000-8000-00000000000a', date '2026-11-01', date '2026-11-01'),
  ('b1000000-0000-4000-8000-00000000000b', 'f9000000-0000-4000-8000-00000000000b', 'expense', -100, 'f9100000-0000-4000-8000-00000000000b', date '2026-11-01', date '2026-11-01');
insert into public.finance_rules (org_id, words, direction, kind, category_id) values
  ('b1000000-0000-4000-8000-00000000000a', 'energia', 'out', 'expense', 'f9100000-0000-4000-8000-00000000000a'),
  ('b1000000-0000-4000-8000-00000000000b', 'energia', 'out', 'expense', 'f9100000-0000-4000-8000-00000000000b');
insert into public.finance_access (org_id, user_id, level) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000002', 'costs'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'configure');
-- A bill and its payment of each firm (0129).
insert into public.finance_bills (id, org_id, direction, category_id, cents, due_on, competence_on) values
  ('f9300000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'pay', 'f9100000-0000-4000-8000-00000000000a', 100, date '2026-11-01', date '2026-11-01'),
  ('f9300000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'pay', 'f9100000-0000-4000-8000-00000000000b', 100, date '2026-11-01', date '2026-11-01');
-- How each firm's client pays it, and a reminder of a bill of each (0321).
insert into public.firm_payment_info (org_id, pix_kind, pix_key, beneficiary) values
  ('b1000000-0000-4000-8000-00000000000a', 'cnpj', '12345678000190', 'Firma A'),
  ('b1000000-0000-4000-8000-00000000000b', 'cnpj', '12345678000190', 'Firma B');
insert into public.bill_reminders (org_id, bill_id, step, status, reason) values
  ('b1000000-0000-4000-8000-00000000000a', 'f9300000-0000-4000-8000-00000000000a', 'before', 'skipped', 'no_client'),
  ('b1000000-0000-4000-8000-00000000000b', 'f9300000-0000-4000-8000-00000000000b', 'before', 'skipped', 'no_client');
-- A month of each firm's payroll with a line of the accountant's report (0323).
insert into public.payroll_months (id, org_id, month) values
  ('f9324000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', date '2026-11-01'),
  ('f9324000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', date '2026-11-01');
insert into public.payroll_lines (org_id, month_id, report_name, net_cents) values
  ('b1000000-0000-4000-8000-00000000000a', 'f9324000-0000-4000-8000-00000000000a', 'Pessoa de Teste', 100),
  ('b1000000-0000-4000-8000-00000000000b', 'f9324000-0000-4000-8000-00000000000b', 'Pessoa de Teste', 100);
-- A vacancy of each firm with a criterion, its interviewer and a candidate with a mark, a line of history and a comment (0324).
insert into public.vacancies (id, org_id, title, created_by) values
  ('f9324100-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'Vaga de teste', 'a1000000-0000-4000-8000-000000000001'),
  ('f9324100-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'Vaga de teste', 'a1000000-0000-4000-8000-000000000004');
insert into public.vacancy_criteria (id, org_id, vacancy_id, position, text) values
  ('f9324200-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'f9324100-0000-4000-8000-00000000000a', 1, 'OAB ativa'),
  ('f9324200-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'f9324100-0000-4000-8000-00000000000b', 1, 'OAB ativa');
insert into public.vacancy_interviewers (org_id, vacancy_id, user_id) values
  ('b1000000-0000-4000-8000-00000000000a', 'f9324100-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-00000000000b', 'f9324100-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004');
insert into public.candidates (id, org_id, vacancy_id, name, source) values
  ('f9324300-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'f9324100-0000-4000-8000-00000000000a', 'Pessoa de Teste', 'manual'),
  ('f9324300-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'f9324100-0000-4000-8000-00000000000b', 'Pessoa de Teste', 'manual');
insert into public.candidate_marks (org_id, candidate_id, criterion_id, state) values
  ('b1000000-0000-4000-8000-00000000000a', 'f9324300-0000-4000-8000-00000000000a', 'f9324200-0000-4000-8000-00000000000a', 'met'),
  ('b1000000-0000-4000-8000-00000000000b', 'f9324300-0000-4000-8000-00000000000b', 'f9324200-0000-4000-8000-00000000000b', 'met');
insert into public.candidate_events (org_id, candidate_id, kind) values
  ('b1000000-0000-4000-8000-00000000000a', 'f9324300-0000-4000-8000-00000000000a', 'added'),
  ('b1000000-0000-4000-8000-00000000000b', 'f9324300-0000-4000-8000-00000000000b', 'added');
insert into public.candidate_comments (org_id, candidate_id, body) values
  ('b1000000-0000-4000-8000-00000000000a', 'f9324300-0000-4000-8000-00000000000a', 'Comentário de teste.'),
  ('b1000000-0000-4000-8000-00000000000b', 'f9324300-0000-4000-8000-00000000000b', 'Comentário de teste.');
insert into public.finance_bill_payments (org_id, bill_id, entry_id, paid_on, base_cents)
select e.org_id, case when e.org_id = 'b1000000-0000-4000-8000-00000000000a' then 'f9300000-0000-4000-8000-00000000000a'::uuid
                      else 'f9300000-0000-4000-8000-00000000000b'::uuid end, e.id, date '2026-11-01', 100
from public.finance_entries e
where e.org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b');
-- A fact of each firm's lawsuit (0130).
insert into public.lawsuit_facts (org_id, case_id, proceeding_id, kind, result, happened_on, source) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a5000000-0000-4000-8000-00000000000a', 'sentenca', 'procedente', date '2026-11-01', 'person'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a5000000-0000-4000-8000-00000000000b', 'sentenca', 'procedente', date '2026-11-01', 'person');
-- Each firm's forecast of its lawsuit (0250).
insert into public.case_forecasts (proceeding_id, org_id, case_id, level, merits, chance_percent) values
  ('a5000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'court', 40, 80),
  ('a5000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'court', 40, 80);
-- A session of judgment of each firm's appeal (0219).
insert into public.judgment_sessions (org_id, case_id, proceeding_id, kind, starts_on, source) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a5000000-0000-4000-8000-00000000000a', 'virtual', date '2026-12-01', 'person'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a5000000-0000-4000-8000-00000000000b', 'virtual', date '2026-12-01', 'person');
-- A month closed and an invoice recorded of each firm's books (0137).
insert into public.finance_closings (org_id, month) values
  ('b1000000-0000-4000-8000-00000000000a', date '2026-09-01'),
  ('b1000000-0000-4000-8000-00000000000b', date '2026-09-01');
-- The accountant of each firm and a sending of its package (0166): read only by who reads the books.
insert into public.finance_accountants (org_id, name, email) values
  ('b1000000-0000-4000-8000-00000000000a', 'Contador A', 'contador-a@contabil.invalid'),
  ('b1000000-0000-4000-8000-00000000000b', 'Contador B', 'contador-b@contabil.invalid');
insert into public.finance_package_sends (org_id, month, email, status) values
  ('b1000000-0000-4000-8000-00000000000a', date '2026-10-01', 'contador-a@contabil.invalid', 'sent'),
  ('b1000000-0000-4000-8000-00000000000b', date '2026-10-01', 'contador-b@contabil.invalid', 'sent');
-- A budget of each firm's books (0163): read only by who reads them.
insert into public.finance_budgets (org_id, month, category_id, cents) values
  ('b1000000-0000-4000-8000-00000000000a', date '2026-11-01', 'f9100000-0000-4000-8000-00000000000a', 100000),
  ('b1000000-0000-4000-8000-00000000000b', date '2026-11-01', 'f9100000-0000-4000-8000-00000000000b', 100000);
-- An import of each firm's open bills from its old system (0154).
insert into public.finance_imports (org_id, file_name, lines, opened) values
  ('b1000000-0000-4000-8000-00000000000a', 'contas-a.xlsx', 1, 1),
  ('b1000000-0000-4000-8000-00000000000b', 'contas-b.xlsx', 1, 1);
-- A receipt of each firm's client (0152).
insert into public.finance_receipts (org_id, bill_id, payment_id, case_id, payer, cents, paid_on, about)
select p.org_id, p.bill_id, p.id,
  case when p.org_id = 'b1000000-0000-4000-8000-00000000000a' then 'a3000000-0000-4000-8000-00000000000a'::uuid
       else 'a3000000-0000-4000-8000-00000000000b'::uuid end,
  'Pessoa Teste', 100, date '2026-11-01', 'Honorários'
from public.finance_bill_payments p
where p.org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b');
-- A series ONE made of a bill that repeats, of each firm (0151).
insert into public.finance_series (org_id, direction, match_key, cents, day) values
  ('b1000000-0000-4000-8000-00000000000a', 'pay', 'energia-teste', 18990, 10),
  ('b1000000-0000-4000-8000-00000000000b', 'pay', 'energia-teste', 18990, 10);
insert into public.finance_invoices (org_id, entry_id, number, issued_on)
select distinct on (e.org_id) e.org_id, e.id, '1', date '2026-09-01' from public.finance_entries e
where e.org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b')
order by e.org_id, e.created_at;
-- A release of each firm's lawsuit split into a client's part, and where the client receives (0135).
insert into public.money_releases (org_id, case_id, proceeding_id, fact_id, path, received_cents, received_on, status)
select f.org_id, f.case_id, f.proceeding_id, f.id, 'firm', 100000, date '2026-11-02', 'split'
from public.lawsuit_facts f where f.org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b');
insert into public.money_shares (org_id, release_id, case_id, person_id, gross_cents, payable_cents, status)
select r.org_id, r.id, r.case_id, case when r.org_id = 'b1000000-0000-4000-8000-00000000000a'
  then 'a2000000-0000-4000-8000-00000000000a'::uuid else 'a2000000-0000-4000-8000-00000000000b'::uuid end, 100000, 100000, 'owed'
from public.money_releases r;
insert into public.client_payment_accounts (person_id, org_id, kind, pix_key) values
  ('a2000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'pix', '52998224725'),
  ('a2000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'pix', '12345678909');
-- An accountability statement of each firm's client's part (0156).
insert into public.money_statements (org_id, share_id, case_id, person_id)
select s.org_id, s.id, s.case_id, s.person_id from public.money_shares s
where s.org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b');
-- A request about a client's data, the marketing term and a segment of each firm (0133, 0134).
insert into public.person_data_requests (org_id, person_id, kind, how, status) values
  ('b1000000-0000-4000-8000-00000000000a', 'a2000000-0000-4000-8000-00000000000a', 'export', 'email', 'done'),
  ('b1000000-0000-4000-8000-00000000000b', 'a2000000-0000-4000-8000-00000000000b', 'export', 'email', 'done');
insert into public.firm_marketing_terms (org_id, version, text) values
  ('b1000000-0000-4000-8000-00000000000a', 'termo-marketing-v1', 'Termo de teste.'),
  ('b1000000-0000-4000-8000-00000000000b', 'termo-marketing-v1', 'Termo de teste.');
insert into public.marketing_segments (org_id, name, filters) values
  ('b1000000-0000-4000-8000-00000000000a', 'Segmento A', '{}'),
  ('b1000000-0000-4000-8000-00000000000b', 'Segmento B', '{}');
-- A room of each firm's team in its panel of attendance, with the firm's owner in it (0238).
insert into public.chatwoot_rooms (id, org_id, name) values
  ('e2380000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'Sala A'),
  ('e2380000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'Sala B');
insert into public.chatwoot_room_members (room_id, org_id, user_id) values
  ('e2380000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001'),
  ('e2380000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004');
-- The attendance screen (0327 to 0329): a note, a quick reply and a text left for later in each firm's conversation,
-- and a message in each firm's room with its owner's read of it.
insert into public.wa_conversation_notes (org_id, conversation_id, author_id, body) values
  ('b1000000-0000-4000-8000-00000000000a', 'f2000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'Nota de teste.'),
  ('b1000000-0000-4000-8000-00000000000b', 'f2000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'Nota de teste.');
insert into public.wa_quick_replies (org_id, shortcut, body) values
  ('b1000000-0000-4000-8000-00000000000a', 'documentos', 'Texto de teste.'),
  ('b1000000-0000-4000-8000-00000000000b', 'documentos', 'Texto de teste.');
insert into public.wa_scheduled_messages (org_id, conversation_id, author_id, body, send_at) values
  ('b1000000-0000-4000-8000-00000000000a', 'f2000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'Texto de teste.', now() + interval '1 day'),
  ('b1000000-0000-4000-8000-00000000000b', 'f2000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'Texto de teste.', now() + interval '1 day');
insert into public.team_room_messages (org_id, room_id, author_id, body) values
  ('b1000000-0000-4000-8000-00000000000a', 'e2380000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 'Mensagem de teste.'),
  ('b1000000-0000-4000-8000-00000000000b', 'e2380000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'Mensagem de teste.');
insert into public.team_room_reads (room_id, org_id, user_id) values
  ('e2380000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001'),
  ('e2380000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004');
-- The agenda's preferences and an e-mail of the morning of each firm's owner (0132): each reads only their own.
insert into public.agenda_preferences (org_id, user_id, digest_off) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', false),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', false);
insert into public.agenda_digests (org_id, user_id, day, status, items) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', date '2026-11-10', 'sent', 2),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', date '2026-11-10', 'sent', 2);
insert into public.weekly_digests (org_id, user_id, week, status, items) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', date '2026-11-09', 'sent', 4),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', date '2026-11-09', 'sent', 4);
-- Each firm let the support in (0203).
insert into public.support_authorizations (org_id, granted_by, ends_at) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', now() + interval '1 day'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', now() + interval '1 day');
-- What each firm used on a day, and an alert of its tier's ceiling (0202).
insert into public.usage_ledger (org_id, day, metric, value) values
  ('b1000000-0000-4000-8000-00000000000a', date '2026-11-10', 'processos_ativos', 3),
  ('b1000000-0000-4000-8000-00000000000b', date '2026-11-10', 'processos_ativos', 3);
insert into public.usage_alerts (org_id, month, metric, percent, value, ceiling) values
  ('b1000000-0000-4000-8000-00000000000a', date '2026-11-01', 'processos_ativos', 80, 3, 3),
  ('b1000000-0000-4000-8000-00000000000b', date '2026-11-01', 'processos_ativos', 80, 3, 3);
-- The fee terms, the fees and a cost of each firm's case (0131).
insert into public.fee_terms (org_id, incident, success_percent) values
  ('b1000000-0000-4000-8000-00000000000a', 'delay', 30),
  ('b1000000-0000-4000-8000-00000000000b', 'delay', 30);
insert into public.case_fees (case_id, org_id, success_percent, source) values
  ('a3000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 30, 'person'),
  ('a3000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 30, 'person');
insert into public.case_costs (org_id, case_id, description, cents, spent_on, paid_by) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'Custas iniciais', 10000, date '2026-11-01', 'firm'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'Custas iniciais', 10000, date '2026-11-01', 'firm');
-- A split of each firm's case's fees with another lawyer (0159): read only by who reads the books.
insert into public.case_fee_splits (org_id, case_id, name, document, bar_registration, percent) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'Carlos Teste', '52998224725', 'GO 12345', 20),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'Carlos Teste', '52998224725', 'GO 12345', 20);
-- The estimates of ONE's work of each firm (0120): read only by who decides for it.
insert into public.firm_one_work_minutes (org_id, kind, minutes) values
  ('b1000000-0000-4000-8000-00000000000a', 'texto_peca', 45),
  ('b1000000-0000-4000-8000-00000000000b', 'foto_pdf', 2);
insert into public.firm_one_work_cost (org_id, hour_cents) values
  ('b1000000-0000-4000-8000-00000000000a', 15000),
  ('b1000000-0000-4000-8000-00000000000b', 20000);
insert into public.firm_autonomy (org_id, decision, mode) values
  ('b1000000-0000-4000-8000-00000000000a', 'document_check', 'approval'),
  ('b1000000-0000-4000-8000-00000000000b', 'piece_text', 'approval');
-- How each firm works (0256) and its brand (0258); its areas come with the module it is given.
insert into public.firm_operations (org_id, states) values
  ('b1000000-0000-4000-8000-00000000000a', '{GO}'),
  ('b1000000-0000-4000-8000-00000000000b', '{SP}');
insert into public.firm_brands (org_id, color, color_from) values
  ('b1000000-0000-4000-8000-00000000000a', '#14287a', 'person'),
  ('b1000000-0000-4000-8000-00000000000b', '#c0392b', 'person');
-- Each firm's profile, the writing that made it, and an answer of ONE's that used it (0272).
insert into public.firm_personalities (id, org_id, version, profile, examples, status) values
  ('e1720000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 1,
   '{"tratamento": "voce", "tom": "proximo", "tamanho": "curtas"}', '[]', 'approved'),
  ('e1720000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 1,
   '{"tratamento": "senhor", "tom": "formal", "tamanho": "explicadas"}', '[]', 'approved');
insert into public.firm_personality_requests (org_id, status, finished_at) values
  ('b1000000-0000-4000-8000-00000000000a', 'done', now()),
  ('b1000000-0000-4000-8000-00000000000b', 'done', now());
insert into public.firm_personality_uses (run_id, org_id, personality_id) values
  ('c1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'e1720000-0000-4000-8000-00000000000a'),
  ('c1000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'e1720000-0000-4000-8000-00000000000b');
-- Each firm's area of its own, its script and the writing that made it (0273).
insert into public.firm_areas (id, org_id, law_area, name, source) values
  ('e1730000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'familia', 'Família e sucessões', 'person'),
  ('e1730000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'familia', 'Família e sucessões', 'person');
insert into public.firm_area_scripts (org_id, area_id, version, script) values
  ('b1000000-0000-4000-8000-00000000000a', 'e1730000-0000-4000-8000-00000000000a', 1, '{"tipos": []}'),
  ('b1000000-0000-4000-8000-00000000000b', 'e1730000-0000-4000-8000-00000000000b', 1, '{"tipos": []}');
insert into public.firm_area_script_requests (org_id, area_id, status, finished_at) values
  ('b1000000-0000-4000-8000-00000000000a', 'e1730000-0000-4000-8000-00000000000a', 'done', now()),
  ('b1000000-0000-4000-8000-00000000000b', 'e1730000-0000-4000-8000-00000000000b', 'done', now());
-- A work outside the lawsuit of each firm's case (0274).
insert into public.case_tasks (org_id, case_id, key, name, who, phase, position) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'lista', 'Lista dos bens', 'cliente', 'documentos', 1),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'lista', 'Lista dos bens', 'cliente', 'documentos', 1);
-- The firm's tasks and procedures (0320): a POP of each firm, applied to its case, and a task of it with an item of
-- its checklist, a comment and its history. The board's columns each firm got when it was made.
insert into public.pops (id, org_id, name, trigger, acts, steps) values
  ('a3200000-0000-4000-8000-0000000000fa', 'b1000000-0000-4000-8000-00000000000a', 'Réplica', 'deadline', array['replica'],
   '[{"title":"Ler a contestação","offset":"D+1u","who":"responsible"}]'),
  ('a3200000-0000-4000-8000-0000000000fb', 'b1000000-0000-4000-8000-00000000000b', 'Réplica', 'deadline', array['replica'],
   '[{"title":"Ler a contestação","offset":"D+1u","who":"responsible"}]');
insert into public.pop_runs (id, org_id, pop_id, trigger, status, case_id) values
  ('a3200000-0000-4000-8000-0000000000ea', 'b1000000-0000-4000-8000-00000000000a', 'a3200000-0000-4000-8000-0000000000fa',
   'manual', 'applied', 'a3000000-0000-4000-8000-00000000000a'),
  ('a3200000-0000-4000-8000-0000000000eb', 'b1000000-0000-4000-8000-00000000000b', 'a3200000-0000-4000-8000-0000000000fb',
   'manual', 'applied', 'a3000000-0000-4000-8000-00000000000b');
insert into public.tasks (id, org_id, title, column_id, origin, case_id, pop_run_id, step_position) values
  ('a3200000-0000-4000-8000-0000000000da', 'b1000000-0000-4000-8000-00000000000a', 'Ler a contestação',
   (select id from public.task_columns where org_id = 'b1000000-0000-4000-8000-00000000000a' and stage = 'todo' limit 1),
   'case', 'a3000000-0000-4000-8000-00000000000a', 'a3200000-0000-4000-8000-0000000000ea', 1),
  ('a3200000-0000-4000-8000-0000000000db', 'b1000000-0000-4000-8000-00000000000b', 'Ler a contestação',
   (select id from public.task_columns where org_id = 'b1000000-0000-4000-8000-00000000000b' and stage = 'todo' limit 1),
   'case', 'a3000000-0000-4000-8000-00000000000b', 'a3200000-0000-4000-8000-0000000000eb', 1);
insert into public.task_checklist_items (org_id, task_id, position, text) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3200000-0000-4000-8000-0000000000da', 1, 'Ler os documentos da ré'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3200000-0000-4000-8000-0000000000db', 1, 'Ler os documentos da ré');
insert into public.task_comments (org_id, task_id, body) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3200000-0000-4000-8000-0000000000da', 'Comentário de teste.'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3200000-0000-4000-8000-0000000000db', 'Comentário de teste.');
insert into public.task_events (org_id, task_id, kind) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3200000-0000-4000-8000-0000000000da', 'created'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3200000-0000-4000-8000-0000000000db', 'created');
-- A card of each firm's conversation on its Família board, its history, ONE's follow and a reason of its own (0336).
insert into public.funnel_loss_reasons (org_id, name) values
  ('b1000000-0000-4000-8000-00000000000a', 'Mudou de cidade'),
  ('b1000000-0000-4000-8000-00000000000b', 'Mudou de cidade');
insert into public.funnel_cards (id, org_id, area_id, conversation_id, name, stage_id, origin) values
  ('a3360000-0000-4000-8000-0000000000ca', 'b1000000-0000-4000-8000-00000000000a', 'e1730000-0000-4000-8000-00000000000a',
   'f2000000-0000-4000-8000-00000000000a', 'Contato de teste',
   (select id from public.funnel_stages where area_id = 'e1730000-0000-4000-8000-00000000000a' and key = 'novo_contato'), 'organic'),
  ('a3360000-0000-4000-8000-0000000000cb', 'b1000000-0000-4000-8000-00000000000b', 'e1730000-0000-4000-8000-00000000000b',
   'f2000000-0000-4000-8000-00000000000b', 'Contato de teste',
   (select id from public.funnel_stages where area_id = 'e1730000-0000-4000-8000-00000000000b' and key = 'novo_contato'), 'organic');
insert into public.funnel_card_events (org_id, card_id, kind) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3360000-0000-4000-8000-0000000000ca', 'opened'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3360000-0000-4000-8000-0000000000cb', 'opened');
insert into public.funnel_follows (conversation_id, org_id) values
  ('f2000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a'),
  ('f2000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b');
-- A meeting of each firm's client with a lawyer, and the case it paused (0350).
insert into public.client_meetings (id, org_id, conversation_id, case_id, status, blocks) values
  ('a3500000-0000-4000-8000-0000000000ea', 'b1000000-0000-4000-8000-00000000000a', 'f2000000-0000-4000-8000-00000000000a',
   'a3000000-0000-4000-8000-00000000000a', 'to_person', true),
  ('a3500000-0000-4000-8000-0000000000eb', 'b1000000-0000-4000-8000-00000000000b', 'f2000000-0000-4000-8000-00000000000b',
   'a3000000-0000-4000-8000-00000000000b', 'to_person', true);
insert into public.case_pauses (org_id, case_id, meeting_id) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a3500000-0000-4000-8000-0000000000ea'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a3500000-0000-4000-8000-0000000000eb');
insert into public.firm_signers (org_id, user_id) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004');
-- A use of a lawyer's signature in the cloud (0041): Bruno's in firm A, read by him and by who manages his firm.
insert into public.lawyer_signature_uses (org_id, person_id, psc, purpose, document_hashes, seal_id) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000002', 'serproid', 'authorization.check', array[repeat('a', 64)], gen_random_uuid()),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'serproid', 'authorization.check', array[repeat('b', 64)], gen_random_uuid());
-- The test chat of each firm and a trip it follows, with its leg and an alert (0047).
insert into public.test_chats (org_id, number_id, token) values
  ('b1000000-0000-4000-8000-00000000000a', 'f1000000-0000-4000-8000-00000000000a', repeat('a', 43)),
  ('b1000000-0000-4000-8000-00000000000b', 'f1000000-0000-4000-8000-00000000000b', repeat('b', 43));
insert into public.tracked_trips (id, org_id, passenger_name, phone, airline_iata, is_test, label, consent_wording, consent_at, consent_channel) values
  ('ae900000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'Passageira Teste A', '5500988880001', 'LA', true,
   'cancelamento', 'Concordo em receber avisos sobre a viagem que cadastrei.', now(), 'test'),
  ('ae900000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'Passageiro Teste B', '5500988880002', 'G3', true,
   'cancelamento', 'Concordo em receber avisos sobre a viagem que cadastrei.', now(), 'test');
insert into public.tracked_legs (org_id, trip_id, position, flight_number, origin_iata, destination_iata, scheduled_departure_local, scheduled_arrival_local) values
  ('b1000000-0000-4000-8000-00000000000a', 'ae900000-0000-4000-8000-00000000000a', 1, 'LA3456', 'GRU', 'REC', '2099-01-10 08:10', '2099-01-10 11:25'),
  ('b1000000-0000-4000-8000-00000000000b', 'ae900000-0000-4000-8000-00000000000b', 1, 'G31450', 'BSB', 'GIG', '2099-01-10 14:00', '2099-01-10 15:45');
insert into public.flight_alerts (org_id, trip_id, kind, rule_version) values
  ('b1000000-0000-4000-8000-00000000000a', 'ae900000-0000-4000-8000-00000000000a', 'cancelled', 'flight-problem-v1'),
  ('b1000000-0000-4000-8000-00000000000b', 'ae900000-0000-4000-8000-00000000000b', 'cancelled', 'flight-problem-v1');
-- A dispensable document the client said they do not have (0177).
insert into public.case_document_answers (org_id, case_id, kind, said_by) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'receipt', 'client'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'receipt', 'client');
-- The welcome ONE wrote to a passenger, or kept why it did not (0174).
insert into public.passenger_welcomes (org_id, phone, trip_id, status, reason) values
  ('b1000000-0000-4000-8000-00000000000a', '5500988880001', 'ae900000-0000-4000-8000-00000000000a', 'skipped', 'no_template'),
  ('b1000000-0000-4000-8000-00000000000b', '5500988880002', 'ae900000-0000-4000-8000-00000000000b', 'skipped', 'no_template');
-- The word of a journey's day ONE wrote, or kept why it did not (0173).
insert into public.trip_day_messages (org_id, trip_id, journey, kind, status, reason) values
  ('b1000000-0000-4000-8000-00000000000a', 'ae900000-0000-4000-8000-00000000000a', 1, 'departure', 'skipped', 'not_released'),
  ('b1000000-0000-4000-8000-00000000000b', 'ae900000-0000-4000-8000-00000000000b', 1, 'departure', 'skipped', 'not_released');
-- A document the firm kept with a trip of its own passenger, before any case (0170).
insert into public.tracked_trip_documents (org_id, trip_id, file_id, kind) values
  ('b1000000-0000-4000-8000-00000000000a', 'ae900000-0000-4000-8000-00000000000a', 'e2000000-0000-4000-8000-00000000000a', 'identity'),
  ('b1000000-0000-4000-8000-00000000000b', 'ae900000-0000-4000-8000-00000000000b', 'e2000000-0000-4000-8000-00000000000b', 'identity');
-- The claim each firm asks by default (0052), and the power of attorney ONE sent its client to sign (0054).
insert into public.firm_claim_defaults (org_id, incident, cents) values
  ('b1000000-0000-4000-8000-00000000000a', 'delay', 800000),
  ('b1000000-0000-4000-8000-00000000000b', 'cancellation', 1000000);
insert into public.pax_firm_clauses (org_id, version, body) values
  ('b1000000-0000-4000-8000-00000000000a', 1, 'O cliente autoriza que a agência compartilhe com o escritório os seus dados desta viagem.'),
  ('b1000000-0000-4000-8000-00000000000b', 1, 'O cliente autoriza que a agência compartilhe com o escritório os seus dados desta viagem.');
insert into public.case_papers (org_id, case_id, person_id, kind, document_id) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a2000000-0000-4000-8000-00000000000a',
   'procuracao', 'a7000000-0000-4000-8000-00000000000a'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a2000000-0000-4000-8000-00000000000b',
   'procuracao', 'a7000000-0000-4000-8000-00000000000b');
-- record_versions: written by the versioning triggers of the inserts above.

-- Tables keyed by the person.
insert into public.notifications (user_id, title) values
  ('a1000000-0000-4000-8000-000000000001', 'Aviso da Ana'),
  ('a1000000-0000-4000-8000-000000000002', 'Aviso do Bruno'),
  ('a1000000-0000-4000-8000-000000000004', 'Aviso do Davi');
insert into public.access_events (user_id) values
  ('a1000000-0000-4000-8000-000000000001'), ('a1000000-0000-4000-8000-000000000004');
insert into public.oab_registrations (id, user_id, uf, number, kind) values
  ('aa000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000002', 'GO', '1001', 'principal'),
  ('aa000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'GO', '2002', 'principal');
-- What the courts publish to each firm's lawyers: the reading of each registration, and a communication.
insert into public.djen_captures (org_id, user_id, registration_id, uf, number) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000002', 'aa000000-0000-4000-8000-00000000000a', 'GO', '1001'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'aa000000-0000-4000-8000-00000000000b', 'GO', '2002');
-- The same communication, addressed to a lawyer of each firm: each firm keeps its own.
insert into public.publications (org_id, hash, court, cnj, available_on, kind, body, lawyer_ids) values
  ('b1000000-0000-4000-8000-00000000000a', 'hashdeteste000001abcdefghijkl', 'TJGO', '50002023920998090051', current_date, 'Intimação', 'Texto de teste.',
   array['a1000000-0000-4000-8000-000000000002']::uuid[]),
  ('b1000000-0000-4000-8000-00000000000b', 'hashdeteste000001abcdefghijkl', 'TJGO', '50002023920998090051', current_date, 'Intimação', 'Texto de teste.',
   array['a1000000-0000-4000-8000-000000000004']::uuid[]);
-- What a publication asks, as ONE read it (0186).
insert into public.publication_actions (org_id, publication_id, case_id)
select p.org_id, p.id, case p.org_id when 'b1000000-0000-4000-8000-00000000000a' then 'a3000000-0000-4000-8000-00000000000a'::uuid
                                     else 'a3000000-0000-4000-8000-00000000000b'::uuid end
from public.publications p where p.hash = 'hashdeteste000001abcdefghijkl';
-- What ONE read of a publication (0040).
insert into public.publication_readings (publication_id, org_id, kind)
select p.id, p.org_id, 'deadline' from public.publications p where p.hash = 'hashdeteste000001abcdefghijkl';

-- The pieces: each firm's verified library, its models, a draft of a lawsuit with a version and what it cites, and a dossier.
insert into public.legal_sources (org_id, kind, number, article, title, source_url) values
  ('b1000000-0000-4000-8000-00000000000a', 'lei', '8078', '14', 'Responsabilidade do fornecedor de serviços', 'https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm'),
  ('b1000000-0000-4000-8000-00000000000b', 'lei', '8078', '14', 'Responsabilidade do fornecedor de serviços', 'https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm');
insert into public.draft_templates (id, org_id, name, body) values
  ('ab000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'Petição inicial', 'Modelo de teste do escritório A, com o texto de uma peça.'),
  ('ab000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'Petição inicial', 'Modelo de teste do escritório B, com o texto de uma peça.');
insert into public.case_drafts (id, org_id, case_id, proceeding_id, template_id, template_name, template_body, mode, status, version) values
  ('ac000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a8000000-0000-4000-8000-00000000000a', 'ab000000-0000-4000-8000-00000000000a',
   'Petição inicial', 'Modelo de teste do escritório A, com o texto de uma peça.', 'blank', 'proposed', 1),
  ('ac000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a8000000-0000-4000-8000-00000000000b', 'ab000000-0000-4000-8000-00000000000b',
   'Petição inicial', 'Modelo de teste do escritório B, com o texto de uma peça.', 'blank', 'proposed', 1);
insert into public.case_draft_versions (org_id, draft_id, version, author, body) values
  ('b1000000-0000-4000-8000-00000000000a', 'ac000000-0000-4000-8000-00000000000a', 1, 'template', 'Modelo de teste do escritório A, com o texto de uma peça.'),
  ('b1000000-0000-4000-8000-00000000000b', 'ac000000-0000-4000-8000-00000000000b', 1, 'template', 'Modelo de teste do escritório B, com o texto de uma peça.');
-- What a condemnation is worth today, as ONE computed it (0184).
insert into public.lawsuit_amounts (org_id, case_id, proceeding_id, rule, principal_cents, correction_from, interest_from, as_of,
                                    corrected_cents, interest_cents, total_cents, next_step) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'a8000000-0000-4000-8000-00000000000a',
   'atualizacao-v1', 100000, current_date, current_date, current_date, 100000, 0, 100000, 'aguardar'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'a8000000-0000-4000-8000-00000000000b',
   'atualizacao-v1', 100000, current_date, current_date, current_date, 100000, 0, 100000, 'aguardar');
-- The facts of a piece the client was asked to confirm (0182).
insert into public.piece_fact_checks (org_id, case_id, draft_id, version, status, facts) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a', 'ac000000-0000-4000-8000-00000000000a', 1, 'asked', 'Você comprou a passagem.'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b', 'ac000000-0000-4000-8000-00000000000b', 1, 'asked', 'Você comprou a passagem.');
insert into public.case_draft_citations (org_id, draft_id, version, position, kind, number, article, key, raw) values
  ('b1000000-0000-4000-8000-00000000000a', 'ac000000-0000-4000-8000-00000000000a', 1, 0, 'lei', '8078', '14', 'lei::8078#14', 'art. 14 da Lei nº 8078'),
  ('b1000000-0000-4000-8000-00000000000b', 'ac000000-0000-4000-8000-00000000000b', 1, 0, 'lei', '8078', '14', 'lei::8078#14', 'art. 14 da Lei nº 8078');
insert into public.dossiers (org_id, case_id) values
  ('b1000000-0000-4000-8000-00000000000a', 'a3000000-0000-4000-8000-00000000000a'),
  ('b1000000-0000-4000-8000-00000000000b', 'a3000000-0000-4000-8000-00000000000b');
insert into public.template_imports (org_id, file_name, source) values
  ('b1000000-0000-4000-8000-00000000000a', 'inicial-a.docx', 'docx'),
  ('b1000000-0000-4000-8000-00000000000b', 'inicial-b.docx', 'docx');

create temporary table results (name text primary key, payload jsonb, id uuid);
grant select, insert on results to authenticated;

-- Every table of `public` that carries the firm, and how many rows of one firm
-- the CURRENT role reads in each. A table the role has no right to read is
-- left out (the catalog scan lists those).
create function pg_temp.firm_rows(target uuid)
returns table (table_name text, visible bigint)
language plpgsql as
$$
declare
  found record;
begin
  for found in
    select c.oid, c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped
    where n.nspname = 'public' and c.relkind = 'r'
      and has_column_privilege(c.oid, a.attnum, 'SELECT')
    order by c.relname
  loop
    table_name := found.relname;
    execute format('select count(*) from public.%I where org_id = $1', found.relname) into visible using target;
    return next;
  end loop;
end;
$$;

create function pg_temp.sign_in(who uuid, address text, level text default 'aal2')
returns void language sql as
$$
  select set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', who, 'role', 'authenticated', 'email', address, 'aal', level)::text,
    true
  );
$$;

-- Both firms marked as test firms for the coverage below, and unmarked after it (0220): a test firm makes every case
-- and trip written afterwards a test, which the rest of this file does not expect.
insert into public.test_firms (org_id, token, note) values
  ('b1000000-0000-4000-8000-00000000000a', repeat('c', 43), 'Firma A marcada para a cobertura'),
  ('b1000000-0000-4000-8000-00000000000b', repeat('d', 43), 'Firma B marcada para a cobertura');
-- Each firm's account in the panel of attendance and a person of it there (0223): backend-only, still the firm's.
insert into public.chatwoot_accounts (org_id) values
  ('b1000000-0000-4000-8000-00000000000a'),
  ('b1000000-0000-4000-8000-00000000000b');
insert into public.chatwoot_staff (org_id, user_id, chatwoot_user_id) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 101),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 102);

-- The attendant's name, a colleague to refer with an area and a referral, and a lawyer's hours for meetings (0340, 0341).
insert into public.firm_attendants (org_id, name) values
  ('b1000000-0000-4000-8000-00000000000a', 'Clara'),
  ('b1000000-0000-4000-8000-00000000000b', 'Bruno');
insert into public.firm_colleagues (id, org_id, name, oab_uf, oab_number, city, phone, aware_at) values
  ('e3400000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'Renata Lins', 'GO', '99101', 'Goiânia', '62900000190', now()),
  ('e3400000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'Tiago Moreira', 'DF', '99202', 'Brasília', '61900000290', now());
insert into public.firm_colleague_areas (colleague_id, org_id, law_area) values
  ('e3400000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000a', 'familia'),
  ('e3400000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-00000000000b', 'familia');
insert into public.firm_referrals (org_id, conversation_id, colleague_id, law_area, colleague_name, colleague_oab, chosen_by) values
  ('b1000000-0000-4000-8000-00000000000a', 'f2000000-0000-4000-8000-00000000000a', 'e3400000-0000-4000-8000-00000000000a', 'familia', 'Renata Lins', 'OAB/GO 99.101', 'first'),
  ('b1000000-0000-4000-8000-00000000000b', 'f2000000-0000-4000-8000-00000000000b', 'e3400000-0000-4000-8000-00000000000b', 'familia', 'Tiago Moreira', 'OAB/DF 99.202', 'first');
insert into public.meeting_settings (org_id, user_id) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004');
insert into public.meeting_hours (org_id, user_id, weekday, starts_at, ends_at) values
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000001', 1, '09:00', '12:00'),
  ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 1, '09:00', '12:00');

-- ---------- The fixture covers every table that carries the firm ----------

select is(
  (select coalesce(array_agg(table_name order by table_name), '{}')
   from pg_temp.firm_rows('b1000000-0000-4000-8000-00000000000b') where visible = 0),
  '{}'::text[],
  'every table that carries the firm has a row of firm B in this test (a new table adds its row above)'
);
select is(
  (select coalesce(array_agg(table_name order by table_name), '{}')
   from pg_temp.firm_rows('b1000000-0000-4000-8000-00000000000a') where visible = 0),
  '{}'::text[],
  'and a row of firm A'
);
delete from public.test_firms where org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b');
delete from public.chatwoot_staff where org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b');
delete from public.chatwoot_accounts where org_id in ('b1000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-00000000000b');
select is(
  (
    select count(*)::int
    from pg_policy pol
    join pg_class c on c.oid = pol.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
      and (coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') = 'true'
           or coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '') = 'true'
           or 'anon'::regrole = any (pol.polroles)
           or 0 = any (pol.polroles))
  ),
  0,
  'no policy of a table that carries the firm is open to everybody or to the anonymous role'
);

-- ---------- The owner of firm A ----------

select pg_temp.sign_in('a1000000-0000-4000-8000-000000000001', 'ana@souza.invalid');
set local role authenticated;

select is(
  (select coalesce(array_agg(table_name order by table_name), '{}')
   from pg_temp.firm_rows('b1000000-0000-4000-8000-00000000000b') where visible > 0),
  '{}'::text[],
  'the owner of firm A reads no row of firm B, in any table'
);
select is(
  (select array_agg(table_name order by table_name)
   from pg_temp.firm_rows('b1000000-0000-4000-8000-00000000000a') where visible > 0),
  array[
    'admin_complaints', 'agenda_digests', 'agenda_preferences', 'ai_runs', 'approvals', 'audit_events', 'bill_reminders', 'billing_operations', 'candidate_comments', 'candidate_events', 'candidate_marks', 'candidates', 'case_advances', 'case_costs', 'case_document_answers', 'case_documents',
    'case_draft_citations', 'case_draft_versions', 'case_drafts', 'case_events', 'case_fee_splits', 'case_fees', 'case_forecasts', 'case_interview_answers', 'case_interviews',
    'case_papers', 'case_parties', 'case_pauses', 'case_statements', 'case_tasks',
    'case_weather', 'cases', 'certificate_inventory', 'chatwoot_room_members', 'chatwoot_rooms', 'civil_court_answers', 'client_consents', 'client_links', 'client_meetings', 'client_notices', 'client_payment_accounts', 'closing_goals', 'connections',
    'consent_acceptances', 'court_login_uses',
    'deadlines', 'djen_captures', 'djen_case_reads', 'dossiers', 'draft_templates', 'entitlement_grants', 'extension_links', 'fee_terms', 'files', 'filing_access_asks', 'filing_batch_notices', 'filing_batches', 'filing_lookup_asks', 'filing_lookups', 'filing_package_items', 'filing_packages',
    'filing_receipts', 'filing_submissions', 'filing_waits_reminders', 'finance_access', 'finance_accountants', 'finance_accounts', 'finance_bill_payments', 'finance_bills', 'finance_budgets', 'finance_categories', 'finance_closings', 'finance_cost_centers', 'finance_entries', 'finance_imports', 'finance_invoices', 'finance_package_sends', 'finance_receipts', 'finance_rules', 'finance_series',
    'finance_statement_lines', 'finance_statements', 'firm_area_script_requests', 'firm_area_scripts', 'firm_areas', 'firm_attendants', 'firm_autonomy', 'firm_brands', 'firm_calendars',
    'firm_claim_defaults', 'firm_colleague_areas', 'firm_colleagues', 'firm_filing_ways', 'firm_invitations', 'firm_marketing_terms', 'firm_message_texts', 'firm_modules', 'firm_notice_kinds', 'firm_one_work_cost', 'firm_one_work_minutes', 'firm_operations', 'firm_payment_info', 'firm_personalities', 'firm_personality_requests', 'firm_personality_uses', 'firm_referrals', 'firm_settlement_floors', 'firm_signers', 'flight_alerts', 'flight_checks', 'flight_segments', 'free_justice_answers', 'funnel_card_events', 'funnel_cards', 'funnel_loss_reasons', 'funnel_stages', 'hearing_briefs', 'hearing_contacts', 'hearing_reports', 'hearing_staff_messages', 'hearings', 'import_batches', 'import_rows', 'invoices',
    'issued_documents', 'judgment_paths', 'judgment_sessions', 'lawsuit_amounts', 'lawsuit_facts', 'lawyer_filing_ways', 'lawyer_signature_uses', 'legal_sources', 'marketing_segments', 'meeting_hours', 'meeting_settings', 'memberships',
    'money_releases', 'money_shares', 'money_statements', 'movements', 'notice_optins', 'notice_stops', 'onboarding_state', 'partner_invitations', 'partner_links', 'passenger_welcomes', 'pax_firm_clauses', 'payroll_lines', 'payroll_months',
    'people', 'person_data_requests',
    'piece_fact_checks', 'pop_runs', 'pops', 'proceeding_history_reads', 'proceeding_lawyers', 'proceeding_parties', 'proceeding_tracking', 'proceedings', 'publication_actions', 'publication_readings', 'publications', 'record_versions',
    'residence_declarations', 'signature_envelopes',
    'subscriptions', 'support_authorizations', 'task_checklist_items', 'task_columns', 'task_comments', 'task_events', 'tasks', 'team_people', 'team_room_messages', 'team_room_reads', 'template_imports', 'test_chats', 'tracked_legs', 'tracked_trip_documents', 'tracked_trips', 'trip_day_messages', 'usage_alerts', 'usage_ledger', 'vacancies', 'vacancy_criteria', 'vacancy_interviewers',
    'wa_contacts',
    'wa_conversation_events', 'wa_conversation_notes', 'wa_conversations', 'wa_messages', 'wa_numbers', 'wa_optouts', 'wa_quick_replies', 'wa_scheduled_messages', 'wa_templates',
    -- The waits of each conversation, open and answered (0326).
    'wa_waits', 'weekly_digests'
  ],
  'and of their own firm exactly what an owner should'
);
select is(
  (select array_agg(name order by name) from public.organizations),
  array['Souza Advogados'],
  'they see one firm'
);
select is((select count(*)::int from public.memberships), 2, 'its two people');
select is((select count(*)::int from public.profiles), 1, 'one profile: their own');
select is(
  (select array_agg(title order by title) from public.notifications),
  array['Aviso da Ana'],
  'their own notices, not a colleague''s and not another firm''s'
);
select is((select count(*)::int from public.access_events), 1, 'their own sign-ins');
select is(
  (select array_agg(number order by number) from public.oab_registrations),
  array['1001'],
  'the registration of a colleague, not of a lawyer of another firm'
);
select is((select count(*)::int from public.consent_acceptances), 1, 'and their own consent only: a colleague''s is theirs');

-- Writes that name the other firm.
update public.notifications set read_at = now() where user_id = 'a1000000-0000-4000-8000-000000000004';
select throws_ok(
  $$select public.rename_firm('b1000000-0000-4000-8000-00000000000b', 'Tomado')$$,
  '42501', 'not_authorized',
  'another firm cannot be renamed'
);
select throws_ok(
  $$insert into public.audit_events (org_id, actor_id, action)
    values ('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000001', 'teste.invasao')$$,
  '42501', null,
  'an audit event cannot be written into another firm'
);
select throws_ok(
  $$insert into public.onboarding_state (user_id, org_id, flow)
    values ('a1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-00000000000b', 'firma')$$,
  '42501', null,
  'nor a checklist state'
);
select throws_ok(
  $$insert into public.invoices (org_id, provider, provider_invoice_id, amount_cents)
    values ('b1000000-0000-4000-8000-00000000000b', 'asaas', 'pay_falso', 1)$$,
  '42501', null,
  'nor an invoice (not even into their own firm)'
);

-- Every function that takes the firm.
select throws_ok(
  $$select public.org_entitlements('b1000000-0000-4000-8000-00000000000b')$$,
  'P0001', 'not a member of this organization',
  'what another firm may use is not answered'
);
select is(public.org_has_entitlement('b1000000-0000-4000-8000-00000000000b', 'assentos_max'), false, 'the yes/no form answers no');
select ok(
  not public.is_org_member('b1000000-0000-4000-8000-00000000000b')
  and not public.has_org_role('b1000000-0000-4000-8000-00000000000b', array['owner', 'admin', 'member']::public.org_role[])
  and not public.has_firm_function('b1000000-0000-4000-8000-00000000000b', array['socio', 'advogado', 'controladoria', 'atendimento']::public.firm_function[])
  and not public.shares_firm_with('a1000000-0000-4000-8000-000000000004'),
  'the helpers the policies are built on say no for another firm'
);
select throws_ok(
  $$select * from public.firm_team('b1000000-0000-4000-8000-00000000000b')$$,
  '42501', null,
  'the roster of another firm is refused'
);
select throws_ok(
  $$select public.invite_to_firm('b1000000-0000-4000-8000-00000000000b', 'x@souza.invalid', 'member', 'advogado', repeat('c', 64))$$,
  '42501', 'not_authorized',
  'inviting into another firm is refused'
);
select throws_ok(
  $$select public.revoke_firm_invitation((select id from public.firm_invitations where false))$$,
  '42501', 'not_authorized',
  'an invitation that is not of their firm cannot be revoked'
);
select throws_ok(
  $$select public.set_member_function('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'atendimento')$$,
  '42501', 'not_authorized',
  'changing a function in another firm is refused'
);
select throws_ok(
  $$select public.set_member_role('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004', 'member')$$,
  '42501', 'not_authorized',
  'and a role'
);
select throws_ok(
  $$select public.remove_firm_member('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000004')$$,
  '42501', 'not_authorized',
  'removing a person of another firm is refused'
);
select throws_ok(
  $$select public.transfer_firm_ownership('b1000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-000000000001')$$,
  '42501', 'not_authorized',
  'and so is taking it over'
);
select is(public.leave_firm('b1000000-0000-4000-8000-00000000000b') ->> 'code', 'not_a_member', 'there is nothing to leave in a firm one is not in');
select throws_ok(
  $$select public.update_billing_profile('b1000000-0000-4000-8000-00000000000b', '11144477735', null, null, null)$$,
  '42501', 'forbidden',
  'the billing profile of another firm is refused'
);
select throws_ok(
  $$select public.abandon_incomplete_subscription('b1000000-0000-4000-8000-00000000000b', gen_random_uuid())$$,
  '42501', 'forbidden',
  'and so is its checkout'
);
select throws_ok(
  $$select public.admin_firm_dossier('b1000000-0000-4000-8000-00000000000b')$$,
  '42501', 'not_authorized',
  'the operator''s view of a firm is not for a firm''s owner'
);
select throws_ok(
  $$select public.admin_firms_overview()$$,
  '42501', 'not_authorized',
  'nor the list of every firm'
);
select throws_ok(
  $$select public.grant_entitlement('b1000000-0000-4000-8000-00000000000b', (select id from public.plans limit 1))$$,
  'P0001', 'not_authorized',
  'nor a courtesy'
);
select throws_ok(
  $$select public.set_org_plan('b1000000-0000-4000-8000-00000000000a', (select id from public.plans limit 1))$$,
  'P0001', 'not_authorized',
  'nor the plan of a firm, their own included'
);
reset role;

select is(
  (select array_agg(name order by name) from public.organizations),
  array['Rocha Advocacia', 'Souza Advogados'],
  'both firms kept their names'
);
select is(
  (select read_at from public.notifications where user_id = 'a1000000-0000-4000-8000-000000000004'),
  null,
  'nor did the write aimed at another person''s notice'
);
select is(
  (select count(*)::int from public.firm_invitations where org_id = 'b1000000-0000-4000-8000-00000000000b'),
  1,
  'firm B kept its one invitation'
);

-- ---------- A plain member of firm A ----------

select pg_temp.sign_in('a1000000-0000-4000-8000-000000000002', 'bruno@souza.invalid');
set local role authenticated;
select is(
  (select coalesce(array_agg(table_name order by table_name), '{}')
   from pg_temp.firm_rows('b1000000-0000-4000-8000-00000000000b') where visible > 0),
  '{}'::text[],
  'a plain member of firm A reads no row of firm B either'
);
select is(
  (select array_agg(table_name order by table_name)
   from pg_temp.firm_rows('b1000000-0000-4000-8000-00000000000a') where visible > 0),
  array[
    'admin_complaints', 'ai_runs', 'approvals', 'case_advances', 'case_costs', 'case_document_answers', 'case_documents', 'case_draft_citations', 'case_draft_versions',
    'case_drafts', 'case_events', 'case_forecasts', 'case_interview_answers', 'case_interviews', 'case_papers', 'case_parties', 'case_pauses', 'case_statements', 'case_tasks',
    'case_weather', 'cases', 'certificate_inventory', 'civil_court_answers', 'client_consents',
    'client_links', 'client_meetings', 'client_notices', 'closing_goals',
    'consent_acceptances', 'deadlines', 'djen_captures', 'djen_case_reads', 'dossiers', 'draft_templates', 'entitlement_grants', 'files',
    'filing_access_asks', 'filing_batch_notices', 'filing_batches', 'filing_lookup_asks', 'filing_lookups', 'filing_package_items', 'filing_packages',
    'filing_receipts', 'filing_submissions', 'filing_waits_reminders', 'finance_access', 'firm_area_script_requests', 'firm_area_scripts', 'firm_areas', 'firm_attendants', 'firm_autonomy', 'firm_brands', 'firm_calendars', 'firm_claim_defaults', 'firm_colleague_areas', 'firm_colleagues', 'firm_filing_ways', 'firm_marketing_terms', 'firm_message_texts', 'firm_modules', 'firm_notice_kinds', 'firm_operations', 'firm_personalities', 'firm_personality_requests', 'firm_personality_uses', 'firm_referrals', 'firm_settlement_floors', 'firm_signers', 'flight_alerts', 'flight_checks', 'flight_segments', 'free_justice_answers', 'funnel_card_events', 'funnel_cards', 'funnel_loss_reasons', 'funnel_stages', 'hearing_briefs', 'hearing_contacts', 'hearing_reports', 'hearing_staff_messages', 'hearings', 'import_batches',
    'import_rows', 'invoices', 'issued_documents', 'judgment_paths', 'judgment_sessions', 'lawsuit_amounts', 'lawsuit_facts', 'lawyer_filing_ways', 'lawyer_signature_uses', 'legal_sources', 'meeting_hours', 'meeting_settings',
    'memberships', 'movements', 'notice_optins', 'notice_stops', 'partner_links', 'passenger_welcomes', 'pax_firm_clauses', 'people', 'piece_fact_checks', 'pop_runs', 'pops', 'proceeding_history_reads', 'proceeding_lawyers', 'proceeding_parties', 'proceeding_tracking', 'proceedings',
    'publication_actions', 'publication_readings', 'publications',
    'residence_declarations', 'signature_envelopes',
    'subscriptions', 'support_authorizations', 'task_checklist_items', 'task_columns', 'task_comments', 'task_events', 'tasks', 'team_people', 'template_imports', 'test_chats', 'tracked_legs', 'tracked_trip_documents', 'tracked_trips', 'trip_day_messages', 'usage_alerts', 'usage_ledger',
    'wa_contacts', 'wa_conversation_events', 'wa_conversation_notes', 'wa_conversations', 'wa_messages', 'wa_numbers', 'wa_optouts', 'wa_quick_replies', 'wa_scheduled_messages', 'wa_templates', 'wa_waits'
  ],
  'and of their own firm less than the owner: no audit trail, no history, no invitations, no checkout, no vendor accounts'
);
select throws_ok(
  $$select public.update_billing_profile('b1000000-0000-4000-8000-00000000000a', '11144477735', null, null, null)$$,
  '42501', 'forbidden',
  'a plain member does not change the billing profile of the firm'
);
select throws_ok(
  $$select public.rename_firm('b1000000-0000-4000-8000-00000000000a', 'Renomeado pelo membro')$$,
  '42501', 'not_authorized',
  'nor renames it'
);
reset role;

-- ---------- The owner of firm B ----------

select pg_temp.sign_in('a1000000-0000-4000-8000-000000000004', 'davi@rocha.invalid');
set local role authenticated;
select is(
  (select coalesce(array_agg(table_name order by table_name), '{}')
   from pg_temp.firm_rows('b1000000-0000-4000-8000-00000000000a') where visible > 0),
  '{}'::text[],
  'the owner of firm B reads no row of firm A'
);
select is(
  (select array_agg(table_name order by table_name)
   from pg_temp.firm_rows('b1000000-0000-4000-8000-00000000000b') where visible > 0),
  array[
    'admin_complaints', 'agenda_digests', 'agenda_preferences', 'ai_runs', 'approvals', 'audit_events', 'bill_reminders', 'billing_operations', 'candidate_comments', 'candidate_events', 'candidate_marks', 'candidates', 'case_advances', 'case_costs', 'case_document_answers', 'case_documents',
    'case_draft_citations', 'case_draft_versions', 'case_drafts', 'case_events', 'case_fee_splits', 'case_fees', 'case_forecasts', 'case_interview_answers', 'case_interviews',
    'case_papers', 'case_parties', 'case_pauses', 'case_statements', 'case_tasks',
    'case_weather', 'cases', 'certificate_inventory', 'chatwoot_room_members', 'chatwoot_rooms', 'civil_court_answers', 'client_consents', 'client_links', 'client_meetings', 'client_notices', 'client_payment_accounts', 'closing_goals', 'connections',
    'consent_acceptances', 'court_login_uses',
    'deadlines', 'djen_captures', 'djen_case_reads', 'dossiers', 'draft_templates', 'entitlement_grants', 'extension_links', 'fee_terms', 'files', 'filing_access_asks', 'filing_batch_notices', 'filing_batches', 'filing_lookup_asks', 'filing_lookups', 'filing_package_items', 'filing_packages',
    'filing_receipts', 'filing_submissions', 'filing_waits_reminders', 'finance_access', 'finance_accountants', 'finance_accounts', 'finance_bill_payments', 'finance_bills', 'finance_budgets', 'finance_categories', 'finance_closings', 'finance_cost_centers', 'finance_entries', 'finance_imports', 'finance_invoices', 'finance_package_sends', 'finance_receipts', 'finance_rules', 'finance_series',
    'finance_statement_lines', 'finance_statements', 'firm_area_script_requests', 'firm_area_scripts', 'firm_areas', 'firm_attendants', 'firm_autonomy', 'firm_brands', 'firm_calendars',
    'firm_claim_defaults', 'firm_colleague_areas', 'firm_colleagues', 'firm_filing_ways', 'firm_invitations', 'firm_marketing_terms', 'firm_message_texts', 'firm_modules', 'firm_notice_kinds', 'firm_one_work_cost', 'firm_one_work_minutes', 'firm_operations', 'firm_payment_info', 'firm_personalities', 'firm_personality_requests', 'firm_personality_uses', 'firm_referrals', 'firm_settlement_floors', 'firm_signers', 'flight_alerts', 'flight_checks', 'flight_segments', 'free_justice_answers', 'funnel_card_events', 'funnel_cards', 'funnel_loss_reasons', 'funnel_stages', 'hearing_briefs', 'hearing_contacts', 'hearing_reports', 'hearing_staff_messages', 'hearings', 'import_batches', 'import_rows', 'invoices',
    'issued_documents', 'judgment_paths', 'judgment_sessions', 'lawsuit_amounts', 'lawsuit_facts', 'lawyer_filing_ways', 'lawyer_signature_uses', 'legal_sources', 'marketing_segments', 'meeting_hours', 'meeting_settings', 'memberships',
    'money_releases', 'money_shares', 'money_statements', 'movements', 'notice_optins', 'notice_stops', 'onboarding_state', 'partner_invitations', 'partner_links', 'passenger_welcomes', 'pax_firm_clauses', 'payroll_lines', 'payroll_months',
    'people', 'person_data_requests',
    'piece_fact_checks', 'pop_runs', 'pops', 'proceeding_history_reads', 'proceeding_lawyers', 'proceeding_parties', 'proceeding_tracking', 'proceedings', 'publication_actions', 'publication_readings', 'publications', 'record_versions',
    'residence_declarations', 'signature_envelopes',
    'subscriptions', 'support_authorizations', 'task_checklist_items', 'task_columns', 'task_comments', 'task_events', 'tasks', 'team_people', 'team_room_messages', 'team_room_reads', 'template_imports', 'test_chats', 'tracked_legs', 'tracked_trip_documents', 'tracked_trips', 'trip_day_messages', 'usage_alerts', 'usage_ledger', 'vacancies', 'vacancy_criteria', 'vacancy_interviewers',
    'wa_contacts',
    'wa_conversation_events', 'wa_conversation_notes', 'wa_conversations', 'wa_messages', 'wa_numbers', 'wa_optouts', 'wa_quick_replies', 'wa_scheduled_messages', 'wa_templates', 'wa_waits', 'weekly_digests'
  ],
  'and of their own firm the same an owner of firm A reads of theirs'
);
select is(
  (public.org_entitlements('b1000000-0000-4000-8000-00000000000b') -> 'limits' ->> 'assentos_max')::int,
  5,
  'what their own firm may use is answered'
);
reset role;

-- ---------- The platform operator ----------

select pg_temp.sign_in('a1000000-0000-4000-8000-000000000009', 'operador@one.invalid');
set local role authenticated;
select is((select count(*)::int from public.organizations), 2, 'the platform operator sees both firms');
select is(
  (public.admin_firms_overview() -> 'totals' ->> 'firms')::int,
  2,
  'and the console lists both'
);
reset role;

select * from finish();
rollback;
