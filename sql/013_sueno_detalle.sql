-- =====================================================================
-- Giro 180 — 013_sueno_detalle.sql  (Etapa 4, hito 4-2a: despertar, despertares y horas efectivas)
-- Ejecutar UNA vez en Supabase → SQL Editor → New query → Run.
-- Es seguro volver a ejecutarla (usa "if not exists" y recrea las restricciones).
-- Necesita haber ejecutado antes 011_sueno.sql.
-- ANTES: hacé una exportación de respaldo desde Ajustes → Exportar tus datos.
-- DESPUÉS: ejecutá 014_test_rls_sueno_detalle.sql (prueba de seguridad).
-- RESULTADO esperado: "Success. No rows returned".
-- Solo AGREGA columnas vacías a sleep_sessions: no cambia ni borra ningún registro existente.
-- =====================================================================

-- Datos nuevos de cada NOCHE (las siestas no los llevan). Todos son opcionales: vacío = sin dato, nunca 0.
--   woke_at       : hora en que te DESPERTASTE (distinta de la hora en que te levantaste, ended_at).
--                   Mientras tenga woke_at y no ended_at, estás «despierto en la cama».
--   latency_min   : minutos que tardaste en dormirte (conciliación). Se registra, pero NO se resta de las horas efectivas.
--   awakenings    : cuántas veces te despertaste durante la noche.
--   awake_min     : minutos que estuviste despierto durante la noche, en total.
-- Horas efectivas = (hora de despertar − hora de acostarte) − awake_min. El rato que pasás en la cama después de despertarte
-- no cuenta. Si falta woke_at se usa la hora de levantarte y el resultado se muestra como estimado.
alter table public.sleep_sessions
  add column if not exists woke_at timestamptz,
  add column if not exists latency_min integer check (latency_min is null or latency_min between 0 and 600),
  add column if not exists awakenings integer check (awakenings is null or awakenings between 0 and 50),
  add column if not exists awake_min integer check (awake_min is null or awake_min between 0 and 1440);

-- El despertar tiene que estar entre que te acostaste y te levantaste (puede ser justo la misma hora), y a lo sumo 24 horas después.
alter table public.sleep_sessions drop constraint if exists sleep_sessions_despertar_ck;
alter table public.sleep_sessions add constraint sleep_sessions_despertar_ck
  check (woke_at is null or (woke_at > started_at and woke_at - started_at <= interval '24 hours' and (ended_at is null or woke_at <= ended_at)));

-- Solo las noches llevan estos datos.
alter table public.sleep_sessions drop constraint if exists sleep_sessions_detalle_noche_ck;
alter table public.sleep_sessions add constraint sleep_sessions_detalle_noche_ck
  check (kind = 'night' or (woke_at is null and latency_min is null and awakenings is null and awake_min is null));

-- Los minutos despierto no pueden ser más que el tiempo entre acostarte y despertarte (o levantarte, si no marcaste el despertar).
alter table public.sleep_sessions drop constraint if exists sleep_sessions_despierto_ck;
alter table public.sleep_sessions add constraint sleep_sessions_despierto_ck
  check (awake_min is null or ended_at is null or awake_min <= extract(epoch from (coalesce(woke_at, ended_at) - started_at)) / 60);
