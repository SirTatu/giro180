-- =====================================================================
-- Giro 180 — 015_sociales.sql  (Etapa 4, hito 4-2c: acciones sociales)
-- Ejecutar UNA vez en Supabase → SQL Editor → New query → Run.
-- Es seguro volver a ejecutarla (usa "if not exists" y recrea políticas y triggers).
-- ANTES: hacé una exportación de respaldo desde Ajustes → Exportar tus datos.
-- DESPUÉS: ejecutá 016_test_rls_sociales.sql (prueba de seguridad).
-- RESULTADO esperado: "Success. No rows returned".
-- No toca ninguna tabla ni dato existente: solo crea dos tablas nuevas.
-- =====================================================================

-- ---------- VIDA: tipos de acción social (lista editable) ----------
-- Los tipos se archivan, no se borran (una acción guardada siempre apunta a su tipo).
-- No se precarga ninguno: la app ofrece un botón "Cargar tipos sugeridos" que los agrega a pedido.
create table if not exists public.social_types (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists social_types_nombre_uq on public.social_types (user_id, lower(btrim(name)));

-- ---------- VIDA: acciones sociales ----------
-- Una fila por acción. happened_at es un instante (timestamptz); la app lo muestra y lo agrupa por día en hora de Argentina.
-- type_name es una FOTO del nombre del tipo al registrar: renombrar el tipo después no cambia el historial.
-- with_text = "con quién" en texto libre (opcional). duration_min = minutos (opcional): sin duración cargada NO se inventa ninguna.
-- Un día sin filas es "sin dato" (nunca 0 acciones registradas como cumplimiento ni incumplimiento).
create table if not exists public.social_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type_id uuid not null references public.social_types(id) on delete restrict,
  type_name text not null check (length(btrim(type_name)) between 1 and 60),
  happened_at timestamptz not null,
  with_text text check (with_text is null or length(with_text) <= 120),
  duration_min integer check (duration_min is null or duration_min between 1 and 1440),
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists social_actions_fecha_idx on public.social_actions (user_id, happened_at);

-- ---------- RLS + permisos + updated_at (misma plantilla que 001, 003, 005 y 011) ----------
do $$
declare t text;
begin
  foreach t in array array[
    'social_types',
    'social_actions'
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
