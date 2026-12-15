-- =====================================================================
-- Giro 180 — 027_push.sql  (Etapa 4, hito 4-6b-1: avisos push con el celular bloqueado — infraestructura y push de prueba)
-- Ejecutar UNA vez en Supabase → SQL Editor → New query → Run.
-- Es seguro volver a ejecutarla (usa "if not exists" y recrea políticas, triggers y funciones de este archivo).
-- Requiere haber ejecutado antes 023 (los avisos del pomodoro se ligarán a una sesión de estudio).
-- ANTES: hacé una exportación de respaldo desde Ajustes → Exportar tus datos.
-- DESPUÉS: ejecutá 028_test_rls_push.sql. Los demás pasos (función, secretos y tarea programada) están en supabase/GUIA_PUSH.md.
-- RESULTADO esperado: "Success. No rows returned".
-- No borra ni cambia ningún dato existente: crea 2 tablas nuevas y 2 funciones.
-- =====================================================================

-- ---------- Suscripciones push (una por dispositivo): la «dirección» a la que el servidor manda el aviso ----------
-- endpoint + p256dh + auth son los datos que entrega el navegador al activar los avisos; sirven para mandarte avisos, así que son PRIVADOS
-- (solo vos los ves; el servidor los lee con su clave de servicio, que nunca está en la app).
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null check (endpoint like 'https://%' and length(endpoint) <= 2048),
  p256dh text not null check (length(p256dh) between 1 and 256),
  auth text not null check (length(auth) between 1 and 256),
  label text check (label is null or length(label) between 1 and 60),
  last_ok_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists push_subscriptions_endpoint_uq on public.push_subscriptions (endpoint);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ---------- Avisos programados: el servidor los manda cuando llega su hora ----------
-- kind: prueba (el botón de prueba) o pomodoro (los fines de fase; llegan en el hito 4-6b-2). session_id liga el aviso a una sesión de estudio:
-- si la sesión se borra, sus avisos pendientes se borran con ella. sent_at null = pendiente. attempts cuenta los intentos del servidor (máximo 5).
-- La app puede CREAR y BORRAR sus avisos (para cancelarlos) pero NO modificarlos: marcar uno como enviado es cosa del servidor.
create table if not exists public.push_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('prueba', 'pomodoro')),
  fire_at timestamptz not null,
  title text not null check (length(btrim(title)) between 1 and 120),
  body text not null default '' check (length(body) <= 300),
  tag text not null default 'giro180-push' check (length(tag) between 1 and 60),
  url text not null default './#/estudio/cronometro' check (url like './#/%' and length(url) <= 200),
  session_id uuid,
  sent_at timestamptz,
  attempts integer not null default 0 check (attempts between 0 and 5),
  error text check (error is null or length(error) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_jobs_sesion_fk foreign key (session_id, user_id) references public.study_sessions (id, user_id) on delete cascade
);
create index if not exists push_jobs_pendientes_idx on public.push_jobs (fire_at) where sent_at is null;
create index if not exists push_jobs_sesion_idx on public.push_jobs (session_id) where session_id is not null;

-- ---------- RLS + permisos + updated_at ----------
do $$
declare t text;
begin
  foreach t in array array['push_subscriptions', 'push_jobs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop policy if exists own_select on public.%I', t);
    execute format('drop policy if exists own_insert on public.%I', t);
    execute format('drop policy if exists own_update on public.%I', t);
    execute format('drop policy if exists own_delete on public.%I', t);
    execute format('create policy own_select on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy own_insert on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy own_delete on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t);
    execute format('drop trigger if exists trg_updated_at on public.%I', t);
    execute format('create trigger trg_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
create policy own_update on public.push_subscriptions for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, delete on public.push_jobs to authenticated;

-- =====================================================================
-- Funciones (security invoker: corren con los permisos de quien llama, así la RLS sigue protegiendo todo). Atómicas.
-- =====================================================================

-- Guarda la suscripción de este dispositivo (si ya estaba, actualiza sus claves). Devuelve su id.
create or replace function public.guardar_suscripcion_push(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_label text
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_label text := nullif(left(btrim(coalesce(p_label, '')), 60), '');
begin
  if p_endpoint is null or p_endpoint not like 'https://%' or length(p_endpoint) > 2048 then raise exception 'La dirección de la suscripción no es válida.'; end if;
  if p_p256dh is null or length(p_p256dh) not between 1 and 256 or p_auth is null or length(p_auth) not between 1 and 256 then
    raise exception 'Las claves de la suscripción no son válidas.';
  end if;
  insert into public.push_subscriptions (endpoint, p256dh, auth, label) values (p_endpoint, p_p256dh, p_auth, v_label)
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label
    returning id into v_id;
  return v_id;
end $$;

-- Programa un aviso de prueba para dentro de p_segundos (5 a 300). Usa la hora del SERVIDOR. Necesita al menos una suscripción tuya.
create or replace function public.programar_push_prueba(p_segundos integer) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_segundos is null or p_segundos not between 5 and 300 then raise exception 'La espera tiene que ser de 5 a 300 segundos.'; end if;
  if not exists (select 1 from public.push_subscriptions) then raise exception 'Primero activá los avisos con el celular bloqueado en este dispositivo.'; end if;
  insert into public.push_jobs (kind, fire_at, title, body, tag, url)
    values ('prueba', now() + make_interval(secs => p_segundos), 'Prueba de aviso push', 'Si lo ves con el celular bloqueado, los avisos push funcionan.', 'giro180-push-prueba', './#/vida/avisos')
    returning id into v_id;
  return v_id;
end $$;

revoke all on function public.guardar_suscripcion_push(text, text, text, text) from public, anon, authenticated;
revoke all on function public.programar_push_prueba(integer) from public, anon, authenticated;
grant execute on function public.guardar_suscripcion_push(text, text, text, text) to authenticated;
grant execute on function public.programar_push_prueba(integer) to authenticated;
