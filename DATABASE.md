# Base de datos (migración 001)

## Regla de los 4 estados
| Estado | Cómo se representa |
|---|---|
| Cumplido | fila en `habit_logs` con `status = 'done'` |
| Incumplido | fila en `habit_logs` con `status = 'missed'` |
| No registrado | **no hay fila** (nunca cuenta como incumplimiento) |
| Sin actividad programada | se calcula con `habit_definitions.scheduled_days` de la versión vigente ese día |

## Historial inmutable
`habit_definitions` es versionada (`series_id`, `valid_from`, `valid_to`). Cambiar una meta = cerrar
la versión vieja y crear otra. El `status` se guarda al registrar, contra la meta vigente ese día.

## Tablas
user_settings · habit_definitions · habit_logs · goals · priorities (máx. 3 activas, por trigger) ·
daily_entries · weekly_reviews · saved_reports · appointments · body_measurements ·
decision_log (solo agregar).

## Hábitos bloqueados (`locked = true`)
Un trigger impide editarlos o borrarlos. Para un cambio deliberado, en SQL Editor:
1. `select set_config('giro180.allow_locked_change','on', true);` (misma ejecución que el cambio)
2. Hacer el cambio.
3. Registrarlo en `decision_log`.
La app no ofrece este camino: es una barrera contra cambios accidentales o automáticos.

## Etapa 3: Gym y Nutri (migración 003)
Tablas: `exercises` (catálogo; se archivan, no se borran), `routines` (`weekday` es solo el día sugerido), `routine_exercises`
(series × rango de repeticiones, ej. 4 × 6-8; un mismo ejercicio puede tener objetivos distintos en rutinas distintas),
`workout_sessions` (un entrenamiento; `routine_name` es foto del nombre), `workout_sets` (una fila por serie realizada; las columnas
`target_*` son la foto del objetivo vigente al registrar) y `meals` (comidas; `protein_g` NULL = no cargada, no es 0).
Pasos y agua NO tienen tabla: son hábitos de cantidad (Hábitos). Peso y cintura usan `body_measurements` (una sola fuente para Gym y Nutri).
Historial: borrar una rutina deja los entrenamientos (su `routine_id` pasa a null); un ejercicio con series no se puede borrar.
`guardar_entrenamiento(...)`: guarda o reemplaza un entrenamiento y sus series de forma atómica; con `p_habit_id` marca ese día como
cumplido en `habit_logs` (si el día ya tenía registro, lo pasa a «cumplido»). Borrar un entrenamiento no desmarca el hábito.
Cómo aplicarla: exportar respaldo → ejecutar `003_gym_nutri.sql` → ejecutar `004_test_rls_gym_nutri.sql` (con tu User UID) → subir la app.
No hay PostgreSQL en el entorno de desarrollo: `tests/sql.test.mjs` solo hace un chequeo estático; la prueba real es el script 004 en Supabase.

## Exportación
La lista de tablas exportables está en `js/core/exportar.js` (`TABLAS_EXPORT`, con su columna de orden para paginar).
Cada migración que cree una tabla debe sumarla ahí; `tests/exportar.test.mjs` lee `sql/` y falla si falta alguna.

## Informes guardados (`saved_reports`)
Se inserta una fila por cada vez que tocás «Guardar» en la pestaña Informes (no se sobrescribe: guardar dos veces crea dos filas).
`report_type`: `general`, `diario`, `semanal`, `comparacion`, `areas` o `nota_<especialista>` (por ejemplo `nota_gym`).
`period_start`/`period_end` son el período del informe (en el diario, la misma fecha). `content` es el texto Markdown exacto.

## Revisión semanal (`weekly_reviews`)
Una fila por semana (`week_start` = lunes, único por usuario). `summary` y `decisions` son texto tuyo;
`indicators` es una **foto** en JSON de los indicadores al momento de guardar (se sobrescribe si volvés a guardar esa semana).
La pestaña «Semana» siempre recalcula los números desde los registros: la foto sirve como historial.

## Pendiente
Tablas de Estudio y Derma: se crean en su etapa (las de Gym, Nutri y Vida ya existen).

## Historial de decisiones: qué se anota solo
La app agrega una fila a `decision_log` al: crear o cerrar una prioridad; crear, modificar, lograr, descartar o reactivar un objetivo.
Las modificaciones de objetivos guardan qué cambió (título y fecha objetivo, antes → después).
`decision_log` no permite editar ni borrar (solo select e insert).

## Nutri: comidas, proteína y cierre del día (v0.12.0, sin migración)
`meals`: una fila por comida; `protein_g` NULL = no cargada. La meta de proteína es un hábito de cantidad (módulo Nutri, nombre con «Proteína», unidad g).
El registro del día en `habit_logs` guarda en `value` el total de proteína y en `note` quién lo decidió: `auto-proteina` (llegó a la meta, lo marca la app y puede quitarlo si dejás de llegar) o `cierre-dia` (cierre manual). Cualquier otro registro se trata como decisión manual.

## Agua (migración 005, v0.13.0)
`water_containers`: botellas (`name` único sin distinguir mayúsculas, `volume_ml` 1 a 20000, `archived`). `water_intakes`: una fila por toma (`drunk_on`, `ml` 1 a 10000, `container_id` que pasa a null si se borra la botella y `container_name` como foto). El total del día es la suma; sin tomas = no registrado, nunca 0.
La meta es un hábito de cantidad (Nutri, «Agua», unidad L o ml). Su registro en `habit_logs.value` va en la unidad del hábito; `note` = `auto-agua` o `cierre-dia`.
Cómo aplicarla: exportar respaldo → ejecutar `005_agua.sql` → ejecutar `006_test_rls_agua.sql` (con tu User UID) → subir la app.

## Alimentos y macros (migración 007, v0.16.0)
`foods`: alimentos con `kcal_100`, `carbs_100`, `protein_100`, `fat_100` (las 4 obligatorias, por 100 g o 100 ml según `base_unit`); la suma de carbos + proteínas + grasas no puede pasar de 100,5; nombre único sin distinguir mayúsculas; se archivan. `food_portions`: porciones con nombre (`amount` en g o ml), únicas por alimento; se borran con el alimento.
`meals` suma columnas OPCIONALES (NULL = sin dato): `calories_kcal`, `carbs_g`, `fat_g`, `food_id` (pasa a NULL si se borra el alimento), `food_name` y `amount` (fotos de lo comido). Las comidas anteriores quedan como estaban.
Cómo aplicarla: exportar respaldo → ejecutar `007_alimentos.sql` → ejecutar `008_test_rls_alimentos.sql` (con tu User UID) → subir la app.

## Objetivos con máximo y estado «excedido» (migración 009, v0.18.0)
`habit_definitions.target_max` (numeric, opcional): máximo del objetivo. Reglas: solo en hábitos de cantidad o duración, con meta (`target_value`), mayor que 0 y no menor que la meta. «Al menos X» = X sin máximo; «como máximo Y» = meta 0 y máximo Y; «entre X e Y» = los dos.
`habit_logs.status` ahora admite `done`, `missed` y `exceeded` (se pasó del máximo). `exceeded` cuenta como registrado, no como no cumplido y queda fuera del porcentaje de cumplimiento.
Cómo aplicarla: exportar respaldo → ejecutar `009_excedido.sql` → ejecutar `010_test_rls_excedido.sql` (con tu User UID) → subir la app.

## Sueño (migración 011, v0.21.0)
`sleep_sessions`: una fila por registro de sueño. `kind` (`night` o `nap`, por defecto `night`), `started_at` (obligatorio) y `ended_at` (instantes con zona; vacío = en curso), `note` opcional de hasta 500 caracteres. Reglas en la base: `ended_at` posterior a `started_at` y a lo sumo 24 horas después (`sleep_sessions_fin_ck`); **un solo registro en curso por usuario** (índice único parcial `sleep_sessions_abierta_uq`, donde `ended_at` es null). La no-superposición entre registros NO la garantiza la base: la valida la app.
Un registro cuenta para el día de Argentina en que terminó; un día sin filas es «sin dato», nunca 0 horas. Un día puede tener varias filas (noche + siestas).
Cómo aplicarla: exportar respaldo → ejecutar `011_sueno.sql` → ejecutar `012_test_rls_sueno.sql` (con tu User UID, antes de usar el sueño en la app) → subir la app.

## Base local de avisos (v0.22.0, no es Supabase)
IndexedDB «giro180-avisos», almacén `toques` (clave autoincremental `id`): lo que `sw.js` guarda cuando tocás un aviso — `iso` (hora del toque), `tag`, `accion` y `datos`. Vive solo en ese dispositivo, no se sube a Supabase ni entra en la exportación, y se puede borrar desde Vida → Avisos. Es un puente para no perder la hora aunque la app esté cerrada; desde el 4-1c (v0.24.0) los toques del aviso del sueño (`tag` = `giro180-sueno`) esperan ahí hasta que la pantalla de Sueño los convierte en la hora de fin del registro en curso de `sleep_sessions`; «Borrar la lista» no los borra.

## Sueño: despertar y datos de la noche (migración 013, v0.26.0)
`sleep_sessions` suma cuatro columnas opcionales (vacías en lo ya guardado): `woke_at` (hora de despertar), `latency_min` (conciliación, 0 a 600), `awakenings` (despertares, 0 a 50) y `awake_min` (minutos despierto de noche, 0 a 1440). Restricciones: `sleep_sessions_despertar_ck` (`woke_at` posterior a `started_at`, a lo sumo 24 h después y no posterior a `ended_at`), `sleep_sessions_detalle_noche_ck` (solo las noches llevan estos datos) y `sleep_sessions_despierto_ck` (`awake_min` no puede superar los minutos entre `started_at` y `woke_at`, o `ended_at` si no hay despertar; solo se comprueba con el registro cerrado). Un registro con `woke_at` y sin `ended_at` es una noche «despierto en la cama» (el índice de un solo registro en curso sigue valiendo).
Horas efectivas = (`woke_at` − `started_at`) − `awake_min`; si falta `woke_at` se usa `ended_at` y queda estimado. La conciliación no se resta. Cómo aplicarla: necesita 011; exportar respaldo → ejecutar `013_sueno_detalle.sql` → ejecutar `014_test_rls_sueno_detalle.sql` (con tu User UID, antes de usar el despertar en la app) → subir la app.

## Vida → Historial (v0.27.0)
- El hito 4-2b no cambia la base: no hay migraciones ni tablas nuevas. El Historial solo lee `sleep_sessions` (tabla ya exportable y con RLS) con la misma consulta de la pantalla de Sueño, hasta 30 días por vez (muy por debajo del límite de 1000 filas por consulta).

## Acciones sociales (migración 015, v0.28.0)
`social_types`: los tipos de acción social del usuario. `name` (obligatorio, 1 a 60 caracteres sin contar los espacios de los bordes), `archived` (por defecto false). Índice único `social_types_nombre_uq` sobre (usuario, nombre en minúsculas sin espacios de los bordes): no puede haber dos tipos con el mismo nombre. No se precarga ninguno; los tipos se archivan, no se borran.
`social_actions`: una fila por acción social. `type_id` (obligatorio, referencia a `social_types` con `on delete restrict`: un tipo con acciones no se puede borrar), `type_name` (FOTO del nombre del tipo al registrar, 1 a 60 caracteres: renombrar el tipo no cambia el historial), `happened_at` (instante con zona; la app lo muestra y lo agrupa por día en hora de Argentina), y opcionales: `with_text` («con quién» en texto libre, hasta 120), `duration_min` (1 a 1440; vacío = sin duración, nunca 0) y `note` (hasta 500). Índice por (usuario, `happened_at`).
Una acción cuenta para el día de Argentina en que ocurrió. Un día sin filas es «sin dato». Los minutos de un resumen suman solo las acciones con duración cargada.
Las dos tablas tienen RLS (`user_id = auth.uid()`), el trigger `updated_at` y están en `TABLAS_EXPORT` (24 tablas exportables).
Cómo aplicarla: exportar respaldo → ejecutar `015_sociales.sql` → ejecutar `016_test_rls_sociales.sql` (con tu User UID) → subir la app.

## Personas y grupos (migración 017, v0.29.0)
`social_people` (personas) y `social_groups` (grupos): `name` (1 a 60 caracteres sin contar los espacios de los bordes), `archived` (por defecto false); índices únicos `social_people_nombre_uq` y `social_groups_nombre_uq` sobre (usuario, nombre en minúsculas sin espacios de los bordes). Se archivan, no se borran. Cada una tiene además un índice único (id, usuario) que usan las referencias para exigir que todo sea del mismo usuario.
`social_group_members`: integrantes de cada grupo (`group_id`, `person_id`; único por par). Referencias compuestas con el usuario: el grupo con `on delete cascade` (borrar un grupo sin acciones se lleva a sus integrantes) y la persona con `on delete restrict` (una persona con grupos no se borra). Sumar o sacar integrantes no toca el historial.
`social_action_people`: quiénes fueron de verdad en cada acción (`action_id`, `person_id`, `person_name` = FOTO del nombre al registrar, 1 a 60; único por acción y persona). La acción con `on delete cascade` (borrar una acción borra sus personas) y la persona con `on delete restrict` (una persona que figura en alguna acción no se borra: se archiva).
`social_actions` suma dos columnas OPCIONALES: `group_id` (con qué grupo; referencia compuesta con el usuario, `on delete restrict`) y `group_name` (FOTO del nombre del grupo). Van juntas o ninguna (`social_actions_grupo_nombre_ck`, nombre de 1 a 60). Las acciones anteriores quedan válidas, sin grupo ni personas. Se agrega un índice único (id, usuario) para la referencia compuesta.
Función `guardar_accion_social(p_id, p_type_id, p_type_name, p_happened_at, p_with_text, p_duration_min, p_note, p_group_id, p_people)` (`security invoker`, `search_path` vacío; ejecutable solo por `authenticated`): crea (p_id nulo) o corrige una acción y deja sus personas exactamente como la lista JSON de ids `p_people`, todo en una transacción. Foto: el grupo y las personas que ya estaban conservan su nombre; los nuevos toman el de hoy; un grupo o persona archivados solo se aceptan si ya estaban en la acción; un grupo o persona inexistentes (o de otro usuario, por RLS) se rechazan. Devuelve el id de la acción.
Las cuatro tablas tienen RLS (`user_id = auth.uid()`), el trigger `updated_at` y están en `TABLAS_EXPORT` (**28 tablas exportables**).
Cómo aplicarla: exportar respaldo → ejecutar `017_personas_grupos.sql` → ejecutar `018_test_rls_personas_grupos.sql` (con tu User UID) → subir la app. La prueba no puede probar las claves compuestas entre usuarios (haría falta un segundo usuario real); sí prueba RLS, restricciones, borrados y la función.

## Noches justificadas (migración 019, v0.30.0)
`sleep_exceptions`: una fila = «esta noche no cuenta para la alerta de sueño». `night_date` (date, obligatorio) es el día en que la noche TERMINA, igual que los registros de `sleep_sessions` (la noche del sábado al domingo es la del domingo); `reason` (texto opcional, 1 a 120 caracteres sin contar los espacios de los bordes). Índice único `sleep_exceptions_dia_uq` sobre (usuario, día): una sola justificación por día. La regla «hasta 60 días hacia adelante» es solo de la app. Se pueden quitar (borrar) y volver a cargar; no se precarga ninguna.
Tiene RLS (`user_id = auth.uid()`), el trigger `updated_at` y está en `TABLAS_EXPORT` (**29 tablas exportables**).
Cómo aplicarla: exportar respaldo → ejecutar `019_sueno_excepciones.sql` → ejecutar `020_test_rls_sueno_excepciones.sql` (con tu User UID) → subir la app. Los parámetros de la alerta no son una tabla: siguen en `user_settings.settings` (`sleep_min_hours`, `sleep_alert_days`).

## Estudio: materias, temas y subtemas (migración 021, v0.31.0)
Tres tablas, una por nivel (así la base garantiza que bajo la materia hay solo dos niveles): `study_subjects` (materias), `study_topics` (temas; `subject_id`, `status` = `pending` / `studying` / `done`, por defecto `pending`) y `study_subtopics` (subtemas; `topic_id`; **sin estado**). Las tres tienen `name` (1 a 120 caracteres) y `archived`. Los nombres son únicos sin distinguir mayúsculas ni espacios de los bordes **entre hermanos**: por usuario entre materias, por materia entre temas, por tema entre subtemas. Cada hijo referencia a su padre con clave compuesta (id + user_id) y `on delete restrict`: nada de lo que tiene hijos se borra, se archiva. Archivar una materia o un tema no toca las filas de adentro: es la app la que las oculta. Los subtemas ya tienen su índice (id, user_id) para que los referencien las sesiones de estudio del hito 4-5.
Función `guardar_temario(p_subject_id, p_temario jsonb)` (atómica, `security invoker`): recibe `[{"name": ..., "subtopics": [...]}]` (máximo 300 temas y 100 subtemas por tema), exige una materia activa y devuelve conteos (`topics_new`, `topics_existing`, `topics_archived`, `subtopics_new`, `subtopics_skipped`). Un tema existente activo se reutiliza (conserva su estado) y recibe solo los subtemas que le faltan; un tema archivado se omite con sus subtemas; un subtema existente (incluso archivado) se omite.
Todas tienen RLS (`user_id = auth.uid()`), el trigger `updated_at` y están en `TABLAS_EXPORT` (**32 tablas exportables**). Cómo aplicarla: exportar respaldo → ejecutar `021_estudio_materias.sql` → ejecutar `022_test_rls_estudio_materias.sql` (con tu User UID) → recién ahí subir la app. La prueba no puede comprobar la clave compuesta entre usuarios (haría falta un segundo usuario real); la RLS, las restricciones y la función sí.

## Estudio: sesiones y tramos (migración 023, v0.32.0)
`study_sessions`: `subject_id` + `subject_name` (nombre de la materia como FOTO al empezar), `started_at`, `ended_at` (null = en curso). Restricciones: `ended_at > started_at` y duración máxima de **12 horas**; un solo registro en curso por usuario (índice único parcial). `study_segments`: `session_id`, `seq` (orden estable), `kind` (`study` = estudio, `pause` = pausa, `break` = descanso), `started_at`, `ended_at` (null = el tramo actual; uno solo por sesión), `topic_id`/`topic_name` y `subtopic_id`/`subtopic_name` (con foto; solo en tramos de estudio; un subtema exige su tema y tiene que ser de ese tema, por una clave compuesta contra `study_subtopics (id, topic_id)`). Tiempo **neto** = suma de los tramos de estudio; **bruto** = fin − inicio de la sesión (se calculan en la app, no se guardan). Borrar una sesión borra sus tramos (`cascade`); materia, tema y subtema referenciados no se pueden borrar (`restrict`, se archivan).
Funciones (todas `security invoker`, atómicas, rechazan horas en el futuro con 1 minuto de tolerancia, y toman los nombres-foto de las tablas): `iniciar_estudio(materia, tema, subtema, hora)` devuelve el id; `cambiar_tramo_estudio(sesión, tipo, tema, subtema, hora)` cierra el tramo actual y abre otro (entre dos tramos de estudio exige un tema o subtema distinto; pausas y descansos no llevan tema; no se repite pausa sobre pausa ni descanso sobre descanso); `terminar_estudio(sesión, hora)` cierra tramo y sesión en la misma hora; `guardar_sesion_estudio(...)` carga una sesión pasada (estudio, luego pausa, luego descanso; neto de al menos 1 minuto; sin superponerse con otra sesión); `corregir_sesion_estudio(sesión, inicio, fin)` mueve el comienzo del primer tramo y el final del último de una sesión terminada (sin superponerse).
Ambas tablas tienen RLS (`user_id = auth.uid()`), el trigger `updated_at` y están en `TABLAS_EXPORT` (**34 tablas exportables**). Cómo aplicarla: exportar respaldo → ejecutar `023_estudio_sesiones.sql` → ejecutar `024_test_rls_estudio_sesiones.sql` (con tu User UID y sin sesión de estudio en curso) → recién ahí subir la app. La prueba usa fechas de 2020 y materias «zz-prueba-»; no puede comprobar las claves compuestas entre usuarios (haría falta un segundo usuario real).

## Estudio: pomodoro (migración 025, v0.33.0)
`study_pomodoro_settings` (una fila por usuario, índice único por `user_id`): `focus_min` (1–180, por defecto 25), `short_min` (1–60, 5), `long_min` (1–120, 15), `cycles` (focos antes del descanso largo, 1–12, 4), `phase_mode` (`auto` = la sesión cambia de fase sola a la hora del plan / `manual`), `end_mode` (`stop` = la sesión termina al acabar el descanso largo / `loop` = sigue con otro ciclo). Sin fila, la app usa los valores por defecto.
`study_sessions.pomodoro` (jsonb, nulo en las sesiones normales): el plan de esa sesión como FOTO (los seis valores), para que cambiar la configuración después no altere sesiones pasadas ni en curso. Solo se exige que sea un objeto; la validación fina la hace `iniciar_pomodoro`. Los focos y descansos son tramos comunes (`study` y `break`): la fase se **calcula** con los tramos guardados y no se guarda (el b-ésimo tramo de descanso viene después del foco b y es largo si b es múltiplo de `cycles`; el foco acumula solo los tramos de estudio desde el último descanso).
Funciones (`security invoker`, atómicas): `guardar_config_pomodoro(foco, corto, largo, focos, fase, final)` valida los rangos y crea o actualiza tu fila; `iniciar_pomodoro(materia, tema, subtema, hora, plan jsonb)` valida el plan (seis valores obligatorios, enteros y en rango), llama a `iniciar_estudio` (mismas reglas y mensajes) y guarda el plan en la sesión. Los cambios de fase del modo automático usan las funciones de la 023 (`cambiar_tramo_estudio` y `terminar_estudio`) con la hora del plan. La tabla tiene RLS, el trigger `updated_at` y está en `TABLAS_EXPORT` (**35 tablas exportables**).
Cómo aplicarla: exportar respaldo → ejecutar `025_estudio_pomodoro.sql` → ejecutar `026_test_rls_estudio_pomodoro.sql` (con tu User UID y sin sesión de estudio en curso; guarda y restaura tu configuración real, recreando la fila con los mismos valores) → recién ahí subir la app.

## Avisos push (migración 027, v0.34.0)
`push_subscriptions` (una fila por dispositivo; `endpoint` único): `endpoint` (https, hasta 2048), `p256dh` y `auth` (claves que entrega el navegador, hasta 256), `label` (nombre del dispositivo, hasta 60), `last_ok_at` (última vez que el servidor pudo mandarle un aviso). Son datos privados: RLS propia, y el servidor los lee con su clave de servicio (nunca está en la app). `push_jobs`: `kind` (`prueba` | `pomodoro`), `fire_at`, `title` (1–120), `body` (hasta 300), `tag` (hasta 60), `url` (siempre empieza con `./#/`, la exige `sw.js`), `session_id` opcional (clave compuesta a `study_sessions`, **borra en cascada** los avisos pendientes de una sesión borrada), `sent_at` (null = pendiente), `attempts` (0–5) y `error` (hasta 300). La app tiene permisos de **leer, crear y borrar** `push_jobs` (cancelar un aviso = borrarlo) pero **no de modificar**: marcarlos como enviados es del servidor (que usa la clave de servicio y no pasa por la RLS).
Funciones (`security invoker`): `guardar_suscripcion_push(endpoint, p256dh, auth, nombre)` (crea o actualiza por `endpoint`, devuelve el id; recorta el nombre a 60 y lo deja en null si está en blanco) y `programar_push_prueba(segundos)` (de 5 a 300; hora del servidor; exige al menos una suscripción tuya; crea un aviso `prueba` con la dirección `./#/vida/avisos`). Ambas tablas tienen RLS y el trigger `updated_at` y están en `TABLAS_EXPORT` (**37 tablas exportables**).
Cómo aplicarla: exportar respaldo → ejecutar `027_push.sql` → ejecutar `028_test_rls_push.sql` (con tu User UID y sin sesión de estudio en curso) → seguir `supabase/GUIA_PUSH.md` (extensiones pg_cron y pg_net, función, secretos y tarea programada). La prueba 028 usa direcciones `https://zz-prueba.example/...` y no toca tus suscripciones ni avisos reales; no puede comprobar las claves entre usuarios distintos.

## Avisos push del pomodoro (migración 029, v0.35.0)
No agrega tablas: usa `push_jobs` (027). Función `reprogramar_avisos_pomodoro(p_session_id, p_avisos jsonb)` (`security invoker`, atómica): borra los avisos **pendientes** (`sent_at` nulo) de tipo `pomodoro` de esa sesión e inserta los de la lista `[{"at": hora ISO, "title": ..., "body": ...}]` (hasta 30; `at` entre hace 1 minuto y 13 horas hacia adelante; `title` de 1 a 120; `body` opcional de hasta 300), con la etiqueta `giro180-pomodoro` y la dirección `./#/estudio/cronometro`. Con una lista vacía solo cancela (sirve para cualquier sesión, aunque ya haya terminado); con avisos exige que la sesión exista y siga en curso. No toca los ya enviados, los de otras sesiones ni los de tipo `prueba`. Devuelve cuántos quedaron programados. Cómo aplicarla: exportar respaldo → ejecutar `029_push_pomodoro.sql` → ejecutar `030_test_rls_push_pomodoro.sql` (con tu User UID y sin sesión de estudio en curso) → volver a pegar `supabase/functions/enviar-push/index.ts` en la función y hacer Deploy → subir la app.
