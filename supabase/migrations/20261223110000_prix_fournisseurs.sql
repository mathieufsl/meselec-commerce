-- Base de prix : fournisseurs harmonisés.
-- Les noms saisis par les chiffreurs (« Valmont », « VALMONT », « Sylvania (offre 8005194) »…)
-- sont rattachés à une fiche unique de fournisseurs_commerciaux (alias), avec un type.

alter table public.fournisseurs_commerciaux
  add column if not exists alias text[] not null default '{}',
  add column if not exists type_fournisseur text
    check (type_fournisseur in ('fabricant', 'distributeur', 'loueur', 'sous_traitant', 'bureau_etudes', 'autre'));

create unique index if not exists fournisseurs_commerciaux_nom_norm_idx
  on public.fournisseurs_commerciaux (public.chiffrage_normaliser(nom));

-- Les personnes qui consultent la base de prix (module Appels d'offres) lisent aussi les fournisseurs.
drop policy if exists base_prix_select on public.fournisseurs_commerciaux;
create policy base_prix_select on public.fournisseurs_commerciaux
  for select to authenticated
  using (public.commerce_can_read_module(auth.uid(), 'appels_offres'));

alter table public.chiffrage_postes
  add column if not exists fournisseur_id uuid references public.fournisseurs_commerciaux (id) on delete set null;

create index if not exists chiffrage_postes_fournisseur_idx on public.chiffrage_postes (fournisseur_id);

insert into public.fournisseurs_commerciaux (nom, alias, type_fournisseur, specialites, actif) values
  ('Comatelec (Schréder)', '{comatelec,schreder}', 'fabricant', '{Luminaires}', true),
  ('Eclatec', '{eclatec}', 'fabricant', '{Luminaires}', true),
  ('Sylvania', '{sylvania}', 'fabricant', '{Luminaires}', true),
  ('Signify (Philips)', '{signify,philips}', 'fabricant', '{Luminaires}', true),
  ('Thorn', '{thorn}', 'fabricant', '{Luminaires}', true),
  ('Ragni', '{ragni}', 'fabricant', '{Luminaires}', true),
  ('Aurora', '{aurora}', 'fabricant', '{Luminaires}', true),
  ('Besa Belina', '{besabelina,besa belina}', 'fabricant', '{Luminaires}', true),
  ('Valmont', '{valmont}', 'fabricant', '{Supports}', true),
  ('Petitjean', '{petitjean}', 'fabricant', '{Supports}', true),
  ('Abel', '{abel}', 'fabricant', '{}', true),
  ('Fareco', '{fareco}', 'fabricant', '{Signalisation tricolore}', true),
  ('Aximum', '{aximum}', 'fabricant', '{Signalisation}', true),
  ('Merlin Gerin (Schneider)', '{merlin gerin,schneider}', 'fabricant', '{Appareillage électrique}', true),
  ('Seifel', '{seifel}', 'fabricant', '{Armoires et coffrets}', true),
  ('Grolleau', '{grolleau}', 'fabricant', '{Armoires et coffrets}', true),
  ('Stradal', '{stradal}', 'fabricant', '{Préfabriqué béton}', true),
  ('Rexel', '{rexel}', 'distributeur', '{Matériel électrique}', true),
  ('Redilec', '{redilec}', 'distributeur', '{}', true),
  ('Loxam', '{loxam}', 'loueur', '{Location de matériel}', true),
  ('TPR', '{tpr}', 'sous_traitant', '{}', true),
  ('Roch Service', '{roch service,rochservice}', 'sous_traitant', '{}', true),
  ('Inprelorraine', '{inprelorraine}', null, '{}', true),
  ('RBMR', '{rbmr}', null, '{}', true),
  ('BH Techno', '{bh techno}', null, '{}', true),
  ('Géoréf', '{georef}', 'bureau_etudes', '{Études et données}', true),
  ('France Mesure', '{france mesure}', 'bureau_etudes', '{Études et données}', true),
  ('MyEasyLab', '{myeasylab}', 'bureau_etudes', '{Laboratoire}', true),
  ('Bureau d''études externe', '{be externe}', 'bureau_etudes', '{Études et données}', true)
on conflict (public.chiffrage_normaliser(nom)) do update set
  alias = excluded.alias, type_fournisseur = coalesce(public.fournisseurs_commerciaux.type_fournisseur, excluded.type_fournisseur);

-- Rattache chaque ligne de prix à sa fiche fournisseur (nom exact, alias, ou nom suivi d'un complément).
create or replace function public.chiffrage_rattacher_fournisseurs()
returns integer
language plpgsql
security invoker
as $$
declare
  n integer;
begin
  with brut as (
    select p.id, public.chiffrage_normaliser(coalesce(nullif(btrim(p.fournisseur), ''), p.sous_traitant)) as cle
    from public.chiffrage_postes p
  ),
  cles as (
    select f.id as fid, public.chiffrage_normaliser(f.nom) as k from public.fournisseurs_commerciaux f
    union
    select f.id, public.chiffrage_normaliser(a) from public.fournisseurs_commerciaux f, unnest(f.alias) a
  ),
  choix as (
    select distinct on (b.id) b.id, c.fid
    from brut b
    join cles c on b.cle = c.k or b.cle like c.k || ' %'
    where b.cle <> '' and b.cle <> 'x'
    order by b.id, length(c.k) desc
  )
  update public.chiffrage_postes p
     set fournisseur_id = c.fid
    from brut b
    left join choix c on c.id = b.id
   where p.id = b.id
     and p.fournisseur_id is distinct from c.fid;
  get diagnostics n = row_count;
  return n;
end $$;

select public.chiffrage_rattacher_fournisseurs();
