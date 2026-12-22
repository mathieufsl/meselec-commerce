-- Valeur par défaut pour les upserts qui ne donnent pas de nom (ancien code).
alter table public.strat_plan_states alter column label set default 'Version de travail';
