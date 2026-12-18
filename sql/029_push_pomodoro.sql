-- =====================================================================
-- Giro 180 — 029_push_pomodoro.sql  (Etapa 4, hito 4-6b-2: avisos push del pomodoro)
-- Ejecutar UNA vez en Supabase → SQL Editor → New query → Run.
-- Es seguro volver a ejecutarla (recrea la función de este archivo).
-- Requiere haber ejecutado antes 023, 025 y 027.
-- ANTES: hacé una exportación de respaldo desde Ajustes → Exportar tus datos.
-- DESPUÉS: ejecutá 030_test_rls_push_pomodoro.sql y volvé a pegar supabase/functions/enviar-push/index.ts en la función (cambió: ahora no manda
--          avisos de una sesión que ya terminó). Pasos en supabase/GUIA_PUSH.md, sección «Actualizar la función».
-- RESULTADO esperado: "Success. No rows returned".
-- No crea tablas ni borra ni cambia datos existentes: solo crea una función.
-- =====================================================================

-- Reemplaza, en UNA sola operación, los avisos pendientes del pomodoro de una sesión por los que se le pasan (los ya enviados no se tocan, ni los
-- de otras sesiones ni los avisos de prueba). Con una lista vacía solo cancela los pendientes.
-- p_avisos = [ {"at": "2026-03-10T13:25:00Z", "title": "...", "body": "..."} , ... ] (hasta 30; body es opcional).
-- Cada aviso: hora de hasta 13 horas hacia adelante y no más de 1 minuto atrás, título de 1 a 120 y texto de hasta 300 caracteres.
-- Una lista con avisos exige que la sesión exista y siga en curso. Si algo falla no queda nada a medias (ni se borran los pendientes anteriores).
-- Devuelve cuántos avisos quedaron programados. Corre con los permisos de quien llama (security invoker): la RLS sigue protegiendo todo.
create or replace function public.reprogramar_avisos_pomodoro(
  p_session_id uuid,
  p_avisos jsonb
) returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_e jsonb;
  v_at timestamptz;
  v_title text;
  v_body text;
  v_n integer := 0;
begin
  if p_avisos is null or jsonb_typeof(p_avisos) <> 'array' then raise exception 'Los avisos no son una lista válida.'; end if;
  if jsonb_array_length(p_avisos) > 30 then raise exception 'Hay demasiados avisos (máximo 30).'; end if;
  delete from public.push_jobs where session_id = p_session_id and kind = 'pomodoro' and sent_at is null;
  if jsonb_array_length(p_avisos) = 0 then return 0; end if;
  perform 1 from public.study_sessions where id = p_session_id and ended_at is null;
  if not found then raise exception 'La sesión no existe o ya terminó.'; end if;
  for v_e in select value from jsonb_array_elements(p_avisos) loop
    if jsonb_typeof(v_e) <> 'object' or jsonb_typeof(v_e -> 'at') is distinct from 'string' then raise exception 'Un aviso no tiene una hora válida.'; end if;
    begin
      v_at := (v_e ->> 'at')::timestamptz;
    exception when others then
      raise exception 'Un aviso no tiene una hora válida.';
    end;
    if v_at < now() - interval '1 minute' or v_at > now() + interval '13 hours' then raise exception 'La hora de un aviso está fuera de rango.'; end if;
    if jsonb_typeof(v_e -> 'title') is distinct from 'string' then raise exception 'Cada aviso necesita un título.'; end if;
    v_title := btrim(v_e ->> 'title');
    if length(v_title) not between 1 and 120 then raise exception 'Cada aviso necesita un título de 1 a 120 caracteres.'; end if;
    if (v_e -> 'body') is null or jsonb_typeof(v_e -> 'body') = 'null' then v_body := '';
    elsif jsonb_typeof(v_e -> 'body') <> 'string' then raise exception 'El texto de un aviso tiene que ser un texto.';
    else v_body := v_e ->> 'body';
    end if;
    if length(v_body) > 300 then raise exception 'El texto de un aviso no puede pasar de 300 caracteres.'; end if;
    insert into public.push_jobs (kind, fire_at, title, body, tag, url, session_id)
      values ('pomodoro', v_at, v_title, v_body, 'giro180-pomodoro', './#/estudio/cronometro', p_session_id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.reprogramar_avisos_pomodoro(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reprogramar_avisos_pomodoro(uuid, jsonb) to authenticated;
