-- =====================================================================
-- Giro 180 — 014_test_rls_sueno_detalle.sql  (prueba de reglas y seguridad de 013)
-- 1) Ejecutá ANTES 011 y 013.
-- 2) Reemplazá PEGAR-AQUI-TU-USER-UID (en la línea "yo uuid := ...") por el "User UID" de tu usuario
--    (Supabase → Authentication → Users). Es el mismo que usaste en las pruebas anteriores.
-- 3) Ejecutá en SQL Editor. Hacelo ANTES de usar el sueño con despertar en la app (si tenés un registro en curso, la prueba te avisa).
-- RESULTADO: "Success. No rows returned" = todo bien.
--            Un error que empiece con "FALLO" = algo está mal: no sigas y avisame con el texto completo.
-- No deja datos de prueba: usa fechas del año 2000 y se borra todo al final.
-- =====================================================================
do $$
declare
  yo uuid := 'PEGAR-AQUI-TU-USER-UID'::uuid;
  ajeno uuid := gen_random_uuid();
  n int; fallo boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', yo, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into n from public.sleep_sessions where ended_at is null;
  if n <> 0 then raise exception 'ANTES DE PROBAR: hay un registro de sueño en curso. Terminalo en la app (Vida → Sueño) y volvé a ejecutar esta prueba.'; end if;

  -- Una noche completa con todos los datos nuevos (8 horas en cama, se despierta a las 7 h, 2 despertares, 30 min despierto)
  insert into public.sleep_sessions (kind, started_at, woke_at, ended_at, latency_min, awakenings, awake_min)
    values ('night', '2000-01-01 00:00+00', '2000-01-01 07:00+00', '2000-01-01 08:00+00', 15, 2, 30);
  select count(*) into n from public.sleep_sessions where started_at = '2000-01-01 00:00+00' and woke_at = '2000-01-01 07:00+00' and latency_min = 15 and awakenings = 2 and awake_min = 30;
  if n <> 1 then raise exception 'FALLO 1: no se guardaron los datos nuevos de la noche'; end if;
  -- Todo vacío sigue siendo válido (un registro como los de antes)
  insert into public.sleep_sessions (kind, started_at, ended_at) values ('night', '2000-01-02 00:00+00', '2000-01-02 08:00+00');
  select count(*) into n from public.sleep_sessions where started_at = '2000-01-02 00:00+00' and woke_at is null and latency_min is null and awakenings is null and awake_min is null;
  if n <> 1 then raise exception 'FALLO 2: los datos nuevos no quedaron vacíos por defecto'; end if;
  -- Límites que sí se aceptan: despertar justo al levantarte, 0 y los máximos
  insert into public.sleep_sessions (kind, started_at, woke_at, ended_at, latency_min, awakenings, awake_min)
    values ('night', '2000-01-03 00:00+00', '2000-01-03 08:00+00', '2000-01-03 08:00+00', 0, 0, 0);
  insert into public.sleep_sessions (kind, started_at, woke_at, ended_at, latency_min, awakenings, awake_min)
    values ('night', '2000-01-04 00:00+00', '2000-01-04 08:00+00', '2000-01-04 08:00+00', 600, 50, 480);       -- 480 min despierto = todo el tiempo
  select count(*) into n from public.sleep_sessions where started_at between '2000-01-03 00:00+00' and '2000-01-04 00:00+00';
  if n <> 2 then raise exception 'FALLO 3: no se aceptaron los límites válidos (%)', n; end if;

  -- Despertar fuera de lugar
  fallo := false;
  begin
    insert into public.sleep_sessions (kind, started_at, woke_at, ended_at) values ('night', '2000-02-01 00:00+00', '2000-02-01 09:00+00', '2000-02-01 08:00+00');
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 4: se aceptó despertarse después de levantarse'; end if;
  fallo := false;
  begin
    insert into public.sleep_sessions (kind, started_at, woke_at, ended_at) values ('night', '2000-02-01 00:00+00', '2000-02-01 00:00+00', '2000-02-01 08:00+00');
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 5: se aceptó despertarse en el mismo instante en que te acostaste'; end if;
  fallo := false;
  begin
    insert into public.sleep_sessions (kind, started_at, woke_at, ended_at) values ('night', '2000-02-01 10:00+00', '2000-02-01 09:00+00', '2000-02-01 18:00+00');
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 6: se aceptó despertarse antes de acostarse'; end if;
  fallo := false;
  begin
    insert into public.sleep_sessions (kind, started_at, woke_at) values ('night', '2000-02-01 00:00+00', '2000-02-02 00:01+00');
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 7: se aceptó un despertar a más de 24 horas de acostarse'; end if;

  -- Números fuera de rango
  fallo := false; begin insert into public.sleep_sessions (kind, started_at, ended_at, latency_min) values ('night', '2000-02-05 00:00+00', '2000-02-05 08:00+00', -1);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 8: se aceptó una conciliación negativa'; end if;
  fallo := false; begin insert into public.sleep_sessions (kind, started_at, ended_at, latency_min) values ('night', '2000-02-05 00:00+00', '2000-02-05 08:00+00', 601);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 9: se aceptó una conciliación de más de 600 minutos'; end if;
  fallo := false; begin insert into public.sleep_sessions (kind, started_at, ended_at, awakenings) values ('night', '2000-02-05 00:00+00', '2000-02-05 08:00+00', -1);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 10: se aceptaron despertares negativos'; end if;
  fallo := false; begin insert into public.sleep_sessions (kind, started_at, ended_at, awakenings) values ('night', '2000-02-05 00:00+00', '2000-02-05 08:00+00', 51);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 11: se aceptaron más de 50 despertares'; end if;
  fallo := false; begin insert into public.sleep_sessions (kind, started_at, ended_at, awake_min) values ('night', '2000-02-05 00:00+00', '2000-02-05 08:00+00', -1);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 12: se aceptaron minutos despierto negativos'; end if;
  fallo := false; begin insert into public.sleep_sessions (kind, started_at, ended_at, awake_min) values ('night', '2000-02-05 00:00+00', '2000-02-05 08:00+00', 481);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 13: se aceptaron más minutos despierto que el tiempo en la cama'; end if;
  fallo := false; begin insert into public.sleep_sessions (kind, started_at, woke_at, ended_at, awake_min) values ('night', '2000-02-05 00:00+00', '2000-02-05 06:00+00', '2000-02-05 08:00+00', 361);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 14: se aceptaron más minutos despierto que el tiempo hasta despertarte'; end if;

  -- Las siestas no llevan estos datos
  fallo := false; begin insert into public.sleep_sessions (kind, started_at, ended_at, latency_min) values ('nap', '2000-02-10 15:00+00', '2000-02-10 15:45+00', 5);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 15: una siesta aceptó conciliación'; end if;
  fallo := false; begin insert into public.sleep_sessions (kind, started_at, ended_at, awakenings) values ('nap', '2000-02-10 15:00+00', '2000-02-10 15:45+00', 1);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 16: una siesta aceptó despertares'; end if;
  fallo := false; begin insert into public.sleep_sessions (kind, started_at, ended_at, awake_min) values ('nap', '2000-02-10 15:00+00', '2000-02-10 15:45+00', 5);
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 17: una siesta aceptó minutos despierto'; end if;
  fallo := false; begin insert into public.sleep_sessions (kind, started_at, woke_at, ended_at) values ('nap', '2000-02-10 15:00+00', '2000-02-10 15:30+00', '2000-02-10 15:45+00');
  exception when check_violation then fallo := true; end;
  if not fallo then raise exception 'FALLO 18: una siesta aceptó hora de despertar'; end if;
  insert into public.sleep_sessions (kind, started_at, ended_at) values ('nap', '2000-02-10 15:00+00', '2000-02-10 15:45+00');   -- una siesta común sigue valiendo

  -- «Despierto en la cama»: un registro en curso puede tener la hora de despertar; al levantarte no puede quedar antes
  insert into public.sleep_sessions (kind, started_at, woke_at) values ('night', '2000-03-01 00:00+00', '2000-03-01 07:00+00');
  select count(*) into n from public.sleep_sessions where ended_at is null and woke_at is not null;
  if n <> 1 then raise exception 'FALLO 19: no se pudo guardar un registro en curso con hora de despertar (%)', n; end if;
  fallo := false;
  begin
    update public.sleep_sessions set ended_at = '2000-03-01 06:00+00' where ended_at is null;
  exception when check_violation then fallo := true;
  end;
  if not fallo then raise exception 'FALLO 20: se pudo levantarse antes de haberse despertado'; end if;
  update public.sleep_sessions set ended_at = '2000-03-01 07:40+00' where ended_at is null;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALLO 21: no se pudo cerrar el registro despierto en la cama (%)', n; end if;
  -- Completar los datos de una noche ya cerrada
  update public.sleep_sessions set awakenings = 1, awake_min = 20, latency_min = 10 where started_at = '2000-03-01 00:00+00';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALLO 22: no se pudieron completar los datos de una noche cerrada (%)', n; end if;

  -- ===== Un usuario ajeno =====
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ajeno, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.sleep_sessions where woke_at is not null;
  if n <> 0 then raise exception 'FALLO 23: un ajeno ve mis despertares (%)', n; end if;
  update public.sleep_sessions set awakenings = 99 where started_at < '2001-01-01';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 24: un ajeno pudo modificar mis datos de sueño (%)', n; end if;

  -- ===== Limpieza =====
  reset role;
  delete from public.sleep_sessions where started_at < '2001-01-01' and user_id = yo;
end $$;
