-- Align pennylane_key_env with Deno secret names (1 Company API token / société).
-- Idempotent : crée daf_societes si absente (projets pas encore migrés multi-sociétés).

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
  ('a0000001-0000-4000-8000-000000000001', 'MESELEC', 'MESELEC', 'BTP', 'PENNYLANE_API_KEY'),
  ('a0000002-0000-4000-8000-000000000002', 'MESTP', 'MESTP', 'BTP', 'PENNYLANE_MESTP_API_KEY'),
  ('a0000003-0000-4000-8000-000000000003', 'MESTERTIAIRE', 'MESTERTIAIRE', 'BTP', 'PENNYLANE_MESTERTIAIRE_API_KEY')
on conflict (code) do update
set pennylane_key_env = excluded.pennylane_key_env,
    updated_at = now();
