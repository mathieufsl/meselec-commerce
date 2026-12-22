-- Fournisseur noté « x » : on prend le sous-traitant à la place.

create or replace function public.chiffrage_rattacher_fournisseurs()
returns integer
language plpgsql
security invoker
as $$
declare
  n integer;
begin
  with brut as (
    select p.id, public.chiffrage_normaliser(coalesce(nullif(nullif(lower(btrim(p.fournisseur)), 'x'), ''), p.sous_traitant)) as cle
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
