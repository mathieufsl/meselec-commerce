-- Colonnes de suivi des AO (vue liste façon tableur : remplace l'Excel de suivi tenu à côté).
alter table public.appels_offres
  add column if not exists heure_limite_depot time,
  add column if not exists chiffreur text,
  add column if not exists lots_pour_nous text,
  add column if not exists visite_statut text,
  add column if not exists visite_note text,
  add column if not exists certifs_exigees text,
  add column if not exists certifs_alerte boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'appels_offres_visite_statut_check'
  ) then
    alter table public.appels_offres
      add constraint appels_offres_visite_statut_check
      check (visite_statut is null or visite_statut in ('aucune', 'libre', 'obligatoire', 'faite'));
  end if;
end $$;
