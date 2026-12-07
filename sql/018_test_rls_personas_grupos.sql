-- =====================================================================
-- Giro 180 — 018_test_rls_personas_grupos.sql  (prueba de seguridad y reglas de 017)
-- 1) Ejecutá ANTES 017_personas_grupos.sql.
-- 2) Reemplazá PEGAR-AQUI-TU-USER-UID (en la línea "yo uuid := ...") por el "User UID" de tu usuario
--    (Supabase → Authentication → Users). Es el mismo que usaste en 002, 004, 006, 008, 010, 012, 014 y 016.
-- 3) Ejecutá en SQL Editor.
-- RESULTADO: "Success. No rows returned" = todo bien.
--            Un error que empiece con "FALLO" = algo está mal: no sigas y avisame con el texto completo.
-- No deja datos de prueba: se borra todo al final (usa fechas del año 2000 y nombres que empiezan con "zz-prueba-").
-- Nota: no puede probar la clave compuesta entre usuarios (haría falta un segundo usuario real); la RLS y la función sí.
-- =====================================================================
do $$
declare
  yo uuid := 'PEGAR-AQUI-TU-USER-UID'::uuid;
  ajeno uuid := gen_random_uuid();
  n int;
  fallo boolean;
  msg text;
  v_tipo uuid;
  v_ana uuid; v_beto uuid; v_carla uuid; v_largo uuid; v_solo uuid;
  v_amigos uuid; v_trabajo uuid; v_vacio uuid;
  v_a uuid; v_b uuid; v_r uuid;
begin
  -- ===== Me hago pasar por mí =====
  perform set_config('request.jwt.claims', json_build_object('sub', yo, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into public.social_types (name) values ('zz-prueba-t') returning id into v_tipo;

  -- Altas correctas: personas (una con el nombre más largo permitido), grupos e integrantes
  insert into public.social_people (name) values ('zz-prueba-ana') returning id into v_ana;
  insert into public.social_people (name) values ('zz-prueba-beto') returning id into v_beto;
  insert into public.social_people (name) values ('zz-prueba-carla') returning id into v_carla;
  insert into public.social_people (name) values ('zz-prueba-' || repeat('x', 50)) returning id into v_largo;
  insert into public.social_people (name) values ('zz-prueba-solo') returning id into v_solo;
  select count(*) into n from public.social_people where name like 'zz-prueba-%' and archived = false;
  if n <> 5 then raise exception 'FALLO 1: se esperaban 5 personas de prueba sin archivar y hay %', n; end if;
  insert into public.social_groups (name) values ('zz-prueba-amigos') returning id into v_amigos;
  insert into public.social_groups (name) values ('zz-prueba-trabajo') returning id into v_trabajo;
  insert into public.social_groups (name) values ('zz-prueba-vacio') returning id into v_vacio;
  select count(*) into n from public.social_groups where name like 'zz-prueba-%' and archived = false;
  if n <> 3 then raise exception 'FALLO 2: se esperaban 3 grupos de prueba sin archivar y hay %', n; end if;
  insert into public.social_group_members (group_id, person_id) values (v_amigos, v_ana), (v_amigos, v_beto), (v_amigos, v_carla), (v_trabajo, v_ana), (v_vacio, v_beto);
  select count(*) into n from public.social_group_members where group_id in (v_amigos, v_trabajo, v_vacio);
  if n <> 5 then raise exception 'FALLO 3: se esperaban 5 integrantes (una persona en dos grupos) y hay %', n; end if;

  -- Reglas de personas, grupos e integrantes
  fallo := false;
  begin insert into public.social_people (name) values ('   ');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 4: se aceptó una persona con el nombre en blanco'; end if;
  fallo := false;
  begin insert into public.social_people (name) values ('zz-prueba-' || repeat('x', 51));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 5: se aceptó una persona con nombre de más de 60 caracteres'; end if;
  fallo := false;
  begin insert into public.social_people (name) values ('  ZZ-PRUEBA-ANA  ');
  exception when unique_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 6: se aceptó una persona repetida (sin distinguir mayúsculas ni espacios)'; end if;
  fallo := false;
  begin insert into public.social_groups (name) values ('   ');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 7: se aceptó un grupo con el nombre en blanco'; end if;
  fallo := false;
  begin insert into public.social_groups (name) values ('zz-prueba-' || repeat('x', 51));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 8: se aceptó un grupo con nombre de más de 60 caracteres'; end if;
  fallo := false;
  begin insert into public.social_groups (name) values ('  ZZ-PRUEBA-AMIGOS ');
  exception when unique_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 9: se aceptó un grupo repetido (sin distinguir mayúsculas ni espacios)'; end if;
  fallo := false;
  begin insert into public.social_group_members (group_id, person_id) values (v_amigos, v_ana);
  exception when unique_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 10: se aceptó la misma persona dos veces en un grupo'; end if;
  fallo := false;
  begin insert into public.social_group_members (group_id, person_id) values (gen_random_uuid(), v_solo);
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 11: se aceptó un integrante de un grupo que no existe'; end if;
  fallo := false;
  begin insert into public.social_group_members (group_id, person_id) values (v_vacio, gen_random_uuid());
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 12: se aceptó un integrante que no es una persona existente'; end if;

  -- ===== Función: crear una acción con grupo y personas =====
  v_a := public.guardar_accion_social(null, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', '  charla  ', 30, ' nota ', v_amigos, jsonb_build_array(v_ana, v_beto));
  select count(*) into n from public.social_actions where id = v_a and group_id = v_amigos and group_name = 'zz-prueba-amigos';
  if n <> 1 then raise exception 'FALLO 13: la acción nueva no guardó el grupo con la foto de su nombre'; end if;
  select count(*) into n from public.social_actions where id = v_a and with_text = 'charla' and note = 'nota' and duration_min = 30 and type_name = 'zz-prueba-t';
  if n <> 1 then raise exception 'FALLO 14: la acción nueva no guardó bien sus datos (texto y nota sin espacios de los bordes, duración, foto del tipo)'; end if;
  select count(*) into n from public.social_action_people where action_id = v_a and ((person_id = v_ana and person_name = 'zz-prueba-ana') or (person_id = v_beto and person_name = 'zz-prueba-beto'));
  if n <> 2 then raise exception 'FALLO 15: la acción nueva no guardó sus 2 personas con la foto de su nombre (hay %)', n; end if;

  -- Renombrar una persona y un grupo no cambia el historial; corregir la acción sin cambiar de grupo ni de persona conserva las fotos
  update public.social_people set name = 'zz-prueba-ana-nueva' where id = v_ana;
  update public.social_groups set name = 'zz-prueba-amigos-nuevo' where id = v_amigos;
  select count(*) into n from public.social_actions where id = v_a and group_name = 'zz-prueba-amigos';
  if n <> 1 then raise exception 'FALLO 16: renombrar el grupo cambió la foto del nombre en una acción guardada'; end if;
  select count(*) into n from public.social_action_people where action_id = v_a and person_id = v_ana and person_name = 'zz-prueba-ana';
  if n <> 1 then raise exception 'FALLO 17: renombrar la persona cambió la foto del nombre en una acción guardada'; end if;
  perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'charla', 30, 'otra nota', v_amigos, jsonb_build_array(v_ana, v_beto));
  select count(*) into n from public.social_actions where id = v_a and group_name = 'zz-prueba-amigos' and note = 'otra nota';
  if n <> 1 then raise exception 'FALLO 18: corregir la acción cambió la foto del nombre del grupo (o no guardó la nota)'; end if;
  select count(*) into n from public.social_action_people where action_id = v_a and person_id = v_ana and person_name = 'zz-prueba-ana';
  if n <> 1 then raise exception 'FALLO 19: corregir la acción cambió la foto del nombre de una persona que ya estaba'; end if;

  -- Cambiar las personas: sale una, entra otra (con el nombre de hoy), la que sigue conserva su foto
  perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'charla', 30, 'otra nota', v_amigos, jsonb_build_array(v_ana, v_carla));
  select count(*) into n from public.social_action_people where action_id = v_a and person_id = v_beto;
  if n <> 0 then raise exception 'FALLO 20: una persona sacada de la acción siguió en ella'; end if;
  select count(*) into n from public.social_action_people where action_id = v_a and person_id = v_carla and person_name = 'zz-prueba-carla';
  if n <> 1 then raise exception 'FALLO 21: una persona sumada a la acción no quedó con el nombre de hoy'; end if;
  select count(*) into n from public.social_action_people where action_id = v_a;
  if n <> 2 then raise exception 'FALLO 22: la acción debía quedar con 2 personas y tiene %', n; end if;

  -- Cambiar de grupo toma el nombre de hoy; sin grupo no hay foto; sin personas no quedan filas
  perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'charla', 30, 'otra nota', v_trabajo, jsonb_build_array(v_ana, v_carla));
  select count(*) into n from public.social_actions where id = v_a and group_id = v_trabajo and group_name = 'zz-prueba-trabajo';
  if n <> 1 then raise exception 'FALLO 23: al cambiar de grupo la acción no tomó el nombre de hoy del grupo nuevo'; end if;
  perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'charla', 30, 'otra nota', null, jsonb_build_array(v_ana, v_carla));
  select count(*) into n from public.social_actions where id = v_a and group_id is null and group_name is null;
  if n <> 1 then raise exception 'FALLO 24: al sacar el grupo quedó el grupo o su foto'; end if;
  select count(*) into n from public.social_action_people where action_id = v_a;
  if n <> 2 then raise exception 'FALLO 25: sacar el grupo no debe tocar las personas (quedaron %)', n; end if;
  perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'charla', 30, 'otra nota', null, '[]'::jsonb);
  select count(*) into n from public.social_action_people where action_id = v_a;
  if n <> 0 then raise exception 'FALLO 26: con la lista de personas vacía quedaron % personas', n; end if;

  -- Personas y grupos archivados o inexistentes: se rechazan y no queda nada a medias
  update public.social_people set archived = true where id = v_largo;
  fallo := false; msg := '';
  begin perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'charla', 30, 'CAMBIADA', null, jsonb_build_array(v_ana, v_largo));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%persona%archivada%' then raise exception 'FALLO 27: se aceptó sumar una persona archivada a una acción (%)', msg; end if;
  select count(*) into n from public.social_actions where id = v_a and note = 'CAMBIADA';
  if n <> 0 then raise exception 'FALLO 28: una corrección rechazada dejó la acción a medias (nota cambiada)'; end if;
  select count(*) into n from public.social_action_people where action_id = v_a;
  if n <> 0 then raise exception 'FALLO 29: una corrección rechazada dejó personas a medias (%)', n; end if;
  fallo := false; msg := '';
  begin perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'charla', 30, 'otra nota', null, jsonb_build_array(gen_random_uuid()));
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%persona%' then raise exception 'FALLO 30: se aceptó una persona que no existe (%)', msg; end if;
  update public.social_groups set archived = true where id = v_trabajo;
  fallo := false; msg := '';
  begin perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'charla', 30, 'otra nota', v_trabajo, '[]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%grupo%archivado%' then raise exception 'FALLO 31: se aceptó un grupo archivado como grupo nuevo de una acción (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'charla', 30, 'otra nota', gen_random_uuid(), '[]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%grupo%' then raise exception 'FALLO 32: se aceptó un grupo que no existe (%)', msg; end if;
  update public.social_groups set archived = false where id = v_trabajo;

  -- Lo ya guardado se acepta aunque después se archive: la persona y el grupo siguen en la acción con sus fotos
  perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'charla', 30, 'otra nota', v_amigos, jsonb_build_array(v_ana));
  select count(*) into n from public.social_actions where id = v_a and group_id = v_amigos and group_name = 'zz-prueba-amigos-nuevo';
  if n <> 1 then raise exception 'FALLO 33: un grupo que se vuelve a elegir debía tomar el nombre de hoy'; end if;
  select count(*) into n from public.social_action_people where action_id = v_a and person_id = v_ana and person_name = 'zz-prueba-ana-nueva';
  if n <> 1 then raise exception 'FALLO 34: una persona que se vuelve a sumar debía tomar el nombre de hoy'; end if;
  update public.social_groups set archived = true where id = v_amigos;
  update public.social_people set archived = true where id = v_ana;
  fallo := false; msg := '';
  begin perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'charla', 30, 'tercera nota', v_amigos, jsonb_build_array(v_ana));
  exception when others then fallo := true; msg := sqlerrm; end;
  if fallo then raise exception 'FALLO 35: se rechazó corregir una acción que ya tenía un grupo y una persona que después se archivaron (%)', msg; end if;
  select count(*) into n from public.social_actions where id = v_a and group_name = 'zz-prueba-amigos-nuevo' and note = 'tercera nota';
  if n <> 1 then raise exception 'FALLO 36: al corregir con el grupo archivado no se conservó el grupo ni se guardó la nota'; end if;
  select count(*) into n from public.social_action_people where action_id = v_a and person_id = v_ana and person_name = 'zz-prueba-ana-nueva';
  if n <> 1 then raise exception 'FALLO 37: al corregir con la persona archivada no se conservó su fila'; end if;

  -- Otros errores de la función
  fallo := false; msg := '';
  begin perform public.guardar_accion_social(gen_random_uuid(), v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', null, null, null, null, '[]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%No se encontró esa acción%' then raise exception 'FALLO 38: se aceptó corregir una acción que no existe (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_accion_social(null, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', null, null, null, null, '{}'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%lista de personas%' then raise exception 'FALLO 39: se aceptó una lista de personas que no es una lista (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_accion_social(null, v_tipo, 'zz-prueba-t', null, null, null, null, null, '[]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%fecha y la hora%' then raise exception 'FALLO 40: se aceptó una acción sin fecha y hora (%)', msg; end if;
  fallo := false;
  begin perform public.guardar_accion_social(null, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', null, 0, null, null, '[]'::jsonb);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 41: la función aceptó una duración de 0 minutos (las reglas de 015 siguen valiendo)'; end if;
  select count(*) into n from public.social_actions where happened_at = '2000-04-01 15:00+00';
  if n <> 1 then raise exception 'FALLO 42: una alta rechazada dejó una acción a medias (hay % del 1/4/2000)', n; end if;

  -- ===== Borrados: lo que está en uso se archiva, no se borra =====
  v_b := public.guardar_accion_social(null, v_tipo, 'zz-prueba-t', '2000-04-02 15:00+00', null, null, null, null, jsonb_build_array(v_solo));
  fallo := false;
  begin delete from public.social_people where id = v_solo;
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 43: se pudo borrar una persona que figura en una acción'; end if;
  fallo := false;
  begin delete from public.social_people where id = v_carla;
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 44: se pudo borrar una persona que integra un grupo'; end if;
  fallo := false;
  begin delete from public.social_groups where id = v_amigos;
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 45: se pudo borrar un grupo que tiene acciones'; end if;
  delete from public.social_groups where id = v_vacio;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALLO 46: no se pudo borrar un grupo sin acciones (%)', n; end if;
  select count(*) into n from public.social_group_members where group_id = v_vacio;
  if n <> 0 then raise exception 'FALLO 47: al borrar un grupo sus integrantes siguieron (%)', n; end if;
  select count(*) into n from public.social_people where id = v_beto;
  if n <> 1 then raise exception 'FALLO 48: borrar un grupo borró a una persona'; end if;
  delete from public.social_group_members where group_id = v_amigos and person_id = v_carla;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALLO 49: no se pudo sacar a una persona de un grupo (%)', n; end if;
  select count(*) into n from public.social_action_people where action_id = v_a and person_id = v_ana;
  if n <> 1 then raise exception 'FALLO 50: sacar integrantes de un grupo tocó el historial de las acciones'; end if;

  -- Restricciones de las filas de personas por acción y de las columnas nuevas
  fallo := false;
  begin insert into public.social_action_people (action_id, person_id, person_name) values (v_b, v_solo, 'zz-prueba-solo');
  exception when unique_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 51: se aceptó la misma persona dos veces en una acción'; end if;
  fallo := false;
  begin insert into public.social_action_people (action_id, person_id, person_name) values (v_b, v_carla, '   ');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 52: se aceptó una persona de una acción con la foto del nombre en blanco'; end if;
  fallo := false;
  begin insert into public.social_action_people (action_id, person_id, person_name) values (gen_random_uuid(), v_carla, 'zz-prueba-carla');
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 53: se aceptó una persona en una acción que no existe'; end if;
  fallo := false;
  begin update public.social_actions set group_name = 'x' where id = v_b;
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 54: se aceptó una foto de nombre de grupo sin grupo'; end if;
  fallo := false;
  begin update public.social_actions set group_id = v_trabajo, group_name = null where id = v_b;
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 55: se aceptó un grupo sin la foto de su nombre'; end if;
  fallo := false;
  begin update public.social_actions set group_id = v_trabajo, group_name = repeat('x', 61) where id = v_b;
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 56: se aceptó una foto del nombre del grupo de más de 60 caracteres'; end if;
  fallo := false;
  begin update public.social_actions set group_id = gen_random_uuid(), group_name = 'x' where id = v_b;
  exception when foreign_key_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 57: se aceptó una acción con un grupo que no existe'; end if;
  -- Las acciones viejas (sin grupo ni personas) siguen siendo válidas
  insert into public.social_actions (type_id, type_name, happened_at) values (v_tipo, 'zz-prueba-t', '2000-04-03 15:00+00') returning id into v_r;
  select count(*) into n from public.social_actions where id = v_r and group_id is null and group_name is null;
  if n <> 1 then raise exception 'FALLO 58: una acción cargada como antes (sin grupo) no quedó con grupo vacío'; end if;

  -- Borrar una acción borra sus personas (y solo eso)
  delete from public.social_actions where id = v_b;
  select count(*) into n from public.social_action_people where action_id = v_b;
  if n <> 0 then raise exception 'FALLO 59: al borrar la acción sus personas siguieron (%)', n; end if;
  select count(*) into n from public.social_people where id = v_solo;
  if n <> 1 then raise exception 'FALLO 60: borrar la acción borró a la persona'; end if;

  -- ===== Un usuario ajeno =====
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ajeno, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.social_people where name like 'zz-prueba-%';
  if n <> 0 then raise exception 'FALLO 61: un ajeno ve mis personas (%)', n; end if;
  select count(*) into n from public.social_groups where name like 'zz-prueba-%';
  if n <> 0 then raise exception 'FALLO 62: un ajeno ve mis grupos (%)', n; end if;
  select count(*) into n from public.social_group_members;
  if n <> 0 then raise exception 'FALLO 63: un ajeno ve los integrantes de mis grupos (%)', n; end if;
  select count(*) into n from public.social_action_people;
  if n <> 0 then raise exception 'FALLO 64: un ajeno ve las personas de mis acciones (%)', n; end if;
  update public.social_people set name = 'hackeado' where name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 65: un ajeno pudo modificar mis personas (%)', n; end if;
  update public.social_groups set name = 'hackeado' where name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 66: un ajeno pudo modificar mis grupos (%)', n; end if;
  update public.social_action_people set person_name = 'hackeado' where person_name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 67: un ajeno pudo modificar las personas de mis acciones (%)', n; end if;
  delete from public.social_people where name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 68: un ajeno pudo borrar mis personas (%)', n; end if;
  delete from public.social_group_members;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 69: un ajeno pudo borrar los integrantes de mis grupos (%)', n; end if;
  delete from public.social_action_people;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 70: un ajeno pudo borrar las personas de mis acciones (%)', n; end if;
  fallo := false;
  begin insert into public.social_people (user_id, name) values (yo, 'zz-prueba-ajeno');
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 71: un ajeno pudo escribir personas en mi cuenta'; end if;
  fallo := false;
  begin insert into public.social_groups (user_id, name) values (yo, 'zz-prueba-ajeno');
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 72: un ajeno pudo escribir grupos en mi cuenta'; end if;
  fallo := false;
  begin insert into public.social_group_members (user_id, group_id, person_id) values (yo, v_amigos, v_solo);
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 73: un ajeno pudo escribir integrantes en mi cuenta'; end if;
  fallo := false;
  begin insert into public.social_action_people (user_id, action_id, person_id, person_name) values (yo, v_a, v_solo, 'zz-prueba-solo');
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 74: un ajeno pudo escribir personas en mis acciones'; end if;
  fallo := false; msg := '';
  begin perform public.guardar_accion_social(v_a, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', 'hackeado', null, 'hackeado', null, '[]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%No se encontró esa acción%' then raise exception 'FALLO 75: un ajeno pudo corregir una acción mía con la función (%)', msg; end if;
  fallo := false; msg := '';
  begin perform public.guardar_accion_social(null, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', null, null, null, v_trabajo, '[]'::jsonb);
  exception when others then fallo := true; msg := sqlerrm; end;
  if not fallo or msg not like '%El grupo no existe%' then raise exception 'FALLO 76: un ajeno pudo usar un grupo mío en una acción (%)', msg; end if;

  -- ===== Sin sesión (rol anónimo) =====
  reset role;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  fallo := false;
  begin select count(*) into n from public.social_people;
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 77: el acceso anónimo pudo leer personas'; end if;
  fallo := false;
  begin select count(*) into n from public.social_groups;
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 78: el acceso anónimo pudo leer grupos'; end if;
  fallo := false;
  begin select count(*) into n from public.social_group_members;
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 79: el acceso anónimo pudo leer integrantes'; end if;
  fallo := false;
  begin select count(*) into n from public.social_action_people;
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 80: el acceso anónimo pudo leer las personas de las acciones'; end if;
  fallo := false;
  begin perform public.guardar_accion_social(null, v_tipo, 'zz-prueba-t', '2000-04-01 15:00+00', null, null, null, null, '[]'::jsonb);
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 81: el acceso anónimo pudo ejecutar guardar_accion_social'; end if;

  -- ===== Limpieza (primero las acciones —se llevan sus personas—, después integrantes, grupos, personas y tipo) =====
  reset role;
  delete from public.social_actions where happened_at < '2001-01-01' and user_id = yo;
  delete from public.social_group_members where user_id = yo and group_id in (select id from public.social_groups where name like 'zz-prueba-%' and user_id = yo);
  delete from public.social_groups where name like 'zz-prueba-%' and user_id = yo;
  delete from public.social_people where name like 'zz-prueba-%' and user_id = yo;
  delete from public.social_types where name like 'zz-prueba-%' and user_id = yo;
end $$;
