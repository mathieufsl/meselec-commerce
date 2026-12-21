-- Multi-sociétés DAF : MESELEC, MESTP, MESTERTIAIRE

create table if not exists public.daf_societes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  nom text not null,
  groupe text not null default 'BTP',
  siren text null,
  pennylane_key_env text not null,
  actif boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.daf_societes (id, code, nom, groupe, pennylane_key_env)
values
  ('a0000001-0000-4000-8000-000000000001', 'MESELEC', 'MESELEC', 'BTP', 'MESELEC'),
  ('a0000002-0000-4000-8000-000000000002', 'MESTP', 'MESTP', 'BTP', 'MESTP'),
  ('a0000003-0000-4000-8000-000000000003', 'MESTERTIAIRE', 'MESTERTIAIRE', 'BTP', 'MESTERTIAIRE')
on conflict (code) do update
set nom = excluded.nom, groupe = excluded.groupe, pennylane_key_env = excluded.pennylane_key_env;

-- ---------------------------------------------------------------------------
-- societe_id sur tables métier (données existantes → MESELEC)
-- ---------------------------------------------------------------------------

alter table public.daf_client_payment_terms
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.daf_client_payment_terms
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.daf_client_payment_terms alter column societe_id set not null;
create index if not exists daf_client_payment_terms_societe_idx
  on public.daf_client_payment_terms (societe_id);

alter table public.daf_recurring_payments
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.daf_recurring_payments
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.daf_recurring_payments alter column societe_id set not null;
create index if not exists daf_recurring_payments_societe_idx
  on public.daf_recurring_payments (societe_id);

alter table public.daf_payroll_lines
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.daf_payroll_lines
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.daf_payroll_lines alter column societe_id set not null;
create index if not exists daf_payroll_lines_societe_idx
  on public.daf_payroll_lines (societe_id);

alter table public.daf_cca_forecast
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.daf_cca_forecast
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.daf_cca_forecast alter column societe_id set not null;
alter table public.daf_cca_forecast drop constraint if exists daf_cca_forecast_unique;
alter table public.daf_cca_forecast
  add constraint daf_cca_forecast_unique unique (societe_id, account_number, month_key, kind);

alter table public.daf_forecast_opex_lines
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.daf_forecast_opex_lines
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.daf_forecast_opex_lines alter column societe_id set not null;
create index if not exists daf_forecast_opex_lines_societe_idx
  on public.daf_forecast_opex_lines (societe_id);

alter table public.daf_pnl_budget_lines
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.daf_pnl_budget_lines
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.daf_pnl_budget_lines alter column societe_id set not null;
alter table public.daf_pnl_budget_lines drop constraint if exists daf_pnl_budget_lines_unique;
alter table public.daf_pnl_budget_lines
  add constraint daf_pnl_budget_lines_unique unique (societe_id, month_key, account_number);

alter table public.daf_cost_killing_levers
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.daf_cost_killing_levers
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.daf_cost_killing_levers alter column societe_id set not null;
create index if not exists daf_cost_killing_levers_societe_idx
  on public.daf_cost_killing_levers (societe_id);

-- Settings & payroll assumptions : une ligne par société
alter table public.daf_settings drop constraint if exists daf_settings_single_row;
alter table public.daf_settings
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.daf_settings
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.daf_settings alter column societe_id set not null;
alter table public.daf_settings drop constraint if exists daf_settings_pkey;
alter table public.daf_settings add primary key (societe_id);
alter table public.daf_settings drop column if exists id;

insert into public.daf_settings (societe_id, alert_treso_threshold, tva_standard_rate, tva_credit_reported)
select s.id, 0, 0.20, 0
from public.daf_societes s
where s.code in ('MESTP', 'MESTERTIAIRE')
on conflict (societe_id) do nothing;

alter table public.daf_payroll_assumptions drop constraint if exists daf_payroll_assumptions_single_row;
alter table public.daf_payroll_assumptions
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.daf_payroll_assumptions
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.daf_payroll_assumptions alter column societe_id set not null;
alter table public.daf_payroll_assumptions drop constraint if exists daf_payroll_assumptions_pkey;
alter table public.daf_payroll_assumptions add primary key (societe_id);
alter table public.daf_payroll_assumptions drop column if exists id;

insert into public.daf_payroll_assumptions (societe_id)
select s.id
from public.daf_societes s
where s.code in ('MESTP', 'MESTERTIAIRE')
on conflict (societe_id) do nothing;

alter table public.daf_treso_snapshot
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.daf_treso_snapshot
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.daf_treso_snapshot alter column societe_id set not null;
alter table public.daf_treso_snapshot drop constraint if exists daf_treso_snapshot_pkey;
alter table public.daf_treso_snapshot add primary key (societe_id, month_key);

alter table public.daf_treso_frozen_ref
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.daf_treso_frozen_ref
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.daf_treso_frozen_ref alter column societe_id set not null;
alter table public.daf_treso_frozen_ref drop constraint if exists daf_treso_frozen_ref_pkey;
alter table public.daf_treso_frozen_ref add primary key (societe_id, month_key);

-- ---------------------------------------------------------------------------
-- Caches ERP : une entrée par société
-- ---------------------------------------------------------------------------

alter table public.erp_cache_client_invoices drop constraint if exists erp_cache_client_invoices_single_row;
alter table public.erp_cache_client_invoices
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.erp_cache_client_invoices
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.erp_cache_client_invoices alter column societe_id set not null;
alter table public.erp_cache_client_invoices drop constraint if exists erp_cache_client_invoices_pkey;
alter table public.erp_cache_client_invoices add primary key (societe_id);
alter table public.erp_cache_client_invoices drop column if exists id;

insert into public.erp_cache_client_invoices (societe_id)
select s.id from public.daf_societes s where s.code in ('MESTP', 'MESTERTIAIRE')
on conflict (societe_id) do nothing;

alter table public.erp_cache_supplier_invoices drop constraint if exists erp_cache_supplier_invoices_single_row;
alter table public.erp_cache_supplier_invoices
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.erp_cache_supplier_invoices
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.erp_cache_supplier_invoices alter column societe_id set not null;
alter table public.erp_cache_supplier_invoices drop constraint if exists erp_cache_supplier_invoices_pkey;
alter table public.erp_cache_supplier_invoices add primary key (societe_id);
alter table public.erp_cache_supplier_invoices drop column if exists id;

insert into public.erp_cache_supplier_invoices (societe_id)
select s.id from public.daf_societes s where s.code in ('MESTP', 'MESTERTIAIRE')
on conflict (societe_id) do nothing;

alter table public.erp_cache_bank_summary drop constraint if exists erp_cache_bank_summary_single_row;
alter table public.erp_cache_bank_summary
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.erp_cache_bank_summary
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.erp_cache_bank_summary alter column societe_id set not null;
alter table public.erp_cache_bank_summary drop constraint if exists erp_cache_bank_summary_pkey;
alter table public.erp_cache_bank_summary add primary key (societe_id);
alter table public.erp_cache_bank_summary drop column if exists id;

insert into public.erp_cache_bank_summary (societe_id)
select s.id from public.daf_societes s where s.code in ('MESTP', 'MESTERTIAIRE')
on conflict (societe_id) do nothing;

alter table public.erp_cache_chantiers drop constraint if exists erp_cache_chantiers_single_row;
alter table public.erp_cache_chantiers
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.erp_cache_chantiers
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.erp_cache_chantiers alter column societe_id set not null;
alter table public.erp_cache_chantiers drop constraint if exists erp_cache_chantiers_pkey;
alter table public.erp_cache_chantiers add primary key (societe_id);
alter table public.erp_cache_chantiers drop column if exists id;

insert into public.erp_cache_chantiers (societe_id)
select s.id from public.daf_societes s where s.code in ('MESTP', 'MESTERTIAIRE')
on conflict (societe_id) do nothing;

alter table public.erp_cache_ca_projete drop constraint if exists erp_cache_ca_projete_single_row;
alter table public.erp_cache_ca_projete
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.erp_cache_ca_projete
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.erp_cache_ca_projete alter column societe_id set not null;
alter table public.erp_cache_ca_projete drop constraint if exists erp_cache_ca_projete_pkey;
alter table public.erp_cache_ca_projete add primary key (societe_id);
alter table public.erp_cache_ca_projete drop column if exists id;

insert into public.erp_cache_ca_projete (societe_id)
select s.id from public.daf_societes s where s.code in ('MESTP', 'MESTERTIAIRE')
on conflict (societe_id) do nothing;

alter table public.erp_cache_trial_balance_months
  add column if not exists societe_id uuid references public.daf_societes(id) on delete cascade;
update public.erp_cache_trial_balance_months
set societe_id = 'a0000001-0000-4000-8000-000000000001'
where societe_id is null;
alter table public.erp_cache_trial_balance_months alter column societe_id set not null;
alter table public.erp_cache_trial_balance_months drop constraint if exists erp_cache_trial_balance_months_pkey;
alter table public.erp_cache_trial_balance_months add primary key (societe_id, month_key);

alter table public.erp_cache_sync_runs
  add column if not exists societe_id uuid null references public.daf_societes(id) on delete set null;

-- RLS daf_societes
alter table public.daf_societes enable row level security;
drop policy if exists daf_societes_sel on public.daf_societes;
create policy daf_societes_sel on public.daf_societes for select to authenticated using (public.daf_has_access());
grant select on public.daf_societes to authenticated;

drop trigger if exists trg_daf_societes_updated_at on public.daf_societes;
create trigger trg_daf_societes_updated_at before update on public.daf_societes for each row execute function public.set_row_updated_at();
