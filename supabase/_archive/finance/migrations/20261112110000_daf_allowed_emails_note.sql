-- Accès DAF : la table daf_allowed_emails est déjà en RLS (lecture/écriture
-- pour les comptes avec daf_has_access). L'UI Admin → Accès s'appuie dessus.
-- Les invitations Auth passent par la Edge Function daf-invite (service role).

comment on table public.daf_allowed_emails is
  'Emails autorisés à ouvrir RMSFin (gate daf_has_access). Géré depuis /admin → Accès.';
