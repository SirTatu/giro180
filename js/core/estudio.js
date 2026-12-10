// Estudio: materias, temas y subtemas (hito 4-4). Lógica pura, sin pantalla ni base. Reglas (decisiones del usuario):
// - Tres niveles: materia → tema → subtema. Bajo la materia hay SOLO dos (la base lo garantiza con tres tablas).
// - Todo se crea, se renombra y se ARCHIVA (no se borra). Archivar una materia o un tema oculta lo de adentro sin perderlo. Nada se precarga.
// - Orden natural por nombre («Tema 2» antes que «Tema 10»); activos primero, archivados después.
// - Nombres únicos sin distinguir mayúsculas ni espacios de los bordes: entre materias, entre los temas de una materia y entre los subtemas de un tema.
// - Estado SOLO en los temas: pendiente / en estudio / terminado, manual. Es un dato de gestión, no un hábito ni un incumplimiento.
// - Cargar temario pegando texto: una línea por tema y los subtemas con guion debajo. Lo que ya existe se reutiliza u omite (no se duplica ni se toca).
// Este hito NO mide tiempo (empieza en el 4-5).

export const MAX_NOMBRE_ESTUDIO = 120;               // coincide con los checks de 021_estudio_materias.sql
const MAX_TEMAS_TEMARIO = 300;                // coincide con la función guardar_temario
const MAX_SUBTEMAS_TEMARIO = 100;
export const ESTADOS_TEMA = ['pending', 'studying', 'done'];
const ETIQUETAS = { pending: 'Pendiente', studying: 'En estudio', done: 'Terminado' };
export const etiquetaEstado = (e) => ETIQUETAS[e] ?? 'Pendiente';

const clave = (nombre) => String(nombre ?? '').trim().toLowerCase();       // como los índices únicos de la base
const comparar = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true, sensitivity: 'base' });

// ---------- orden ----------
export const ordenarNatural = (lista) => [...(lista ?? [])].sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || comparar(a.name, b.name));

// ---------- nombres ----------
const COSAS = { materia: { una: 'una materia', esta: 'archivada', react: 'reactivala' }, tema: { una: 'un tema', esta: 'archivado', react: 'reactivalo' }, subtema: { una: 'un subtema', esta: 'archivado', react: 'reactivalo' } };

// lista: SOLO los hermanos (todas las materias, o los temas de esa materia, o los subtemas de ese tema; también archivados). idActual: el que se renombra.
export function validarNombreEstudio(nombre, lista, idActual = null, cosa = 'materia') {
  const c = COSAS[cosa] ?? COSAS.materia;
  const t = String(nombre ?? '').trim();
  if (!t) return { error: `Escribí el nombre d${cosa === 'materia' ? 'e la materia' : cosa === 'tema' ? 'el tema' : 'el subtema'}.`, nombre: null };
  if (t.length > MAX_NOMBRE_ESTUDIO) return { error: `El nombre no puede pasar de ${MAX_NOMBRE_ESTUDIO} caracteres.`, nombre: null };
  const repetido = (lista ?? []).find((x) => x.id !== idActual && clave(x.name) === clave(t));
  if (repetido) return { error: repetido.archived ? `Ya existe ${c.una} con ese nombre, pero está ${c.esta}: ${c.react} en la lista.` : `Ya existe ${c.una} con ese nombre.`, nombre: null };
  return { error: null, nombre: t };
}

// ---------- archivados ----------
// Devuelve las tres listas listas para mostrar. Sin «ver», solo lo activo cuyos padres también están activos. Con «ver», todo.
export function filtrarArchivados({ materias, temas, subtemas }, ver) {
  if (ver) return { materias: [...materias], temas: [...temas], subtemas: [...subtemas] };
  const m = materias.filter((x) => !x.archived);
  const idsM = new Set(m.map((x) => x.id));
  const t = temas.filter((x) => !x.archived && idsM.has(x.subject_id));
  const idsT = new Set(t.map((x) => x.id));
  const s = subtemas.filter((x) => !x.archived && idsT.has(x.topic_id));
  return { materias: m, temas: t, subtemas: s };
}

// ---------- resumen de una materia ----------
// Cuenta solo lo activo (temas y subtemas no archivados de esa materia). Sin temas = sin nada que contar (lo dice el texto).
export function resumenMateria(materiaId, temas, subtemas) {
  const ts = (temas ?? []).filter((t) => t.subject_id === materiaId && !t.archived);
  const ids = new Set(ts.map((t) => t.id));
  const por = { pending: 0, studying: 0, done: 0 };
  for (const t of ts) por[ESTADOS_TEMA.includes(t.status) ? t.status : 'pending']++;
  return { temas: ts.length, subtemas: (subtemas ?? []).filter((s) => !s.archived && ids.has(s.topic_id)).length, ...por };
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
export function textoResumenMateria(r) {
  if (!r.temas) return 'Sin temas todavía.';
  const estados = [r.done ? plural(r.done, 'terminado', 'terminados') : null, r.studying ? `${r.studying} en estudio` : null, r.pending ? plural(r.pending, 'pendiente', 'pendientes') : null].filter(Boolean);
  return `${plural(r.temas, 'tema', 'temas')} (${estados.join(', ')}) · ${plural(r.subtemas, 'subtema', 'subtemas')}`;
}

// ---------- temario pegado ----------
const MARCAS = ['-', '–', '—', '•'];
const esMarca = (c) => MARCAS.includes(c);

// Lee el texto pegado: una línea por tema; los subtemas empiezan con guion (o viñeta). Líneas en blanco ignoradas.
// Devuelve { temas: [{ nombre, subtemas: [nombre] }], errores: [texto], avisos: [texto] }. Con errores NO se debe guardar.
export function parsearTemario(texto) {
  const temas = []; const errores = []; const avisos = [];
  const porClave = new Map();
  let actual = null;
  String(texto ?? '').replace(/\r\n?/g, '\n').split('\n').forEach((crudo, i) => {
    const linea = crudo.trim();
    if (!linea) return;
    const n = i + 1;
    if (esMarca(linea[0])) {
      const nombre = linea.slice(1).trim();
      if (!nombre) { avisos.push(`Línea ${n}: un subtema vacío, se ignora.`); return; }
      if (esMarca(nombre[0])) { errores.push(`Línea ${n}: bajo la materia solo hay dos niveles (tema y subtema).`); return; }
      if (!actual) { errores.push(`Línea ${n}: hay un subtema sin tema arriba.`); return; }
      if (nombre.length > MAX_NOMBRE_ESTUDIO) { errores.push(`Línea ${n}: el nombre pasa de ${MAX_NOMBRE_ESTUDIO} caracteres.`); return; }
      if (actual.subtemas.some((s) => clave(s) === clave(nombre))) { avisos.push(`Línea ${n}: el subtema «${nombre}» está repetido dentro del tema, se carga una vez.`); return; }
      actual.subtemas.push(nombre);
      return;
    }
    if (linea.length > MAX_NOMBRE_ESTUDIO) { errores.push(`Línea ${n}: el nombre pasa de ${MAX_NOMBRE_ESTUDIO} caracteres.`); actual = null; return; }
    const previo = porClave.get(clave(linea));
    if (previo) { avisos.push(`Línea ${n}: el tema «${linea}» está repetido, se juntan sus subtemas.`); actual = previo; return; }
    actual = { nombre: linea, subtemas: [] };
    porClave.set(clave(linea), actual); temas.push(actual);
  });
  if (temas.length > MAX_TEMAS_TEMARIO) errores.push(`Hay ${temas.length} temas: el máximo por vez es ${MAX_TEMAS_TEMARIO}.`);
  for (const t of temas) if (t.subtemas.length > MAX_SUBTEMAS_TEMARIO) errores.push(`El tema «${t.nombre}» tiene ${t.subtemas.length} subtemas: el máximo por vez es ${MAX_SUBTEMAS_TEMARIO}.`);
  if (!temas.length && !errores.length) errores.push('No hay ningún tema para cargar. Escribí un tema por línea y los subtemas con guion debajo.');
  return { temas, errores, avisos };
}

// Vista previa: qué es nuevo y qué ya existe, con las MISMAS reglas que la función guardar_temario.
// existentes: temas de esa materia (todos, también archivados); subtemasExistentes: subtemas de esos temas.
export function compararTemario(temas, existentes, subtemasExistentes) {
  const totales = { temasNuevos: 0, temasExistentes: 0, temasArchivados: 0, subtemasNuevos: 0, subtemasOmitidos: 0 };
  const salida = temas.map((t) => {
    const ya = (existentes ?? []).find((x) => clave(x.name) === clave(t.nombre));
    if (ya?.archived) {
      totales.temasArchivados++; totales.subtemasOmitidos += t.subtemas.length;
      return { nombre: t.nombre, estado: 'archivado', subtemas: t.subtemas.map((nombre) => ({ nombre, estado: 'omitido' })) };
    }
    const claves = new Set((subtemasExistentes ?? []).filter((s) => ya && s.topic_id === ya.id).map((s) => clave(s.name)));
    if (ya) totales.temasExistentes++; else totales.temasNuevos++;
    return {
      nombre: t.nombre, estado: ya ? 'existe' : 'nuevo',
      subtemas: t.subtemas.map((nombre) => {
        const existe = claves.has(clave(nombre));
        if (existe) totales.subtemasOmitidos++; else totales.subtemasNuevos++;
        return { nombre, estado: existe ? 'existe' : 'nuevo' };
      })
    };
  });
  return { temas: salida, totales };
}

// Texto del resultado, a partir de lo que devuelve la función guardar_temario.
export function textoResultadoTemario(r) {
  const partes = [`Temario cargado: ${plural(r.topics_new, 'tema nuevo', 'temas nuevos')} y ${plural(r.subtopics_new, 'subtema nuevo', 'subtemas nuevos')}.`];
  if (r.topics_existing) partes.push(`${plural(r.topics_existing, 'tema ya existía y se reutilizó', 'temas ya existían y se reutilizaron')}.`);
  if (r.topics_archived) partes.push(`${plural(r.topics_archived, 'tema estaba archivado y se omitió con sus subtemas', 'temas estaban archivados y se omitieron con sus subtemas')} (reactivalo para sumarle cosas).`);
  if (r.subtopics_skipped) partes.push(`${plural(r.subtopics_skipped, 'subtema se omitió', 'subtemas se omitieron')} (ya existían o estaban dentro de un tema archivado).`);
  return partes.join(' ');
}
