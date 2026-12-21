# Archive Finance (ex-meselec-finance)

Ce dossier n'est **jamais** lu par `supabase db push` ni par `supabase functions deploy`.

## migrations/

Migrations historiques de meselec-finance, gardées pour mémoire.

- Les tables `daf_*` existent déjà sur le projet `tewhgpsuwjlufqbeiwen` : elles y ont été
  créées hors historique (seules `20261113120000` et `20261127130000` figurent dans
  `supabase_migrations.schema_migrations`, sans nom).
- Deux versions entrent en collision avec Commerce (`20260830140000`, `20260830150000`).
- Les deux migrations `cockpit_*` visent l'ancien projet `mfugncykumbdnukwtxqd` : les tables
  `cockpit_*` n'existent pas sur `tewhgpsuwjlufqbeiwen`.

Les rejouer recréerait des objets existants. Toute nouvelle migration Finance va dans
`supabase/migrations/`, avec un numéro postérieur au dernier existant.

## cockpit-functions/

Edge functions `cockpit-cron` / `cockpit-webhook` (assistant WhatsApp + Claude) et leur
`_shared`, non déployées sur `tewhgpsuwjlufqbeiwen`. Mises de côté en attendant le module Stratégie.
