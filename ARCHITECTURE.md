# Arquitectura de Giro 180

## Piezas
- **Frontend:** HTML + CSS + JavaScript con módulos ES nativos. Sin framework ni compilación.
- **Hosting:** GitHub Pages (repo público). Los datos NO están en el repo.
- **Backend:** Supabase (PostgreSQL + Auth). Plan gratuito + exportaciones periódicas.
- **PWA:** manifest + Service Worker (red primero, copia local como respaldo).
- **Única dependencia externa:** `@supabase/supabase-js` (versión fijada, desde jsDelivr).

## Seguridad
- Login con correo y contraseña; registros nuevos desactivados en Supabase.
- RLS en todas las tablas: `user_id = auth.uid()`. El rol anónimo no tiene acceso.
- En el frontend solo vive la **publishable key** (pública por diseño). Nunca la secret / service_role.
- El Service Worker no cachea llamadas a Supabase.

## Estructura
- `js/main.js` arranque · `js/auth.js` sesión · `js/supabase.js` cliente · `js/router.js` navegación por hash
- `js/core/` lógica pura sin pantalla: fechas, **estados (regla de los 4 estados)**, **informes** (períodos, comparación y textos Markdown), constantes, helper DOM, **gym** (nombres, objetivos series × reps, parser e importador de rutinas, coincidencias entre ejercicios), **sueno** (registros de noche y siesta, horas de Argentina, resumen por día), **cuerpo** (pasos y tendencias de peso y cintura), **entrenos** (series, totales, volumen, última vez, resumen semanal, progresión, hábito «Entrenar»). Con pruebas en `tests/`.
- `js/views/` pantallas generales (login, estructura) · `js/modules/<modulo>/` cada módulo
- `js/modules/compartido/medidas.js` (peso y cintura, compartido Gym/Nutri), `js/modules/gym/`: `index.js` (pestañas), `pasos.js`, `cuerpo.js`, `entrenar.js`, `historial.js`, `rutinas.js`, `ejercicios.js`, `importar.js`, `datos.js` (consultas a Supabase), `ui.js`. Mismo patrón que Central: `render(cont, ctx)`, token anti-respuestas viejas, error con Reintentar.
- `sql/` migraciones numeradas, se ejecutan a mano en Supabase

## Decisiones
- Navegación por hash (`#/gym`) porque GitHub Pages no tiene rutas de servidor.
- Email + contraseña (no magic link): la sesión de la app instalada en iPhone es independiente de Safari.
- Registrar datos requiere conexión (cola offline: mejora futura).

- Gym: rutinas y ejercicios se archivan, no se borran. El importador nunca une ejercicios solo por parecerse en nombre más de lo seguro: exacto o error de tipeo → se une y se marca; «uno contiene al otro» → solo se sugiere.

## Reglas de código
- Todo texto de usuario se muestra con `h()` (textContent), nunca con innerHTML.
- La decisión "cumplido / incumplido / no registrado / sin actividad" vive solo en `js/core/estados.js`.
- Las fechas son texto AAAA-MM-DD en hora de Argentina; no se usa `new Date()` para fechas de registro.

## Registro de entrenamientos (Gym)
- Un entrenamiento se guarda siempre con la función SQL `guardar_entrenamiento` (una transacción: sesión + series + hábito). La pantalla nunca escribe series una por una.
- Cada serie guarda una foto del objetivo; al editar un día guardado se conserva esa foto (`bloquesIniciales`), y el nombre de la rutina de la sesión tampoco se reescribe.
- El volumen suma solo series con peso. Las series sin peso se cuentan aparte.
- Las consultas de series se hacen por tandas de 25 sesiones y fallan si una tanda llega a 1000 filas (límite del servidor), en lugar de mostrar datos cortados.

## Pasos y evolución corporal (Gym)
- Los pasos son un hábito de cantidad: su estado lo decide `estados.js`; la pantalla no tiene reglas propias de cumplimiento.
- Peso y cintura viven en `body_measurements` (una fila por día). Nutri debe usar `js/modules/compartido/medidas.js`, no duplicar el acceso.
- Una tendencia sin datos suficientes devuelve `null` (se muestra «sin base de comparación»); nunca 0.

## Nutri (hito 3-4a)
- `js/core/nutri.js` (lógica pura): validación de comidas y proteína, totales (solo suma lo cargado; sin nada cargado el total es null), decisiones de sincronización y de cierre, resumen de período. `tests/nutri.test.mjs`.
- `js/modules/nutri/`: `index.js` (pestañas Hoy e Historial), `hoy.js`, `historial.js`, `datos.js` (tabla `meals`; falla si una consulta llega a 1000 filas), `ui.js`. `js/modules/compartido/habitos.js`: hábitos y registros para módulos que no son Central.
- Estados: siguen decidiéndose en `estados.js`. «Sin completar» es solo una etiqueta de pantalla para un día con comidas y sin registro (para `estados.js` es «no registrado»). `habit_logs.note` distingue el cumplido automático (`auto-proteina`, la app lo recalcula) de una decisión manual (cierre u otro registro: la app no lo toca).
- Proteína y agua son los dos hábitos de cantidad de Nutri: la búsqueda del hábito de proteína es estricta por nombre («prote») para no confundirlos.

## Agua, botellas y Cuerpo en Nutri (hito 3-4b)
- `js/core/agua.js` (lógica pura): unidades (L/ml), validación, total del día, sincronización y cierre (misma regla que la proteína), resumen. `tests/agua.test.mjs`.
- `js/modules/nutri/`: `agua.js` (tomas), `botellas.js` (recipientes), `historial.js` (proteína + agua), `datos.js` (tablas `water_containers` y `water_intakes`). La pestaña Cuerpo reutiliza `js/modules/gym/cuerpo.js`.
- El total de agua del día es la suma de `water_intakes`; la meta es un hábito de cantidad (Nutri, nombre con «Agua»). `habit_logs.note`: `auto-agua` = cumplido automático (recalculable); `cierre-dia` = cierre manual (no se toca). Cada hábito reconoce solo su propia marca automática: el cumplido de proteína no se confunde con el de agua.
- Las pantallas de Agua ignoran toques repetidos mientras una operación está en curso (evita tomas duplicadas).

## Informes con datos de Gym y Nutri (hito 3-5a)
- `js/core/areas.js` (lógica pura): calcula los datos reales de la semana (sesiones, series, volumen, progresión por ejercicio, pasos, peso y cintura, proteína y agua) y arma los fragmentos de texto. `informes.js` los recibe como `areas` / `datosAreas` opcionales; sin ellos los textos son idénticos a los de antes. Los estados de los hábitos siguen decidiéndose en `estados.js`.
- La pantalla `central/informes.js` carga los datos extra EN PARALELO y de forma opcional (`Promise.allSettled`): si una parte no se puede leer queda en null, el informe lo dice y el resto sigue. Lee desde `modules/gym/datos.js`, `modules/nutri/datos.js` y `modules/compartido/medidas.js` (Central depende de esos módulos solo para lectura).
- El INFORME GENERAL sigue limitado a 15 líneas por `limitarLineas`, pero además los datos nuevos van dentro de las líneas existentes, así que el límite no recorta contenido.

## Panel con Gym y Nutri (hito 3-5b)
- `indicadoresPanel` y `textoPanel` (en `js/core/areas.js`, lógica pura) calculan y redactan la tarjeta «Gym y Nutri» del Panel. `central/panel.js` lee entrenamientos de la semana, comidas de hoy y tomas de hoy de forma OPCIONAL (`Promise.allSettled`): una lectura que falla deja esa métrica en «—» y no bloquea el panel.
- Entrenos = cantidad de entrenamientos registrados de lunes a hoy; el hábito Entrenar solo aporta la nota «X de Y días programados cumplidos».

## Base de alimentos (ampliación 3-6a)
- `js/core/alimentos.js` (lógica pura): `MACROS` (calorías, carbohidratos, proteínas, grasas y su columna en alimentos y en comidas), validación de alimentos y porciones, `macrosDeCantidad` (valor por 100 × cantidad / 100), búsqueda sin tildes. `tests/alimentos.test.mjs`.
- `js/modules/nutri/alimentos.js` (pestaña) y funciones nuevas en `nutri/datos.js` (tablas `foods` y `food_portions`; fallan si una consulta llega a 1000 filas).
- Las comidas (`meals`) guardan una FOTO de lo que se comió (`food_name`, `amount` y las macros calculadas): cambiar o borrar un alimento no altera el historial. NULL = sin dato, nunca 0.

## Comidas con alimentos y macros (ampliación 3-6b)
- La pantalla `nutri/hoy.js` carga los alimentos y porciones de forma OPCIONAL (`Promise.allSettled`): si no se pueden leer, Hoy abre en modo «A mano». Las decisiones viven en `core/alimentos.js` (lógica pura): `calcularCantidad` (cantidad en g/ml o en porciones → cantidad total y macros, con los límites que acepta la base), `comidaDeAlimento` (arma la comida con su foto), `reescalarComida` (cambiar la cantidad recalcula proporcionalmente desde lo guardado, no desde el alimento actual), `totalesMacros` (solo suma lo cargado; sin dato es null).
- La proteína del día sigue saliendo de `protein_g` de las comidas, así que la meta, el cierre y el cumplido automático de `core/nutri.js` funcionan igual con comidas de alimentos o a mano.
- Reglas de coherencia: un solo envío a la vez por pantalla (`ocupado`), NULL ≠ 0, y las comidas guardan una foto (nombre, cantidad y macros) para que cambiar un alimento no altere el historial.

## Objetivos con máximo y estado «excedido» (ampliación 3-6c1)
- `estados.js` sigue siendo el único lugar donde se decide qué significa cada día; ahora con un quinto estado: `excedido` (registro con `status = 'exceeded'`). Cuenta como registrado, NO como no cumplido y queda fuera del porcentaje: `pct = cumplidos / (cumplidos + incumplidos)` y `cobertura` incluye los excedidos.
- `evaluar(version, valor)`: sin `target_max` es idéntico al de siempre; con máximo da `exceeded` si lo superás. `tipoObjetivo` y `textoObjetivo` describen el objetivo («120 g o más», «como máximo 2000 kcal», «entre 1500 y 2000 kcal»).
- `combinar` suma `excedidos` y tolera resúmenes viejos sin ese campo. Los consumidores (Central Hoy / Semana / Panel / Hábitos, Informes, Nutri) muestran el excedido aparte; lo que antes calculaba `programados - cumplidos - incumplidos` ahora usa los contadores del resumen.
- Central → Hábitos conserva y permite editar el máximo: `nuevaVersion` solo copia lo que trae el formulario, así que `target_max` se envía siempre (null si no hay).
- La migración 009 solo agrega: columna opcional y un valor más permitido en `status`.

## Objetivos de macros y cierre del día (ampliación 3-6c2)
- `js/core/macros.js` (lógica pura): configuración del objetivo (`validarObjetivo`, `objetivoDeVersion`, `planObjetivo`), estado del día (`estadoVivo`, `estadoMacro`, `notaMacro`), cumplido/excedido automáticos (`decidirSincronizacionMacro`) y cierre (`decidirCierreMacros`, `logsParaReabrir`). Quien decide cumplido / incumplido / excedido sigue siendo `estados.js` (`evaluar`); `macros.js` decide cuándo escribir un registro. Reemplaza a `decidirSincronizacion` y `decidirCierre` de `nutri.js`.
- Cada macro con objetivo es un hábito de cantidad del módulo Nutri (reconocido por nombre: calor/kcal, carbo/hidrat, prote, grasa/lípid; estricto, sin adivinar). `planObjetivo` aplica las mismas reglas de versionado que Central y reutiliza `central/datos.js` (`crearHabito`, `corregirHabito`, `nuevaVersion`, `cerrarHabito`, `contarLogs`). Al reactivar una macro cerrada se crea la versión en la MISMA serie, para no dejar dos hábitos de la misma macro.
- Marcas en `habit_logs.note`: `auto-calorias`, `auto-carbohidratos`, `auto-proteina`, `auto-grasas` (automáticas, se recalculan) y `cierre-dia` (cierre manual, no se toca solo). En un objetivo «como máximo» no se escribe «cumplido» automático: lo decide el cierre.
- `nutri/objetivos.js` (pestaña) y `nutri/hoy.js` (filas de macros, un solo «Cerrar el día», «Reabrir el día»). Historial, Informes y Panel de Nutri todavía leen solo la proteína (`estadoProteina`, `resumenProteina`): pasan a las 4 macros en el 3-6c3.

## Historial, Informes y Panel con las 4 macros (ampliación 3-6c3)
- `resumenMacroPeriodo` (`core/macros.js`) calcula, para una macro y un período, el promedio (solo días con dato), el día más alto, los días con datos a medias, los días sin cerrar y los estados (`resumenSerie`, que ya incluye los excedidos). `totalesMacrosPorDia` (`core/alimentos.js`) agrupa las comidas por día. Los usan `nutri/historial.js` y `core/areas.js` (informes).
- `core/areas.js`: `nutriArea` devuelve las 4 macros (objetivo, resumen actual y promedio anterior) y el agua; `indicadoresPanel` / `textoPanel` arman el Panel con `estadoMacro` y `notaMacro`, los mismos que usa Nutri → Hoy.
- Regla de los informes: una macro sin objetivo y sin datos no aparece; sin objetivo pero con datos muestra solo promedio y día más alto (nunca un estado); un día excedido se cuenta aparte y no baja el porcentaje.
- `core/nutri.js` quedó reducido a los tipos de comida, `validarProteina` y `NOTA_CIERRE`: las funciones de proteína que reemplazaron las macros se retiraron.

## Vida → Sueño (hito 4-1a)
- `js/core/sueno.js` (lógica pura, con pruebas): conversión entre hora de Argentina (UTC-3 fija, sin horario de verano) e instantes ISO por aritmética (se ve igual en cualquier navegador), duraciones, `validarSesion` (futuro, orden, 24 h, nota, superposición), `decidirInicio` / `decidirFin` (botones «Me acuesto» / «Me levanté» con la hora de «ahora», que se pasa como texto para poder probar), `resumenDia` (suma noche y siestas de los registros que terminaron ese día). Un día sin registros devuelve null, nunca 0. El agrupado por día y el texto de resumen para el Historial se agregan en el 4-2.
- `js/modules/vida/`: `index.js` (pestañas Sueño, Historial, Sociales, Personas y Avisos), `datos.js` (tabla `sleep_sessions`; falla si una consulta llega a 1000 filas; `cerrarSesion` solo cierra si sigue en curso) y `sueno.js` (pantalla: tarjeta «ahora», formulario a mano, resumen del día y lista).
- Un registro cuenta para el día en que terminó. La pantalla lee por rango de `ended_at` usando los límites del día de Argentina (`limitesDelDia`) y el registro en curso aparte. La no-superposición se valida en el cliente (no hay restricción en la base); el máximo de 24 h y el «un solo registro en curso» sí los garantiza la base.
- Escrituras de a una por vez (bandera `ocupado`). `traducirError` (en `core/gym.js`) traduce `sleep_sessions_abierta_uq` y `sleep_sessions_fin_ck`.
- Límites conocidos de la plataforma (relevantes para los próximos hitos): en iPhone las notificaciones web solo funcionan con la app instalada en la pantalla de inicio, no tienen botones dentro de la notificación y un aviso con el celular bloqueado (pomodoro) requiere un servidor que envíe notificaciones push.

## Avisos: prueba de notificaciones (hito 4-1b)
- `sw.js` suma `notificationclick` (aditivo). La hora del toque se toma en la primera línea del manejador. Se guarda en IndexedDB «giro180-avisos» (almacén `toques`, clave autoincremental); `core/avisos.js` (`DB_AVISOS`) y `sw.js` repiten ese nombre y una prueba verifica que coincidan. Después avisa por `postMessage` a las ventanas abiertas (`{tipo: 'toque-aviso', iso, tag, accion, datos, guardado}`) y las enfoca; sin ventanas abre la dirección del aviso (`datos.url`, solo si empieza con `./#/`). Si no pudo guardar y no hay ventana, la hora viaja en `?toque=`.
- `js/core/avisos.js` (puro, con pruebas): `diagnosticar`, `puedePedirPermiso`, `armarAvisoPrueba`, `resumenToques`. `js/modules/vida/toques.js` lee y borra los toques; `js/modules/vida/avisos.js` es la pantalla (único oyente de `message` por pantalla, se quita al volver a dibujarla o cuando la pantalla ya no está en el documento).
- Los avisos se muestran con `registration.showNotification` (no con `new Notification`, que iOS no permite). `requireInteraction` y los botones dentro del aviso no los honra iOS: no se depende de ellos.
- `tests/sw_avisos.test.mjs` ejecuta el `sw.js` real con `node:vm`; para IndexedDB usa `tests/ayuda_idb.mjs`.

## Aviso del sueño (hito 4-1c)
- Flujo: «Me acuesto» crea el registro en curso y, si hay permiso, muestra el aviso (`mostrarAvisoSueno`, tag `giro180-sueno`, `data.sesionId` = id del registro). Al tocarlo, `sw.js` (sin cambios) guarda `{iso, tag, datos}` en IndexedDB y abre `#/vida/sueno`. La pantalla de Sueño, en cada lectura (al abrirla, al volver a la app, al llegar el mensaje del Service Worker o al cambiar de día), lee la cola, filtra los toques del sueño y decide con `decidirFinConToque` (puro, con pruebas): cerrar con la hora del toque, descartar o pedir corrección. Solo después de guardar en Supabase se borra el toque de la cola; si guardar falla, queda para reintentar.
- Las lecturas de la pantalla van **de a una** (cola de promesas): volver a la app y el mensaje del Service Worker llegan casi juntos y sin esto el mismo toque se procesaría dos veces. Con un formulario abierto no se recarga. Los oyentes (`visibilitychange` y `message`) se quitan al volver a dibujar la pantalla o cuando la pantalla ya no está en el documento.
- El aviso se cierra (`cerrarAvisoSueno`) en cada lectura si ya no hay registro en curso. `aviso_sueno.js` nunca lanza: devuelve `mostrado | sin-permiso | no-disponible | error`.
- Resultado de la prueba de viabilidad (iPhone, iOS 26.5): el aviso mostrado con la app abierta y el toque funcionan; un temporizador de la página **no corre con el celular bloqueado**. Regla para lo que sigue: nada de lo que dependa de la hora puede basarse en `setTimeout`/`setInterval` (los cronómetros del estudio deben calcular con la hora de inicio guardada) y un aviso con el celular bloqueado requiere push desde un servidor.

## Vida → Sueño: despertar y horas efectivas (hito 4-2a)
- Modelo: `sleep_sessions` suma `woke_at`, `latency_min`, `awakenings` y `awake_min` (todo opcional, solo noches; migración 013). Estados de una noche: **durmiendo** (en curso, sin `woke_at`) → **despierto en la cama** (en curso, con `woke_at`) → **cerrada** (con `ended_at`). La base garantiza el orden (acostarte < despertar ≤ levantarte) y que las siestas no llevan estos datos; la app valida lo demás (los minutos despierto contra el tiempo que corresponda, y «0 despertares con minutos despierto»).
- `js/core/sueno.js` (puro, con pruebas): `tiempoDormido` (en cama, efectivas, `estimado` y `avisos` que explican qué falta), `decidirDespertar`, `decidirFin` (ahora no deja levantarse antes de despertarse), `decidirToqueSueno` (según el estado del registro en curso: noche sin despertar → `despertar`; noche despierta o siesta → `cerrar`; `ignorar` y `corregir` como antes), `mensajeCierre`, `detalleNoche`, `resumenDia` con `efectivos_min`, `despertares`, `despierto_min` y `conciliacion_min` (null si no se cargó nada; suma de lo cargado si hay datos).
- Las **horas efectivas** se definen en una sola función (`tiempoDormido`) para que el cálculo no se repita: la alerta de sueño insuficiente del 4-3 (`sleep_min_hours`) y los informes deben usarla y respetar `estimado` (decisión pendiente para el 4-3: si una noche estimada cuenta o no para la alerta).
- La conciliación se guarda pero no entra en ninguna cuenta (decisión del usuario).
- `vida/sueno.js`: el aviso tiene dos fases (el mismo `tag` lo reemplaza): al procesar un toque de despertar la pantalla muestra el aviso «Despierto desde …». Los toques se procesan de a uno en orden, y la idempotencia del despertar se apoya en que dos toques distintos nunca tienen la misma hora al milisegundo.

## Vida → Historial de sueño (hito 4-2b)
- `js/core/sueno.js` (puro, con pruebas en `tests/sueno_historial.test.mjs`): `resumenPeriodo(sesiones, hasta, dias)` arma los últimos N días con `resumenDia` (cada día como en la pantalla de Sueño: un registro cuenta para el día en que terminó) y calcula los promedios solo sobre los días con dato, con «n de total». Las horas efectivas incluyen las noches estimadas y devuelven cuántas son (`estimadas`). La hora de acostarte promedia las horas antes de las 12:00 como del día siguiente. `lineasDia` arma el texto de cada día; `horaDeMinutos` y `formatoPromedio` son ayudas de formato; `PERIODOS` = 7, 14, 30 y `PERIODO_DEFECTO` = 14.
- `js/modules/vida/historial.js` (pantalla, solo lectura): una lectura de `sleep_sessions` (`sesionesQueTerminaronEntre`) con token contra respuestas viejas y error con Reintentar. El período elegido se guarda en una variable del módulo (vale mientras la página siga abierta).
- «Abrir» un día: `vida/index.js` pasa a cada pestaña un tercer argumento `extra` (`abrirDia`, y `fecha` / `volver` para Sueño). `renderSueno(cont, ctx, extra)` abre en `extra.fecha` y, si hay `extra.volver`, muestra «‹ Volver al historial»; corregir y borrar siguen viviendo solo en Sueño.

## Vida → Sociales (hito 4-2c)
- `js/core/sociales.js` (puro, con pruebas en `tests/sociales.test.mjs`): validación de tipos (`validarTipo`, nombre único sin distinguir mayúsculas ni espacios de los bordes, como el índice de la base) y de acciones (`validarAccion`, que conserva la foto del nombre del tipo al corregir y no acepta tipos archivados nuevos, fechas futuras ni duraciones fuera de 1 a 1440), `decidirRapida` (el registro de un toque), `resumenDia` y `resumenSemana` (lunes a domingo; los minutos suman solo las acciones con duración y son null si ninguna la tiene), `limitesSemana` y los textos (`lineasAccion`, `textoResumen`, `mensajeRapida`). Reutiliza de `core/sueno.js` las ayudas de hora de Argentina (`localAInstante`, `fechaDeInstante`, `horaTexto`, `limitesDelDia`, `formatoDuracion`).
- `js/modules/vida/datos_sociales.js`: acceso a `social_types` y `social_actions`; falla si una consulta llega a 1000 filas; las escrituras sobre una fila que ya no existe (borrada desde otro dispositivo) avisan en lugar de fallar con un error raro.
- `js/modules/vida/sociales.js` (pantalla): lee tipos y la semana de la fecha elegida en cada carga (token contra respuestas viejas, error con Reintentar), escribe de a una por vez (bandera `ocupado`) y guarda lo que se escribe en los formularios al redibujar. No registra oyentes ni relojes.
- La foto del nombre del tipo (`social_actions.type_name`) es lo que muestran la lista y los resúmenes; el tipo (`type_id`) existe para poder archivar sin romper nada. Renombrar un tipo no toca las acciones.

## Vida → Personas y grupos (hito 4-2d)
- `js/core/personas.js` (puro, con pruebas en `tests/personas.test.mjs`): `validarNombre` (persona o grupo; único sin distinguir mayúsculas ni espacios de los bordes, como los índices), selección de «Con quién» (`integrantesActivos`, `elegirGrupo`, `alternarPersona`), meses en hora de Argentina (`sumarMeses`, `limitesMes`, `etiquetaMes`) y `conteoMensual` (por persona «a solas» / «con más gente», por grupo, texto libre aparte; cantidad 0 = sin dato) con sus textos. `js/core/sociales.js` suma a `validarAccion` el grupo y las personas (un archivado solo se acepta si ya estaba en la acción) y a `lineasAccion` y `formularioDeAccion` los muestran.
- `js/modules/vida/datos_sociales.js`: acceso a `social_people`, `social_groups`, `social_group_members` y `social_action_people` (lecturas que fallan si llegan a 1000 filas; `personasDeAcciones` lee por tandas de 50 ids) y `guardarAccion`, que llama a la función SQL `guardar_accion_social` (la acción y sus personas, atómico).
- `js/modules/vida/personas.js` (pantalla de la pestaña «Personas»): personas, grupos e integrantes; un toque = una escritura (bandera `ocupado`), token contra respuestas viejas, error con Reintentar, borradores que sobreviven al redibujado. Sin oyentes ni relojes.
- `js/modules/vida/sociales.js` (pantalla): lee personas y grupos como lectura OPCIONAL (`Promise.allSettled`; si fallan, `datos.pg.ok` es false y la pantalla guarda con las funciones del 4-2c). La sección «Con quién» del formulario se redibuja sola (el resto del formulario no se toca). El conteo mensual es una tarjeta aparte con su propio token y su propio error: se vuelve a leer al abrir y después de cada escritura, no al cambiar de día.
- La foto manda: lo que se muestra en la lista y en el conteo es `social_actions.group_name` y `social_action_people.person_name`; las listas actuales (`social_people`, `social_groups`) solo sirven para elegir. Renombrar o archivar no toca las acciones.

## Vida → Alerta de sueño y Vida en informes (hito 4-3)
- `js/core/alerta_sueno.js` (puro, con pruebas en `tests/alerta_sueno.test.mjs`): `clasificarNoche` (justificada · sin dato · baja · ok · no concluyente), `evaluarAlerta` (racha de noches bajas seguidas; hoy sin dato no corta, ayer sin dato sí; las justificadas ni cortan ni suman y se cuentan aparte), `validarExcepcion`, `parametrosAlerta`, `etiquetaNoche` y los textos (`lineaAlerta`, `lineasEstadoAlerta`, `notasPanelSueno`). Usa `resumenDia` y por lo tanto `tiempoDormido`: no hay un segundo cálculo de horas efectivas.
- `js/core/vida_areas.js` (puro, `tests/vida_areas.test.mjs`): `vidaArea` (sueño y acciones sociales por período y período anterior), `lineasVida`, `fragmentosVida`, `comparacionVida` y `lineasDiaVida`. `areas.js` lo enchufa como un área más (`areas.vida`; `datos.sueno` = { sesiones, excepciones, ajustes } y `datos.sociales` = { acciones }, cada uno null si no se pudo leer) y `informes.js` lo incluye en la nota del especialista de Vida.
- `js/modules/vida/datos_excepciones.js` (lecturas con tope de 1000 filas) y `js/modules/compartido/alerta_sueno.js` (`leerAlerta`: ajustes + registros de 90 días + noches justificadas, y la evaluación; lo usan Sueño, Historial, Panel e informes).
- `js/modules/vida/alerta.js`: componente de Sueño con su propia carga, token, error con Reintentar y avisos que solo existen mientras hay algo que decir; `sueno.js` lo lee DESPUÉS de su propia carga y lo refresca cuando cambian los registros. Historial y Panel leen la alerta como lectura OPCIONAL (`Promise.allSettled`).
- Panel: la tarjeta «Sueño» se pasa como lista (nunca `null` suelto a `replaceChildren`).

## Estudio → Materias (hito 4-4)
- `js/core/estudio.js` (puro, `tests/estudio.test.mjs`): `ordenarNatural`, `validarNombreEstudio` (hermanos, no toda la lista), `filtrarArchivados` (lo archivado y todo lo que cuelga de un archivado), `resumenMateria`/`textoResumenMateria`, `parsearTemario` (líneas → temas con subtemas, errores y avisos), `compararTemario` (vista previa con las mismas reglas que la función SQL) y `textoResultadoTemario`.
- `js/modules/estudio/`: `index.js` (pestañas; hoy solo «Materias», una dirección como `#/estudio/materias` la abre), `datos.js` (lecturas con tope de 1000 filas que falla en vez de mostrar datos cortados; `guardarTemario` llama a la función SQL) y `materias.js` (pantalla: lista → detalle de una materia, todo en un solo componente con token anti-respuestas viejas, bandera `ocupado`, error con Reintentar y borradores que sobreviven a un redibujado).
- La pantalla lee las tres tablas de una vez (son pocas filas). Si una escritura falla con «ya no existe» (otro dispositivo), vuelve a leer para mostrar lo real; con otros errores (por ejemplo sin conexión) conserva la pantalla y lo escrito.
- La vista previa se calcula al tocar «Vista previa» y se recalcula con los datos vigentes al redibujar; «Cargar temario» exige que el texto no haya cambiado desde la vista previa. El que decide de verdad es la función SQL (puede haber cambiado algo en otro dispositivo): por eso el resultado se informa con SUS conteos.

## Estudio → Cronómetro (hito 4-5)
- `js/core/cronometro.js` (puro, `tests/cronometro.test.mjs`): `tiemposSesion` (neto, bruto, pausas y descansos; una sesión en curso sin «ahora» da null), `decidirInicio`, `decidirCambio` (pausa, descanso, seguir y cambiar de tema), `decidirTerminar` (con hora a mano para sesiones vencidas), `decidirToqueEstudio` (cerrar, ignorar o pedir hora real), `validarSesionManual`, `validarCorreccion`, `resumenDiaEstudio` (sesiones que terminaron ese día; sin sesiones todo es null) y `lineasTramos`. Las mismas reglas que las funciones SQL: el que decide de verdad es la base, pero la app valida antes para dar mensajes claros.
- `js/core/avisos.js`: `TAG_ESTUDIO`, `URL_ESTUDIO` (`./#/estudio/cronometro`), `armarAvisoEstudio` (el título cambia con el tramo; el id de la sesión viaja en el aviso para no cerrar otra por error) y `textoAvisoEstudio`. `sw.js` no cambió: ya guardaba cualquier toque con su etiqueta y su dirección.
- `js/modules/estudio/`: `datos_sesiones.js` (lecturas con tope y llamadas a las cinco funciones), `aviso_estudio.js` (mostrar y cerrar el aviso; nunca lanza) y `cronometro.js` (pantalla). La pantalla procesa los toques de estudio al abrir y al volver a la app, **de a uno por vez** (cola), sin descartar un toque si no se pudo guardar. El reloj es un solo `setInterval` que se suelta al redibujar, al cambiar de pestaña (`index.js` llama a `detener` de la pestaña que se deja) y cuando el elemento ya no está en la página.
- Pestañas de Estudio: Cronómetro (por defecto) y Materias; `#/estudio/materias` abre la segunda directo.

## Estudio → Pomodoro (hito 4-6)
- `js/core/pomodoro.js` (puro, `tests/pomodoro.test.mjs`): `planValido`/`planDeConfig`/`planDeSesion`, `validarConfigPomodoro` (mismos rangos y mensajes que `guardar_config_pomodoro`), `estadoPomodoro` (fase, número, ciclo, lo estudiado y lo que falta, calculado SOLO con los tramos y la hora «ahora»), `transicionesPendientes` (los cambios del modo automático que ya tendrían que haber pasado, cada uno con su hora exacta de plan; simula tramo a tramo y se corta a las 12 horas de la sesión), `avisoFaseManual`, `textoFase`, `mensajePaso`.
- `js/modules/estudio/datos_sesiones.js`: `leerConfigPomodoro`, `guardarConfigPomodoro`, `iniciarPomodoro`. `js/modules/estudio/cronometro.js` aplica los pasos pendientes al leer (`aplicarTransiciones`, dentro de la cola de lecturas, de a uno y cortando en el primer error); el reloj de la pantalla solo muestra: cuando ve la fase cumplida pide una relectura (automático, con un mínimo de 10 segundos entre intentos) o avisa una vez con sonido (manual).
- Sin temporizadores como fuente de verdad: si el celular se bloquea o la app se cierra, al volver se recalcula todo desde las horas guardadas. El sonido y la vibración son «mejor esfuerzo» y solo con la app abierta.

## Avisos push (hito 4-6b-1)
- **Quién hace qué.** La app solo registra el dispositivo (`js/modules/vida/push.js`: pide el permiso, `pushManager.subscribe` con la clave pública de `js/push_config.js` y guarda la suscripción con `guardar_suscripcion_push`) y pide avisos (`programar_push_prueba`, y desde el 4-6b-2 los del pomodoro, que se crean y se borran como filas de `push_jobs`). **Mandar** el aviso es del servidor: una tarea de `pg_cron` (cada minuto, solo si hay avisos vencidos) llama por `pg_net` a la Edge Function `enviar-push`, que lee `push_jobs` y `push_subscriptions` con la clave de servicio y manda Web Push con la clave VAPID privada. Ninguna de las dos claves privadas está en la app ni en el repositorio (`tests/enviar_push.test.mjs` lo comprueba).
- `js/core/push.js` (puro, `tests/push.test.mjs`): validar la clave pública (65 bytes que empiezan con 4) y la suscripción, nombre del dispositivo, `estadoPush` (sin clave, no disponible —en iPhone sin instalar—, denegado, inactivo, activo, desincronizado) y textos.
- `supabase/functions/enviar-push/index.ts`: `procesar` (decide qué hacer: caducar, reclamar, mandar, borrar suscripciones muertas, reintentar) no depende de Deno ni de la red y se prueba con dependencias simuladas; el servidor (`Deno.serve`) revisa el secreto `x-cron-secret` antes de hacer nada y solo arranca dentro de Supabase.
- `sw.js`: el evento `push` siempre muestra un aviso (iOS lo exige) con la etiqueta, el texto y una dirección de la app (`data: { tipo: 'push', url }`); `notificationclick` de un aviso push solo abre la app y NO guarda un toque (a diferencia de los avisos de sueño y de estudio, cuyo toque registra una hora).
- El aviso push del pomodoro (4-6b-2) no sustituye al cálculo local: la app sigue calculando la fase con las horas guardadas; el push solo avisa.

## Avisos push del pomodoro (hito 4-6b-2)
- `js/core/pomodoro_push.js` (puro, `tests/pomodoro_push.test.mjs`): `avisosPomodoro(plan, sesión, tramos, ahora)` proyecta hacia adelante los fines de fase a partir del estado de `estadoPomodoro` (automático: toda la cadena hasta el final o el tope de 12 horas / 24 avisos; manual: solo el próximo; en pausa o con la fase ya cumplida, nada) y `firmaAvisos` identifica un juego de avisos para no repetir pedidos.
- `js/modules/estudio/cronometro.js` → `sincronizarAvisosPush`: corre en cada lectura de la pantalla, después de aplicar los cambios automáticos; cancela los avisos de la sesión anterior si ya no está en curso, y solo habla con el servidor si este dispositivo tiene push activo (`leerEstadoPush`) y la firma cambió. Un error no rompe la pantalla.
- `enviar-push`: antes de reclamar un aviso con sesión, consulta si la sesión sigue en curso (`sesionTerminada`); una sesión terminada o borrada hace que el aviso se descarte con el motivo. Eso cubre el caso en que la app estaba cerrada y no pudo cancelar.
