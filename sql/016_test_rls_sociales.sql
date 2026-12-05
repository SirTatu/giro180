-- =====================================================================
-- Giro 180 — 016_test_rls_sociales.sql  (prueba de seguridad y reglas de 015)
-- 1) Ejecutá ANTES 015_sociales.sql.
-- 2) Reemplazá PEGAR-AQUI-TU-USER-UID (en la línea "yo uuid := ...") por el "User UID" de tu usuario
--    (Supabase → Authentication → Users). Es el mismo que usaste en 002, 004, 006, 008, 010, 012 y 014.
-- 3) Ejecutá en SQL Editor.
-- RESULTADO: "Success. No rows returned" = todo bien.
--            Un error que empiece con "FALLO" = algo está mal: no sigas y avisame con el texto completo.
-- No deja datos de prueba: se borra todo al final (usa fechas del año 2000 y tipos que empiezan con "zz-prueba-").
-- =====================================================================
do $$
declare
  yo uuid := 'PEGAR-AQUI-TU-USER-UID'::uuid;
  ajeno uuid := gen_random_uuid();
  n int;
  fallo boolean;
  v_tipo uuid;
  v_tipo_b uuid;
begin
  -- ===== Me hago pasar por mí =====
  perform set_config('request.jwt.claims', json_build_object('sub', yo, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Altas correctas: dos tipos (uno con el nombre más largo permitido, 60 caracteres) y acciones, también con los valores límite
  insert into public.social_types (name) values ('zz-prueba-a') returning id into v_tipo;
  insert into public.social_types (name) values ('zz-prueba-' || repeat('x', 50)) returning id into v_tipo_b;
  select count(*) into n from public.social_types where name like 'zz-prueba-%';
  if n <> 2 then raise exception 'FALLO 1: se esperaban 2 tipos de prueba y hay %', n; end if;
  insert into public.social_actions (type_id, type_name, happened_at, with_text, duration_min, note)
    values (v_tipo, 'zz-prueba-a', '2000-01-01 15:00+00', 'amigos', 30, 'prueba');
  insert into public.social_actions (type_id, type_name, happened_at) values (v_tipo, 'zz-prueba-a', '2000-01-02 15:00+00');
  insert into public.social_actions (type_id, type_name, happened_at, with_text, duration_min, note)
    values (v_tipo_b, repeat('x', 60), '2000-01-03 15:00+00', repeat('x', 120), 1440, repeat('x', 500));
  insert into public.social_actions (type_id, type_name, happened_at, duration_min) values (v_tipo, 'zz-prueba-a', '2000-01-04 15:00+00', 1);
  select count(*) into n from public.social_actions where happened_at < '2001-01-01';
  if n <> 4 then raise exception 'FALLO 2: se esperaban 4 acciones de prueba y hay %', n; end if;
  -- Los tipos nacen sin archivar y la duración y el "con quién" son opcionales (sin dato = null, nunca 0)
  select count(*) into n from public.social_types where name like 'zz-prueba-%' and archived = false;
  if n <> 2 then raise exception 'FALLO 3: los tipos nuevos no nacen sin archivar (%)', n; end if;
  select count(*) into n from public.social_actions where happened_at = '2000-01-02 15:00+00' and with_text is null and duration_min is null and note is null;
  if n <> 1 then raise exception 'FALLO 4: la acción mínima no quedó con with_text, duration_min y note vacíos'; end if;

  -- Reglas de los tipos
  fallo := false;
  begin
    insert into public.social_types (name) values ('   ');
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 5: se aceptó un tipo con el nombre en blanco'; end if;
  fallo := false;
  begin
    insert into public.social_types (name) values ('zz-prueba-' || repeat('x', 51));
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 6: se aceptó un tipo con nombre de más de 60 caracteres'; end if;
  fallo := false;
  begin
    insert into public.social_types (name) values ('  ZZ-PRUEBA-A  ');
  exception when unique_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 7: se aceptó un tipo repetido (sin distinguir mayúsculas ni espacios)'; end if;

  -- Reglas de las acciones
  fallo := false;
  begin
    insert into public.social_actions (type_id, type_name, happened_at) values (v_tipo, '   ', '2000-02-01 15:00+00');
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 8: se aceptó una acción con la foto del nombre del tipo en blanco'; end if;
  fallo := false;
  begin
    insert into public.social_actions (type_id, type_name, happened_at) values (v_tipo, repeat('x', 61), '2000-02-01 15:00+00');
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 9: se aceptó una foto del nombre del tipo de más de 60 caracteres'; end if;
  fallo := false;
  begin
    insert into public.social_actions (type_id, type_name, happened_at, with_text) values (v_tipo, 'zz-prueba-a', '2000-02-01 15:00+00', repeat('x', 121));
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 10: se aceptó un "con quién" de más de 120 caracteres'; end if;
  fallo := false;
  begin
    insert into public.social_actions (type_id, type_name, happened_at, duration_min) values (v_tipo, 'zz-prueba-a', '2000-02-01 15:00+00', 0);
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 11: se aceptó una duración de 0 minutos'; end if;
  fallo := false;
  begin
    insert into public.social_actions (type_id, type_name, happened_at, duration_min) values (v_tipo, 'zz-prueba-a', '2000-02-01 15:00+00', 1441);
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 12: se aceptó una duración de más de 1440 minutos'; end if;
  fallo := false;
  begin
    insert into public.social_actions (type_id, type_name, happened_at, note) values (v_tipo, 'zz-prueba-a', '2000-02-01 15:00+00', repeat('x', 501));
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 13: se aceptó una nota de más de 500 caracteres'; end if;
  fallo := false;
  begin
    insert into public.social_actions (type_id, type_name, happened_at) values (v_tipo, 'zz-prueba-a', null);
  exception when not_null_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 14: se aceptó una acción sin fecha y hora'; end if;
  fallo := false;
  begin
    insert into public.social_actions (type_id, type_name, happened_at) values (null, 'zz-prueba-a', '2000-02-01 15:00+00');
  exception when not_null_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 15: se aceptó una acción sin tipo'; end if;
  fallo := false;
  begin
    insert into public.social_actions (type_id, type_name, happened_at) values (gen_random_uuid(), 'zz-prueba-a', '2000-02-01 15:00+00');
  exception when foreign_key_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 16: se aceptó una acción con un tipo que no existe'; end if;

  -- Un tipo en uso no se puede borrar (se archiva); archivar sí se puede y no toca las acciones
  fallo := false;
  begin
    delete from public.social_types where id = v_tipo;
  exception when foreign_key_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 17: se pudo borrar un tipo que tiene acciones'; end if;
  update public.social_types set archived = true where id = v_tipo;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALLO 18: no se pudo archivar el tipo (%)', n; end if;
  select count(*) into n from public.social_actions where type_id = v_tipo and happened_at < '2001-01-01';
  if n <> 3 then raise exception 'FALLO 19: archivar el tipo cambió sus acciones (quedaron %)', n; end if;

  -- ===== Un usuario ajeno =====
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ajeno, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.social_types where name like 'zz-prueba-%';
  if n <> 0 then raise exception 'FALLO 20: un ajeno ve mis tipos sociales (%)', n; end if;
  select count(*) into n from public.social_actions where happened_at < '2001-01-01';
  if n <> 0 then raise exception 'FALLO 21: un ajeno ve mis acciones sociales (%)', n; end if;
  update public.social_types set name = 'hackeado' where name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 22: un ajeno pudo modificar mis tipos sociales (%)', n; end if;
  update public.social_actions set note = 'hackeado' where happened_at < '2001-01-01';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 23: un ajeno pudo modificar mis acciones sociales (%)', n; end if;
  delete from public.social_types where name like 'zz-prueba-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 24: un ajeno pudo borrar mis tipos sociales (%)', n; end if;
  delete from public.social_actions where happened_at < '2001-01-01';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 25: un ajeno pudo borrar mis acciones sociales (%)', n; end if;
  fallo := false;
  begin
    insert into public.social_types (user_id, name) values (yo, 'zz-prueba-ajeno');
  exception when insufficient_privilege then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 26: un ajeno pudo escribir tipos sociales en mi cuenta'; end if;
  fallo := false;
  begin
    insert into public.social_actions (user_id, type_id, type_name, happened_at) values (yo, v_tipo, 'zz-prueba-a', '2000-03-01 15:00+00');
  exception when insufficient_privilege then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 27: un ajeno pudo escribir acciones sociales en mi cuenta'; end if;

  -- ===== Sin sesión (rol anónimo) =====
  reset role;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  fallo := false;
  begin
    select count(*) into n from public.social_types;
  exception when insufficient_privilege then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 28: el acceso anónimo pudo leer tipos sociales'; end if;
  fallo := false;
  begin
    select count(*) into n from public.social_actions;
  exception when insufficient_privilege then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 29: el acceso anónimo pudo leer acciones sociales'; end if;

  -- ===== Limpieza (primero las acciones: los tipos en uso no se pueden borrar) =====
  reset role;
  delete from public.social_actions where happened_at < '2001-01-01' and user_id = yo;
  delete from public.social_types where name like 'zz-prueba-%' and user_id = yo;
end $$;
