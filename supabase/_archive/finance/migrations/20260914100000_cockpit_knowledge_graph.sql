-- Cockpit Knowledge Graph — Foundation tables
-- Supabase project: mfugncykumbdnukwtxqd (shared with meselec-finance)

create extension if not exists pgcrypto;

-- ═══════════════════════════════════════════════════════════════════
-- 1. NODES — entities in the knowledge graph
-- ═══════════════════════════════════════════════════════════════════

create table if not exists public.cockpit_nodes (
  id          uuid primary key default gen_random_uuid(),
  type        text not null
              check (type in (
                'personne', 'societe', 'chantier', 'engagement',
                'decision', 'document', 'processus'
              )),
  label       text not null,
  data        jsonb not null default '{}',
  summary     text,
  source      text,
  societe_id  uuid references public.daf_societes(id),
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists cockpit_nodes_type_idx
  on public.cockpit_nodes (type);
create index if not exists cockpit_nodes_societe_idx
  on public.cockpit_nodes (societe_id) where societe_id is not null;
create index if not exists cockpit_nodes_label_trgm_idx
  on public.cockpit_nodes using gin (label gin_trgm_ops);
create index if not exists cockpit_nodes_data_idx
  on public.cockpit_nodes using gin (data);

comment on table public.cockpit_nodes is
  'Entities in the Cockpit knowledge graph: people, companies, projects, commitments, decisions, documents.';

-- ═══════════════════════════════════════════════════════════════════
-- 2. EDGES — relationships between nodes
-- ═══════════════════════════════════════════════════════════════════

create table if not exists public.cockpit_edges (
  id          uuid primary key default gen_random_uuid(),
  from_node   uuid not null references public.cockpit_nodes(id) on delete cascade,
  to_node     uuid not null references public.cockpit_nodes(id) on delete cascade,
  relation    text not null,
  data        jsonb not null default '{}',
  active      boolean not null default true,
  created_at  timestamptz not null default now(),

  constraint cockpit_edges_no_self check (from_node <> to_node)
);

create index if not exists cockpit_edges_from_idx
  on public.cockpit_edges (from_node);
create index if not exists cockpit_edges_to_idx
  on public.cockpit_edges (to_node);
create index if not exists cockpit_edges_relation_idx
  on public.cockpit_edges (relation);

comment on table public.cockpit_edges is
  'Directed relationships between nodes: travaille_sur, doit, responsable_de, a_decide, prefere_canal, document_de, etc.';

-- ═══════════════════════════════════════════════════════════════════
-- 3. EVENTS — the memory / audit trail
-- ═══════════════════════════════════════════════════════════════════

create table if not exists public.cockpit_events (
  id          uuid primary key default gen_random_uuid(),
  node_id     uuid references public.cockpit_nodes(id) on delete set null,
  edge_id     uuid references public.cockpit_edges(id) on delete set null,
  event_type  text not null,
  content     text,
  data        jsonb not null default '{}',
  source      text not null default 'systeme',
  created_at  timestamptz not null default now()
);

create index if not exists cockpit_events_node_idx
  on public.cockpit_events (node_id) where node_id is not null;
create index if not exists cockpit_events_type_idx
  on public.cockpit_events (event_type);
create index if not exists cockpit_events_created_idx
  on public.cockpit_events (created_at desc);

comment on table public.cockpit_events is
  'Audit trail and learning memory: relance_envoyee, decision_prise, correction_utilisateur, document_recu, engagement_cree, engagement_clos.';

-- ═══════════════════════════════════════════════════════════════════
-- 4. CONVERSATIONS — WhatsApp thread state
-- ═══════════════════════════════════════════════════════════════════

create table if not exists public.cockpit_conversations (
  id          uuid primary key default gen_random_uuid(),
  user_phone  text not null,
  user_name   text,
  messages    jsonb not null default '[]',
  context     jsonb not null default '{}',
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists cockpit_conversations_phone_idx
  on public.cockpit_conversations (user_phone) where active = true;

comment on table public.cockpit_conversations is
  'WhatsApp conversation state for each user, keeping recent message history for context continuity.';

-- ═══════════════════════════════════════════════════════════════════
-- 5. AUTONOMOUS LOOPS — configuration and run tracking
-- ═══════════════════════════════════════════════════════════════════

create table if not exists public.cockpit_loops (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  description text,
  cron        text not null,
  enabled     boolean not null default true,
  config      jsonb not null default '{}',
  last_run_at timestamptz,
  last_status text check (last_status in ('success', 'error', 'skipped')),
  last_error  text,
  created_at  timestamptz not null default now()
);

comment on table public.cockpit_loops is
  'Autonomous loop registry: each row is a recurring process (briefing, relance, veille AO, etc.) with its cron schedule and last run status.';

-- Seed the initial loops
insert into public.cockpit_loops (name, description, cron, enabled) values
  ('briefing_quotidien',    'Briefing WhatsApp a 7h30 pour Mathieu et Rida',              '30 5 * * 1-5', true),
  ('relance_documentaire',  'Relance documents manquants > 3j sans reponse',              '0 9 * * 1-5',  true),
  ('suivi_paiements',       'Relance factures echues via Pennylane/RMSFin',                '0 10 * * 1-5', true),
  ('pilotage_taskforce',    'Suivi plans action, taches ouvertes, documents manquants',    '0 8 * * 1-5',  true),
  ('relance_mails_commerciaux', 'Relance mails envoyes sans reponse > 3j',                '0 14 * * 1-5', false),
  ('preparation_rdv',       'Genere support de presentation la veille des RDV',            '0 18 * * *',   false),
  ('veille_ao',             'Scan des sources AO publiques, scoring, proposition',         '0 7,14 * * 1-5', false)
on conflict (name) do nothing;

-- ═══════════════════════════════════════════════════════════════════
-- 6. PREFERENCES — learned user/contact preferences
-- ═══════════════════════════════════════════════════════════════════

create table if not exists public.cockpit_preferences (
  id          uuid primary key default gen_random_uuid(),
  node_id     uuid not null references public.cockpit_nodes(id) on delete cascade,
  key         text not null,
  value       text not null,
  learned_at  timestamptz not null default now(),
  source      text not null default 'observation',

  constraint cockpit_preferences_unique unique (node_id, key)
);

comment on table public.cockpit_preferences is
  'Learned preferences per entity: preferred channel, tone (tu/vous), relance timing, etc.';

-- ═══════════════════════════════════════════════════════════════════
-- 7. Helper functions
-- ═══════════════════════════════════════════════════════════════════

create or replace function cockpit_touch_node()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger cockpit_nodes_updated
  before update on public.cockpit_nodes
  for each row execute function cockpit_touch_node();

create trigger cockpit_conversations_updated
  before update on public.cockpit_conversations
  for each row execute function cockpit_touch_node();

-- ═══════════════════════════════════════════════════════════════════
-- 8. RLS (Row Level Security)
-- ═══════════════════════════════════════════════════════════════════

alter table public.cockpit_nodes enable row level security;
alter table public.cockpit_edges enable row level security;
alter table public.cockpit_events enable row level security;
alter table public.cockpit_conversations enable row level security;
alter table public.cockpit_loops enable row level security;
alter table public.cockpit_preferences enable row level security;

create policy "cockpit_nodes_auth" on public.cockpit_nodes
  for all using (
    auth.uid() is not null
    and exists (select 1 from public.daf_allowed_emails where email = auth.jwt()->>'email')
  );

create policy "cockpit_edges_auth" on public.cockpit_edges
  for all using (
    auth.uid() is not null
    and exists (select 1 from public.daf_allowed_emails where email = auth.jwt()->>'email')
  );

create policy "cockpit_events_auth" on public.cockpit_events
  for all using (
    auth.uid() is not null
    and exists (select 1 from public.daf_allowed_emails where email = auth.jwt()->>'email')
  );

create policy "cockpit_conversations_auth" on public.cockpit_conversations
  for all using (
    auth.uid() is not null
    and exists (select 1 from public.daf_allowed_emails where email = auth.jwt()->>'email')
  );

create policy "cockpit_loops_auth" on public.cockpit_loops
  for all using (
    auth.uid() is not null
    and exists (select 1 from public.daf_allowed_emails where email = auth.jwt()->>'email')
  );

create policy "cockpit_preferences_auth" on public.cockpit_preferences
  for all using (
    auth.uid() is not null
    and exists (select 1 from public.daf_allowed_emails where email = auth.jwt()->>'email')
  );
