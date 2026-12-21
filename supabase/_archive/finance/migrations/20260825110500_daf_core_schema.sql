-- Core schema for Meselec Finance DAF app.
-- Run this in the finance Supabase project (tewhgpsuwjlufqbeiwen).

create extension if not exists pgcrypto;

create table if not exists public.daf_allowed_emails (
  email text primary key,
  created_at timestamptz not null default now()
);

create table if not exists public.daf_settings (
  id int primary key default 1,
  alert_treso_threshold numeric(14,2) not null default 0,
  tva_standard_rate numeric(8,4) not null default 0.20,
  tva_credit_reported numeric(14,2) not null default 0,
  exercise_start date null,
  exercise_end date null,
  updated_at timestamptz not null default now(),
  constraint daf_settings_single_row check (id = 1)
);

insert into public.daf_settings (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.daf_client_payment_terms (
  id uuid primary key default gen_random_uuid(),
  client_name text not null,
  payment_terms_label text not null default '45 FDM',
  delay_days int not null default 45,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists daf_client_payment_terms_client_name_idx
  on public.daf_client_payment_terms (client_name);

create table if not exists public.daf_recurring_payments (
  id uuid primary key default gen_random_uuid(),
  account_number text not null,
  account_label text not null,
  provider_name text not null,
  periodicity text not null check (periodicity in ('mensuel', 'trimestriel', 'annuel', 'ponctuel')),
  amount_ht numeric(14,2) not null default 0,
  amount_tva numeric(14,2) not null default 0,
  amount_ttc numeric(14,2) not null default 0,
  starts_on date null,
  ends_on date null,
  notes text null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.daf_payroll_assumptions (
  id int primary key default 1,
  urssaf_rate numeric(8,4) not null default 0.23,
  mutuelle_rate numeric(8,4) not null default 0.037,
  retraite_rate numeric(8,4) not null default 0.017,
  updated_at timestamptz not null default now(),
  constraint daf_payroll_assumptions_single_row check (id = 1)
);

insert into public.daf_payroll_assumptions (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.daf_payroll_lines (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  category text null,
  sector text null,
  status text not null default 'actif',
  net_monthly numeric(14,2) not null default 0,
  effective_from date null,
  effective_to date null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.daf_cca_forecast (
  id uuid primary key default gen_random_uuid(),
  account_number text not null,
  account_label text not null,
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  kind text not null check (kind in ('apport', 'remboursement')),
  amount numeric(14,2) not null default 0,
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint daf_cca_forecast_unique unique (account_number, month_key, kind)
);

create table if not exists public.daf_forecast_opex_lines (
  id uuid primary key default gen_random_uuid(),
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  account_number text not null,
  account_label text not null,
  amount numeric(14,2) not null default 0,
  source text not null default 'forecast',
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists daf_forecast_opex_lines_month_key_idx
  on public.daf_forecast_opex_lines (month_key);

create table if not exists public.daf_treso_snapshot (
  month_key text primary key check (month_key ~ '^\d{4}-\d{2}$'),
  opening_balance numeric(14,2) not null default 0,
  closing_balance numeric(14,2) not null default 0,
  notes text null,
  refreshed_at timestamptz not null default now()
);

create table if not exists public.daf_pnl_budget_lines (
  id uuid primary key default gen_random_uuid(),
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  account_number text not null,
  account_label text not null,
  category text null,
  planned_amount numeric(14,2) not null default 0,
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint daf_pnl_budget_lines_unique unique (month_key, account_number)
);

create table if not exists public.daf_cost_killing_levers (
  id uuid primary key default gen_random_uuid(),
  lever_name text not null,
  account_number text null,
  account_label text null,
  reduction_percent numeric(8,4) not null default 0,
  expected_monthly_saving numeric(14,2) not null default 0,
  active boolean not null default true,
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.daf_scenarios (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  label text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.daf_scenarios (code, label)
values ('base', 'Scenario Base')
on conflict (code) do nothing;

create table if not exists public.daf_treso_frozen_ref (
  month_key text primary key check (month_key ~ '^\d{4}-\d{2}$'),
  amount numeric(14,2) not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.erp_cache_sync_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  status text not null check (status in ('ok', 'error')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.erp_cache_trial_balance_months (
  month_key text primary key check (month_key ~ '^\d{4}-\d{2}$'),
  rows jsonb not null default '[]'::jsonb,
  error text null,
  refreshed_at timestamptz not null default now()
);

create table if not exists public.erp_cache_client_invoices (
  id int primary key default 1,
  invoices jsonb not null default '[]'::jsonb,
  customers_by_id jsonb not null default '{}'::jsonb,
  refreshed_at timestamptz null,
  updated_at timestamptz not null default now(),
  constraint erp_cache_client_invoices_single_row check (id = 1)
);

insert into public.erp_cache_client_invoices (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.erp_cache_supplier_invoices (
  id int primary key default 1,
  invoices jsonb not null default '[]'::jsonb,
  refreshed_at timestamptz null,
  updated_at timestamptz not null default now(),
  constraint erp_cache_supplier_invoices_single_row check (id = 1)
);

insert into public.erp_cache_supplier_invoices (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.erp_cache_bank_summary (
  id int primary key default 1,
  payload jsonb not null default '{}'::jsonb,
  refreshed_at timestamptz null,
  updated_at timestamptz not null default now(),
  constraint erp_cache_bank_summary_single_row check (id = 1)
);

insert into public.erp_cache_bank_summary (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.erp_cache_chantiers (
  id int primary key default 1,
  rows jsonb not null default '[]'::jsonb,
  refreshed_at timestamptz null,
  updated_at timestamptz not null default now(),
  constraint erp_cache_chantiers_single_row check (id = 1)
);

insert into public.erp_cache_chantiers (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.erp_cache_ca_projete (
  id int primary key default 1,
  rows jsonb not null default '[]'::jsonb,
  refreshed_at timestamptz null,
  updated_at timestamptz not null default now(),
  constraint erp_cache_ca_projete_single_row check (id = 1)
);

insert into public.erp_cache_ca_projete (id)
values (1)
on conflict (id) do nothing;

create or replace function public.set_row_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_daf_client_payment_terms_updated_at on public.daf_client_payment_terms;
create trigger trg_daf_client_payment_terms_updated_at before update on public.daf_client_payment_terms for each row execute function public.set_row_updated_at();
drop trigger if exists trg_daf_recurring_payments_updated_at on public.daf_recurring_payments;
create trigger trg_daf_recurring_payments_updated_at before update on public.daf_recurring_payments for each row execute function public.set_row_updated_at();
drop trigger if exists trg_daf_payroll_lines_updated_at on public.daf_payroll_lines;
create trigger trg_daf_payroll_lines_updated_at before update on public.daf_payroll_lines for each row execute function public.set_row_updated_at();
drop trigger if exists trg_daf_cca_forecast_updated_at on public.daf_cca_forecast;
create trigger trg_daf_cca_forecast_updated_at before update on public.daf_cca_forecast for each row execute function public.set_row_updated_at();
drop trigger if exists trg_daf_forecast_opex_lines_updated_at on public.daf_forecast_opex_lines;
create trigger trg_daf_forecast_opex_lines_updated_at before update on public.daf_forecast_opex_lines for each row execute function public.set_row_updated_at();
drop trigger if exists trg_daf_pnl_budget_lines_updated_at on public.daf_pnl_budget_lines;
create trigger trg_daf_pnl_budget_lines_updated_at before update on public.daf_pnl_budget_lines for each row execute function public.set_row_updated_at();
drop trigger if exists trg_daf_cost_killing_levers_updated_at on public.daf_cost_killing_levers;
create trigger trg_daf_cost_killing_levers_updated_at before update on public.daf_cost_killing_levers for each row execute function public.set_row_updated_at();
drop trigger if exists trg_daf_scenarios_updated_at on public.daf_scenarios;
create trigger trg_daf_scenarios_updated_at before update on public.daf_scenarios for each row execute function public.set_row_updated_at();
drop trigger if exists trg_daf_settings_updated_at on public.daf_settings;
create trigger trg_daf_settings_updated_at before update on public.daf_settings for each row execute function public.set_row_updated_at();
drop trigger if exists trg_daf_payroll_assumptions_updated_at on public.daf_payroll_assumptions;
create trigger trg_daf_payroll_assumptions_updated_at before update on public.daf_payroll_assumptions for each row execute function public.set_row_updated_at();
drop trigger if exists trg_erp_cache_client_invoices_updated_at on public.erp_cache_client_invoices;
create trigger trg_erp_cache_client_invoices_updated_at before update on public.erp_cache_client_invoices for each row execute function public.set_row_updated_at();
drop trigger if exists trg_erp_cache_supplier_invoices_updated_at on public.erp_cache_supplier_invoices;
create trigger trg_erp_cache_supplier_invoices_updated_at before update on public.erp_cache_supplier_invoices for each row execute function public.set_row_updated_at();
drop trigger if exists trg_erp_cache_bank_summary_updated_at on public.erp_cache_bank_summary;
create trigger trg_erp_cache_bank_summary_updated_at before update on public.erp_cache_bank_summary for each row execute function public.set_row_updated_at();
drop trigger if exists trg_erp_cache_chantiers_updated_at on public.erp_cache_chantiers;
create trigger trg_erp_cache_chantiers_updated_at before update on public.erp_cache_chantiers for each row execute function public.set_row_updated_at();
drop trigger if exists trg_erp_cache_ca_projete_updated_at on public.erp_cache_ca_projete;
create trigger trg_erp_cache_ca_projete_updated_at before update on public.erp_cache_ca_projete for each row execute function public.set_row_updated_at();

create or replace function public.daf_has_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.daf_allowed_emails dae
      join auth.users u on lower(u.email) = lower(dae.email)
      where u.id = auth.uid()
    );
$$;

revoke all on function public.daf_has_access() from public;
grant execute on function public.daf_has_access() to authenticated;

do $$
declare
  _tbl text;
begin
  for _tbl in
    select unnest(array[
      'daf_allowed_emails',
      'daf_settings',
      'daf_client_payment_terms',
      'daf_recurring_payments',
      'daf_payroll_assumptions',
      'daf_payroll_lines',
      'daf_cca_forecast',
      'daf_forecast_opex_lines',
      'daf_treso_snapshot',
      'daf_pnl_budget_lines',
      'daf_cost_killing_levers',
      'daf_scenarios',
      'daf_treso_frozen_ref',
      'erp_cache_sync_runs',
      'erp_cache_trial_balance_months',
      'erp_cache_client_invoices',
      'erp_cache_supplier_invoices',
      'erp_cache_bank_summary',
      'erp_cache_chantiers',
      'erp_cache_ca_projete'
    ])
  loop
    execute format('alter table public.%I enable row level security', _tbl);
    execute format('drop policy if exists %I on public.%I', _tbl || '_sel', _tbl);
    execute format('create policy %I on public.%I for select to authenticated using (public.daf_has_access())', _tbl || '_sel', _tbl);
    execute format('drop policy if exists %I on public.%I', _tbl || '_ins', _tbl);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.daf_has_access())', _tbl || '_ins', _tbl);
    execute format('drop policy if exists %I on public.%I', _tbl || '_upd', _tbl);
    execute format('create policy %I on public.%I for update to authenticated using (public.daf_has_access()) with check (public.daf_has_access())', _tbl || '_upd', _tbl);
    execute format('drop policy if exists %I on public.%I', _tbl || '_del', _tbl);
    execute format('create policy %I on public.%I for delete to authenticated using (public.daf_has_access())', _tbl || '_del', _tbl);
    execute format('grant select, insert, update, delete on public.%I to authenticated', _tbl);
  end loop;
end $$;
