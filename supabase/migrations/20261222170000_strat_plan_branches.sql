-- Stratégie : plusieurs versions de travail du plan (une par personne ou par hypothèse).
-- Chaque ligne de strat_plan_states devient une version modifiable, enregistrée à part.
-- Une seule est « officielle » : celle que tout le monde voit en ouvrant /strategie.
-- Reprise : la ligne existante (plan-2026-2032) devient la version officielle.

alter table public.strat_plan_states
  add column if not exists label text,
  add column if not exists is_official boolean not null default false,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists created_by uuid references auth.users (id) on delete set null,
  add column if not exists created_by_name text;

update public.strat_plan_states
set label = coalesce(label, 'Version officielle'),
    is_official = true
where id = 'plan-2026-2032';

update public.strat_plan_states set label = id where label is null;
alter table public.strat_plan_states alter column label set not null;

create unique index if not exists strat_plan_states_one_official
  on public.strat_plan_states (is_official) where is_official;

comment on column public.strat_plan_states.is_official is
  'Version affichée par défaut sur /strategie (une seule à la fois).';

-- Supprimer une version de travail (jamais l'officielle).
drop policy if exists strat_plan_states_delete on public.strat_plan_states;
create policy strat_plan_states_delete on public.strat_plan_states
  for delete to authenticated
  using (not is_official and public.commerce_can_edit_module(auth.uid(), 'strategie'));

-- Changer de version officielle d'un seul coup (l'index unique interdit deux officielles).
create or replace function public.strat_set_official_plan(p_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.commerce_can_edit_module(auth.uid(), 'strategie') then
    raise exception 'Droit d''écriture Stratégie requis';
  end if;
  if not exists (select 1 from public.strat_plan_states where id = p_id) then
    raise exception 'Version introuvable';
  end if;
  update public.strat_plan_states set is_official = false where is_official and id <> p_id;
  update public.strat_plan_states set is_official = true where id = p_id;
end;
$$;

revoke all on function public.strat_set_official_plan(text) from public, anon;
grant execute on function public.strat_set_official_plan(text) to authenticated;
