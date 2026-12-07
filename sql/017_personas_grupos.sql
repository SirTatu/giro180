-- =====================================================================
-- Giro 180 — 017_personas_grupos.sql  (Etapa 4, hito 4-2d: personas y grupos en las acciones sociales)
-- Ejecutar UNA vez en Supabase → SQL Editor → New query → Run.
-- Es seguro volver a ejecutarla (usa "if not exists" y recrea políticas, triggers, la función y las restricciones de este archivo).
-- ANTES: hacé una exportación de respaldo desde Ajustes → Exportar tus datos.
-- DESPUÉS: ejecutá 018_test_rls_personas_grupos.sql (prueba de seguridad y de reglas).
-- RESULTADO esperado: "Success. No rows returned".
-- No borra ni cambia ningún dato existente: crea 4 tablas nuevas, agrega 2 columnas OPCIONALES a social_actions
-- (las acciones viejas quedan válidas, sin grupo) y crea una función.
-- =====================================================================

-- ---------- VIDA: personas (lista del usuario; se archivan, no se borran) ----------
create table if not exists public.social_people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists social_people_nombre_uq on public.social_people (user_id, lower(btrim(name)));
-- Para que las referencias de las otras tablas obliguen a que la persona sea del MISMO usuario (clave compuesta id + user_id).
create unique index if not exists social_people_id_user_uq on public.social_people (id, user_id);

-- ---------- VIDA: grupos (los arma el usuario con sus personas; se archivan, no se borran) ----------
create table if not exists public.social_groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists social_groups_nombre_uq on public.social_groups (user_id, lower(btrim(name)));
create unique index if not exists social_groups_id_user_uq on public.social_groups (id, user_id);

-- ---------- VIDA: integrantes de cada grupo (una persona puede estar en varios grupos) ----------
-- Sumar o sacar integrantes NO toca el historial: lo que pasó en cada acción queda en social_action_people.
-- Un grupo se borra solo si no tiene acciones (y se llevaría sus integrantes); una persona con grupos no se borra: se archiva.
create table if not exists public.social_group_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  group_id uuid not null,
  person_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint social_group_members_grupo_fk foreign key (group_id, user_id) references public.social_groups (id, user_id) on delete cascade,
  constraint social_group_members_persona_fk foreign key (person_id, user_id) references public.social_people (id, user_id) on delete restrict
);
create unique index if not exists social_group_members_uq on public.social_group_members (group_id, person_id);

-- ---------- VIDA: columnas nuevas (OPCIONALES) en social_actions ----------
-- group_id = con qué grupo fue la acción; group_name = FOTO del nombre del grupo al registrar (renombrar o archivar el grupo después no
-- cambia el historial). Van juntas o ninguna. Un grupo con acciones no se puede borrar (se archiva).
alter table public.social_actions add column if not exists group_id uuid;
alter table public.social_actions add column if not exists group_name text;
-- Clave compuesta (id + user_id) para que social_action_people pueda exigir que la acción sea del mismo usuario.
create unique index if not exists social_actions_id_user_uq on public.social_actions (id, user_id);

alter table public.social_actions drop constraint if exists social_actions_grupo_fk;
alter table public.social_actions add constraint social_actions_grupo_fk foreign key (group_id, user_id) references public.social_groups (id, user_id) on delete restrict;
alter table public.social_actions drop constraint if exists social_actions_grupo_nombre_ck;
alter table public.social_actions add constraint social_actions_grupo_nombre_ck check (
  (group_id is null and group_name is null) or (group_id is not null and group_name is not null and length(btrim(group_name)) between 1 and 60)
);

-- ---------- VIDA: quiénes fueron de verdad en cada acción (FOTO) ----------
-- Una fila por persona y acción, con el nombre que tenía la persona ese día. Al borrar la acción se borran sus filas;
-- una persona que aparece en alguna acción no se puede borrar (se archiva).
create table if not exists public.social_action_people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  action_id uuid not null,
  person_id uuid not null,
  person_name text not null check (length(btrim(person_name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint social_action_people_accion_fk foreign key (action_id, user_id) references public.social_actions (id, user_id) on delete cascade,
  constraint social_action_people_persona_fk foreign key (person_id, user_id) references public.social_people (id, user_id) on delete restrict
);
create unique index if not exists social_action_people_uq on public.social_action_people (action_id, person_id);
create index if not exists social_action_people_persona_idx on public.social_action_people (user_id, person_id);

-- ---------- RLS + permisos + updated_at (misma plantilla que 001, 003, 005, 011 y 015) ----------
do $$
declare t text;
begin
  foreach t in array array[
    'social_people',
    'social_groups',
    'social_group_members',
    'social_action_people'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists own_select on public.%I', t);
    execute format('drop policy if exists own_insert on public.%I', t);
    execute format('drop policy if exists own_update on public.%I', t);
    execute format('drop policy if exists own_delete on public.%I', t);
    execute format('create policy own_select on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy own_insert on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy own_update on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy own_delete on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t);
    execute format('drop trigger if exists trg_updated_at on public.%I', t);
    execute format('create trigger trg_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- ---------- Guardar una acción social con sus personas, todo junto (atómico) ----------
-- Crea (p_id null) o corrige (p_id de una acción) la acción y deja sus personas exactamente como en p_people (lista JSON de ids de personas).
-- Si algo falla (una persona o un grupo inexistente o archivado, un dato inválido) NO queda nada a medias: se deshace todo.
-- La FOTO del momento:
--   · grupo: si la acción ya tenía ese grupo conserva la foto de su nombre; si es un grupo nuevo para la acción, toma el nombre de hoy.
--   · personas: las que ya estaban conservan su fila (con el nombre de ese momento); las que se suman toman el nombre de hoy; las que se
--     sacan se borran de esa acción. Una persona o un grupo archivados solo se aceptan si ya estaban en la acción.
-- El tipo y su foto (p_type_id, p_type_name) los decide la app, igual que antes. Devuelve el id de la acción.
-- Corre con los permisos de quien llama (security invoker): la RLS sigue protegiendo todo (nadie ve ni toca lo de otro usuario).
create or replace function public.guardar_accion_social(
  p_id uuid,
  p_type_id uuid,
  p_type_name text,
  p_happened_at timestamptz,
  p_with_text text,
  p_duration_min integer,
  p_note text,
  p_group_id uuid,
  p_people jsonb
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_old public.social_actions;
  v_gname text;
  v_ids uuid[];
  v_n integer;
begin
  if p_happened_at is null then
    raise exception 'Falta la fecha y la hora de la acción.';
  end if;
  if p_people is null or jsonb_typeof(p_people) <> 'array' then
    raise exception 'La lista de personas no es válida.';
  end if;
  select coalesce(array_agg(distinct t.x::uuid), array[]::uuid[]) into v_ids from jsonb_array_elements_text(p_people) as t(x);

  if p_id is not null then
    select * into v_old from public.social_actions where id = p_id for update;
    if not found then
      raise exception 'No se encontró esa acción.';
    end if;
  end if;

  if p_group_id is null then
    v_gname := null;
  elsif p_id is not null and v_old.group_id is not distinct from p_group_id then
    v_gname := v_old.group_name;
  else
    select btrim(g.name) into v_gname from public.social_groups g where g.id = p_group_id and not g.archived;
    if v_gname is null then
      raise exception 'El grupo no existe o está archivado.';
    end if;
  end if;

  if p_id is null then
    insert into public.social_actions (type_id, type_name, happened_at, with_text, duration_min, note, group_id, group_name)
    values (p_type_id, p_type_name, p_happened_at, nullif(btrim(p_with_text), ''), p_duration_min, nullif(btrim(p_note), ''), p_group_id, v_gname)
    returning id into v_id;
  else
    update public.social_actions
       set type_id = p_type_id,
           type_name = p_type_name,
           happened_at = p_happened_at,
           with_text = nullif(btrim(p_with_text), ''),
           duration_min = p_duration_min,
           note = nullif(btrim(p_note), ''),
           group_id = p_group_id,
           group_name = v_gname
     where id = p_id
    returning id into v_id;
  end if;

  delete from public.social_action_people where action_id = v_id and not (person_id = any(v_ids));

  insert into public.social_action_people (action_id, person_id, person_name)
  select v_id, p.id, btrim(p.name)
    from public.social_people p
   where p.id = any(v_ids)
     and not p.archived
     and not exists (select 1 from public.social_action_people ap where ap.action_id = v_id and ap.person_id = p.id);

  select count(*) into v_n from public.social_action_people where action_id = v_id;
  if v_n <> cardinality(v_ids) then
    raise exception 'Alguna persona no existe o está archivada.';
  end if;

  return v_id;
end $$;

revoke all on function public.guardar_accion_social(uuid, uuid, text, timestamptz, text, integer, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.guardar_accion_social(uuid, uuid, text, timestamptz, text, integer, text, uuid, jsonb) to authenticated;
