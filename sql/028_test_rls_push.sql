-- =====================================================================
-- Giro 180 — 028_test_rls_push.sql  (prueba de seguridad y reglas de 027)
-- 1) Ejecutá ANTES 021, 023 y 027.
-- 2) Reemplazá PEGAR-AQUI-TU-USER-UID (en la línea "yo uuid := ...") por el "User UID" de tu usuario
--    (Supabase → Authentication → Users). Es el mismo que usaste en las otras pruebas.
-- 3) NO tengas una sesión de estudio en curso al ejecutarla (la prueba necesita empezar una; si hay una en curso avisa y no hace nada).
-- 4) Ejecutá en SQL Editor.
-- RESULTADO: "Success. No rows returned" = todo bien.
--            Un error que empiece con "FALLO" = algo está mal: no sigas y avisame con el texto completo.
-- No deja datos de prueba y NO toca tus suscripciones ni tus avisos reales: usa direcciones «https://zz-prueba.example/...» y títulos «zz-prueba».
-- Nota: no puede probar las claves entre usuarios distintos (haría falta un segundo usuario real); la RLS y las funciones sí.
-- =====================================================================
do $$
declare
  yo uuid := 'PEGAR-AQUI-TU-USER-UID'::uuid;
  ajeno uuid := gen_random_uuid();
  n int;
  fallo boolean;
  msg text;
  b timestamptz := '2020-03-01 10:00:00+00';
  v_sub uuid; v_sub2 uuid; v_job uuid; v_job2 uuid; v_mat uuid; v_ses uuid;
begin
  -- ===== Me hago pasar por mí =====
  perform set_config('request.jwt.claims', json_build_object('sub', yo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.study_sessions where ended_at is null;
  if n <> 0 then raise exception 'ANTES DE PROBAR: tenés una sesión de estudio en curso. Terminala y volvé a ejecutar esta prueba.'; end if;
  insert into public.study_subjects (name) values ('zz-prueba-mat') returning id into v_mat;

  -- ===== Suscripciones (insertando directo) =====
  insert into public.push_subscriptions (endpoint, p256dh, auth, label) values ('https://zz-prueba.example/1', 'clave-p', 'clave-a', 'zz-prueba') returning id into v_sub;
  select count(*) into n from public.push_subscriptions where id = v_sub;
  if n <> 1 then raise exception 'FALLO 1: no se pudo guardar una suscripción válida (hay %)', n; end if;
  fallo := false;
  begin insert into public.push_subscriptions (endpoint, p256dh, auth, label) values ('http://zz-prueba.example/2', 'k', 'a', null);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 2: se aceptó una dirección que no es https'; end if;
  fallo := false;
  begin insert into public.push_subscriptions (endpoint, p256dh, auth, label) values ('zz-prueba.example/2', 'k', 'a', null);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 3: se aceptó una dirección que no empieza con https://'; end if;
  fallo := false;
  begin insert into public.push_subscriptions (endpoint, p256dh, auth, label) values ('https://zz-prueba.example/' || repeat('x', 2030), 'k', 'a', null);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 4: se aceptó una dirección de más de 2048 caracteres'; end if;
  fallo := false;
  begin insert into public.push_subscriptions (endpoint, p256dh, auth, label) values ('https://zz-prueba.example/3', '', 'a', null);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 5: se aceptó una clave p256dh vacía'; end if;
  fallo := false;
  begin insert into public.push_subscriptions (endpoint, p256dh, auth, label) values ('https://zz-prueba.example/3', repeat('k', 257), 'a', null);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 6: se aceptó una clave p256dh de más de 256 caracteres'; end if;
  fallo := false;
  begin insert into public.push_subscriptions (endpoint, p256dh, auth, label) values ('https://zz-prueba.example/4', 'k', '', null);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 7: se aceptó una clave auth vacía'; end if;
  fallo := false;
  begin insert into public.push_subscriptions (endpoint, p256dh, auth, label) values ('https://zz-prueba.example/4', 'k', repeat('a', 257), null);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 8: se aceptó una clave auth de más de 256 caracteres'; end if;
  fallo := false;
  begin insert into public.push_subscriptions (endpoint, p256dh, auth, label) values ('https://zz-prueba.example/5', 'k', 'a', '');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 9: se aceptó un nombre de dispositivo vacío'; end if;
  fallo := false;
  begin insert into public.push_subscriptions (endpoint, p256dh, auth, label) values ('https://zz-prueba.example/5', 'k', 'a', repeat('x', 61));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 10: se aceptó un nombre de dispositivo de más de 60 caracteres'; end if;
  fallo := false;
  begin insert into public.push_subscriptions (endpoint, p256dh, auth, label) values ('https://zz-prueba.example/1', 'k', 'a', null);
  exception when unique_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 11: se aceptó la misma dirección dos veces'; end if;
  update public.push_subscriptions set p256dh = 'clave-nueva' where id = v_sub;
  select count(*) into n from public.push_subscriptions where id = v_sub and p256dh = 'clave-nueva';
  if n <> 1 then raise exception 'FALLO 12: no se pudo actualizar una suscripción propia (hay %)', n; end if;
  -- ===== Avisos programados (insertando directo) =====
  insert into public.push_jobs (kind, fire_at, title) values ('prueba', now() + interval '1 hour', 'zz-prueba-job') returning id into v_job;
  select count(*) into n from public.push_jobs where id = v_job and sent_at is null and attempts = 0 and body = '' and tag = 'giro180-push' and url = './#/estudio/cronometro' and error is null;
  if n <> 1 then raise exception 'FALLO 13: no se pudo crear un aviso válido (con sus valores por defecto) (hay %)', n; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title) values ('otro', now(), 'zz-prueba-job');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 14: se aceptó un tipo de aviso inválido'; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title) values ('prueba', now(), '   ');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 15: se aceptó un aviso con el título en blanco'; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title) values ('prueba', now(), repeat('x', 121));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 16: se aceptó un título de más de 120 caracteres'; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title, body) values ('prueba', now(), 'zz-prueba-job', repeat('x', 301));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 17: se aceptó un texto de más de 300 caracteres'; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title, tag) values ('prueba', now(), 'zz-prueba-job', '');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 18: se aceptó una etiqueta vacía'; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title, tag) values ('prueba', now(), 'zz-prueba-job', repeat('x', 61));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 19: se aceptó una etiqueta de más de 60 caracteres'; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title, url) values ('prueba', now(), 'zz-prueba-job', 'https://malo.example');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 20: se aceptó una dirección que no es de la app'; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title, url) values ('prueba', now(), 'zz-prueba-job', './#/' || repeat('x', 200));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 21: se aceptó una dirección de más de 200 caracteres'; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title, attempts) values ('prueba', now(), 'zz-prueba-job', 6);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 22: se aceptó más de 5 intentos'; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title, attempts) values ('prueba', now(), 'zz-prueba-job', -1);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 23: se aceptó intentos negativos'; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title, error) values ('prueba', now(), 'zz-prueba-job', repeat('x', 301));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 24: se aceptó un error de más de 300 caracteres'; end if;
  fallo := false;
  begin insert into public.push_jobs (kind, fire_at, title, session_id) values ('pomodoro', now(), 'zz-prueba-job', gen_random_uuid());
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 25: se aceptó un aviso de una sesión que no existe'; end if;
  fallo := false;
  begin update public.push_jobs set sent_at = now() where id = v_job;
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 26: la app pudo modificar un aviso (solo el servidor puede marcarlo como enviado)'; end if;
  delete from public.push_jobs where id = v_job;
  select count(*) into n from public.push_jobs where id = v_job;
  if n <> 0 then raise exception 'FALLO 27: no se pudo borrar un aviso propio (para cancelarlo) (hay %)', n; end if;
  v_ses := public.iniciar_estudio(v_mat, null, null, b + interval '30 days');
  insert into public.push_jobs (kind, fire_at, title, session_id) values ('pomodoro', now() + interval '1 hour', 'zz-prueba-job', v_ses) returning id into v_job;
  select count(*) into n from public.push_jobs where id = v_job and session_id = v_ses;
  if n <> 1 then raise exception 'FALLO 28: no se pudo crear un aviso ligado a una sesión (hay %)', n; end if;
  delete from public.study_sessions where id = v_ses;
  select count(*) into n from public.push_jobs where id = v_job;
  if n <> 0 then raise exception 'FALLO 29: borrar una sesión debía borrar sus avisos pendientes (hay %)', n; end if;
  -- ===== guardar_suscripcion_push =====
  v_sub2 := public.guardar_suscripcion_push('https://zz-prueba.example/f1', 'p-uno', 'a-uno', '  zz-prueba-fn  ');
  select count(*) into n from public.push_subscriptions where id = v_sub2 and label = 'zz-prueba-fn' and p256dh = 'p-uno' and auth = 'a-uno';
  if n <> 1 then raise exception 'FALLO 30: la función debía crear la suscripción con el nombre sin espacios de los bordes (hay %)', n; end if;
  if public.guardar_suscripcion_push('https://zz-prueba.example/f1', 'p-dos', 'a-dos', null) <> v_sub2 then raise exception 'FALLO 31: guardar la misma dirección debía devolver la misma suscripción'; end if;
  select count(*) into n from public.push_subscriptions where endpoint = 'https://zz-prueba.example/f1' and p256dh = 'p-dos' and auth = 'a-dos' and label is null;
  if n <> 1 then raise exception 'FALLO 32: guardar la misma dirección debía actualizar las claves sin duplicar (hay %)', n; end if;
  perform public.guardar_suscripcion_push('https://zz-prueba.example/f2', 'p', 'a', repeat('y', 100));
  select count(*) into n from public.push_subscriptions where endpoint = 'https://zz-prueba.example/f2' and length(label) = 60;
  if n <> 1 then raise exception 'FALLO 33: un nombre de más de 60 caracteres debía recortarse a 60 (hay %)', n; end if;
  perform public.guardar_suscripcion_push('https://zz-prueba.example/f3', 'p', 'a', '   ');
  select count(*) into n from public.push_subscriptions where endpoint = 'https://zz-prueba.example/f3' and label is null;
  if n <> 1 then raise exception 'FALLO 34: un nombre en blanco debía quedar sin nombre (hay %)', n; end if;
  fallo := false; msg := '';
  begin perform public.guardar_suscripcion_push(null, 'p', 'a', null);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%La dirección de la suscripción no es válida%' then raise exception 'FALLO 35: se aceptó una dirección nula (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_suscripcion_push('http://zz-prueba.example/x', 'p', 'a', null);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%La dirección de la suscripción no es válida%' then raise exception 'FALLO 36: se aceptó una dirección http (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_suscripcion_push('https://zz-prueba.example/' || repeat('x', 2030), 'p', 'a', null);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%La dirección de la suscripción no es válida%' then raise exception 'FALLO 37: se aceptó una dirección de más de 2048 caracteres (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_suscripcion_push('https://zz-prueba.example/x', null, 'a', null);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%Las claves de la suscripción no son válidas%' then raise exception 'FALLO 38: se aceptó una clave p256dh nula (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_suscripcion_push('https://zz-prueba.example/x', '', 'a', null);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%Las claves de la suscripción no son válidas%' then raise exception 'FALLO 39: se aceptó una clave p256dh vacía (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_suscripcion_push('https://zz-prueba.example/x', repeat('p', 257), 'a', null);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%Las claves de la suscripción no son válidas%' then raise exception 'FALLO 40: se aceptó una clave p256dh de más de 256 (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_suscripcion_push('https://zz-prueba.example/x', 'p', null, null);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%Las claves de la suscripción no son válidas%' then raise exception 'FALLO 41: se aceptó una clave auth nula (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_suscripcion_push('https://zz-prueba.example/x', 'p', '', null);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%Las claves de la suscripción no son válidas%' then raise exception 'FALLO 42: se aceptó una clave auth vacía (%)', msg; end if;
  -- ===== programar_push_prueba =====
  v_job2 := public.programar_push_prueba(10);
  select count(*) into n from public.push_jobs where id = v_job2 and kind = 'prueba' and sent_at is null and attempts = 0 and title = 'Prueba de aviso push' and tag = 'giro180-push-prueba' and url = './#/vida/avisos';
  if n <> 1 then raise exception 'FALLO 43: el aviso de prueba debía quedar pendiente, de tipo prueba, con su texto y su dirección (hay %)', n; end if;
  select count(*) into n from public.push_jobs where id = v_job2 and fire_at between now() + interval '8 seconds' and now() + interval '11 seconds';
  if n <> 1 then raise exception 'FALLO 44: el aviso de prueba debía salir entre 9 y 11 segundos después (hora del servidor) (hay %)', n; end if;
  fallo := false; msg := '';
  begin perform public.programar_push_prueba(null);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%de 5 a 300 segundos%' then raise exception 'FALLO 45: se aceptó una espera nula (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.programar_push_prueba(4);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%de 5 a 300 segundos%' then raise exception 'FALLO 46: se aceptó una espera de 4 segundos (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.programar_push_prueba(301);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%de 5 a 300 segundos%' then raise exception 'FALLO 47: se aceptó una espera de 301 segundos (%)', msg; end if;
  perform public.programar_push_prueba(5); perform public.programar_push_prueba(300);
  select count(*) into n from public.push_jobs where kind = 'prueba' and title = 'Prueba de aviso push' and created_at = now();
  if n <> 3 then raise exception 'FALLO 48: las esperas de 5 y 300 segundos debían aceptarse (hay %)', n; end if;

  -- ===== Un usuario ajeno =====
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ajeno, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.push_subscriptions where endpoint like 'https://zz-prueba.example/%';
  if n <> 0 then raise exception 'FALLO 49: un ajeno ve mis suscripciones (hay %)', n; end if;
  select count(*) into n from public.push_jobs where kind = 'prueba';
  if n <> 0 then raise exception 'FALLO 50: un ajeno ve mis avisos programados (hay %)', n; end if;
  update public.push_subscriptions set p256dh = 'hackeado';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 51: un ajeno pudo modificar mis suscripciones (%)', n; end if;
  delete from public.push_subscriptions;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 52: un ajeno pudo borrar mis suscripciones (%)', n; end if;
  delete from public.push_jobs;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 53: un ajeno pudo borrar mis avisos (%)', n; end if;
  fallo := false;
  begin insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (yo, 'https://zz-prueba.example/aj', 'p', 'a');
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 54: un ajeno pudo escribir suscripciones en mi cuenta'; end if;
  fallo := false;
  begin insert into public.push_jobs (user_id, kind, fire_at, title) values (yo, 'prueba', now(), 'zz-prueba-aj');
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 55: un ajeno pudo escribir avisos en mi cuenta'; end if;
  fallo := false; msg := '';
  begin perform public.programar_push_prueba(10);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%Primero activá los avisos%' then raise exception 'FALLO 56: un ajeno pudo programar una prueba usando mis suscripciones (%)', msg; end if;
  fallo := false;
  begin perform public.guardar_suscripcion_push('https://zz-prueba.example/aj2', 'p', 'a', null);
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 57: un ajeno pudo guardar una suscripción (su usuario no existe)'; end if;

  -- ===== Sin sesión (rol anónimo) =====
  reset role;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  fallo := false;
  begin select count(*) into n from public.push_subscriptions;
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 58: el acceso anónimo pudo leer suscripciones'; end if;
  fallo := false;
  begin select count(*) into n from public.push_jobs;
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 59: el acceso anónimo pudo leer avisos'; end if;
  fallo := false;
  begin perform public.guardar_suscripcion_push('https://zz-prueba.example/an', 'p', 'a', null);
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 60: el acceso anónimo pudo ejecutar guardar_suscripcion_push'; end if;
  fallo := false;
  begin perform public.programar_push_prueba(10);
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 61: el acceso anónimo pudo ejecutar programar_push_prueba'; end if;

  -- ===== Limpieza (solo lo de la prueba; tus suscripciones y avisos reales no se tocan) =====
  reset role;
  delete from public.push_jobs where user_id = yo and (title like 'zz-prueba%' or id = v_job2 or (kind = 'prueba' and title = 'Prueba de aviso push' and created_at = now()));
  delete from public.push_subscriptions where user_id = yo and endpoint like 'https://zz-prueba.example/%';
  delete from public.study_segments where user_id = yo and session_id in (select id from public.study_sessions where user_id = yo and subject_id = v_mat);
  delete from public.study_sessions where user_id = yo and subject_id = v_mat;
  delete from public.study_subjects where user_id = yo and name like 'zz-prueba-%';
end $$;
