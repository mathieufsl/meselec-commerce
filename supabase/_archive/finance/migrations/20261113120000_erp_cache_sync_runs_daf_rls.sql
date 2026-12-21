-- Projet Supabase partagé Commerce + DAF (tewhgps…).
-- erp_cache_sync_runs (et quelques erp_cache_*) n'avaient que des policies
-- Commerce (commerce_can_edit_module admin). Un compte DAF hors allowlist
-- Commerce ne pouvait pas journaliser la sync quotidienne → toast RLS +
-- écarts de fraîcheur entre profils.
--
-- Policies PERMISSIVE : DAF OU Commerce admin.

drop policy if exists erp_cache_sync_runs_daf_all on public.erp_cache_sync_runs;
create policy erp_cache_sync_runs_daf_all
  on public.erp_cache_sync_runs
  for all
  to authenticated
  using (public.daf_has_access())
  with check (public.daf_has_access());

drop policy if exists erp_cache_clients_daf_sel on public.erp_cache_clients;
create policy erp_cache_clients_daf_sel
  on public.erp_cache_clients
  for select
  to authenticated
  using (public.daf_has_access());

drop policy if exists erp_cache_employes_daf_sel on public.erp_cache_employes;
create policy erp_cache_employes_daf_sel
  on public.erp_cache_employes
  for select
  to authenticated
  using (public.daf_has_access());

drop policy if exists erp_cache_fournisseurs_daf_sel on public.erp_cache_fournisseurs;
create policy erp_cache_fournisseurs_daf_sel
  on public.erp_cache_fournisseurs
  for select
  to authenticated
  using (public.daf_has_access());
