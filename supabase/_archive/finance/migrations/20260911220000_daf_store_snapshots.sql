-- Sauvegarde complète du cockpit par société.
-- Le JSON permet de restaurer l'état de travail sans dépendre du navigateur.

create table if not exists public.daf_store_snapshots (
  societe_id uuid primary key references public.daf_societes(id) on delete cascade,
  snapshot jsonb not null default '{}'::jsonb,
  updated_by uuid null references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.daf_store_snapshots enable row level security;

drop policy if exists daf_store_snapshots_sel on public.daf_store_snapshots;
create policy daf_store_snapshots_sel
  on public.daf_store_snapshots
  for select
  to authenticated
  using (public.daf_has_access());

drop policy if exists daf_store_snapshots_ins on public.daf_store_snapshots;
create policy daf_store_snapshots_ins
  on public.daf_store_snapshots
  for insert
  to authenticated
  with check (public.daf_has_access());

drop policy if exists daf_store_snapshots_upd on public.daf_store_snapshots;
create policy daf_store_snapshots_upd
  on public.daf_store_snapshots
  for update
  to authenticated
  using (public.daf_has_access())
  with check (public.daf_has_access());

grant select, insert, update on public.daf_store_snapshots to authenticated;

drop trigger if exists trg_daf_store_snapshots_updated_at on public.daf_store_snapshots;
create trigger trg_daf_store_snapshots_updated_at
before update on public.daf_store_snapshots
for each row execute function public.set_row_updated_at();
