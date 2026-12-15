# Avisos push con el celular bloqueado — guía paso a paso (hito 4-6b-1)

Esto deja funcionando la **infraestructura** y un **push de prueba**. Cuando confirmes que el aviso de prueba te llega con el celular bloqueado, se conecta con el pomodoro (hito 4-6b-2). Todo se hace desde el navegador, sin terminal. Los nombres de los menús de Supabase pueden cambiar un poco de lugar con el tiempo: si algo no está donde dice, buscalo por su nombre.

**Secretos:** la clave privada y el secreto de la tarea **no se comparten con nadie, no se pegan en el chat y no se suben a GitHub**. Van solo en los «Secrets» de Supabase.

## 1) Generar las claves (en tu computadora)
1. Abrí el archivo `supabase/generar_claves_vapid.html` con doble clic (se abre en el navegador; no manda nada a ningún lado).
2. Tocá **Generar claves**. Aparecen tres textos: la **clave pública**, la **clave privada** y el **secreto de la tarea**.
3. Dejá esa pestaña abierta (las claves no se guardan: si la cerrás hay que generar otras y repetir los pasos 2, 5 y 6).

## 2) Clave pública en la app (GitHub)
1. En tu repositorio abrí `js/push_config.js` → lápiz de editar.
2. Pegá la **clave pública** entre las comillas: `export const VAPID_PUBLIC_KEY = 'AQUI-VA';`
3. **Commit changes**. (La clave pública no es secreta. No pegues acá la privada.)

## 3) Las tablas (Supabase → SQL Editor)
1. Hacé la exportación de respaldo desde la app (Ajustes → Exportar).
2. Ejecutá `sql/027_push.sql` (New query → pegar → Run). Tiene que decir *Success. No rows returned*.
3. Ejecutá `sql/028_test_rls_push.sql` (poné tu User UID donde dice `PEGAR-AQUI-TU-USER-UID` y no tengas una sesión de estudio en curso). Mismo resultado: *Success*. Si aparece un error que empieza con «FALLO», mandame el texto completo.

## 4) Extensiones (Supabase → Database → Extensions)
Activá **pg_cron** y **pg_net** (buscalas por el nombre y encendelas).

## 5) La función (Supabase → Edge Functions)
1. **Deploy a new function** → **Via Editor** (o «Create function» desde el panel). Nombre exacto: `enviar-push`.
2. Borrá el texto de ejemplo y pegá **todo** el contenido de `supabase/functions/enviar-push/index.ts`. **Deploy**.
3. Entrá a la función → *Settings* (o «Details») y **desactivá «Verify JWT»** (la protege el secreto de la tarea, no un usuario).
4. Anotá la **URL** de la función (algo como `https://TU-PROYECTO.supabase.co/functions/v1/enviar-push`).

## 6) Los secretos de la función (Supabase → Edge Functions → Secrets)
Agregá estos cuatro (nombre = valor):
| Nombre | Valor |
|---|---|
| `VAPID_PUBLIC_KEY` | la clave pública del paso 1 |
| `VAPID_PRIVATE_KEY` | la clave privada del paso 1 |
| `VAPID_SUBJECT` | `mailto:` y tu email, por ejemplo `mailto:yo@ejemplo.com` |
| `CRON_SECRET` | el secreto de la tarea del paso 1 |

(`SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los pone Supabase solo; no los toques.) Si cargás los secretos después de desplegar, volvé a hacer **Deploy** de la función para que los tome.

## 7) La tarea programada (Supabase → SQL Editor)
1. Abrí `supabase/cron_push.sql`.
2. Reemplazá `PEGAR-AQUI-LA-URL-DE-LA-FUNCION` por la URL del paso 5 y `PEGAR-AQUI-EL-CRON_SECRET` por el secreto del paso 1 (entre las comillas, sin espacios).
3. Ejecutalo. Devuelve el número de la tarea. Cada minuto revisa si hay avisos vencidos y, solo si los hay, llama a la función.

## 8) Probar en el iPhone
1. Abrí la app **desde el ícono de la pantalla de inicio** (los avisos push en iPhone solo funcionan con la app instalada).
2. **Vida → Avisos**. En la tarjeta «Avisos con el celular bloqueado (push)» tocá **Activar avisos con el celular bloqueado** y permití las notificaciones.
3. Tocá **Push de prueba en 10 segundos**, **bloqueá el celular** y esperá hasta 2 minutos. Tiene que aparecer «Prueba de aviso push».
4. Contame si llegó, cuánto tardó y si tocarlo abrió la app.

## Si no llega
- En Supabase → Table Editor → `push_jobs`: mirá la última fila. `sent_at` lleno = el servidor lo mandó (entonces el problema está del lado del teléfono); `error` vacío y `attempts` en 0 = la tarea todavía no lo tomó; `error` con texto = ese es el motivo.
- Supabase → SQL Editor: `select * from cron.job_run_details order by start_time desc limit 5;` muestra si la tarea corrió y con qué resultado.
- Supabase → Edge Functions → `enviar-push` → Logs: ahí se ve si la función recibió la llamada. «no autorizado» = el secreto del paso 7 no coincide con `CRON_SECRET`; «faltan secretos» = falta cargar alguno del paso 6.
- Tabla `push_subscriptions`: tiene que haber una fila con tu dispositivo (si no, tocá «Activar» de nuevo).
- Concentración o modo ahorro de batería pueden demorar o silenciar el aviso. Probá con el celular cargando y sin Concentración.
- Si cambiaste las claves, volvé a tocar **Activar** en el celular (la suscripción vieja es de la clave anterior).

## Para sacarlo
`select cron.unschedule('enviar-push');` en el SQL Editor y borrá la función. En la app, **Desactivar en este dispositivo**.
