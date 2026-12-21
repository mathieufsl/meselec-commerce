-- Gestion tréso (ligne de flottaison) : flux saisis / ajustements et réglages par entité.
-- Les flux Pennylane (factures, banque) restent calculés côté client depuis le DafStore :
-- cette table ne stocke que les flux manuels et les ajustements (date, statut, affacturage…)
-- posés sur un flux Pennylane via ref_id.

create table if not exists public.daf_treso_flux (
  id uuid primary key default gen_random_uuid(),
  societe_id uuid not null references public.daf_societes(id) on delete cascade,
  -- null = flux manuel ; sinon id du flux calculé (ex. "ci:32899698348032") qu'on ajuste.
  ref_id text null,
  sens text not null default 'sortie' check (sens in ('entree', 'sortie')),
  -- null sur un ajustement = catégorie d'origine conservée.
  categorie text null,
  libelle text not null default '',
  montant_ht numeric(14, 2) not null default 0,
  taux_tva numeric(6, 4) not null default 0.2,
  date_flux date null,
  recurrence text not null default 'ponctuel'
    check (recurrence in ('ponctuel', 'mensuel', 'trimestriel', 'personnalise')),
  recurrence_mois integer null,
  recurrence_fin date null,
  statut text null check (statut in ('realise', 'certain', 'probable', 'hypothese')),
  chantier text null,
  affacture boolean null,
  type_client text null check (type_client in ('public', 'prive', 'sous_traitance')),
  supprime boolean not null default false,
  updated_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Index non partiel (les NULL restent distincts) pour l'upsert PostgREST on_conflict.
create unique index if not exists daf_treso_flux_ref_uidx
  on public.daf_treso_flux (societe_id, ref_id);
create index if not exists daf_treso_flux_societe_idx on public.daf_treso_flux (societe_id);

create table if not exists public.daf_treso_reglages (
  societe_id uuid primary key references public.daf_societes(id) on delete cascade,
  reglages jsonb not null default '{}'::jsonb,
  updated_by uuid null references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.daf_treso_flux enable row level security;
alter table public.daf_treso_reglages enable row level security;

drop policy if exists daf_treso_flux_all on public.daf_treso_flux;
create policy daf_treso_flux_all
  on public.daf_treso_flux
  for all
  to authenticated
  using (public.daf_has_access())
  with check (public.daf_has_access());

drop policy if exists daf_treso_reglages_all on public.daf_treso_reglages;
create policy daf_treso_reglages_all
  on public.daf_treso_reglages
  for all
  to authenticated
  using (public.daf_has_access())
  with check (public.daf_has_access());

grant select, insert, update, delete on public.daf_treso_flux to authenticated;
grant select, insert, update, delete on public.daf_treso_reglages to authenticated;

drop trigger if exists trg_daf_treso_flux_updated_at on public.daf_treso_flux;
create trigger trg_daf_treso_flux_updated_at
before update on public.daf_treso_flux
for each row execute function public.set_row_updated_at();

drop trigger if exists trg_daf_treso_reglages_updated_at on public.daf_treso_reglages;
create trigger trg_daf_treso_reglages_updated_at
before update on public.daf_treso_reglages
for each row execute function public.set_row_updated_at();
