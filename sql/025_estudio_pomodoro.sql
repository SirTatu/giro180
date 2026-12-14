-- =====================================================================
-- Giro 180 — 025_estudio_pomodoro.sql  (Etapa 4, hito 4-6: Estudio — pomodoro configurable)
-- Ejecutar UNA vez en Supabase → SQL Editor → New query → Run.
-- Es seguro volver a ejecutarla (usa "if not exists" y recrea políticas, triggers y funciones de este archivo).
-- Requiere haber ejecutado antes 021 y 023.
-- ANTES: hacé una exportación de respaldo desde Ajustes → Exportar tus datos.
-- DESPUÉS: ejecutá 026_test_rls_estudio_pomodoro.sql (prueba de seguridad y de reglas).
-- RESULTADO esperado: "Success. No rows returned".
-- No borra ni cambia ningún dato existente: crea 1 tabla nueva, agrega una columna vacía a study_sessions y crea 2 funciones.
-- =====================================================================

-- ---------- ESTUDIO: configuración del pomodoro (una fila por usuario) ----------
-- focus_min = minutos de cada foco · short_min / long_min = descansos corto y largo · cycles = cuántos focos hay antes del descanso largo.
-- phase_mode: auto (la sesión pasa sola de foco a descanso a la hora del plan) o manual (el foco sigue hasta que lo pasás vos).
-- end_mode: al terminar el descanso largo, stop (la sesión termina sola) o loop (sigue con otro ciclo hasta que la termines).
-- Si no hay fila, la app usa 25 / 5 / 15 / 4, automático y terminar.
create table if not exists public.study_pomodoro_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  focus_min integer not null default 25 check (focus_min between 1 and 180),
  short_min integer not null default 5 check (short_min between 1 and 60),
  long_min integer not null default 15 check (long_min between 1 and 120),
  cycles integer not null default 4 check (cycles between 1 and 12),
  phase_mode text not null default 'auto' check (phase_mode in ('auto', 'manual')),
  end_mode text not null default 'stop' check (end_mode in ('stop', 'loop')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists study_pomodoro_settings_user_uq on public.study_pomodoro_settings (user_id);

-- ---------- Plan del pomodoro guardado en la sesión (una FOTO: cambiar la configuración después no altera sesiones pasadas) ----------
-- null = sesión normal del cronómetro. Si no es null es un objeto con los seis valores de arriba.
alter table public.study_sessions add column if not exists pomodoro jsonb;
alter table public.study_sessions drop constraint if exists study_sessions_pomodoro_ck;
alter table public.study_sessions add constraint study_sessions_pomodoro_ck check (pomodoro is null or jsonb_typeof(pomodoro) = 'object');

-- ---------- RLS + permisos + updated_at (misma plantilla que 021 y 023) ----------
do $$
declare t text;
begin
  foreach t in array array['study_pomodoro_settings'] loop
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

-- =====================================================================
-- Funciones (security invoker: corren con los permisos de quien llama, así la RLS sigue protegiendo todo). Atómicas.
-- =====================================================================

-- Guarda la configuración del pomodoro (la crea la primera vez y después la actualiza). Valida los rangos con mensajes claros.
create or replace function public.guardar_config_pomodoro(
  p_focus_min integer,
  p_short_min integer,
  p_long_min integer,
  p_cycles integer,
  p_phase_mode text,
  p_end_mode text
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_focus_min is null or p_focus_min not between 1 and 180 then raise exception 'El foco tiene que ser de 1 a 180 minutos.'; end if;
  if p_short_min is null or p_short_min not between 1 and 60 then raise exception 'El descanso corto tiene que ser de 1 a 60 minutos.'; end if;
  if p_long_min is null or p_long_min not between 1 and 120 then raise exception 'El descanso largo tiene que ser de 1 a 120 minutos.'; end if;
  if p_cycles is null or p_cycles not between 1 and 12 then raise exception 'Los focos antes del descanso largo tienen que ser de 1 a 12.'; end if;
  if p_phase_mode is null or p_phase_mode not in ('auto', 'manual') then raise exception 'El cambio de fase tiene que ser automático o manual.'; end if;
  if p_end_mode is null or p_end_mode not in ('stop', 'loop') then raise exception 'Al terminar el descanso largo tiene que terminar la sesión o seguir con otro ciclo.'; end if;
  insert into public.study_pomodoro_settings (focus_min, short_min, long_min, cycles, phase_mode, end_mode)
    values (p_focus_min, p_short_min, p_long_min, p_cycles, p_phase_mode, p_end_mode)
    on conflict (user_id) do update set focus_min = excluded.focus_min, short_min = excluded.short_min, long_min = excluded.long_min,
      cycles = excluded.cycles, phase_mode = excluded.phase_mode, end_mode = excluded.end_mode;
end $$;

-- Empieza una sesión de pomodoro: igual que iniciar_estudio (mismas reglas y mensajes) y deja el plan guardado en la sesión.
-- p_plan = {"focus_min", "short_min", "long_min", "cycles", "phase_mode", "end_mode"}: todos obligatorios y dentro de los mismos rangos de la configuración.
create or replace function public.iniciar_pomodoro(
  p_subject_id uuid,
  p_topic_id uuid,
  p_subtopic_id uuid,
  p_at timestamptz,
  p_plan jsonb
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_k text;
begin
  if p_plan is null or jsonb_typeof(p_plan) <> 'object' then raise exception 'El plan del pomodoro no es válido.'; end if;
  foreach v_k in array array['focus_min', 'short_min', 'long_min', 'cycles'] loop
    if jsonb_typeof(p_plan -> v_k) is distinct from 'number' or (p_plan ->> v_k) !~ '^[0-9]+$' then
      raise exception 'El plan del pomodoro no es válido: % tiene que ser un número entero.', v_k;
    end if;
  end loop;
  if (p_plan ->> 'focus_min')::integer not between 1 and 180 then raise exception 'El foco tiene que ser de 1 a 180 minutos.'; end if;
  if (p_plan ->> 'short_min')::integer not between 1 and 60 then raise exception 'El descanso corto tiene que ser de 1 a 60 minutos.'; end if;
  if (p_plan ->> 'long_min')::integer not between 1 and 120 then raise exception 'El descanso largo tiene que ser de 1 a 120 minutos.'; end if;
  if (p_plan ->> 'cycles')::integer not between 1 and 12 then raise exception 'Los focos antes del descanso largo tienen que ser de 1 a 12.'; end if;
  if jsonb_typeof(p_plan -> 'phase_mode') is distinct from 'string' or (p_plan ->> 'phase_mode') not in ('auto', 'manual') then
    raise exception 'El cambio de fase tiene que ser automático o manual.';
  end if;
  if jsonb_typeof(p_plan -> 'end_mode') is distinct from 'string' or (p_plan ->> 'end_mode') not in ('stop', 'loop') then
    raise exception 'Al terminar el descanso largo tiene que terminar la sesión o seguir con otro ciclo.';
  end if;
  v_id := public.iniciar_estudio(p_subject_id, p_topic_id, p_subtopic_id, p_at);
  update public.study_sessions set pomodoro = jsonb_build_object(
    'focus_min', (p_plan ->> 'focus_min')::integer, 'short_min', (p_plan ->> 'short_min')::integer, 'long_min', (p_plan ->> 'long_min')::integer,
    'cycles', (p_plan ->> 'cycles')::integer, 'phase_mode', p_plan ->> 'phase_mode', 'end_mode', p_plan ->> 'end_mode'
  ) where id = v_id;
  return v_id;
end $$;

revoke all on function public.guardar_config_pomodoro(integer, integer, integer, integer, text, text) from public, anon, authenticated;
revoke all on function public.iniciar_pomodoro(uuid, uuid, uuid, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.guardar_config_pomodoro(integer, integer, integer, integer, text, text) to authenticated;
grant execute on function public.iniciar_pomodoro(uuid, uuid, uuid, timestamptz, jsonb) to authenticated;
