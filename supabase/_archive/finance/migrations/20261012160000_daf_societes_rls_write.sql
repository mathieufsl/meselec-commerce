-- daf_societes : RLS activé sans policy en prod → l'app ne pouvait ni lire ni créer
-- les sociétés ajoutées depuis Réglages (FK erp_cache_*_societe_id_fkey en échec).
-- Déjà appliqué sur rms-commerce (tewhgpsuwjlufqbeiwen) le 2026-10-12.
drop policy if exists daf_societes_sel on public.daf_societes;
create policy daf_societes_sel on public.daf_societes
  for select to authenticated using (public.daf_has_access());
drop policy if exists daf_societes_ins on public.daf_societes;
create policy daf_societes_ins on public.daf_societes
  for insert to authenticated with check (public.daf_has_access());
drop policy if exists daf_societes_upd on public.daf_societes;
create policy daf_societes_upd on public.daf_societes
  for update to authenticated using (public.daf_has_access()) with check (public.daf_has_access());
