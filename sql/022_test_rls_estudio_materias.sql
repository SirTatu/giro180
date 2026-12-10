-- =====================================================================
-- Giro 180 — 022_test_rls_estudio_materias.sql  (prueba de seguridad y reglas de 021)
-- 1) Ejecutá ANTES 021_estudio_materias.sql.
-- 2) Reemplazá PEGAR-AQUI-TU-USER-UID (en la línea "yo uuid := ...") por el "User UID" de tu usuario
--    (Supabase → Authentication → Users). Es el mismo que usaste en 002, 004, 006, 008, 010, 012, 014, 016, 018 y 020.
-- 3) Ejecutá en SQL Editor.
-- RESULTADO: "Success. No rows returned" = todo bien.
--            Un error que empiece con "FALLO" = algo está mal: no sigas y avisame con el texto completo.
-- No deja datos de prueba: se borra todo al final (usa nombres que empiezan con "zz-prueba-").
-- Nota: no puede probar la clave compuesta entre usuarios (haría falta un segundo usuario real); la RLS y la función sí.
-- Nota: una función de Postgres es atómica por naturaleza; la prueba «no queda nada a medias» comprueba que el error corta todo, no es una
--       prueba independiente de esa propiedad.
-- =====================================================================
do $$
declare
  yo uuid := 'PEGAR-AQUI-TU-USER-UID'::uuid;
  ajeno uuid := gen_random_uuid();
  n int;
  fallo boolean;
  msg text;
  r jsonb;
  v_mat uuid; v_mat2 uuid; v_arch uuid;
  v_t1 uuid; v_t2 uuid; v_t3 uuid; v_tarch uuid;
  v_s1 uuid; v_s2 uuid;
begin
  -- ===== Me hago pasar por mí =====
  perform set_config('request.jwt.claims', json_build_object('sub', yo, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Altas correctas (una materia con el nombre más largo permitido)
  insert into public.study_subjects (name) values ('zz-prueba-mat') returning id into v_mat;
  insert into public.study_subjects (name) values ('zz-prueba-mat2') returning id into v_mat2;
  insert into public.study_subjects (name) values ('zz-prueba-' || repeat('x', 110));
  select count(*) into n from public.study_subjects where name like 'zz-prueba-%' and archived = false;
  if n <> 3 then raise exception 'FALLO 1: se esperaban 3 materias de prueba sin archivar y hay %', n; end if;

  -- Reglas de materias
  fallo := false;
  begin insert into public.study_subjects (name) values ('   ');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 2: se aceptó una materia con el nombre en blanco'; end if;
  fallo := false;
  begin insert into public.study_subjects (name) values ('zz-prueba-' || repeat('x', 111));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 3: se aceptó una materia con nombre de más de 120 caracteres'; end if;
  fallo := false;
  begin insert into public.study_subjects (name) values ('  ZZ-PRUEBA-MAT  ');
  exception when unique_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 4: se aceptó una materia repetida (sin distinguir mayúsculas ni espacios)'; end if;

  -- Reglas de temas
  insert into public.study_topics (subject_id, name) values (v_mat, 'zz-prueba-tema-1') returning id into v_t1;
  select count(*) into n from public.study_topics where id = v_t1 and status = 'pending' and archived = false;
  if n <> 1 then raise exception 'FALLO 5: un tema nuevo debe quedar pendiente y sin archivar'; end if;
  fallo := false;
  begin insert into public.study_topics (subject_id, name) values (v_mat, '   ');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 6: se aceptó un tema con el nombre en blanco'; end if;
  fallo := false;
  begin insert into public.study_topics (subject_id, name) values (v_mat, 'zz-prueba-' || repeat('x', 111));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 7: se aceptó un tema con nombre de más de 120 caracteres'; end if;
  fallo := false;
  begin insert into public.study_topics (subject_id, name) values (v_mat, '  ZZ-PRUEBA-TEMA-1 ');
  exception when unique_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 8: se aceptó un tema repetido dentro de la misma materia (sin distinguir mayúsculas ni espacios)'; end if;
  fallo := false;
  begin insert into public.study_topics (subject_id, name) values (v_mat2, 'zz-prueba-tema-1');
  exception when unique_violation then fallo := true; end;
  if fallo then raise exception 'FALLO 9: no se aceptó el mismo nombre de tema en OTRA materia (debe poder repetirse entre materias)'; end if;
  fallo := false;
  begin insert into public.study_topics (subject_id, name, status) values (v_mat, 'zz-prueba-tema-estado', 'otro');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 10: se aceptó un estado de tema inválido'; end if;
  update public.study_topics set status = 'studying' where id = v_t1;
  update public.study_topics set status = 'done' where id = v_t1;
  select count(*) into n from public.study_topics where id = v_t1 and status = 'done';
  if n <> 1 then raise exception 'FALLO 11: no se pudo pasar un tema a terminado'; end if;
  update public.study_topics set status = 'pending' where id = v_t1;
  fallo := false;
  begin insert into public.study_topics (subject_id, name) values (gen_random_uuid(), 'zz-prueba-huerfano');
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 12: se aceptó un tema en una materia que no existe'; end if;

  -- Reglas de subtemas
  insert into public.study_subtopics (topic_id, name) values (v_t1, 'zz-prueba-sub-a') returning id into v_s1;
  select count(*) into n from public.study_subtopics where id = v_s1 and archived = false;
  if n <> 1 then raise exception 'FALLO 13: un subtema nuevo debe quedar sin archivar'; end if;
  fallo := false;
  begin insert into public.study_subtopics (topic_id, name) values (v_t1, '   ');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 14: se aceptó un subtema con el nombre en blanco'; end if;
  fallo := false;
  begin insert into public.study_subtopics (topic_id, name) values (v_t1, 'zz-prueba-' || repeat('x', 111));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 15: se aceptó un subtema con nombre de más de 120 caracteres'; end if;
  fallo := false;
  begin insert into public.study_subtopics (topic_id, name) values (v_t1, ' ZZ-PRUEBA-SUB-A');
  exception when unique_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 16: se aceptó un subtema repetido dentro del mismo tema (sin distinguir mayúsculas ni espacios)'; end if;
  select id into v_t2 from public.study_topics where subject_id = v_mat2 and name = 'zz-prueba-tema-1';
  fallo := false;
  begin insert into public.study_subtopics (topic_id, name) values (v_t2, 'zz-prueba-sub-a');
  exception when unique_violation then fallo := true; end;
  if fallo then raise exception 'FALLO 17: no se aceptó el mismo nombre de subtema en OTRO tema (debe poder repetirse entre temas)'; end if;
  fallo := false;
  begin insert into public.study_subtopics (topic_id, name) values (gen_random_uuid(), 'zz-prueba-sub-huerfano');
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 18: se aceptó un subtema en un tema que no existe'; end if;
  -- Solo dos niveles bajo la materia: un subtema no puede ser padre de nada (el padre de un subtema tiene que ser un TEMA).
  fallo := false;
  begin insert into public.study_subtopics (topic_id, name) values (v_s1, 'zz-prueba-sub-de-sub');
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 19: se aceptó un subtema colgando de otro subtema (habría un tercer nivel)'; end if;

  -- Lo que tiene hijos no se borra (se archiva)
  fallo := false;
  begin delete from public.study_subjects where id = v_mat;
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 20: se pudo borrar una materia que tiene temas'; end if;
  fallo := false;
  begin delete from public.study_topics where id = v_t1;
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 21: se pudo borrar un tema que tiene subtemas'; end if;
  update public.study_subjects set archived = true where id = v_mat2;
  update public.study_subjects set archived = false where id = v_mat2;
  select count(*) into n from public.study_topics where subject_id = v_mat2;
  if n <> 1 then raise exception 'FALLO 22: archivar y reactivar una materia tocó sus temas (hay %)', n; end if;

  -- ===== La función guardar_temario =====
  insert into public.study_subjects (name) values ('zz-prueba-func') returning id into v_mat;
  r := public.guardar_temario(v_mat, '[{"name":"zz-prueba-A","subtopics":["zz-prueba-a1","zz-prueba-a2"]},{"name":"zz-prueba-B"},{"name":"  zz-prueba-C  ","subtopics":["zz-prueba-c1"]}]'::jsonb);
  if r <> '{"topics_new":3,"topics_existing":0,"topics_archived":0,"subtopics_new":3,"subtopics_skipped":0}'::jsonb then
    raise exception 'FALLO 23: la función devolvió conteos distintos a los esperados en una carga nueva (%)', r;
  end if;
  select count(*) into n from public.study_topics where subject_id = v_mat and status = 'pending' and archived = false;
  if n <> 3 then raise exception 'FALLO 24: los temas cargados debían quedar pendientes y sin archivar (hay %)', n; end if;
  select count(*) into n from public.study_subtopics where topic_id in (select id from public.study_topics where subject_id = v_mat);
  if n <> 3 then raise exception 'FALLO 25: se esperaban 3 subtemas cargados y hay %', n; end if;
  select count(*) into n from public.study_topics where subject_id = v_mat and name = 'zz-prueba-C';
  if n <> 1 then raise exception 'FALLO 26: el nombre del tema debía guardarse sin los espacios de los bordes'; end if;

  -- Volver a cargar lo mismo (con otras mayúsculas): no duplica nada
  select id into v_t1 from public.study_topics where subject_id = v_mat and name = 'zz-prueba-A';
  update public.study_topics set status = 'done' where id = v_t1;
  r := public.guardar_temario(v_mat, '[{"name":"ZZ-PRUEBA-A ","subtopics":["ZZ-PRUEBA-A1","zz-prueba-a2"]},{"name":"zz-prueba-b"}]'::jsonb);
  if r <> '{"topics_new":0,"topics_existing":2,"topics_archived":0,"subtopics_new":0,"subtopics_skipped":2}'::jsonb then
    raise exception 'FALLO 27: volver a cargar lo mismo debía omitirlo todo (%)', r;
  end if;
  select count(*) into n from public.study_topics where subject_id = v_mat;
  if n <> 3 then raise exception 'FALLO 28: volver a cargar lo mismo duplicó temas (hay %)', n; end if;
  select count(*) into n from public.study_subtopics where topic_id in (select id from public.study_topics where subject_id = v_mat);
  if n <> 3 then raise exception 'FALLO 29: volver a cargar lo mismo duplicó subtemas (hay %)', n; end if;
  select count(*) into n from public.study_topics where id = v_t1 and status = 'done';
  if n <> 1 then raise exception 'FALLO 30: volver a cargar un tema existente le cambió el estado'; end if;

  -- Un tema existente recibe solo los subtemas que le faltan
  r := public.guardar_temario(v_mat, '[{"name":"zz-prueba-A","subtopics":["zz-prueba-a2","zz-prueba-a3"]}]'::jsonb);
  if r <> '{"topics_new":0,"topics_existing":1,"topics_archived":0,"subtopics_new":1,"subtopics_skipped":1}'::jsonb then
    raise exception 'FALLO 31: un tema existente debía recibir solo el subtema nuevo (%)', r;
  end if;
  select count(*) into n from public.study_subtopics where topic_id = v_t1;
  if n <> 3 then raise exception 'FALLO 32: el tema existente debía quedar con 3 subtemas y tiene %', n; end if;

  -- Un tema archivado se omite con todo lo suyo
  select id into v_tarch from public.study_topics where subject_id = v_mat and name = 'zz-prueba-B';
  update public.study_topics set archived = true where id = v_tarch;
  r := public.guardar_temario(v_mat, '[{"name":"zz-prueba-B","subtopics":["zz-prueba-b1","zz-prueba-b2"]}]'::jsonb);
  if r <> '{"topics_new":0,"topics_existing":0,"topics_archived":1,"subtopics_new":0,"subtopics_skipped":2}'::jsonb then
    raise exception 'FALLO 33: un tema archivado debía omitirse con sus subtemas (%)', r;
  end if;
  select count(*) into n from public.study_subtopics where topic_id = v_tarch;
  if n <> 0 then raise exception 'FALLO 34: se cargaron subtemas dentro de un tema archivado (%)', n; end if;
  select count(*) into n from public.study_topics where id = v_tarch and archived = true;
  if n <> 1 then raise exception 'FALLO 35: cargar un temario reactivó un tema archivado'; end if;

  -- Un subtema archivado cuenta como existente (no se duplica)
  select id into v_s2 from public.study_subtopics where topic_id = v_t1 and name = 'zz-prueba-a3';
  update public.study_subtopics set archived = true where id = v_s2;
  r := public.guardar_temario(v_mat, '[{"name":"zz-prueba-A","subtopics":["zz-prueba-a3"]}]'::jsonb);
  if r <> '{"topics_new":0,"topics_existing":1,"topics_archived":0,"subtopics_new":0,"subtopics_skipped":1}'::jsonb then
    raise exception 'FALLO 36: un subtema archivado debía contar como existente (%)', r;
  end if;

  -- Errores de la función: cada uno con su regla sola (la materia es válida y lo demás también)
  fallo := false; msg := '';
  begin perform public.guardar_temario(gen_random_uuid(), '[{"name":"zz-prueba-X"}]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%La materia no existe o está archivada%' then raise exception 'FALLO 37: se aceptó una materia que no existe (%)', msg; end if;
  update public.study_subjects set archived = true where id = v_mat;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, '[{"name":"zz-prueba-X"}]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%La materia no existe o está archivada%' then raise exception 'FALLO 38: se aceptó cargar un temario en una materia archivada (%)', msg; end if;
  update public.study_subjects set archived = false where id = v_mat;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, '{"name":"zz-prueba-X"}'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%lista válida%' then raise exception 'FALLO 39: se aceptó un temario que no es una lista (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, '[]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%está vacío%' then raise exception 'FALLO 40: se aceptó un temario vacío (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, (select jsonb_agg(jsonb_build_object('name', 'zz-prueba-m' || g)) from generate_series(1, 301) g));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%demasiados temas%' then raise exception 'FALLO 41: se aceptó un temario con más de 300 temas (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, jsonb_build_array(jsonb_build_object('name', 'zz-prueba-m', 'subtopics', (select jsonb_agg('zz-prueba-s' || g) from generate_series(1, 101) g))));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%demasiados subtemas%' then raise exception 'FALLO 42: se aceptó un tema con más de 100 subtemas (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, '[{"subtopics":["zz-prueba-s"]}]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%tema sin nombre%' then raise exception 'FALLO 43: se aceptó un tema sin nombre (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, '[{"name":"   "}]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%de 1 a 120 caracteres%' then raise exception 'FALLO 44: se aceptó un tema con el nombre en blanco (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, jsonb_build_array(jsonb_build_object('name', 'zz-prueba-' || repeat('x', 111))));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%de 1 a 120 caracteres%' then raise exception 'FALLO 45: se aceptó un tema con nombre de más de 120 caracteres (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, '[{"name":"zz-prueba-X","subtopics":"zz-prueba-s"}]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%subtemas de un tema deben ser una lista%' then raise exception 'FALLO 46: se aceptaron subtemas que no son una lista (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, '[{"name":"zz-prueba-X","subtopics":[5]}]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%subtema debe ser un texto%' then raise exception 'FALLO 47: se aceptó un subtema que no es texto (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, '[{"name":"zz-prueba-X","subtopics":["  "]}]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%subtema debe tener un nombre de 1 a 120%' then raise exception 'FALLO 48: se aceptó un subtema en blanco (%)', msg; end if;

  -- Si algo falla a mitad de camino no queda nada de lo anterior (un tema válido primero y un subtema en blanco después)
  fallo := false;
  begin perform public.guardar_temario(v_mat, '[{"name":"zz-prueba-NoDebeQuedar","subtopics":["zz-prueba-ok"]},{"name":"zz-prueba-Mala","subtopics":["  "]}]'::jsonb);
  exception when others then fallo := true; end;
  if not fallo then raise exception 'FALLO 49: se aceptó un temario con un subtema en blanco al final'; end if;
  select count(*) into n from public.study_topics where subject_id = v_mat and name in ('zz-prueba-NoDebeQuedar', 'zz-prueba-Mala');
  if n <> 0 then raise exception 'FALLO 50: un temario rechazado dejó temas a medias (%)', n; end if;
  select count(*) into n from public.study_subtopics where name = 'zz-prueba-ok';
  if n <> 0 then raise exception 'FALLO 51: un temario rechazado dejó subtemas a medias (%)', n; end if;

  -- ===== Un usuario ajeno =====
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ajeno, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.study_subjects where name like 'zz-prueba-%';
  if n <> 0 then raise exception 'FALLO 52: un ajeno ve mis materias (%)', n; end if;
  select count(*) into n from public.study_topics where name like 'zz-prueba-%';
  if n <> 0 then raise exception 'FALLO 53: un ajeno ve mis temas (%)', n; end if;
  select count(*) into n from public.study_subtopics where name like 'zz-prueba-%';
  if n <> 0 then raise exception 'FALLO 54: un ajeno ve mis subtemas (%)', n; end if;
  update public.study_subjects set name = 'hackeado' where name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 55: un ajeno pudo modificar mis materias (%)', n; end if;
  update public.study_topics set status = 'done' where name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 56: un ajeno pudo modificar mis temas (%)', n; end if;
  update public.study_subtopics set name = 'hackeado' where name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 57: un ajeno pudo modificar mis subtemas (%)', n; end if;
  delete from public.study_subjects where name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 58: un ajeno pudo borrar mis materias (%)', n; end if;
  delete from public.study_topics where name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 59: un ajeno pudo borrar mis temas (%)', n; end if;
  delete from public.study_subtopics where name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 60: un ajeno pudo borrar mis subtemas (%)', n; end if;
  fallo := false;
  begin insert into public.study_subjects (user_id, name) values (yo, 'zz-prueba-ajeno');
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 61: un ajeno pudo escribir materias en mi cuenta'; end if;
  fallo := false;
  begin insert into public.study_topics (user_id, subject_id, name) values (yo, v_mat, 'zz-prueba-ajeno');
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 62: un ajeno pudo escribir temas en mi cuenta'; end if;
  fallo := false;
  begin insert into public.study_subtopics (user_id, topic_id, name) values (yo, v_t1, 'zz-prueba-ajeno');
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 63: un ajeno pudo escribir subtemas en mi cuenta'; end if;
  fallo := false; msg := '';
  begin perform public.guardar_temario(v_mat, '[{"name":"zz-prueba-hackeado"}]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%La materia no existe o está archivada%' then raise exception 'FALLO 64: un ajeno pudo cargar un temario en una materia mía (%)', msg; end if;

  -- ===== Sin sesión (rol anónimo) =====
  reset role;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  fallo := false;
  begin select count(*) into n from public.study_subjects;
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 65: el acceso anónimo pudo leer materias'; end if;
  fallo := false;
  begin select count(*) into n from public.study_topics;
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 66: el acceso anónimo pudo leer temas'; end if;
  fallo := false;
  begin select count(*) into n from public.study_subtopics;
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 67: el acceso anónimo pudo leer subtemas'; end if;
  fallo := false;
  begin perform public.guardar_temario(v_mat, '[{"name":"zz-prueba-anon"}]'::jsonb);
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 68: el acceso anónimo pudo ejecutar guardar_temario'; end if;

  -- ===== Limpieza (primero subtemas, después temas y materias) =====
  reset role;
  delete from public.study_subtopics where user_id = yo and topic_id in (select id from public.study_topics where user_id = yo and subject_id in (select id from public.study_subjects where user_id = yo and name like 'zz-prueba-%'));
  delete from public.study_topics where user_id = yo and subject_id in (select id from public.study_subjects where user_id = yo and name like 'zz-prueba-%');
  delete from public.study_subjects where user_id = yo and name like 'zz-prueba-%';
end $$;
