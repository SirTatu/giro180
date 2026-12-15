# TODO

## Etapa 1 — cerrada
- [x] Repo, Pages, Supabase, RLS probado, login en PC e iPhone

## Etapa 2A — cerrada
- [x] Núcleo, registro diario, hábitos (probado)

## Etapa 2B — Prioridades, objetivos, dashboard — cerrada
- [x] Probada y confirmada por el usuario

## Etapa 2C — Revisión semanal e informes
- [x] 2C-0 Núcleo de informes y pruebas (entregado; solo lógica, sin pantalla)
- [x] 2C-1 Pestaña «Semana»: revisión semanal + comparación (probada y confirmada por el usuario)
- [x] 2C-2 Pestaña «Informes»: seis informes en Markdown, botón copiar, guardar en saved_reports (probada y confirmada por el usuario)
- [x] 2C-3 Exportación JSON/CSV de todos los datos (confirmada por el usuario)

## Etapa 3 — Gym y Nutri (hitos 3-0 a 3-6 confirmados; falta la revisión final de cierre)
- [x] 3-0 Migración SQL 003 (tablas) + prueba de seguridad 004 (ejecutadas y confirmadas por el usuario)
- [x] 3-1 Gym: ejercicios y rutinas + importador (v0.9.0; el usuario continuó al 3-2)
- [x] 3-2 Gym: registrar entrenamiento, historial y progresión (v0.10.0; confirmado por el usuario)
- [x] 3-3 Gym: pasos y evolución corporal (v0.11.0; confirmado por el usuario)
- [x] 3-4 Nutri
  - [x] 3-4a Comidas y proteína por comida + cierre del día (v0.12.0; confirmado por el usuario)
  - [x] 3-4b Agua, botellas y Cuerpo en Nutri (v0.13.0; confirmado por el usuario)
- [x] 3-5 Informes: sumar Gym y Nutri al INFORME GENERAL, indicadores, notas de especialistas y Panel
  - [x] 3-5a Informes con datos reales de Gym y Nutri (v0.14.0; confirmado por el usuario)
  - [x] 3-5b Panel con entrenos de la semana, proteína y agua de hoy (v0.15.0; confirmado por el usuario)
- [x] 3-6 Ampliación de Nutri: base de alimentos y las 4 macros
  - [x] 3-6a Migración 007 + pestaña Alimentos con porciones (v0.16.0; confirmado por el usuario)
  - [x] 3-6b Registrar comidas eligiendo un alimento y gramos o porciones; ver calorías, carbos, proteínas y grasas del día (v0.17.0; confirmado por el usuario)
  - [x] 3-6c Objetivos por macro con rango y estado «excedido» (se dividió en tres)
    - [x] 3-6c1 Migración 009 (máximo en el objetivo y estado «excedido») + `estados.js` + pantallas de Central e Informes (v0.18.0; confirmado por el usuario)
    - [x] 3-6c2 Pestaña Nutri → Objetivos (por macro: «al menos» / «como máximo» / «entre X e Y», versionado) + Hoy con el estado de cada macro, cumplido y excedido automáticos y un solo botón «Cerrar el día» (v0.19.0; confirmado por el usuario)
    - [x] 3-6c3 Historial, Informes (informe y notas) y Panel con las 4 macros y sus excedidos (v0.20.0; confirmado por el usuario)
- [ ] Cierre de la Etapa 3: la revisión final de coherencia (docs, pruebas, `sw.js`, exports sin uso) está hecha en v0.21.0. Falta solo que el usuario borre en GitHub las copias viejas dentro de `js/core/` (README, ARCHITECTURE, CHANGELOG, DATABASE, TODO, sw.js, carpetas tests/ y js/ anidadas).
- Decisiones tomadas / abiertas de la etapa:
  - 3-6: decidido por el usuario: alimentos por 100 g (o 100 ml) + porciones opcionales; los objetivos se configuran en Nutri → Objetivos (los hábitos quedan por debajo, versionados); un día «excedido» NO cuenta como no cumplido en los porcentajes, solo se marca. Resuelto en el 3-6c1: estado nuevo `exceeded` en `habit_logs` y quinto estado en `estados.js` (migración 009).
  - 3-6c: decidido por el usuario: «excedido» se guarda como estado nuevo y explícito (`exceeded`); en un objetivo «como máximo» el día se marca cumplido recién al cerrar el día (pasarse del máximo marca «excedido» enseguida); un solo botón «Cerrar el día» cierra todas las macros con objetivo y datos (las que no tienen ningún dato quedan sin registrar; pide confirmación si hay comidas sin dato).
  - 3-1: las rutinas NO van escritas en el código (el repo es público); se cargan pegando el texto en la app. Los ejercicios de nombre parecido los decide el usuario en la vista previa.
  - Ejercicio salteado: hoy no deja rastro (no hay filas). Si más adelante se quiere distinguir «salteado» de «no cargado», requiere una migración.
  - 3-4: decidido: la proteína del día se suma de las comidas; sin cierre explícito, por debajo de la meta es «sin completar»; «Cerrar el día» es manual; el agua sigue la misma regla (3-4b).
  - Borrar un entrenamiento NO desmarca el hábito «Entrenar» de ese día (se corrige en Hoy). Evaluar si conviene automatizarlo.

## Etapa 4 — Vida y Estudio (plan aprobado por el usuario)
- [ ] 4-1 Vida: sueño
  - [x] 4-1a Migración 011 + pestaña Vida → Sueño: «Me acuesto» / «Me levanté», noche o siesta, varios registros por día, cargar y corregir a mano, resumen del día (v0.21.0; entregado, pendiente de que el usuario lo pruebe)
  - [x] 4-1b Prueba de viabilidad de notificaciones en el iPhone del usuario (app instalada en la pantalla de inicio, iOS 26.5): pestaña Vida → Avisos y manejador `notificationclick` en `sw.js` (v0.22.0; entregado, **resultado del usuario: aviso visible, permiso y toque (pantalla de bloqueo y app cerrada) funcionan; el aviso con 20 s de espera NO llega con el celular bloqueado; la prueba de que el aviso dure toda la noche quedó sin confirmar, pero el aviso del sueño no depende de eso porque la app siempre tiene su botón «Me levanté»)
  - [x] 4-1c Notificación de sueño definitiva (v0.24.0; entregado, pendiente de que el usuario lo pruebe): al acostarse queda un aviso; al tocarlo se registra la hora exacta del toque; sin conexión queda en la cola y se reintenta
- [ ] 4-2 Vida: despertares, conciliación, horas efectivas, acciones sociales e Historial
  - [x] 4-2a Sueño: «Me desperté» / «Me levanté», horas efectivas, despertares, minutos despierto y conciliación (migración 013, v0.26.0; cerrado y confirmado por el usuario)
  - [x] 4-2b Historial de sueño (v0.27.0; entregado, pendiente de que el usuario lo pruebe; períodos de 7/14/30 días, noches estimadas incluidas y contadas, días que se pueden abrir): últimos días con promedios solo sobre los días con dato (horas efectivas, en cama, despertares, conciliación, hora de acostarte), con las estimadas marcadas
  - [x] 4-2c Acciones sociales (v0.28.0, migración 015; entregado, pendiente de que el usuario ejecute 015 y 016 y lo pruebe): tipos editables, registro rápido «ahora», con quién en texto libre, duración opcional y resumen por día y por semana
  - [x] 4-2d Personas y grupos (v0.29.0, migración 017; entregado, pendiente de que el usuario ejecute 017 y 018 y lo pruebe; detalle aprobado más abajo, para referencia). Pedido original: hito aparte, con su propia migración y prueba de seguridad. Lista de personas del usuario (archivables, no se borran). Grupos armados por el usuario con esas personas (una persona puede estar en varios). Al registrar una acción se elige una o más personas o un grupo; al elegir un grupo se cargan todos sus integrantes y se puede **sacar a una persona solo por esa ocasión** (el grupo no cambia). Cada acción guarda una foto de quiénes fueron y con qué grupo, así que cambiar o renombrar grupos o personas no altera el historial. **Conteo mensual:** con qué grupos y con qué personas se juntó, sumando las veces con cada persona en grupo y en forma individual. Sigue «con quién» en texto libre para quien no esté en la lista. A decidir al diseñarlo: si falta una persona, la juntada cuenta para el grupo pero no para esa persona (propuesta); qué hacer con las acciones del 4-2c que ya tienen «con quién» en texto.
  - Decisiones del usuario (4-2): despertares = cuántos y cuántos minutos despierto; las horas efectivas se miden hasta que se despierta (no hasta que se levanta), por eso hay dos marcas; la conciliación se registra pero no se resta.
  - Dato ya definido en Ajustes: `sleep_min_hours` = «horas efectivas mínimas por noche» y `sleep_alert_days`. La alerta del 4-3 se calcula sobre horas efectivas (`tiempoDormido`), no sobre el tiempo en cama. Decidido en el 4-3: una noche estimada por debajo del mínimo cuenta como baja; estimada en o sobre el mínimo es «no concluyente» (corta la racha).
- [x] 4-3 Alerta de sueño insuficiente sostenido (`sleep_min_hours`, `sleep_alert_days` de `user_settings`) con noches justificadas, y Vida en informes y Panel (v0.30.0, migración 019; entregado, pendiente de que el usuario ejecute 019 y 020 y lo pruebe)
- [x] 4-4 Estudio: materias, temas y subtemas, estado manual del tema y carga de temario pegando texto (v0.31.0, migración 021; entregado, pendiente de que el usuario ejecute 021 y 022 y lo pruebe)
- [x] 4-5 Estudio: cronómetro con pausa y descanso, tiempo bruto y neto, «Cambiar de tema», aviso de inicio que al tocarlo termina la sesión, cargar a mano, corregir y borrar (v0.32.0, migración 023; entregado, pendiente de que el usuario ejecute 023 y 024 y lo pruebe)
- [x] 4-6 Estudio: pomodoro configurable (foco, descanso corto, descanso largo, focos antes del largo; cambio de fase automático o manual; al final del largo terminar o seguir; pausa que congela el foco) (v0.33.0, migración 025; entregado, pendiente de que el usuario ejecute 025 y 026 y lo pruebe). Con el celular bloqueado no suena nada: eso es el 4-6b (notificaciones push, requiere servidor y aprobación aparte)
  - [ ] 4-6b Pomodoro con el celular bloqueado: **confirmado por la prueba del usuario (iPhone, iOS 26.5)** que un aviso programado desde la página NO llega con el celular bloqueado (llega recién al reabrir la app), así que requiere servidor de notificaciones push (VAPID, tabla de suscripciones, función de Supabase y tarea programada); se hace solo si la prueba 4-1b confirma que push funciona en el iPhone
    - [x] 4-6b-1 Infraestructura push y push de prueba (v0.34.0, migración 027; entregado, pendiente de que el usuario siga `supabase/GUIA_PUSH.md` y confirme en el iPhone con el celular bloqueado)
    - [ ] 4-6b-2 Conectar el pomodoro: programar los fines de fase como avisos push (todo el tramo siguiente en automático, solo el próximo en manual), cancelarlos al pausar, cambiar de fase o terminar; solo si el push de prueba llega
- [ ] 4-7 Reportes de tiempo por materia, tema y subtema, exámenes, informes y Panel, y cierre de la etapa
- Decisiones del usuario: varios registros de sueño por día (noche + siestas); cada sesión de estudio pertenece a una materia, con temas y subtemas para repartir el tiempo; el cronómetro y el pomodoro se manejan con notificaciones; tiempo neto (solo lectura/estudio) y bruto (estudio + pausas + descansos); el pomodoro debe sonar con el celular bloqueado (de ahí el 4-6b).
- Límites de plataforma (iPhone): las notificaciones web solo funcionan con la app instalada en la pantalla de inicio; no hay botones dentro de la notificación (solo abre la app); no se puede cambiar el sonido; el modo Concentración puede silenciarlas; los avisos programados llegan con hasta un minuto de diferencia.

## Ideas / pendientes
- Vida → alerta de sueño: las noches justificadas se cargan desde Sueño (el Historial es de solo lectura y no tiene botón «Justificar»); la alerta mira los últimos 90 días como máximo; en el informe de una semana vieja la alerta se evalúa al domingo de esa semana; no hay recordatorio ni aviso push de la alerta (solo se ve en la app y en los informes).
- Vida → Personas: las personas y los grupos no se pueden borrar (solo archivar); no hay fusionar dos personas repetidas; el conteo mensual solo cuenta, no compara con el mes anterior ni entra todavía en los informes; no se puede editar el «con quién» de varias acciones a la vez.
- Objetivos de macros: cada macro tiene sus días programados fijos (todos los días); no hay objetivos distintos por día de la semana
- Agua: su objetivo sigue en Central → Hábitos y su cierre en la pestaña Agua (se podría unificar con el de las macros)
- Hoy: al editar una comida de alimento solo se cambia la cantidad; cambiar de alimento exige borrar y cargar de nuevo (se podría permitir)
- Hoy: recordar los alimentos usados más seguido o los últimos (atajos)
- Alimentos: importar una lista pegando texto (como el importador de rutinas); no precargar nada en el código (el repo es público)
- Panel: sumar los pasos de hoy a la tarjeta Gym y Nutri (si se quiere)
- Repo: limpiar las copias viejas dentro de `js/core/` (README, ARCHITECTURE, CHANGELOG, DATABASE, TODO, sw.js, tests/ y js/ anidados) — no las usa la app
- Agua: no hay orden manual de botellas (van por nombre); no se guarda la hora de cada toma más allá de su fecha de creación
- Nutri → Cuerpo importa la pantalla desde `modules/gym/cuerpo.js`; si crece, moverla a `compartido/`
- Nutri: un día cerrado no se recalcula solo al cambiar comidas (hay que reabrir y cerrar de nuevo)
- Nutri: los hábitos de proteína y de agua se crean a mano en Central → Hábitos (módulo Nutri, tipo cantidad, nombre con «Proteína» / «Agua», unidad g / L); se podrían crear desde las pestañas
- Nutri: el historial lee como máximo 1000 comidas por consulta y avisa si se llega al límite
- Importar / restaurar desde el JSON exportado (hoy la exportación es solo copia de seguridad de lectura)
- Al crear tablas nuevas en cada etapa: sumarlas a `TABLAS_EXPORT` (js/core/exportar.js); la prueba automática avisa si se olvida
- Pasos: crear el hábito de pasos desde la propia pestaña (hoy hay que crearlo en Central → Hábitos)
- Cuerpo: la tendencia se calcula con las mediciones de los últimos 180 días + 14; no hay vista de todo el historial
- Registro de entrenamientos: un solo entrenamiento por día en la pantalla; permitir varios si hace falta
- Orden de los ejercicios al editar un día guardado (la base no guarda el orden): hoy sigue el de la rutina y los extras al final
- Importar rutinas de forma atómica (función SQL) en lugar de rutina por rutina con reversión
- Asignar grupo muscular a varios ejercicios a la vez
- Cola de registro sin conexión (mejora futura)
- Versión atómica de hábitos vía función SQL (hoy son 2 pasos con reversión)
- Sueño: la no-superposición entre registros se valida solo en la app (no hay restricción en la base); si se quisiera blindar, hace falta una restricción de exclusión (requiere la extensión btree_gist)
- `sw.js`: lista `js/config.js` en ARCHIVOS; `cache.addAll` falla entero si un archivo da 404, así que un despliegue sin ese archivo deja el Service Worker sin instalar (hoy no afecta: tu repo lo tiene)
