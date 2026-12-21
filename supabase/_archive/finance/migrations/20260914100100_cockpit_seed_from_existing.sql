-- Seed the knowledge graph from existing meselec-finance data.
-- This pulls entities from daf_societes, daf_client_payment_terms,
-- and erp_cache tables already present in the shared Supabase instance.

-- ═══════════════════════════════════════════════════════════════════
-- 1. Import societes as nodes
-- ═══════════════════════════════════════════════════════════════════

insert into public.cockpit_nodes (type, label, data, source, societe_id)
select
  'societe',
  s.nom,
  jsonb_build_object(
    'code', s.code,
    'siren', s.siren,
    'groupe', s.groupe,
    'role', 'groupe_interne'
  ),
  'import_daf_societes',
  s.id
from public.daf_societes s
where s.actif = true
on conflict do nothing;

-- ═══════════════════════════════════════════════════════════════════
-- 2. Import clients (from payment terms) as societe nodes
-- ═══════════════════════════════════════════════════════════════════

insert into public.cockpit_nodes (type, label, data, source, societe_id)
select distinct on (cpt.client_name)
  'societe',
  cpt.client_name,
  jsonb_build_object(
    'role', 'client',
    'payment_terms', cpt.payment_terms_label,
    'delay_days', cpt.delay_days
  ),
  'import_daf_client_payment_terms',
  cpt.societe_id
from public.daf_client_payment_terms cpt
where cpt.active = true
on conflict do nothing;

-- ═══════════════════════════════════════════════════════════════════
-- 3. Create "doit" edges between clients and internal societes
-- ═══════════════════════════════════════════════════════════════════

insert into public.cockpit_edges (from_node, to_node, relation, data)
select
  client_node.id,
  group_node.id,
  'doit',
  jsonb_build_object(
    'payment_terms', cpt.payment_terms_label,
    'delay_days', cpt.delay_days
  )
from public.daf_client_payment_terms cpt
join public.cockpit_nodes client_node
  on client_node.type = 'societe'
  and client_node.label = cpt.client_name
  and client_node.source = 'import_daf_client_payment_terms'
join public.daf_societes s on s.id = cpt.societe_id
join public.cockpit_nodes group_node
  on group_node.type = 'societe'
  and group_node.label = s.nom
  and group_node.source = 'import_daf_societes'
where cpt.active = true
  and client_node.id <> group_node.id
on conflict do nothing;

-- ═══════════════════════════════════════════════════════════════════
-- 4. Create Mathieu and Rida as personne nodes
-- ═══════════════════════════════════════════════════════════════════

insert into public.cockpit_nodes (type, label, data, source)
values
  ('personne', 'Mathieu', jsonb_build_object(
    'role', 'associe',
    'email', 'mathieu.faessel@meselec.fr',
    'phone', null,
    'preferences', jsonb_build_object('briefing_heure', '07:30', 'canal_prefere', 'whatsapp')
  ), 'seed'),
  ('personne', 'Rida', jsonb_build_object(
    'role', 'associe',
    'email', null,
    'phone', null,
    'preferences', jsonb_build_object('briefing_heure', '07:30', 'canal_prefere', 'whatsapp')
  ), 'seed')
on conflict do nothing;

-- Link Mathieu and Rida to all group companies
insert into public.cockpit_edges (from_node, to_node, relation, data)
select
  p.id, s.id, 'dirige',
  jsonb_build_object('role', 'associe')
from public.cockpit_nodes p
cross join public.cockpit_nodes s
where p.type = 'personne'
  and p.label in ('Mathieu', 'Rida')
  and p.source = 'seed'
  and s.type = 'societe'
  and s.source = 'import_daf_societes'
  and p.id <> s.id
on conflict do nothing;

-- Log the import event
insert into public.cockpit_events (event_type, content, source)
values ('import_initial', 'Import initial des societes, clients et associes depuis les tables DAF existantes.', 'migration');
