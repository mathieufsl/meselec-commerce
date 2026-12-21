-- Journal append-only de toutes les saisies budget (P&L + Tréso Forecast).
-- Pas d'UI : on garde l'historique en base même si le snapshot est écrasé.
-- + id texte sur daf_treso_flux pour les lignes fcst:…

alter table public.daf_treso_flux
  alter column id type text using id::text;

alter table public.daf_treso_flux
  alter column id set default gen_random_uuid()::text;

create table if not exists public.daf_budget_events (
  id uuid primary key default gen_random_uuid(),
  societe_id uuid not null references public.daf_societes(id) on delete cascade,
  -- pnl_forecast | treso_forecast | treso_forecast_delete
  kind text not null,
  line_key text not null,
  account_number text null,
  account_label text null,
  month_key text null,
  amount numeric(14, 2) null,
  payload jsonb not null default '{}'::jsonb,
  created_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists daf_budget_events_societe_created_idx
  on public.daf_budget_events (societe_id, created_at desc);

create index if not exists daf_budget_events_line_idx
  on public.daf_budget_events (societe_id, line_key, month_key);

alter table public.daf_budget_events enable row level security;

drop policy if exists daf_budget_events_sel on public.daf_budget_events;
create policy daf_budget_events_sel
  on public.daf_budget_events
  for select
  to authenticated
  using (public.daf_has_access());

drop policy if exists daf_budget_events_ins on public.daf_budget_events;
create policy daf_budget_events_ins
  on public.daf_budget_events
  for insert
  to authenticated
  with check (public.daf_has_access());

-- Pas d'update / delete : journal immuable.
grant select, insert on public.daf_budget_events to authenticated;
