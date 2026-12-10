-- =====================================================================
-- Giro 180 — 021_estudio_materias.sql  (Etapa 4, hito 4-4: Estudio — materias, temas y subtemas)
-- Ejecutar UNA vez en Supabase → SQL Editor → New query → Run.
-- Es seguro volver a ejecutarla (usa "if not exists" y recrea políticas, triggers, restricciones y la función de este archivo).
-- ANTES: hacé una exportación de respaldo desde Ajustes → Exportar tus datos.
-- DESPUÉS: ejecutá 022_test_rls_estudio_materias.sql (prueba de seguridad y de reglas).
-- RESULTADO esperado: "Success. No rows returned".
-- No borra ni cambia ningún dato existente: crea 3 tablas nuevas y una función.
-- =====================================================================

-- ---------- ESTUDIO: materias (nivel 1; se archivan, no se borran) ----------
create table if not exists public.study_subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists study_subjects_nombre_uq on public.study_subjects (user_id, lower(btrim(name)));
-- Para que las referencias de las otras tablas obliguen a que la materia sea del MISMO usuario (clave compuesta id + user_id).
create unique index if not exists study_subjects_id_user_uq on public.study_subjects (id, user_id);

-- ---------- ESTUDIO: temas (nivel 2; cuelgan de una materia) ----------
-- status: pending (pendiente) / studying (en estudio) / done (terminado). Es un dato de gestión que cambia el usuario a mano; NO es un hábito.
-- Los subtemas NO tienen estado. El nombre es único dentro de su materia (sin distinguir mayúsculas ni espacios de los bordes).
create table if not exists public.study_topics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 120),
  status text not null default 'pending' check (status in ('pending', 'studying', 'done')),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint study_topics_materia_fk foreign key (subject_id, user_id) references public.study_subjects (id, user_id) on delete restrict
);
create unique index if not exists study_topics_nombre_uq on public.study_topics (subject_id, lower(btrim(name)));
create unique index if not exists study_topics_id_user_uq on public.study_topics (id, user_id);

-- ---------- ESTUDIO: subtemas (nivel 3, el último: un subtema no tiene hijos) ----------
-- Son tres tablas distintas a propósito: así la base garantiza que bajo la materia hay SOLO dos niveles (tema y subtema).
create table if not exists public.study_subtopics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  topic_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 120),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint study_subtopics_tema_fk foreign key (topic_id, user_id) references public.study_topics (id, user_id) on delete restrict
);
create unique index if not exists study_subtopics_nombre_uq on public.study_subtopics (topic_id, lower(btrim(name)));
-- Lo van a referenciar las sesiones de estudio del hito 4-5.
create unique index if not exists study_subtopics_id_user_uq on public.study_subtopics (id, user_id);

-- ---------- RLS + permisos + updated_at (misma plantilla que 001, 003, 005, 011, 015, 017 y 019) ----------
do $$
declare t text;
begin
  foreach t in array array[
    'study_subjects',
    'study_topics',
    'study_subtopics'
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

-- ---------- Cargar un temario pegado, todo junto (atómico) ----------
-- p_temario es una lista JSON: [ {"name": "Tema 1", "subtopics": ["Subtema A", "Subtema B"]}, ... ] (subtopics es opcional).
-- Si algo falla (materia inexistente o archivada, un nombre vacío o de más de 120 caracteres, una lista mal armada) NO queda nada a medias.
-- Qué hace con lo que ya existe (decisión del usuario: no duplicar, no tocar y avisar):
--   · un tema que ya existe en la materia (sin distinguir mayúsculas ni espacios de los bordes) y está activo: se reutiliza tal cual
--     (conserva su estado) y solo se le suman los subtemas que todavía no tenga;
--   · un tema que ya existe pero está ARCHIVADO: se omite junto con sus subtemas (para sumarle cosas, primero reactivalo);
--   · un subtema que ya existe en su tema (aunque esté archivado): se omite.
-- Los temas nuevos quedan en «pending». Devuelve los conteos (jsonb) para que la app avise exactamente qué pasó:
--   topics_new, topics_existing (ya estaban activos), topics_archived (ya estaban archivados), subtopics_new, subtopics_skipped.
-- Corre con los permisos de quien llama (security invoker): la RLS sigue protegiendo todo (nadie ve ni toca lo de otro usuario).
create or replace function public.guardar_temario(
  p_subject_id uuid,
  p_temario jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_t jsonb;
  v_s jsonb;
  v_subs jsonb;
  v_name text;
  v_sname text;
  v_topic uuid;
  v_arch boolean;
  v_topics_new integer := 0;
  v_topics_existing integer := 0;
  v_topics_archived integer := 0;
  v_subs_new integer := 0;
  v_subs_skipped integer := 0;
begin
  if p_temario is null or jsonb_typeof(p_temario) <> 'array' then
    raise exception 'El temario no es una lista válida.';
  end if;
  if jsonb_array_length(p_temario) = 0 then
    raise exception 'El temario está vacío.';
  end if;
  if jsonb_array_length(p_temario) > 300 then
    raise exception 'El temario tiene demasiados temas (máximo 300 por vez).';
  end if;
  perform 1 from public.study_subjects where id = p_subject_id and not archived;
  if not found then
    raise exception 'La materia no existe o está archivada.';
  end if;

  for v_t in select value from jsonb_array_elements(p_temario) loop
    if jsonb_typeof(v_t) <> 'object' or jsonb_typeof(v_t -> 'name') is distinct from 'string' then
      raise exception 'Hay un tema sin nombre.';
    end if;
    v_name := btrim(v_t ->> 'name');
    if length(v_name) not between 1 and 120 then
      raise exception 'Cada tema debe tener un nombre de 1 a 120 caracteres.';
    end if;
    v_subs := case
      when jsonb_typeof(v_t -> 'subtopics') = 'array' then v_t -> 'subtopics'
      when (v_t -> 'subtopics') is null or jsonb_typeof(v_t -> 'subtopics') = 'null' then '[]'::jsonb
      else null
    end;
    if v_subs is null then
      raise exception 'Los subtemas de un tema deben ser una lista.';
    end if;
    if jsonb_array_length(v_subs) > 100 then
      raise exception 'Un tema tiene demasiados subtemas (máximo 100 por vez).';
    end if;

    select id, archived into v_topic, v_arch from public.study_topics where subject_id = p_subject_id and lower(btrim(name)) = lower(v_name);
    if found and v_arch then
      v_topics_archived := v_topics_archived + 1;
      v_subs_skipped := v_subs_skipped + jsonb_array_length(v_subs);
      continue;
    elsif found then
      v_topics_existing := v_topics_existing + 1;
    else
      insert into public.study_topics (subject_id, name) values (p_subject_id, v_name) returning id into v_topic;
      v_topics_new := v_topics_new + 1;
    end if;

    for v_s in select value from jsonb_array_elements(v_subs) loop
      if jsonb_typeof(v_s) <> 'string' then
        raise exception 'Cada subtema debe ser un texto.';
      end if;
      v_sname := btrim(v_s #>> '{}');
      if length(v_sname) not between 1 and 120 then
        raise exception 'Cada subtema debe tener un nombre de 1 a 120 caracteres.';
      end if;
      if exists (select 1 from public.study_subtopics where topic_id = v_topic and lower(btrim(name)) = lower(v_sname)) then
        v_subs_skipped := v_subs_skipped + 1;
      else
        insert into public.study_subtopics (topic_id, name) values (v_topic, v_sname);
        v_subs_new := v_subs_new + 1;
      end if;
    end loop;
  end loop;

  return jsonb_build_object(
    'topics_new', v_topics_new,
    'topics_existing', v_topics_existing,
    'topics_archived', v_topics_archived,
    'subtopics_new', v_subs_new,
    'subtopics_skipped', v_subs_skipped
  );
end $$;

revoke all on function public.guardar_temario(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.guardar_temario(uuid, jsonb) to authenticated;
