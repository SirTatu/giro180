-- =====================================================================
-- Giro 180 — 023_estudio_sesiones.sql  (Etapa 4, hito 4-5: Estudio — cronómetro, sesiones y tramos)
-- Ejecutar UNA vez en Supabase → SQL Editor → New query → Run.
-- Es seguro volver a ejecutarla (usa "if not exists" y recrea políticas, triggers y funciones de este archivo).
-- Requiere haber ejecutado antes 021_estudio_materias.sql.
-- ANTES: hacé una exportación de respaldo desde Ajustes → Exportar tus datos.
-- DESPUÉS: ejecutá 024_test_rls_estudio_sesiones.sql (prueba de seguridad y de reglas).
-- RESULTADO esperado: "Success. No rows returned".
-- No borra ni cambia ningún dato existente: crea 2 tablas nuevas, un índice nuevo en study_subtopics y cinco funciones.
-- =====================================================================

-- Para que un tramo pueda exigir que su subtema sea REALMENTE de su tema (clave compuesta subtema + tema).
create unique index if not exists study_subtopics_id_topic_uq on public.study_subtopics (id, topic_id);

-- ---------- ESTUDIO: sesiones (una puesta a estudiar, con su materia) ----------
-- subject_name es una FOTO del nombre de la materia al empezar: renombrarla o archivarla después no cambia el historial.
-- Una sesión sin hora de fin sigue en curso (solo puede haber una por usuario). Máximo 12 horas.
create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid not null,
  subject_name text not null check (length(btrim(subject_name)) between 1 and 120),
  started_at timestamptz not null,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint study_sessions_materia_fk foreign key (subject_id, user_id) references public.study_subjects (id, user_id) on delete restrict,
  constraint study_sessions_fin_ck check (ended_at is null or (ended_at > started_at and ended_at - started_at <= interval '12 hours'))
);
create unique index if not exists study_sessions_abierta_uq on public.study_sessions (user_id) where ended_at is null;
create unique index if not exists study_sessions_id_user_uq on public.study_sessions (id, user_id);
create index if not exists study_sessions_user_fin_idx on public.study_sessions (user_id, ended_at);
create index if not exists study_sessions_user_ini_idx on public.study_sessions (user_id, started_at);

-- ---------- ESTUDIO: tramos de una sesión ----------
-- kind: study (estudio, cuenta para el tiempo NETO), pause (pausa) o break (descanso). El tiempo BRUTO es de la hora de inicio a la de fin de la sesión.
-- Solo los tramos de estudio llevan tema y subtema (también con nombre FOTO). Un tramo sin hora de fin es el actual (uno solo por sesión).
-- seq ordena los tramos aunque empiecen en el mismo instante (por ejemplo, un cambio de tema justo al empezar).
create table if not exists public.study_segments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  session_id uuid not null,
  seq bigint generated always as identity,
  kind text not null check (kind in ('study', 'pause', 'break')),
  started_at timestamptz not null,
  ended_at timestamptz,
  topic_id uuid,
  topic_name text,
  subtopic_id uuid,
  subtopic_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint study_segments_fin_ck check (ended_at is null or ended_at >= started_at),
  constraint study_segments_tema_ck check (kind = 'study' or (topic_id is null and subtopic_id is null)),
  constraint study_segments_subtema_ck check (subtopic_id is null or topic_id is not null),
  constraint study_segments_fotos_ck check ((topic_id is null) = (topic_name is null) and (subtopic_id is null) = (subtopic_name is null)),
  constraint study_segments_nombres_ck check ((topic_name is null or length(btrim(topic_name)) between 1 and 120) and (subtopic_name is null or length(btrim(subtopic_name)) between 1 and 120)),
  constraint study_segments_sesion_fk foreign key (session_id, user_id) references public.study_sessions (id, user_id) on delete cascade,
  constraint study_segments_tema_fk foreign key (topic_id, user_id) references public.study_topics (id, user_id) on delete restrict,
  constraint study_segments_subtema_fk foreign key (subtopic_id, user_id) references public.study_subtopics (id, user_id) on delete restrict,
  constraint study_segments_subtema_de_tema_fk foreign key (subtopic_id, topic_id) references public.study_subtopics (id, topic_id) on delete restrict
);
create unique index if not exists study_segments_abierto_uq on public.study_segments (session_id) where ended_at is null;
create index if not exists study_segments_sesion_idx on public.study_segments (session_id, started_at, seq);

-- ---------- RLS + permisos + updated_at (misma plantilla que 001, 003, 005, 011, 015, 017, 019 y 021) ----------
do $$
declare t text;
begin
  foreach t in array array['study_sessions', 'study_segments'] loop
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
-- Funciones (security invoker: corren con los permisos de quien llama, así la RLS sigue protegiendo todo).
-- Todas reciben la HORA como parámetro (la del toque sobre el aviso o la de «ahora» del celular) y rechazan horas en el futuro
-- (con 1 minuto de tolerancia por el reloj del celular). Cada una es atómica: si algo falla no queda nada a medias.
-- Los nombres de materia, tema y subtema que se guardan como FOTO se toman de las tablas, no de lo que mande la app.
-- =====================================================================

-- Empieza una sesión con su primer tramo de estudio. p_topic_id y p_subtopic_id son opcionales (un subtema exige su tema).
create or replace function public.iniciar_estudio(
  p_subject_id uuid,
  p_topic_id uuid,
  p_subtopic_id uuid,
  p_at timestamptz
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_sname text;
  v_tname text;
  v_stname text;
  v_id uuid;
begin
  if p_at is null then raise exception 'Falta la hora de inicio.'; end if;
  if p_at > now() + interval '1 minute' then raise exception 'La hora de inicio está en el futuro.'; end if;
  select name into v_sname from public.study_subjects where id = p_subject_id and not archived;
  if not found then raise exception 'La materia no existe o está archivada.'; end if;
  if p_subtopic_id is not null and p_topic_id is null then raise exception 'Un subtema necesita su tema.'; end if;
  if p_topic_id is not null then
    select name into v_tname from public.study_topics where id = p_topic_id and subject_id = p_subject_id and not archived;
    if not found then raise exception 'El tema no existe, está archivado o es de otra materia.'; end if;
  end if;
  if p_subtopic_id is not null then
    select name into v_stname from public.study_subtopics where id = p_subtopic_id and topic_id = p_topic_id and not archived;
    if not found then raise exception 'El subtema no existe, está archivado o es de otro tema.'; end if;
  end if;
  insert into public.study_sessions (subject_id, subject_name, started_at) values (p_subject_id, v_sname, p_at) returning id into v_id;
  insert into public.study_segments (session_id, kind, started_at, topic_id, topic_name, subtopic_id, subtopic_name)
    values (v_id, 'study', p_at, p_topic_id, v_tname, p_subtopic_id, v_stname);
  return v_id;
end $$;

-- Cierra el tramo actual y abre otro: pausa (pause), descanso (break), seguir estudiando o cambiar de tema (study).
-- Pausas y descansos no llevan tema. Entre dos tramos de estudio solo se puede cambiar si el tema o el subtema es distinto.
create or replace function public.cambiar_tramo_estudio(
  p_session_id uuid,
  p_kind text,
  p_topic_id uuid,
  p_subtopic_id uuid,
  p_at timestamptz
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_s public.study_sessions%rowtype;
  v_seg public.study_segments%rowtype;
  v_tname text;
  v_stname text;
begin
  if p_kind is null or p_kind not in ('study', 'pause', 'break') then raise exception 'El tipo de tramo no es válido.'; end if;
  if p_at is null then raise exception 'Falta la hora del cambio.'; end if;
  if p_at > now() + interval '1 minute' then raise exception 'La hora del cambio está en el futuro.'; end if;
  select * into v_s from public.study_sessions where id = p_session_id and ended_at is null;
  if not found then raise exception 'La sesión no existe o ya terminó.'; end if;
  if p_at - v_s.started_at > interval '12 hours' then raise exception 'Pasaron más de 12 horas desde que empezó la sesión.'; end if;
  select * into v_seg from public.study_segments where session_id = p_session_id and ended_at is null;
  if not found then raise exception 'La sesión no tiene un tramo en curso.'; end if;
  if p_at < v_seg.started_at then raise exception 'La hora es anterior al inicio del tramo actual.'; end if;
  if p_kind <> 'study' and (p_topic_id is not null or p_subtopic_id is not null) then raise exception 'Las pausas y los descansos no llevan tema.'; end if;
  if p_kind = v_seg.kind and p_kind <> 'study' then raise exception 'Ya estás en ese tramo.'; end if;
  if p_kind = 'study' then
    if p_subtopic_id is not null and p_topic_id is null then raise exception 'Un subtema necesita su tema.'; end if;
    if p_topic_id is not null then
      select name into v_tname from public.study_topics where id = p_topic_id and subject_id = v_s.subject_id and not archived;
      if not found then raise exception 'El tema no existe, está archivado o es de otra materia.'; end if;
    end if;
    if p_subtopic_id is not null then
      select name into v_stname from public.study_subtopics where id = p_subtopic_id and topic_id = p_topic_id and not archived;
      if not found then raise exception 'El subtema no existe, está archivado o es de otro tema.'; end if;
    end if;
    if v_seg.kind = 'study' and v_seg.topic_id is not distinct from p_topic_id and v_seg.subtopic_id is not distinct from p_subtopic_id then
      raise exception 'Elegiste el mismo tema que ya estás estudiando.';
    end if;
  end if;
  update public.study_segments set ended_at = p_at where id = v_seg.id;
  insert into public.study_segments (session_id, kind, started_at, topic_id, topic_name, subtopic_id, subtopic_name)
    values (p_session_id, p_kind, p_at, p_topic_id, v_tname, p_subtopic_id, v_stname);
end $$;

-- Termina la sesión: cierra el tramo actual y la sesión en la MISMA hora.
create or replace function public.terminar_estudio(
  p_session_id uuid,
  p_at timestamptz
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_s public.study_sessions%rowtype;
  v_seg public.study_segments%rowtype;
begin
  if p_at is null then raise exception 'Falta la hora de fin.'; end if;
  if p_at > now() + interval '1 minute' then raise exception 'La hora de fin está en el futuro.'; end if;
  select * into v_s from public.study_sessions where id = p_session_id and ended_at is null;
  if not found then raise exception 'La sesión no existe o ya terminó.'; end if;
  if p_at <= v_s.started_at then raise exception 'La hora de fin tiene que ser posterior al inicio.'; end if;
  if p_at - v_s.started_at > interval '12 hours' then raise exception 'Una sesión no puede durar más de 12 horas.'; end if;
  select * into v_seg from public.study_segments where session_id = p_session_id and ended_at is null;
  if not found then raise exception 'La sesión no tiene un tramo en curso.'; end if;
  if p_at < v_seg.started_at then raise exception 'La hora de fin es anterior al inicio del tramo actual.'; end if;
  update public.study_segments set ended_at = p_at where id = v_seg.id;
  update public.study_sessions set ended_at = p_at where id = p_session_id;
end $$;

-- Carga a mano una sesión que ya pasó: materia, tema y subtema opcionales, inicio, fin y los minutos de pausa y de descanso (0 si no hubo).
-- Queda armada como: estudio, luego la pausa y luego el descanso (el orden real no se conoce). El estudio neto es lo que sobra y debe ser de al menos 1 minuto.
create or replace function public.guardar_sesion_estudio(
  p_subject_id uuid,
  p_topic_id uuid,
  p_subtopic_id uuid,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_pause_min integer,
  p_break_min integer
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_sname text;
  v_tname text;
  v_stname text;
  v_id uuid;
  v_pause integer := coalesce(p_pause_min, 0);
  v_break integer := coalesce(p_break_min, 0);
  v_bruto_seg numeric;
  v_neto_seg numeric;
  v_t1 timestamptz;
  v_t2 timestamptz;
begin
  if p_started_at is null or p_ended_at is null then raise exception 'Faltan la hora de inicio y la de fin.'; end if;
  if p_ended_at <= p_started_at then raise exception 'La hora de fin tiene que ser posterior al inicio.'; end if;
  if p_ended_at - p_started_at > interval '12 hours' then raise exception 'Una sesión no puede durar más de 12 horas.'; end if;
  if p_ended_at > now() + interval '1 minute' then raise exception 'La hora de fin está en el futuro.'; end if;
  if v_pause < 0 or v_break < 0 then raise exception 'Los minutos de pausa y de descanso no pueden ser negativos.'; end if;
  v_bruto_seg := extract(epoch from (p_ended_at - p_started_at));
  v_neto_seg := v_bruto_seg - 60 * (v_pause + v_break);
  if v_neto_seg < 60 then raise exception 'El estudio neto (sin pausas ni descansos) tiene que ser de al menos 1 minuto.'; end if;
  select name into v_sname from public.study_subjects where id = p_subject_id and not archived;
  if not found then raise exception 'La materia no existe o está archivada.'; end if;
  if p_subtopic_id is not null and p_topic_id is null then raise exception 'Un subtema necesita su tema.'; end if;
  if p_topic_id is not null then
    select name into v_tname from public.study_topics where id = p_topic_id and subject_id = p_subject_id and not archived;
    if not found then raise exception 'El tema no existe, está archivado o es de otra materia.'; end if;
  end if;
  if p_subtopic_id is not null then
    select name into v_stname from public.study_subtopics where id = p_subtopic_id and topic_id = p_topic_id and not archived;
    if not found then raise exception 'El subtema no existe, está archivado o es de otro tema.'; end if;
  end if;
  if exists (select 1 from public.study_sessions where started_at < p_ended_at and (ended_at is null or ended_at > p_started_at)) then
    raise exception 'Esa sesión se superpone con otra sesión de estudio.';
  end if;
  insert into public.study_sessions (subject_id, subject_name, started_at, ended_at) values (p_subject_id, v_sname, p_started_at, p_ended_at) returning id into v_id;
  v_t1 := p_started_at + make_interval(secs => v_neto_seg);
  insert into public.study_segments (session_id, kind, started_at, ended_at, topic_id, topic_name, subtopic_id, subtopic_name)
    values (v_id, 'study', p_started_at, v_t1, p_topic_id, v_tname, p_subtopic_id, v_stname);
  if v_pause > 0 then
    v_t2 := v_t1 + make_interval(mins => v_pause);
    insert into public.study_segments (session_id, kind, started_at, ended_at) values (v_id, 'pause', v_t1, v_t2);
    v_t1 := v_t2;
  end if;
  if v_break > 0 then
    insert into public.study_segments (session_id, kind, started_at, ended_at) values (v_id, 'break', v_t1, p_ended_at);
  end if;
  return v_id;
end $$;

-- Corrige el inicio y el fin de una sesión YA TERMINADA: mueve el comienzo del primer tramo y el final del último. No toca los tramos del medio.
-- El inicio no puede pasar del final del primer tramo ni el fin quedar antes del comienzo del último.
create or replace function public.corregir_sesion_estudio(
  p_session_id uuid,
  p_started_at timestamptz,
  p_ended_at timestamptz
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_first public.study_segments%rowtype;
  v_last public.study_segments%rowtype;
begin
  if p_started_at is null or p_ended_at is null then raise exception 'Faltan la hora de inicio y la de fin.'; end if;
  perform 1 from public.study_sessions where id = p_session_id and ended_at is not null;
  if not found then raise exception 'La sesión no existe o sigue en curso.'; end if;
  if p_ended_at <= p_started_at then raise exception 'La hora de fin tiene que ser posterior al inicio.'; end if;
  if p_ended_at - p_started_at > interval '12 hours' then raise exception 'Una sesión no puede durar más de 12 horas.'; end if;
  if p_ended_at > now() + interval '1 minute' then raise exception 'La hora de fin está en el futuro.'; end if;
  select * into v_first from public.study_segments where session_id = p_session_id order by started_at asc, seq asc limit 1;
  select * into v_last from public.study_segments where session_id = p_session_id order by started_at desc, seq desc limit 1;
  if p_started_at > v_first.ended_at then raise exception 'El inicio no puede ser posterior al final del primer tramo.'; end if;
  if p_ended_at < v_last.started_at then raise exception 'El fin no puede ser anterior al comienzo del último tramo.'; end if;
  if exists (select 1 from public.study_sessions where id <> p_session_id and started_at < p_ended_at and (ended_at is null or ended_at > p_started_at)) then
    raise exception 'Esa sesión se superpone con otra sesión de estudio.';
  end if;
  update public.study_segments set started_at = p_started_at where id = v_first.id;
  update public.study_segments set ended_at = p_ended_at where id = v_last.id;
  update public.study_sessions set started_at = p_started_at, ended_at = p_ended_at where id = p_session_id;
end $$;

revoke all on function public.iniciar_estudio(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.cambiar_tramo_estudio(uuid, text, uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.terminar_estudio(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.guardar_sesion_estudio(uuid, uuid, uuid, timestamptz, timestamptz, integer, integer) from public, anon, authenticated;
revoke all on function public.corregir_sesion_estudio(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.iniciar_estudio(uuid, uuid, uuid, timestamptz) to authenticated;
grant execute on function public.cambiar_tramo_estudio(uuid, text, uuid, uuid, timestamptz) to authenticated;
grant execute on function public.terminar_estudio(uuid, timestamptz) to authenticated;
grant execute on function public.guardar_sesion_estudio(uuid, uuid, uuid, timestamptz, timestamptz, integer, integer) to authenticated;
grant execute on function public.corregir_sesion_estudio(uuid, timestamptz, timestamptz) to authenticated;
