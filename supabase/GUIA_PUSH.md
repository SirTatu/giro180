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
**Primero, la consulta que más dice** (Supabase → SQL Editor): lo que la función le contestó a la tarea cada minuto.
```sql
select id, status_code, content, error_msg, created from net._http_response order by created desc limit 5;
```
- `status_code` **200** y `content` con `"enviados":1` = el servidor sí mandó el aviso (el problema está del lado del teléfono).
- **401** con `{"error":"no autorizado"}` = el secreto de `cron_push.sql` no coincide con `CRON_SECRET` (revisá que no haya espacios ni comillas de más, en ninguno de los dos).
- **401** con un mensaje tipo «Missing authorization header» o «Invalid JWT» = «Verify JWT» sigue **activado** en la función: desactivalo (paso 5.3) y volvé a hacer Deploy.
- **500** con `faltan secretos: ...` = falta cargar ese secreto (paso 6); después, Deploy de nuevo.
- **404** (`NOT_FOUND`) = la URL del paso 7 está mal o la función no se llama exactamente `enviar-push`.
- **500** con otro texto = copiámelo completo.
- Sin filas = la tarea nunca llamó a la función (revisá `cron.job_run_details`).

Ojo: en `cron.job_run_details` «succeeded» solo dice que la tarea **pidió** la llamada, no que la función haya respondido bien. Después de corregir algo, tocá **Push de prueba** de nuevo (los avisos viejos de más de 10 minutos se descartan solos) y esperá 2 minutos.

Otras comprobaciones:
- En Supabase → Table Editor → `push_jobs`: mirá la última fila. `sent_at` lleno = el servidor lo mandó (entonces el problema está del lado del teléfono); `error` vacío y `attempts` en 0 = la tarea todavía no lo tomó; `error` con texto = ese es el motivo.
- Supabase → SQL Editor: `select * from cron.job_run_details order by start_time desc limit 5;` muestra si la tarea corrió y con qué resultado.
- Supabase → Edge Functions → `enviar-push` → Logs: ahí se ve si la función recibió la llamada. «no autorizado» = el secreto del paso 7 no coincide con `CRON_SECRET`; «faltan secretos» = falta cargar alguno del paso 6.
- Tabla `push_subscriptions`: tiene que haber una fila con tu dispositivo (si no, tocá «Activar» de nuevo).
- Concentración o modo ahorro de batería pueden demorar o silenciar el aviso. Probá con el celular cargando y sin Concentración.
- Si cambiaste las claves, volvé a tocar **Activar** en el celular (la suscripción vieja es de la clave anterior).

## Para sacarlo
`select cron.unschedule('enviar-push');` en el SQL Editor y borrá la función. En la app, **Desactivar en este dispositivo**.

## Actualizar la función (hito 4-6b-2)
Cuando cambia `supabase/functions/enviar-push/index.ts` (pasó con el hito 4-6b-2) hay que volver a pegarla: Supabase → Edge Functions → `enviar-push` → editor → reemplazá todo el contenido por el del archivo nuevo → **Deploy**. Los secretos y «Verify JWT» desactivado se conservan; si por algún motivo «Verify JWT» se reactivara, volvé a desactivarlo.

## Probar el pomodoro con el celular bloqueado (4-6b-2)
1. Tené activados los avisos push en el iPhone (Vida → Avisos) y configurá un pomodoro corto en Estudio → Cronómetro → «Configurar pomodoro» (por ejemplo foco 2, descanso corto 1, descanso largo 2, 2 focos, automático, terminar).
2. Empezá una sesión con «Modo pomodoro». La tarjeta tiene que decir «Avisos push: activos... (N avisos programados)».
3. Bloqueá el celular. A los 2 minutos tiene que llegar «Terminó el foco 1 de 2», luego «Terminó el descanso», y así hasta «Pomodoro completo».
4. Probá también: pausar (no llegan avisos mientras está en pausa; al seguir se reprograman) y terminar la sesión (no llegan más).
5. Si algo no llega, mirá la tabla `push_jobs` (filas con `kind = pomodoro`): `sent_at` lleno = el servidor lo mandó; `error` «la sesión ya terminó» = la sesión estaba terminada.

