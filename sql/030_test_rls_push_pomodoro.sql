-- =====================================================================
-- Giro 180 — 030_test_rls_push_pomodoro.sql  (prueba de seguridad y reglas de 029)
-- 1) Ejecutá ANTES 021, 023, 027 y 029.
-- 2) Reemplazá PEGAR-AQUI-TU-USER-UID (en la línea "yo uuid := ...") por el "User UID" de tu usuario.
-- 3) NO tengas una sesión de estudio en curso al ejecutarla (la prueba necesita empezar una; si hay una en curso avisa y no hace nada).
-- 4) Ejecutá en SQL Editor.
-- RESULTADO: "Success. No rows returned" = todo bien.
--            Un error que empiece con "FALLO" = algo está mal: no sigas y avisame con el texto completo.
-- No deja datos de prueba y NO toca tus avisos ni suscripciones reales: usa avisos con título «zz-prueba-...» ligados a sesiones de prueba.
-- =====================================================================
do $$
declare
  yo uuid := 'PEGAR-AQUI-TU-USER-UID'::uuid;
  ajeno uuid := gen_random_uuid();
  n int;
  fallo boolean;
  msg text;
  b timestamptz := '2020-03-01 10:00:00+00';
  v_mat uuid; v_ses uuid; v_ses2 uuid; v_ses3 uuid;
begin
  -- ===== Me hago pasar por mí =====
  perform set_config('request.jwt.claims', json_build_object('sub', yo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.study_sessions where ended_at is null;
  if n <> 0 then raise exception 'ANTES DE PROBAR: tenés una sesión de estudio en curso. Terminala y volvé a ejecutar esta prueba.'; end if;
  insert into public.study_subjects (name) values ('zz-prueba-mat') returning id into v_mat;
  -- una sesión cerrada (para probar que no admite avisos) y una en curso (a la que se le programan)
  v_ses3 := public.guardar_sesion_estudio(v_mat, null, null, b + interval '1 day', b + interval '1 day 1 hour', 0, 0);
  v_ses := public.iniciar_estudio(v_mat, null, null, b + interval '30 days');

  -- ===== reprogramar_avisos_pomodoro =====
  if public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '5 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-uno', 'body', 'texto uno'), jsonb_build_object('at', to_char((now() + interval '30 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-dos'))) <> 2 then raise exception 'FALLO 1: debía devolver 2 avisos programados'; end if;
  select count(*) into n from public.push_jobs where session_id = v_ses and kind = 'pomodoro' and sent_at is null and attempts = 0 and tag = 'giro180-pomodoro' and url = './#/estudio/cronometro' and title like 'zz-prueba-%';
  if n <> 2 then raise exception 'FALLO 2: los avisos debían quedar pendientes, de tipo pomodoro, con su etiqueta, dirección y sesión (hay %)', n; end if;
  select count(*) into n from public.push_jobs where session_id = v_ses and ((title = 'zz-prueba-uno' and body = 'texto uno') or (title = 'zz-prueba-dos' and body = ''));
  if n <> 2 then raise exception 'FALLO 3: el texto del primer aviso debía guardarse y el del segundo quedar vacío (hay %)', n; end if;
  insert into public.push_jobs (kind, fire_at, title) values ('prueba', now() + interval '1 hour', 'zz-prueba-de-prueba');
  insert into public.push_jobs (kind, fire_at, title, session_id) values ('pomodoro', now() + interval '1 hour', 'zz-prueba-otra-sesion', v_ses3);
  if public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '10 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-nuevo'))) <> 1 then raise exception 'FALLO 4: debía devolver 1 aviso programado'; end if;
  select count(*) into n from public.push_jobs where session_id = v_ses and kind = 'pomodoro';
  if n <> 1 then raise exception 'FALLO 5: reprogramar debía reemplazar los pendientes de la sesión (quedar solo el nuevo) (hay %)', n; end if;
  select count(*) into n from public.push_jobs where session_id = v_ses and title = 'zz-prueba-nuevo';
  if n <> 1 then raise exception 'FALLO 6: el aviso que quedó debía ser el nuevo (hay %)', n; end if;
  select count(*) into n from public.push_jobs where title in ('zz-prueba-de-prueba', 'zz-prueba-otra-sesion');
  if n <> 2 then raise exception 'FALLO 7: reprogramar no debía tocar el aviso de prueba ni los de otra sesión (hay %)', n; end if;
  -- un aviso ya enviado no se toca (lo marca el servidor: acá lo simulo con permisos de administrador)
  reset role;
  update public.push_jobs set sent_at = now() where session_id = v_ses and title = 'zz-prueba-nuevo';
  perform set_config('request.jwt.claims', json_build_object('sub', yo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '20 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-despues')));
  select count(*) into n from public.push_jobs where session_id = v_ses and title = 'zz-prueba-nuevo' and sent_at is not null;
  if n <> 1 then raise exception 'FALLO 8: un aviso ya enviado debía conservarse al reprogramar (hay %)', n; end if;
  select count(*) into n from public.push_jobs where session_id = v_ses and kind = 'pomodoro';
  if n <> 2 then raise exception 'FALLO 9: tras reprogramar debía haber 1 enviado y 1 pendiente (hay %)', n; end if;
  if public.reprogramar_avisos_pomodoro(v_ses, '[]'::jsonb) <> 0 then raise exception 'FALLO 10: con una lista vacía debía devolver 0'; end if;
  select count(*) into n from public.push_jobs where session_id = v_ses and kind = 'pomodoro' and sent_at is null;
  if n <> 0 then raise exception 'FALLO 11: con una lista vacía debían cancelarse los pendientes (y conservarse los ya enviados) (hay %)', n; end if;
  select count(*) into n from public.push_jobs where session_id = v_ses and sent_at is not null;
  if n <> 1 then raise exception 'FALLO 12: la cancelación no debía borrar el aviso ya enviado (hay %)', n; end if;
  perform public.reprogramar_avisos_pomodoro(v_ses3, '[]'::jsonb);
  select count(*) into n from public.push_jobs where title = 'zz-prueba-otra-sesion';
  if n <> 0 then raise exception 'FALLO 13: cancelar una sesión debía borrar solo SUS pendientes (hay %)', n; end if;
  select count(*) into n from public.push_jobs where title = 'zz-prueba-de-prueba';
  if n <> 1 then raise exception 'FALLO 14: cancelar no debía borrar los avisos de prueba (hay %)', n; end if;
  perform public.reprogramar_avisos_pomodoro(gen_random_uuid(), '[]'::jsonb);
  -- errores (cada uno con su regla sola)
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, null);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%no son una lista válida%' then raise exception 'FALLO 15: se aceptó una lista nula (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_object('at', to_char((now() + interval '10 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-ok'));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%no son una lista válida%' then raise exception 'FALLO 16: se aceptó algo que no es una lista (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, (select jsonb_agg(jsonb_build_object('at', to_char((now() + interval '1 hour') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'title', 'zz-prueba-x' || g)) from generate_series(1, 31) g));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%demasiados avisos%' then raise exception 'FALLO 17: se aceptaron más de 30 avisos (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(gen_random_uuid(), jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '10 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-ok')));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%La sesión no existe o ya terminó%' then raise exception 'FALLO 18: se aceptaron avisos para una sesión que no existe (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses3, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '10 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-ok')));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%La sesión no existe o ya terminó%' then raise exception 'FALLO 19: se aceptaron avisos para una sesión que ya terminó (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, '[5]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%no tiene una hora válida%' then raise exception 'FALLO 20: se aceptó un aviso que no es un objeto (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, '[{"title": "zz-prueba-x"}]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%no tiene una hora válida%' then raise exception 'FALLO 21: se aceptó un aviso sin hora (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, '[{"at": 5, "title": "zz-prueba-x"}]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%no tiene una hora válida%' then raise exception 'FALLO 22: se aceptó una hora que no es texto (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, '[{"at": "mañana", "title": "zz-prueba-x"}]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%no tiene una hora válida%' then raise exception 'FALLO 23: se aceptó una hora ilegible (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '-5 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-x')));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%fuera de rango%' then raise exception 'FALLO 24: se aceptó una hora en el pasado (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '13 hours 5 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-x')));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%fuera de rango%' then raise exception 'FALLO 25: se aceptó una hora a más de 13 horas (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '1 hour') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%necesita un título%' then raise exception 'FALLO 26: se aceptó un aviso sin título (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '1 hour') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'title', 5)));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%necesita un título%' then raise exception 'FALLO 27: se aceptó un título que no es texto (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '10 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', '   ')));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%de 1 a 120 caracteres%' then raise exception 'FALLO 28: se aceptó un título en blanco (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '10 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', repeat('x', 121))));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%de 1 a 120 caracteres%' then raise exception 'FALLO 29: se aceptó un título de más de 120 caracteres (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '10 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-x', 'body', 5)));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%tiene que ser un texto%' then raise exception 'FALLO 30: se aceptó un texto que no es texto (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '10 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-x', 'body', repeat('x', 301))));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%no puede pasar de 300%' then raise exception 'FALLO 31: se aceptó un texto de más de 300 caracteres (%)', msg; end if;
  -- si algo falla a mitad de camino no queda nada a medias: se conservan los pendientes anteriores
  perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '10 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-anterior')));
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '11 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-valido'), jsonb_build_object('at', to_char((now() + interval '-5 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-malo')));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%fuera de rango%' then raise exception 'FALLO 32: se aceptó una lista con un aviso válido y otro inválido (%)', msg; end if;
  select count(*) into n from public.push_jobs where session_id = v_ses and kind = 'pomodoro' and sent_at is null and title = 'zz-prueba-anterior';
  if n <> 1 then raise exception 'FALLO 33: un reemplazo rechazado debía dejar intacto el pendiente anterior (hay %)', n; end if;
  select count(*) into n from public.push_jobs where title in ('zz-prueba-valido', 'zz-prueba-malo');
  if n <> 0 then raise exception 'FALLO 34: un reemplazo rechazado no debía crear avisos nuevos (hay %)', n; end if;
  -- borrar la sesión se lleva sus avisos pendientes
  delete from public.study_sessions where id = v_ses;
  select count(*) into n from public.push_jobs where session_id = v_ses;
  if n <> 0 then raise exception 'FALLO 35: borrar la sesión debía borrar todos sus avisos (también el ya enviado) (hay %)', n; end if;

  -- ===== Un usuario ajeno =====
  v_ses2 := public.iniciar_estudio(v_mat, null, null, b + interval '31 days');
  perform public.reprogramar_avisos_pomodoro(v_ses2, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '20 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-mio')));
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ajeno, 'role', 'authenticated')::text, true);
  set local role authenticated;
  fallo := false; msg := '';
  begin perform public.reprogramar_avisos_pomodoro(v_ses2, jsonb_build_array(jsonb_build_object('at', to_char((now() + interval '10 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'title', 'zz-prueba-ajeno')));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%La sesión no existe o ya terminó%' then raise exception 'FALLO 36: un ajeno pudo programar avisos en una sesión mía (%)', msg; end if;
  perform public.reprogramar_avisos_pomodoro(v_ses2, '[]'::jsonb);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', yo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.push_jobs where session_id = v_ses2 and title = 'zz-prueba-mio' and sent_at is null;
  if n <> 1 then raise exception 'FALLO 37: un ajeno no debía poder cancelar mis avisos (ni tocar nada con una lista vacía) (hay %)', n; end if;
  select count(*) into n from public.push_jobs where title = 'zz-prueba-ajeno';
  if n <> 0 then raise exception 'FALLO 38: los intentos del ajeno no debían dejar avisos suyos en mi sesión (hay %)', n; end if;

  -- ===== Sin sesión (rol anónimo) =====
  reset role;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  fallo := false;
  begin perform public.reprogramar_avisos_pomodoro(v_ses2, '[]'::jsonb);
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 39: el acceso anónimo pudo ejecutar reprogramar_avisos_pomodoro'; end if;

  -- ===== Limpieza (solo lo de la prueba) =====
  reset role;
  delete from public.push_jobs where user_id = yo and title like 'zz-prueba-%';
  delete from public.study_segments where user_id = yo and session_id in (select id from public.study_sessions where user_id = yo and subject_id = v_mat);
  delete from public.study_sessions where user_id = yo and subject_id = v_mat;
  delete from public.study_subjects where user_id = yo and name like 'zz-prueba-%';
end $$;
