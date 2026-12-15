-- =====================================================================
-- Giro 180 — supabase/cron_push.sql  (hito 4-6b-1): la tarea programada que llama a la función «enviar-push» cada minuto.
-- Se ejecuta UNA vez en Supabase → SQL Editor, DESPUÉS de: crear la función enviar-push, cargar sus secretos y activar las extensiones
-- pg_cron y pg_net (Database → Extensions). Antes de ejecutar, reemplazá las dos marcas PEGAR-... (están en el texto de abajo).
-- Solo llama a la función si hay avisos vencidos sin mandar: sin avisos pendientes no hace ninguna llamada.
-- Para sacar la tarea: select cron.unschedule('enviar-push');
-- RESULTADO esperado: una fila con el número de la tarea creada.
-- =====================================================================
select cron.schedule(
  'enviar-push',
  '* * * * *',
  $cron$
  select net.http_post(
    url := 'https://diuabbzvmzkfnszntykw.supabase.co/functions/v1/enviar-push',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', 's9klMIBBgaDNGTk6jH8RtR9ByPylChvpEQnv8NoiUXs'),
    body := '{}'::jsonb
  )
  where exists (select 1 from public.push_jobs where sent_at is null and fire_at <= now() and attempts < 5);
  $cron$
);
