-- Stratégie : droit d'accès propre (Aucun / Lecteur / Éditeur), géré depuis l'administration unifiée.
-- Jusqu'ici, Stratégie suivait le module Commerce « admin ». On ajoute un module « strategie » à l'ACL
-- commerce et on y bascule les tables strat_*.
-- Reprise : chaque compte qui a aujourd'hui « admin » reçoit le même niveau sur « strategie »,
-- personne ne perd ni ne gagne d'accès au passage.

alter table public.commerce_user_module_access
  drop constraint if exists commerce_user_module_access_module_check;
alter table public.commerce_user_module_access
  add constraint commerce_user_module_access_module_check
  check (module = any (array[
    'dashboard', 'appels_offres', 'ce', 'catalogues', 'fournisseurs', 'prospection', 'admin',
    'strategie', '_aucun'
  ]));

insert into public.commerce_user_module_access (user_id, module, role)
select user_id, 'strategie', role
from public.commerce_user_module_access
where module = 'admin'
on conflict (user_id, module) do nothing;

create or replace function public.commerce_get_my_modules()
 returns text[]
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_all text[] := array[
    'dashboard', 'appels_offres', 'ce', 'catalogues', 'fournisseurs', 'prospection', 'admin', 'strategie'
  ];
  v_modules text[];
begin
  if not public.commerce_has_access() then
    return array[]::text[];
  end if;

  if public.commerce_is_account_manager(auth.uid())
     or not public.commerce_has_module_restriction(auth.uid()) then
    return v_all;
  end if;

  select array_agg(module order by module) into v_modules
  from public.commerce_user_module_access
  where user_id = auth.uid() and module <> '_aucun';

  return coalesce(v_modules, array[]::text[]);
end;
$function$;

create or replace function public.commerce_get_my_editor_modules()
 returns text[]
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_all text[] := array[
    'dashboard', 'appels_offres', 'ce', 'catalogues', 'fournisseurs', 'prospection', 'admin', 'strategie'
  ];
  v_modules text[];
begin
  if not public.commerce_has_access() then
    return array[]::text[];
  end if;

  if public.commerce_is_account_manager(auth.uid())
     or not public.commerce_has_module_restriction(auth.uid()) then
    return v_all;
  end if;

  select array_agg(module order by module) into v_modules
  from public.commerce_user_module_access
  where user_id = auth.uid()
    and module <> '_aucun'
    and role = 'editor';

  return coalesce(v_modules, array[]::text[]);
end;
$function$;

create or replace function public.commerce_list_accounts()
 returns table(email text, user_id uuid, prenom text, nom text, telephone text,
   allowed_at timestamp with time zone, last_sign_in_at timestamp with time zone,
   has_auth_user boolean, module_roles jsonb)
 language plpgsql
 stable security definer
 set search_path to 'public', 'auth'
as $function$
declare
  v_all_modules text[] := array[
    'dashboard', 'appels_offres', 'ce', 'catalogues', 'fournisseurs', 'prospection', 'admin', 'strategie'
  ];
begin
  if not public.commerce_can_manage_accounts(auth.uid()) then
    raise exception 'Accès réservé aux gestionnaires de comptes';
  end if;

  return query
  select
    cae.email,
    u.id as user_id,
    p.prenom,
    p.nom,
    p.telephone,
    cae.created_at as allowed_at,
    u.last_sign_in_at,
    (u.id is not null) as has_auth_user,
    case
      when u.id is null then '{}'::jsonb
      when not exists (
        select 1 from public.commerce_user_module_access uma where uma.user_id = u.id
      ) then (
        select jsonb_object_agg(m, 'editor') from unnest(v_all_modules) as m
      )
      when exists (
        select 1 from public.commerce_user_module_access uma
        where uma.user_id = u.id and uma.module = '_aucun'
      ) then '{}'::jsonb
      else (
        select coalesce(jsonb_object_agg(uma.module, uma.role), '{}'::jsonb)
        from public.commerce_user_module_access uma
        where uma.user_id = u.id and uma.module <> '_aucun'
      )
    end as module_roles
  from public.commerce_allowed_emails cae
  left join auth.users u on lower(u.email) = lower(cae.email)
  left join public.commerce_profiles p on p.user_id = u.id
  order by cae.email;
end;
$function$;

create or replace function public.commerce_set_user_module_roles(p_user_id uuid, p_module_roles jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'auth'
as $function$
declare
  v_module text;
  v_role text;
  v_all_modules text[] := array[
    'dashboard', 'appels_offres', 'ce', 'catalogues', 'fournisseurs', 'prospection', 'admin', 'strategie'
  ];
  v_has_any boolean := false;
begin
  if not public.commerce_can_manage_accounts(auth.uid()) then
    raise exception 'Accès réservé aux gestionnaires de comptes';
  end if;

  if p_user_id is null then
    raise exception 'user_id requis';
  end if;

  delete from public.commerce_user_module_access where user_id = p_user_id;

  if p_module_roles is null or p_module_roles = '{}'::jsonb then
    insert into public.commerce_user_module_access (user_id, module, role)
    values (p_user_id, '_aucun', 'editor');
    return;
  end if;

  for v_module in select unnest(v_all_modules)
  loop
    v_role := p_module_roles ->> v_module;
    if v_role is not null and v_role <> '' and v_role <> 'rien' then
      v_has_any := true;
      if v_role not in ('viewer', 'editor') then
        v_role := 'editor';
      end if;
      insert into public.commerce_user_module_access (user_id, module, role)
      values (p_user_id, v_module, v_role)
      on conflict (user_id, module) do update set role = excluded.role;
    end if;
  end loop;

  if not v_has_any then
    insert into public.commerce_user_module_access (user_id, module, role)
    values (p_user_id, '_aucun', 'editor');
  end if;
end;
$function$;

-- Tables Stratégie : contrôlées par le module « strategie » au lieu de « admin ».
drop policy if exists strat_plan_states_select on public.strat_plan_states;
create policy strat_plan_states_select on public.strat_plan_states
  for select to authenticated
  using (public.commerce_can_read_module(auth.uid(), 'strategie'));

drop policy if exists strat_plan_states_insert on public.strat_plan_states;
create policy strat_plan_states_insert on public.strat_plan_states
  for insert to authenticated
  with check (public.commerce_can_edit_module(auth.uid(), 'strategie'));

drop policy if exists strat_plan_states_update on public.strat_plan_states;
create policy strat_plan_states_update on public.strat_plan_states
  for update to authenticated
  using (public.commerce_can_edit_module(auth.uid(), 'strategie'))
  with check (public.commerce_can_edit_module(auth.uid(), 'strategie'));

drop policy if exists strat_plan_versions_select on public.strat_plan_versions;
create policy strat_plan_versions_select on public.strat_plan_versions
  for select to authenticated
  using (public.commerce_can_read_module(auth.uid(), 'strategie'));

drop policy if exists strat_plan_versions_insert on public.strat_plan_versions;
create policy strat_plan_versions_insert on public.strat_plan_versions
  for insert to authenticated
  with check (public.commerce_can_edit_module(auth.uid(), 'strategie'));

drop policy if exists strat_plan_versions_delete on public.strat_plan_versions;
create policy strat_plan_versions_delete on public.strat_plan_versions
  for delete to authenticated
  using (public.commerce_can_edit_module(auth.uid(), 'strategie'));
