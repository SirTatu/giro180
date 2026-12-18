// Chequeo ESTRUCTURAL de las migraciones SQL. Ejecutar con:  node --test tests/sql.test.mjs
// OJO: esto NO ejecuta el SQL (no hay PostgreSQL en el entorno de pruebas). Atrapa errores típicos de forma
// estática: paréntesis o $$ desparejos, tablas sin RLS, referencias a tablas inexistentes, firmas de
// funciones que no coinciden con su revoke/grant, y tablas nuevas que la prueba de seguridad no toca.
// La prueba real es ejecutar los scripts en Supabase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../sql/', import.meta.url);
const archivos = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const crudo = Object.fromEntries(archivos.map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]));
const limpio = (sql) => sql.replace(/--[^\n]*/g, '').replace(/'(?:[^']|'')*'/g, "''");
const migraciones = archivos.filter((f) => !/test/i.test(f));
const todoMigraciones = migraciones.map((f) => crudo[f]).join('\n');

test('hay migraciones y scripts de prueba', () => {
  assert.ok(migraciones.length >= 2 && archivos.length > migraciones.length, archivos.join(', '));
});

test('cada archivo: $$ parejos y paréntesis balanceados', () => {
  for (const f of archivos) {
    assert.equal((crudo[f].match(/\$\$/g) ?? []).length % 2, 0, `${f}: cantidad impar de $$`);
    let nivel = 0;
    for (const ch of limpio(crudo[f])) {
      if (ch === '(') nivel++;
      if (ch === ')') nivel--;
      assert.ok(nivel >= 0, `${f}: paréntesis de cierre de más`);
    }
    assert.equal(nivel, 0, `${f}: paréntesis sin cerrar`);
  }
});

const tablasCreadas = [...todoMigraciones.matchAll(/create table(?: if not exists)? public\.(\w+)/gi)].map((m) => m[1]);

test('toda tabla creada tiene RLS (plantilla o alter table explícito)', () => {
  const enPlantilla = new Set();
  for (const m of todoMigraciones.matchAll(/foreach t in array array\[([\s\S]*?)\]/gi)) {
    for (const t of m[1].matchAll(/'(\w+)'/g)) enPlantilla.add(t[1]);
  }
  for (const t of tablasCreadas) {
    const explicita = new RegExp(`alter table public\\.${t} enable row level security`, 'i').test(todoMigraciones);
    assert.ok(enPlantilla.has(t) || explicita, `La tabla «${t}» no tiene RLS`);
  }
});

test('toda referencia (foreign key) apunta a una tabla que existe', () => {
  for (const m of todoMigraciones.matchAll(/references public\.(\w+)\s*\(/gi)) {
    assert.ok(tablasCreadas.includes(m[1]), `referencia a una tabla inexistente: ${m[1]}`);
  }
});

test('toda tabla tiene user_id con default auth.uid() (salvo que sea su clave primaria)', () => {
  for (const m of todoMigraciones.matchAll(/create table(?: if not exists)? public\.(\w+)\s*\(([\s\S]*?)\n\);/gi)) {
    assert.match(m[2], /user_id uuid (?:primary key )?(?:not null )?default auth\.uid\(\)/i, `«${m[1]}» sin user_id con default auth.uid()`);
  }
});

// Parte una lista de parámetros por comas de primer nivel.
const partirParametros = (txt) => {
  const partes = []; let nivel = 0; let actual = '';
  for (const ch of txt) {
    if (ch === '(') nivel++;
    if (ch === ')') nivel--;
    if (ch === ',' && nivel === 0) { partes.push(actual.trim()); actual = ''; } else actual += ch;
  }
  if (actual.trim()) partes.push(actual.trim());
  return partes;
};

test('cada función (no trigger) tiene revoke y grant con la MISMA firma que su create', () => {
  const sql = limpio(todoMigraciones);
  let vistas = 0;
  for (const m of sql.matchAll(/create or replace function public\.(\w+)\s*\(([\s\S]*?)\)\s*returns\s+(\w+)/gi)) {
    const [, nombre, params, retorna] = m;
    if (retorna.toLowerCase() === 'trigger') continue;
    vistas++;
    const tipos = partirParametros(params).map((p) => p.split(/\s+/)[1].toLowerCase());
    const firma = tipos.join(',\\s*');
    const rev = new RegExp(`revoke all on function public\\.${nombre}\\(\\s*${firma}\\s*\\)`, 'i');
    const gra = new RegExp(`grant execute on function public\\.${nombre}\\(\\s*${firma}\\s*\\)\\s+to authenticated`, 'i');
    assert.match(sql, rev, `${nombre}: falta o no coincide el revoke (tipos: ${tipos.join(', ')})`);
    assert.match(sql, gra, `${nombre}: falta o no coincide el grant (tipos: ${tipos.join(', ')})`);
  }
  assert.ok(vistas >= 1, 'no se encontró ninguna función con permisos explícitos');
});

test('los scripts de prueba mantienen el marcador del UID y cubren cada tabla nueva', () => {
  const nueva = crudo['003_gym_nutri.sql'];
  const prueba = crudo['004_test_rls_gym_nutri.sql'];
  assert.match(prueba, /PEGAR-AQUI-TU-USER-UID/);
  for (const m of nueva.matchAll(/create table(?: if not exists)? public\.(\w+)/gi)) {
    assert.match(prueba, new RegExp(`public\\.${m[1]}\\b`), `004 no prueba la tabla ${m[1]}`);
  }
  assert.match(prueba, /guardar_entrenamiento/);
  // No debe quedar ningún "FALLO n" repetido ni salteado
  const nums = [...prueba.matchAll(/'FALLO (\d+):/g)].map((m) => Number(m[1]));
  assert.deepEqual(nums, Array.from({ length: nums.length }, (_, i) => i + 1), 'los números de FALLO deben ser 1..N sin repetir');
});

// Cada migración nueva (005 en adelante) debe traer su script de prueba de seguridad (006, 008, ...): cubre cada tabla
// creada, tiene el marcador del UID (nunca el UID real) y sus mensajes FALLO van de 1 a N sin saltos ni repetidos.
for (const [nueva, prueba] of [['005_agua.sql', '006_test_rls_agua.sql'], ['007_alimentos.sql', '008_test_rls_alimentos.sql'], ['009_excedido.sql', '010_test_rls_excedido.sql'], ['011_sueno.sql', '012_test_rls_sueno.sql'], ['013_sueno_detalle.sql', '014_test_rls_sueno_detalle.sql'], ['015_sociales.sql', '016_test_rls_sociales.sql'], ['017_personas_grupos.sql', '018_test_rls_personas_grupos.sql'], ['019_sueno_excepciones.sql', '020_test_rls_sueno_excepciones.sql'], ['021_estudio_materias.sql', '022_test_rls_estudio_materias.sql'], ['023_estudio_sesiones.sql', '024_test_rls_estudio_sesiones.sql'], ['025_estudio_pomodoro.sql', '026_test_rls_estudio_pomodoro.sql'], ['027_push.sql', '028_test_rls_push.sql'], ['029_push_pomodoro.sql', '030_test_rls_push_pomodoro.sql']]) {
  test(`${nueva}: su prueba ${prueba} cubre cada tabla, usa el marcador del UID y FALLO 1..N`, () => {
    assert.ok(crudo[nueva] && crudo[prueba], 'faltan archivos');
    assert.match(crudo[prueba], /yo uuid := 'PEGAR-AQUI-TU-USER-UID'::uuid;/);
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'::uuid/.test(crudo[prueba]), 'no debe haber un UID real');
    const tablas = [...new Set([...crudo[nueva].matchAll(/(?:create|alter) table(?: if not exists)? public\.(\w+)/gi)].map((m) => m[1]))];   // creadas o modificadas
    assert.ok(tablas.length > 0 || /create or replace function/.test(crudo[nueva]), 'la migración debe crear o modificar tablas, o al menos crear funciones');
    for (const t of tablas) assert.match(crudo[prueba], new RegExp(`public\\.${t}\\b`), `${prueba} no prueba la tabla ${t}`);
    const nums = [...crudo[prueba].matchAll(/'FALLO (\d+):/g)].map((m) => Number(m[1]));
    assert.deepEqual(nums, Array.from({ length: nums.length }, (_, k) => k + 1), 'los números de FALLO deben ser 1..N sin repetir');
  });
}

test('007: no borra ni altera datos existentes (solo crea tablas y agrega columnas opcionales)', () => {
  const sql = crudo['007_alimentos.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bdrop\s+(table|column)\b/i.test(sql), 'no debe borrar tablas ni columnas');
  assert.ok(!/\b(delete\s+from|truncate|update\s+public)\b/i.test(sql), 'no debe borrar ni modificar filas');
  for (const m of sql.matchAll(/alter table public\.meals add column (?:if not exists )?(\w+)([^;]*);/gi)) {
    assert.ok(!/not null/i.test(m[2]), `la columna ${m[1]} no debe ser NOT NULL: las comidas viejas quedarían inválidas`);
  }
});

test('009: solo agrega (columna opcional y un estado más): no borra tablas, columnas ni filas', () => {
  const sql = crudo['009_excedido.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bdrop\s+(table|column)\b/i.test(sql), 'no debe borrar tablas ni columnas');
  assert.ok(!/\b(delete\s+from|truncate|update\s+public)\b/i.test(sql), 'no debe borrar ni modificar filas');
  assert.match(sql, /add column if not exists target_max numeric;/);                    // opcional: sin NOT NULL ni default
  assert.match(sql, /status in \('done','missed','exceeded'\)/);                         // conserva los dos estados de siempre
  assert.ok(!/target_max numeric not null/i.test(sql));
});

test('011: solo crea la tabla de sueño (sin borrar ni tocar nada) y protege la regla de un solo registro en curso', () => {
  const sql = crudo['011_sueno.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bdrop\s+(table|column)\b/i.test(sql), 'no debe borrar tablas ni columnas');
  assert.ok(!/\b(delete\s+from|truncate|update\s+public|alter table public\.(?!sleep_sessions|%I))/i.test(sql), 'no debe borrar ni modificar filas ni otras tablas');
  assert.match(sql, /create unique index if not exists sleep_sessions_abierta_uq on public\.sleep_sessions \(user_id\) where ended_at is null;/);
  assert.match(sql, /constraint sleep_sessions_fin_ck check \(ended_at is null or \(ended_at > started_at and ended_at - started_at <= interval '24 hours'\)\)/);
  assert.match(sql, /kind in \('night','nap'\)/);
});

test('013: solo agrega columnas opcionales y restricciones a sleep_sessions (no borra ni cambia nada existente)', () => {
  const sql = crudo['013_sueno_detalle.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bdrop\s+(table|column)\b/i.test(sql), 'no debe borrar tablas ni columnas');
  assert.ok(!/\b(delete\s+from|truncate|update\s+public|create\s+table|alter table public\.(?!sleep_sessions))/i.test(sql), 'no debe borrar filas, crear tablas ni tocar otras tablas');
  for (const col of ['woke_at', 'latency_min', 'awakenings', 'awake_min']) {
    assert.match(sql, new RegExp(`add column if not exists ${col}\\b`), `falta agregar ${col}`);
  }
  assert.ok(!/add column if not exists \w+ [^,;]*not null/i.test(sql), 'las columnas nuevas no pueden ser NOT NULL: los registros viejos quedarían inválidos');
  assert.match(sql, /latency_min between 0 and 600\b/);
  assert.match(sql, /awakenings between 0 and 50\b/);
  assert.match(sql, /awake_min between 0 and 1440\b/);
  assert.match(sql, /sleep_sessions_despertar_ck[\s\S]*woke_at > started_at and woke_at - started_at <= interval '24 hours' and \(ended_at is null or woke_at <= ended_at\)/);
  assert.match(sql, /sleep_sessions_detalle_noche_ck[\s\S]*kind = 'night' or \(woke_at is null and latency_min is null and awakenings is null and awake_min is null\)/);
  assert.match(sql, /sleep_sessions_despierto_ck[\s\S]*awake_min <= extract\(epoch from \(coalesce\(woke_at, ended_at\) - started_at\)\) \/ 60/);
  // cada restricción se borra antes de crearse: se puede volver a ejecutar
  for (const c of ['despertar', 'detalle_noche', 'despierto']) {
    assert.ok(sql.indexOf(`drop constraint if exists sleep_sessions_${c}_ck`) < sql.indexOf(`add constraint sleep_sessions_${c}_ck`), c);
  }
});

test('015: solo crea las dos tablas sociales (sin borrar ni tocar nada), con los límites y la regla de tipos únicos', () => {
  const sql = crudo['015_sociales.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bdrop\s+(table|column)\b/i.test(sql), 'no debe borrar tablas ni columnas');
  assert.ok(!/\b(delete\s+from|truncate|update\s+public|alter table public\.(?!social_types|social_actions|%I))/i.test(sql), 'no debe borrar ni modificar filas ni otras tablas');
  assert.deepEqual([...sql.matchAll(/create table(?: if not exists)? public\.(\w+)/gi)].map((m) => m[1]), ['social_types', 'social_actions']);
  assert.match(sql, /create unique index if not exists social_types_nombre_uq on public\.social_types \(user_id, lower\(btrim\(name\)\)\);/);
  assert.match(sql, /length\(btrim\(name\)\) between 1 and 60\b/);
  assert.match(sql, /length\(btrim\(type_name\)\) between 1 and 60\b/);
  assert.match(sql, /length\(with_text\) <= 120\b/);
  assert.match(sql, /duration_min between 1 and 1440\b/);
  assert.match(sql, /length\(note\) <= 500\b/);
  assert.match(sql, /type_id uuid not null references public\.social_types\(id\) on delete restrict/);      // un tipo en uso no se borra: se archiva
  assert.match(sql, /happened_at timestamptz not null/);
});

test('017: crea 4 tablas y 2 columnas opcionales, con claves compuestas (mismo usuario), límites y la función atómica', () => {
  const sql = crudo['017_personas_grupos.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bdrop\s+(table|column)\b/i.test(sql), 'no debe borrar tablas ni columnas');
  assert.ok(!/\b(delete\s+from|truncate|update\s+public)\b/i.test(sql.replace(/create or replace function[\s\S]*?end \$\$;/i, '')), 'no debe borrar ni modificar filas fuera de la función');
  assert.deepEqual([...sql.matchAll(/create table(?: if not exists)? public\.(\w+)/gi)].map((m) => m[1]), ['social_people', 'social_groups', 'social_group_members', 'social_action_people']);
  for (const col of ['group_id uuid', 'group_name text']) assert.match(sql, new RegExp(`alter table public\\.social_actions add column if not exists ${col};`));      // opcionales: sin NOT NULL
  assert.match(sql, /create unique index if not exists social_people_nombre_uq on public\.social_people \(user_id, lower\(btrim\(name\)\)\);/);
  assert.match(sql, /create unique index if not exists social_groups_nombre_uq on public\.social_groups \(user_id, lower\(btrim\(name\)\)\);/);
  assert.match(sql, /create unique index if not exists social_group_members_uq on public\.social_group_members \(group_id, person_id\);/);
  assert.match(sql, /create unique index if not exists social_action_people_uq on public\.social_action_people \(action_id, person_id\);/);
  for (const t of ['social_people', 'social_groups', 'social_actions']) assert.match(sql, new RegExp(`create unique index if not exists ${t}_id_user_uq on public\\.${t} \\(id, user_id\\);`));
  assert.match(sql, /length\(btrim\(name\)\) between 1 and 60\b/);
  assert.match(sql, /length\(btrim\(person_name\)\) between 1 and 60\b/);
  assert.match(sql, /\(group_id is null and group_name is null\) or \(group_id is not null and group_name is not null and length\(btrim\(group_name\)\) between 1 and 60\)/);
  // personas y grupos en uso no se borran (restrict); sus filas dependientes sí se van con ellos (cascade)
  assert.match(sql, /social_actions_grupo_fk foreign key \(group_id, user_id\) references public\.social_groups \(id, user_id\) on delete restrict/);
  assert.match(sql, /social_group_members_grupo_fk foreign key \(group_id, user_id\) references public\.social_groups \(id, user_id\) on delete cascade/);
  assert.match(sql, /social_group_members_persona_fk foreign key \(person_id, user_id\) references public\.social_people \(id, user_id\) on delete restrict/);
  assert.match(sql, /social_action_people_accion_fk foreign key \(action_id, user_id\) references public\.social_actions \(id, user_id\) on delete cascade/);
  assert.match(sql, /social_action_people_persona_fk foreign key \(person_id, user_id\) references public\.social_people \(id, user_id\) on delete restrict/);
  // la función: security invoker, sin search_path abierto, y las tres decisiones de la foto
  assert.match(sql, /function public\.guardar_accion_social\([\s\S]*?security invoker\s+set search_path = ''/);
  assert.match(sql, /v_old\.group_id is not distinct from p_group_id then\s+v_gname := v_old\.group_name/);
  assert.match(sql, /select count\(\*\) into v_n from public\.social_action_people where action_id = v_id;\s+if v_n <> cardinality\(v_ids\) then\s+raise exception/);
  assert.match(sql, /and not p\.archived/);
});

test('018: prueba la función, las restricciones y la RLS de cada tabla nueva', () => {
  const sql = crudo['018_test_rls_personas_grupos.sql'];
  for (const t of ['social_people', 'social_groups', 'social_group_members', 'social_action_people']) {
    assert.match(sql, new RegExp(`select count\\(\\*\\) into n from public\\.${t}\\b[^;]*;\\s+if n <> 0 then raise exception 'FALLO \\d+: un ajeno ve`), `${t}: un ajeno no debe ver nada`);
    assert.match(sql, new RegExp(`select count\\(\\*\\) into n from public\\.${t};\\s+exception when insufficient_privilege|begin select count\\(\\*\\) into n from public\\.${t};`), `${t}: el anónimo no debe leer`);
    assert.match(sql, new RegExp(`insert into public\\.${t} \\(user_id,[^;]*values \\(yo,`), `${t}: un ajeno no debe escribir en mi cuenta`);
  }
  assert.match(sql, /set local role anon;[\s\S]*guardar_accion_social/);        // el anónimo no puede ejecutar la función
  assert.match(sql, /un ajeno pudo corregir una acción mía con la función/);
});

test('019: solo crea la tabla de noches justificadas (una por día y usuario, motivo opcional de 1 a 120)', () => {
  const sql = crudo['019_sueno_excepciones.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bdrop\s+(table|column)\b/i.test(sql), 'no debe borrar tablas ni columnas');
  assert.ok(!/\b(delete\s+from|truncate|update\s+public|alter table public\.(?!%I))/i.test(sql), 'no debe borrar ni modificar filas ni otras tablas');
  assert.deepEqual([...sql.matchAll(/create table(?: if not exists)? public\.(\w+)/gi)].map((m) => m[1]), ['sleep_exceptions']);
  assert.match(sql, /night_date date not null/);
  assert.match(sql, /reason text check \(reason is null or length\(btrim\(reason\)\) between 1 and 120\)/);          // opcional: sin NOT NULL
  assert.match(sql, /create unique index if not exists sleep_exceptions_dia_uq on public\.sleep_exceptions \(user_id, night_date\);/);
});

test('020: prueba la RLS, las restricciones y el acceso anónimo de la tabla nueva', () => {
  const sql = crudo['020_test_rls_sueno_excepciones.sql'];
  assert.match(sql, /select count\(\*\) into n from public\.sleep_exceptions where night_date between[^;]*;\s+if n <> 0 then raise exception 'FALLO \d+: un ajeno ve/);
  assert.match(sql, /insert into public\.sleep_exceptions \(user_id, night_date\) values \(yo,/);
  assert.match(sql, /set local role anon;[\s\S]*from public\.sleep_exceptions/);
});

test('021: solo crea 3 tablas de Estudio con claves compuestas (mismo usuario), nombres únicos por padre, estado válido y la función atómica', () => {
  const sql = crudo['021_estudio_materias.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bdrop\s+(table|column)\b/i.test(sql), 'no debe borrar tablas ni columnas');
  assert.ok(!/\b(delete\s+from|truncate|update\s+public)\b/i.test(sql), 'no debe borrar ni modificar filas');
  assert.ok(!/alter table public\.(?!%I)/i.test(sql), 'no debe tocar otras tablas');
  assert.deepEqual([...sql.matchAll(/create table(?: if not exists)? public\.(\w+)/gi)].map((m) => m[1]), ['study_subjects', 'study_topics', 'study_subtopics']);
  assert.match(sql, /create unique index if not exists study_subjects_nombre_uq on public\.study_subjects \(user_id, lower\(btrim\(name\)\)\);/);
  assert.match(sql, /create unique index if not exists study_topics_nombre_uq on public\.study_topics \(subject_id, lower\(btrim\(name\)\)\);/);
  assert.match(sql, /create unique index if not exists study_subtopics_nombre_uq on public\.study_subtopics \(topic_id, lower\(btrim\(name\)\)\);/);
  for (const t of ['study_subjects', 'study_topics', 'study_subtopics']) assert.match(sql, new RegExp(`create unique index if not exists ${t}_id_user_uq on public\\.${t} \\(id, user_id\\);`));
  assert.equal([...sql.matchAll(/length\(btrim\(name\)\) between 1 and 120\b/g)].length, 3);
  assert.match(sql, /status text not null default 'pending' check \(status in \('pending', 'studying', 'done'\)\)/);
  assert.match(sql, /study_topics_materia_fk foreign key \(subject_id, user_id\) references public\.study_subjects \(id, user_id\) on delete restrict/);
  assert.match(sql, /study_subtopics_tema_fk foreign key \(topic_id, user_id\) references public\.study_topics \(id, user_id\) on delete restrict/);
  assert.ok(!/study_subtopics[^;]*status/i.test(sql.match(/create table[^;]*study_subtopics[\s\S]*?\n\);/i)[0]), 'los subtemas no tienen estado');
  assert.match(sql, /function public\.guardar_temario\([\s\S]*?security invoker\s+set search_path = ''/);
  for (const m of ['demasiados temas', 'demasiados subtemas', 'tema sin nombre', 'La materia no existe o está archivada']) assert.match(sql, new RegExp(m));
  assert.match(sql, /jsonb_array_length\(p_temario\) > 300\b/);
  assert.match(sql, /jsonb_array_length\(v_subs\) > 100\b/);
  assert.match(sql, /if found and v_arch then[\s\S]*?continue;/);          // un tema archivado se omite con sus subtemas
});

test('022: prueba la función, las restricciones y la RLS de cada tabla nueva', () => {
  const sql = crudo['022_test_rls_estudio_materias.sql'];
  for (const t of ['study_subjects', 'study_topics', 'study_subtopics']) {
    assert.match(sql, new RegExp(`select count\\(\\*\\) into n from public\\.${t} where name like[^;]*;\\s+if n <> 0 then raise exception 'FALLO \\d+: un ajeno ve`), `${t}: un ajeno no debe ver nada`);
    assert.match(sql, new RegExp(`begin select count\\(\\*\\) into n from public\\.${t};\\s+exception when insufficient_privilege`), `${t}: el anónimo no debe leer`);
    assert.match(sql, new RegExp(`insert into public\\.${t} \\(user_id,[^;]*values \\(yo,`), `${t}: un ajeno no debe escribir en mi cuenta`);
  }
  assert.match(sql, /set local role anon;[\s\S]*guardar_temario/);
  assert.match(sql, /un ajeno pudo cargar un temario en una materia mía/);
  assert.match(sql, /un subtema colgando de otro subtema/);
});

test('023: solo crea 2 tablas y 5 funciones; reglas de tiempo, un solo tramo en curso, claves compuestas y funciones seguras', () => {
  const sql = crudo['023_estudio_sesiones.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bdrop\s+(table|column)\b/i.test(sql), 'no debe borrar tablas ni columnas');
  assert.ok(!/\b(delete\s+from|truncate)\b/i.test(sql), 'no debe borrar filas');
  assert.ok(!/alter table public\.(?!%I)/i.test(sql), 'no debe tocar otras tablas');
  assert.deepEqual([...sql.matchAll(/create table(?: if not exists)? public\.(\w+)/gi)].map((m) => m[1]), ['study_sessions', 'study_segments']);
  assert.match(sql, /study_sessions_fin_ck check \(ended_at is null or \(ended_at > started_at and ended_at - started_at <= interval '12 hours'\)\)/);
  assert.match(sql, /create unique index if not exists study_sessions_abierta_uq on public\.study_sessions \(user_id\) where ended_at is null;/);
  assert.match(sql, /create unique index if not exists study_segments_abierto_uq on public\.study_segments \(session_id\) where ended_at is null;/);
  assert.match(sql, /kind text not null check \(kind in \('study', 'pause', 'break'\)\)/);
  assert.match(sql, /study_segments_tema_ck check \(kind = 'study' or \(topic_id is null and subtopic_id is null\)\)/);
  assert.match(sql, /study_segments_subtema_ck check \(subtopic_id is null or topic_id is not null\)/);
  assert.match(sql, /study_segments_sesion_fk foreign key \(session_id, user_id\) references public\.study_sessions \(id, user_id\) on delete cascade/);
  assert.match(sql, /study_segments_subtema_de_tema_fk foreign key \(subtopic_id, topic_id\) references public\.study_subtopics \(id, topic_id\) on delete restrict/);
  assert.match(sql, /study_sessions_materia_fk foreign key \(subject_id, user_id\) references public\.study_subjects \(id, user_id\) on delete restrict/);
  assert.equal([...sql.matchAll(/on delete restrict/g)].length, 4, 'materia, tema y subtema (x2) no se borran si tienen sesiones o tramos');
  const funcs = [...sql.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]);
  assert.deepEqual(funcs, ['iniciar_estudio', 'cambiar_tramo_estudio', 'terminar_estudio', 'guardar_sesion_estudio', 'corregir_sesion_estudio']);
  assert.equal([...sql.matchAll(/security invoker\s+set search_path = ''/g)].length, 5, 'todas con los permisos de quien llama');
  assert.equal([...sql.matchAll(/revoke all on function public\.\w+\([^)]*\) from public, anon, authenticated;/g)].length, 5);
  assert.equal([...sql.matchAll(/grant execute on function public\.\w+\([^)]*\) to authenticated;/g)].length, 5);
  assert.equal([...sql.matchAll(/now\(\) \+ interval '1 minute'/g)].length, 5, 'las 5 funciones rechazan horas en el futuro');
  assert.equal([...sql.matchAll(/interval '12 hours'/g)].length >= 5, true);
});

test('024: prueba tablas, funciones, un ajeno y el acceso anónimo', () => {
  const sql = crudo['024_test_rls_estudio_sesiones.sql'];
  for (const f of ['iniciar_estudio', 'cambiar_tramo_estudio', 'terminar_estudio', 'guardar_sesion_estudio', 'corregir_sesion_estudio']) {
    assert.match(sql, new RegExp(`perform public\\.${f}\\(`), `${f}: se prueba`);
    assert.match(sql, new RegExp(`el acceso anónimo pudo ejecutar ${f}`), `${f}: el anónimo no debe poder ejecutarla`);
  }
  for (const t of ['study_sessions', 'study_segments']) {
    assert.match(sql, new RegExp(`el acceso anónimo pudo leer`), `${t}: anónimo`);
    assert.match(sql, new RegExp(`insert into public\\.${t} \\(user_id,[^;]*values \\(yo,`), `${t}: un ajeno no debe escribir en mi cuenta`);
  }
  assert.match(sql, /tenés una sesión de estudio en curso/);
  assert.match(sql, /set local role anon;/);
});

test('025: 1 tabla de configuración con rangos, una fila por usuario, un plan en la sesión y 2 funciones seguras', () => {
  const sql = crudo['025_estudio_pomodoro.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bdrop\s+(table|column)\b/i.test(sql), 'no debe borrar tablas ni columnas');
  assert.ok(!/\b(delete\s+from|truncate)\b/i.test(sql), 'no debe borrar filas');
  assert.deepEqual([...sql.matchAll(/create table(?: if not exists)? public\.(\w+)/gi)].map((m) => m[1]), ['study_pomodoro_settings']);
  assert.match(sql, /focus_min integer not null default 25 check \(focus_min between 1 and 180\)/);
  assert.match(sql, /short_min integer not null default 5 check \(short_min between 1 and 60\)/);
  assert.match(sql, /long_min integer not null default 15 check \(long_min between 1 and 120\)/);
  assert.match(sql, /cycles integer not null default 4 check \(cycles between 1 and 12\)/);
  assert.match(sql, /phase_mode text not null default 'auto' check \(phase_mode in \('auto', 'manual'\)\)/);
  assert.match(sql, /end_mode text not null default 'stop' check \(end_mode in \('stop', 'loop'\)\)/);
  assert.match(sql, /create unique index if not exists study_pomodoro_settings_user_uq on public\.study_pomodoro_settings \(user_id\);/);
  assert.match(sql, /alter table public\.study_sessions add column if not exists pomodoro jsonb;/);
  assert.match(sql, /study_sessions_pomodoro_ck check \(pomodoro is null or jsonb_typeof\(pomodoro\) = 'object'\)/);
  assert.deepEqual([...sql.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]), ['guardar_config_pomodoro', 'iniciar_pomodoro']);
  assert.equal([...sql.matchAll(/security invoker\s+set search_path = ''/g)].length, 2);
  assert.equal([...sql.matchAll(/revoke all on function public\.\w+\([^)]*\) from public, anon, authenticated;/g)].length, 2);
  assert.equal([...sql.matchAll(/grant execute on function public\.\w+\([^)]*\) to authenticated;/g)].length, 2);
  assert.match(sql, /on conflict \(user_id\) do update/);
  assert.match(sql, /v_id := public\.iniciar_estudio\(p_subject_id, p_topic_id, p_subtopic_id, p_at\);/, 'reusa las reglas de iniciar_estudio');
  assert.ok(!/\bcreate or replace function public\.iniciar_estudio\b/.test(sql), 'no toca iniciar_estudio (evita sobrecargas ambiguas)');
});

test('026: prueba la tabla, las funciones, un ajeno y el acceso anónimo, y restaura tu configuración real', () => {
  const sql = crudo['026_test_rls_estudio_pomodoro.sql'];
  for (const f of ['guardar_config_pomodoro', 'iniciar_pomodoro']) {
    assert.match(sql, new RegExp(`perform public\\.${f}\\(`), `${f}: se prueba`);
    assert.match(sql, new RegExp(`el acceso anónimo pudo ejecutar ${f}`), `${f}: el anónimo no debe poder ejecutarla`);
  }
  assert.match(sql, /un ajeno ve mi configuración/);
  assert.match(sql, /insert into public\.study_pomodoro_settings \(user_id\) values \(yo\)/);
  assert.match(sql, /el acceso anónimo pudo leer la configuración/);
  assert.match(sql, /tenés una sesión de estudio en curso/);
  assert.match(sql, /v_tenia := found;/);
  assert.match(sql, /if v_tenia then[\s\S]*insert into public\.study_pomodoro_settings/, 'restaura la configuración real al final');
});

test('027: 2 tablas de push con RLS, la app solo crea y borra avisos (no los modifica) y 2 funciones seguras', () => {
  const sql = crudo['027_push.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bdrop\s+(table|column)\b/i.test(sql), 'no debe borrar tablas ni columnas');
  assert.ok(!/\b(delete\s+from|truncate)\b/i.test(sql), 'no debe borrar filas');
  assert.deepEqual([...sql.matchAll(/create table(?: if not exists)? public\.(\w+)/gi)].map((m) => m[1]), ['push_subscriptions', 'push_jobs']);
  assert.match(sql, /endpoint text not null check \(endpoint like 'https:\/\/%' and length\(endpoint\) <= 2048\)/);
  assert.match(sql, /create unique index if not exists push_subscriptions_endpoint_uq on public\.push_subscriptions \(endpoint\);/);
  assert.match(sql, /kind text not null check \(kind in \('prueba', 'pomodoro'\)\)/);
  assert.match(sql, /url text not null default '\.\/#\/estudio\/cronometro' check \(url like '\.\/#\/%' and length\(url\) <= 200\)/, 'solo direcciones de la propia app (las exige sw.js)');
  assert.match(sql, /attempts integer not null default 0 check \(attempts between 0 and 5\)/);
  assert.match(sql, /push_jobs_sesion_fk foreign key \(session_id, user_id\) references public\.study_sessions \(id, user_id\) on delete cascade/);
  assert.match(sql, /grant select, insert, update, delete on public\.push_subscriptions to authenticated;/);
  assert.match(sql, /grant select, insert, delete on public\.push_jobs to authenticated;/, 'la app NO puede modificar los avisos');
  assert.ok(!/grant[^;]*update[^;]*on public\.push_jobs/i.test(sql), 'ningún permiso de update sobre push_jobs');
  assert.ok(!/to anon/i.test(sql.replace(/revoke all on [^;]*;/gi, '')), 'el rol anónimo no recibe nada');
  assert.deepEqual([...sql.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]), ['guardar_suscripcion_push', 'programar_push_prueba']);
  assert.equal([...sql.matchAll(/security invoker\s+set search_path = ''/g)].length, 2);
  assert.equal([...sql.matchAll(/revoke all on function public\.\w+\([^)]*\) from public, anon, authenticated;/g)].length, 2);
  assert.equal([...sql.matchAll(/grant execute on function public\.\w+\([^)]*\) to authenticated;/g)].length, 2);
  assert.match(sql, /on conflict \(endpoint\) do update set p256dh = excluded\.p256dh/);
  assert.match(sql, /now\(\) \+ make_interval\(secs => p_segundos\)/, 'la hora del aviso de prueba es la del servidor');
  assert.match(sql, /p_segundos not between 5 and 300 then/);
});

test('028: prueba tablas, funciones, un ajeno y el acceso anónimo, sin tocar tus suscripciones ni avisos reales', () => {
  const sql = crudo['028_test_rls_push.sql'];
  for (const f of ['guardar_suscripcion_push', 'programar_push_prueba']) {
    assert.match(sql, new RegExp(`perform public\\.${f}\\(`), `${f}: se prueba`);
    assert.match(sql, new RegExp(`el acceso anónimo pudo ejecutar ${f}`), `${f}: el anónimo no debe poder ejecutarla`);
  }
  assert.match(sql, /un ajeno ve mis suscripciones/); assert.match(sql, /un ajeno ve mis avisos programados/);
  assert.match(sql, /la app pudo modificar un aviso/);
  assert.match(sql, /el acceso anónimo pudo leer suscripciones/); assert.match(sql, /el acceso anónimo pudo leer avisos/);
  assert.match(sql, /tenés una sesión de estudio en curso/);
  assert.ok(!/delete from public\.push_subscriptions where user_id = yo;/.test(sql), 'no borra todas tus suscripciones');
  assert.match(sql, /delete from public\.push_subscriptions where user_id = yo and endpoint like 'https:\/\/zz-prueba\.example\/%';/);
});

test('029: solo crea la función que reemplaza los avisos pendientes del pomodoro de una sesión (atómica, segura, sin tocar datos)', () => {
  const sql = crudo['029_push_pomodoro.sql'].replace(/--.*$/gm, '');
  assert.ok(!/\bcreate table\b|\balter table\b|\bdrop\b|\btruncate\b/i.test(sql), 'no crea ni cambia tablas');
  assert.deepEqual([...sql.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]), ['reprogramar_avisos_pomodoro']);
  assert.match(sql, /security invoker\s+set search_path = ''/);
  assert.match(sql, /revoke all on function public\.reprogramar_avisos_pomodoro\(uuid, jsonb\) from public, anon, authenticated;/);
  assert.match(sql, /grant execute on function public\.reprogramar_avisos_pomodoro\(uuid, jsonb\) to authenticated;/);
  assert.match(sql, /delete from public\.push_jobs where session_id = p_session_id and kind = 'pomodoro' and sent_at is null;/, 'solo borra pendientes de pomodoro de esa sesión');
  assert.match(sql, /jsonb_array_length\(p_avisos\) > 30 then/);
  assert.match(sql, /v_at < now\(\) - interval '1 minute' or v_at > now\(\) \+ interval '13 hours'/);
  assert.match(sql, /length\(v_title\) not between 1 and 120/);
  assert.match(sql, /length\(v_body\) > 300/);
  assert.match(sql, /ended_at is null;\s+if not found then raise exception 'La sesión no existe o ya terminó\.'/);
});

test('030: prueba la función, un ajeno y el acceso anónimo, sin tocar tus avisos reales', () => {
  const sql = crudo['030_test_rls_push_pomodoro.sql'];
  assert.match(sql, /el acceso anónimo pudo ejecutar reprogramar_avisos_pomodoro/);
  assert.match(sql, /un ajeno pudo programar avisos en una sesión mía/);
  assert.match(sql, /un reemplazo rechazado debía dejar intacto el pendiente anterior/);
  assert.match(sql, /un aviso ya enviado debía conservarse/);
  assert.match(sql, /tenés una sesión de estudio en curso/);
  assert.ok(!/delete from public\.push_jobs where user_id = yo;/.test(sql), 'no borra todos tus avisos');
  assert.match(sql, /delete from public\.push_jobs where user_id = yo and title like 'zz-prueba-%';/);
});
