-- Stratégie : état du modèle « Plan 2026-2032 » (paramètres saisis, lignes ajoutées).
-- Une ligne par plan. Lecture : module admin (lecteur ou éditeur) ; écriture : éditeur du module admin.

create table if not exists public.strat_plan_states (
  id text primary key,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

comment on table public.strat_plan_states is
  'État du modèle stratégique (page /strategie) : clés meselec_* du modèle et champs modifiés.';

alter table public.strat_plan_states enable row level security;

drop policy if exists strat_plan_states_select on public.strat_plan_states;
create policy strat_plan_states_select on public.strat_plan_states
  for select to authenticated
  using (public.commerce_can_read_module(auth.uid(), 'admin'));

drop policy if exists strat_plan_states_insert on public.strat_plan_states;
create policy strat_plan_states_insert on public.strat_plan_states
  for insert to authenticated
  with check (public.commerce_can_edit_module(auth.uid(), 'admin'));

drop policy if exists strat_plan_states_update on public.strat_plan_states;
create policy strat_plan_states_update on public.strat_plan_states
  for update to authenticated
  using (public.commerce_can_edit_module(auth.uid(), 'admin'))
  with check (public.commerce_can_edit_module(auth.uid(), 'admin'));

drop trigger if exists strat_plan_states_updated_at on public.strat_plan_states;
create trigger strat_plan_states_updated_at
  before update on public.strat_plan_states
  for each row execute function public.set_row_updated_at();

-- Historique : versions nommées ou automatiques (une par jour au premier enregistrement).
create table if not exists public.strat_plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id text not null,
  label text not null,
  kind text not null default 'manual' check (kind in ('manual', 'auto', 'restore')),
  state jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  created_by_name text
);

create index if not exists strat_plan_versions_plan_created_idx
  on public.strat_plan_versions (plan_id, created_at desc);

comment on table public.strat_plan_versions is
  'Historique des versions du modèle stratégique (restauration possible depuis /strategie).';

alter table public.strat_plan_versions enable row level security;

drop policy if exists strat_plan_versions_select on public.strat_plan_versions;
create policy strat_plan_versions_select on public.strat_plan_versions
  for select to authenticated
  using (public.commerce_can_read_module(auth.uid(), 'admin'));

drop policy if exists strat_plan_versions_insert on public.strat_plan_versions;
create policy strat_plan_versions_insert on public.strat_plan_versions
  for insert to authenticated
  with check (public.commerce_can_edit_module(auth.uid(), 'admin'));

drop policy if exists strat_plan_versions_delete on public.strat_plan_versions;
create policy strat_plan_versions_delete on public.strat_plan_versions
  for delete to authenticated
  using (public.commerce_can_edit_module(auth.uid(), 'admin'));
