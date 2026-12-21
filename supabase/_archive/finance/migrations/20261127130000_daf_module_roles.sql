-- Droits DAF par module : lecteur / éditeur (+ admin pour gérer les accès).
-- Les comptes déjà allowlistés deviennent admin + éditeur partout (rétrocompat).

alter table public.daf_allowed_emails
  add column if not exists is_admin boolean not null default false,
  add column if not exists modules jsonb not null default '{}'::jsonb;

comment on column public.daf_allowed_emails.is_admin is
  'Peut gérer la liste d''accès et les droits modules.';
comment on column public.daf_allowed_emails.modules is
  'Carte module → reader|editor. Modules : tresorerie, chantiers, postes, analyses, admin.';

-- Comptes existants : full accès (comme avant).
update public.daf_allowed_emails
set
  is_admin = true,
  modules = jsonb_build_object(
    'tresorerie', 'editor',
    'chantiers', 'editor',
    'postes', 'editor',
    'analyses', 'editor',
    'admin', 'editor'
  )
where modules = '{}'::jsonb or modules is null;

create or replace function public.daf_jwt_email()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

create or replace function public.daf_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.daf_allowed_emails dae
    where lower(dae.email) = public.daf_jwt_email()
      and dae.is_admin
  );
$$;

create or replace function public.daf_module_level(p_module text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.daf_is_admin() then 'editor'
    else coalesce(
      (
        select dae.modules ->> lower(p_module)
        from public.daf_allowed_emails dae
        where lower(dae.email) = public.daf_jwt_email()
      ),
      'none'
    )
  end;
$$;

create or replace function public.daf_can_read(p_module text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.daf_has_access()
    and public.daf_module_level(p_module) in ('reader', 'editor');
$$;

create or replace function public.daf_can_write(p_module text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.daf_has_access()
    and public.daf_module_level(p_module) = 'editor';
$$;

/** Droits du compte connecté (pour l'UI). */
create or replace function public.daf_my_grants()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not public.daf_has_access() then jsonb_build_object(
      'hasAccess', false,
      'isAdmin', false,
      'modules', '{}'::jsonb
    )
    when public.daf_is_admin() then jsonb_build_object(
      'hasAccess', true,
      'isAdmin', true,
      'modules', jsonb_build_object(
        'tresorerie', 'editor',
        'chantiers', 'editor',
        'postes', 'editor',
        'analyses', 'editor',
        'admin', 'editor'
      )
    )
    else (
      select jsonb_build_object(
        'hasAccess', true,
        'isAdmin', false,
        'modules', coalesce(dae.modules, '{}'::jsonb)
      )
      from public.daf_allowed_emails dae
      where lower(dae.email) = public.daf_jwt_email()
      limit 1
    )
  end;
$$;

revoke all on function public.daf_jwt_email() from public;
revoke all on function public.daf_is_admin() from public;
revoke all on function public.daf_module_level(text) from public;
revoke all on function public.daf_can_read(text) from public;
revoke all on function public.daf_can_write(text) from public;
revoke all on function public.daf_my_grants() from public;

grant execute on function public.daf_jwt_email() to authenticated;
grant execute on function public.daf_is_admin() to authenticated;
grant execute on function public.daf_module_level(text) to authenticated;
grant execute on function public.daf_can_read(text) to authenticated;
grant execute on function public.daf_can_write(text) to authenticated;
grant execute on function public.daf_my_grants() to authenticated;

-- Gestion de l'allowlist : lecture pour tout compte DAF, écriture admin seulement.
drop policy if exists daf_allowed_emails_sel on public.daf_allowed_emails;
drop policy if exists daf_allowed_emails_ins on public.daf_allowed_emails;
drop policy if exists daf_allowed_emails_upd on public.daf_allowed_emails;
drop policy if exists daf_allowed_emails_del on public.daf_allowed_emails;

create policy daf_allowed_emails_sel on public.daf_allowed_emails
  for select to authenticated
  using (public.daf_has_access());

create policy daf_allowed_emails_ins on public.daf_allowed_emails
  for insert to authenticated
  with check (public.daf_is_admin());

create policy daf_allowed_emails_upd on public.daf_allowed_emails
  for update to authenticated
  using (public.daf_is_admin())
  with check (public.daf_is_admin());

create policy daf_allowed_emails_del on public.daf_allowed_emails
  for delete to authenticated
  using (public.daf_is_admin());
