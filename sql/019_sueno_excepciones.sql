-- =====================================================================
-- Giro 180 — 019_sueno_excepciones.sql  (Etapa 4, hito 4-3: noches justificadas para la alerta de sueño)
-- Ejecutar UNA vez en Supabase → SQL Editor → New query → Run.
-- Es seguro volver a ejecutarla (usa "if not exists" y recrea políticas y triggers de este archivo).
-- ANTES: hacé una exportación de respaldo desde Ajustes → Exportar tus datos.
-- DESPUÉS: ejecutá 020_test_rls_sueno_excepciones.sql (prueba de seguridad y de reglas).
-- RESULTADO esperado: "Success. No rows returned".
-- No borra ni cambia ningún dato existente: solo crea 1 tabla nueva.
-- =====================================================================

-- ---------- VIDA: noches justificadas ----------
-- Una fila = «esta noche no cuenta para la alerta de sueño» (una fiesta, una juntada, un viaje…). night_date es el día en que la noche
-- TERMINA (igual que los registros de sueño: la noche del sábado al domingo es la del domingo). Una sola fila por usuario y día.
-- reason es opcional (1 a 120 caracteres sin contar los espacios de los bordes). La app no deja justificar más de 60 días hacia adelante;
-- la base no lo limita (la regla es de la app). Se pueden quitar (borrar) y volver a cargar.
create table if not exists public.sleep_exceptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  night_date date not null,
  reason text check (reason is null or length(btrim(reason)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists sleep_exceptions_dia_uq on public.sleep_exceptions (user_id, night_date);

-- ---------- RLS + permisos + updated_at (misma plantilla que 001, 003, 005, 011, 015 y 017) ----------
do $$
declare t text;
begin
  foreach t in array array[
    'sleep_exceptions'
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
