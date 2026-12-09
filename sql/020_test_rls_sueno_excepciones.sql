-- =====================================================================
-- Giro 180 — 020_test_rls_sueno_excepciones.sql  (prueba de seguridad y reglas de 019)
-- 1) Ejecutá ANTES 019_sueno_excepciones.sql.
-- 2) Reemplazá PEGAR-AQUI-TU-USER-UID (en la línea "yo uuid := ...") por el "User UID" de tu usuario
--    (Supabase → Authentication → Users). Es el mismo que usaste en las pruebas anteriores.
-- 3) Ejecutá en SQL Editor.
-- RESULTADO: "Success. No rows returned" = todo bien.
--            Un error que empiece con "FALLO" = algo está mal: no sigas y avisame con el texto completo.
-- No deja datos de prueba: se borra todo al final (usa fechas del año 2000).
-- =====================================================================
do $$
declare
  yo uuid := 'PEGAR-AQUI-TU-USER-UID'::uuid;
  ajeno uuid := gen_random_uuid();
  n int;
  fallo boolean;
  v_id uuid;
begin
  -- ===== Me hago pasar por mí =====
  perform set_config('request.jwt.claims', json_build_object('sub', yo, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Altas correctas: con motivo, sin motivo, con el motivo más largo permitido
  insert into public.sleep_exceptions (night_date, reason) values ('2000-03-10', 'fiesta') returning id into v_id;
  insert into public.sleep_exceptions (night_date) values ('2000-03-11');
  insert into public.sleep_exceptions (night_date, reason) values ('2000-03-12', repeat('x', 120));
  select count(*) into n from public.sleep_exceptions where night_date between '2000-03-10' and '2000-03-12';
  if n <> 3 then raise exception 'FALLO 1: se esperaban 3 noches justificadas de prueba y hay %', n; end if;
  select count(*) into n from public.sleep_exceptions where night_date = '2000-03-11' and reason is null;
  if n <> 1 then raise exception 'FALLO 2: una noche justificada sin motivo debía quedar con el motivo vacío'; end if;

  -- Reglas
  fallo := false;
  begin insert into public.sleep_exceptions (night_date, reason) values ('2000-03-10', 'otra vez');
  exception when unique_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 3: se aceptó justificar dos veces el mismo día'; end if;
  fallo := false;
  begin insert into public.sleep_exceptions (night_date, reason) values ('2000-03-13', '   ');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 4: se aceptó un motivo en blanco'; end if;
  fallo := false;
  begin insert into public.sleep_exceptions (night_date, reason) values ('2000-03-13', repeat('x', 121));
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 5: se aceptó un motivo de más de 120 caracteres'; end if;
  fallo := false;
  begin insert into public.sleep_exceptions (night_date, reason) values (null, 'sin día');
  exception when not_null_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 6: se aceptó una noche justificada sin día'; end if;

  -- Se puede corregir el motivo y quitar la noche (borrar) y volver a cargarla
  update public.sleep_exceptions set reason = 'juntada' where id = v_id;
  select count(*) into n from public.sleep_exceptions where id = v_id and reason = 'juntada';
  if n <> 1 then raise exception 'FALLO 7: no se pudo corregir el motivo'; end if;
  delete from public.sleep_exceptions where id = v_id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALLO 8: no se pudo quitar una noche justificada (%)', n; end if;
  insert into public.sleep_exceptions (night_date, reason) values ('2000-03-10', 'viaje');
  select count(*) into n from public.sleep_exceptions where night_date = '2000-03-10' and reason = 'viaje';
  if n <> 1 then raise exception 'FALLO 9: no se pudo volver a justificar un día que se había quitado'; end if;

  -- ===== Un usuario ajeno =====
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ajeno, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.sleep_exceptions where night_date between '2000-03-10' and '2000-03-12';
  if n <> 0 then raise exception 'FALLO 10: un ajeno ve mis noches justificadas (%)', n; end if;
  update public.sleep_exceptions set reason = 'hackeado' where night_date between '2000-03-10' and '2000-03-12';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 11: un ajeno pudo modificar mis noches justificadas (%)', n; end if;
  delete from public.sleep_exceptions where night_date between '2000-03-10' and '2000-03-12';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 12: un ajeno pudo borrar mis noches justificadas (%)', n; end if;
  fallo := false;
  begin insert into public.sleep_exceptions (user_id, night_date) values (yo, '2000-03-20');
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 13: un ajeno pudo escribir una noche justificada en mi cuenta'; end if;

  -- ===== Sin sesión (rol anónimo) =====
  reset role;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  fallo := false;
  begin select count(*) into n from public.sleep_exceptions;
  exception when insufficient_privilege then fallo := true; end;
  if not fallo then raise exception 'FALLO 14: el acceso anónimo pudo leer noches justificadas'; end if;

  -- ===== Limpieza =====
  reset role;
  delete from public.sleep_exceptions where night_date between '2000-03-01' and '2000-03-31' and user_id = yo;
end $$;
