// Vida: acciones sociales (hito 4-2c). Lógica pura, sin pantalla ni base: validación, registro rápido, resumen por día y por semana y textos.
// Reglas (decisiones del usuario):
// - Los tipos son una lista editable que se archiva, no se borra. Nada viene precargado: «Cargar tipos sugeridos» los agrega a pedido.
// - Cada acción guarda una FOTO del nombre del tipo (type_name): renombrar el tipo después no cambia el historial.
// - Una acción cuenta para el día (hora de Argentina) en que ocurrió. Un día sin acciones es «sin dato» (—), nunca «0 acciones» como dato.
// - Los minutos se suman SOLO sobre las acciones con duración cargada: a una acción sin duración no se le inventa ninguna. Si ninguna tiene
//   duración, los minutos son null (sin dato), nunca 0.
// - Semana de lunes a domingo. Las funciones de decisión reciben «ahora» como texto ISO para poder probarse con horas fijas.
import { sumarDias, lunesDe } from './fechas.js';
import { localAInstante, instanteALocal, fechaDeInstante, horaTexto, limitesDelDia, formatoDuracion } from './sueno.js';

export const MAX_NOMBRE_TIPO = 60, MAX_CON_QUIEN = 120, MAX_NOTA_SOCIAL = 500, MAX_DURACION_SOCIAL = 1440;     // coinciden con los checks de 015_sociales.sql
export const DURACIONES_RAPIDAS = [15, 30, 60, 90];
export const TIPOS_SUGERIDOS = ['Conversación', 'Salida o encuentro', 'Llamada o mensaje', 'Actividad en grupo', 'Otro'];
const TOLERANCIA_FUTURO = 60000;        // el reloj del celular y los minutos enteros del formulario no coinciden al segundo

const aMs = (iso) => {
  if (iso == null || iso === '') return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
};
const clave = (nombre) => String(nombre ?? '').trim().toLowerCase();       // como el índice único de la base: sin mayúsculas ni espacios de los bordes

// ---------- tipos ----------
// Activos primero, después los archivados; cada grupo por nombre.
export const ordenarTipos = (tipos) => [...(tipos ?? [])].sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || String(a.name).localeCompare(String(b.name), 'es'));

// Valida el nombre de un tipo nuevo o renombrado. tipos: todos los existentes (también archivados). idActual: el tipo que se está renombrando.
export function validarTipo(nombre, tipos, idActual = null) {
  const t = String(nombre ?? '').trim();
  if (!t) return { error: 'Escribí el nombre del tipo.', nombre: null };
  if (t.length > MAX_NOMBRE_TIPO) return { error: `El nombre no puede pasar de ${MAX_NOMBRE_TIPO} caracteres.`, nombre: null };
  const repetido = (tipos ?? []).find((x) => x.id !== idActual && clave(x.name) === clave(t));
  if (repetido) return { error: repetido.archived ? 'Ya existe un tipo con ese nombre, pero está archivado: reactivalo en la lista.' : 'Ya existe un tipo con ese nombre.', nombre: null };
  return { error: null, nombre: t };
}

// Los tipos sugeridos que todavía no existen (activos o archivados): lo que agrega «Cargar tipos sugeridos».
export const tiposSugeridosFaltantes = (tipos) => TIPOS_SUGERIDOS.filter((n) => !(tipos ?? []).some((t) => clave(t.name) === clave(n)));

// ---------- acciones ----------
const comoTexto = (n) => (n === null || n === undefined ? '' : String(n));

// Registro rápido: tocar un tipo guarda la acción «ahora», sin con quién, duración ni nota (se agregan después con Corregir).
export function decidirRapida({ tipo, ahora }) {
  if (!tipo) return { error: 'Elegí un tipo.', datos: null };
  if (tipo.archived) return { error: 'Ese tipo está archivado.', datos: null };
  const ms = aMs(ahora);
  if (ms === null) return { error: 'No pude leer la hora del dispositivo.', datos: null };
  return { error: null, datos: { type_id: tipo.id, type_name: tipo.name, happened_at: new Date(ms).toISOString(), with_text: null, duration_min: null, note: null } };
}

// Valida el formulario (todo como texto). accionActual: la acción que se corrige (si el tipo no cambia, conserva la foto de su nombre).
// Un tipo archivado solo se acepta si es el que ya tenía la acción.
// Desde el 4-2d también valida el grupo (grupoId, '' = sin grupo) y las personas (personasIds): un grupo o una persona archivados solo se aceptan si ya
// estaban en la acción (accionActual.group_id y personasActuales, ids de las personas que ya tenía). Devuelve además group_id y person_ids (sin repetidos).
export function validarAccion({ tipoId, cuando, conQuien, duracion, nota, grupoId = '', personasIds = [] }, { tipos, ahora, accionActual = null, grupos = [], personas = [], personasActuales = [] }) {
  const mal = (error) => ({ error, datos: null });
  const tipo = (tipos ?? []).find((t) => t.id === tipoId);
  if (!tipo) return mal('Elegí un tipo.');
  if (tipo.archived && tipo.id !== accionActual?.type_id) return mal('Ese tipo está archivado: elegí otro o reactivalo.');
  const cuandoTexto = String(cuando ?? '').trim();
  if (!cuandoTexto) return mal('Completá la fecha y la hora.');
  const instante = localAInstante(cuandoTexto);
  if (!instante) return mal('La fecha y la hora no son válidas.');
  if (aMs(ahora) === null) return mal('No pude leer la hora del dispositivo.');
  if (aMs(instante) > aMs(ahora) + TOLERANCIA_FUTURO) return mal('La fecha y la hora no pueden estar en el futuro.');
  const con = String(conQuien ?? '').trim();
  if (con.length > MAX_CON_QUIEN) return mal(`«Con quién» no puede pasar de ${MAX_CON_QUIEN} caracteres.`);
  const textoNota = String(nota ?? '').trim();
  if (textoNota.length > MAX_NOTA_SOCIAL) return mal(`La nota no puede pasar de ${MAX_NOTA_SOCIAL} caracteres.`);
  let minutos = null;
  const d = String(duracion ?? '').trim();
  if (d !== '') {
    if (!/^\d+$/.test(d)) return mal('La duración tiene que ser un número entero de minutos.');
    minutos = Number(d);
    if (minutos < 1) return mal('La duración tiene que ser de 1 minuto o más (o dejala vacía).');
    if (minutos > MAX_DURACION_SOCIAL) return mal(`La duración no puede pasar de ${MAX_DURACION_SOCIAL} minutos (24 horas).`);
  }
  let grupoElegido = null;
  if (grupoId) {
    grupoElegido = (grupos ?? []).find((g) => g.id === grupoId);
    if (!grupoElegido) return mal('El grupo elegido ya no existe. Actualizá la pantalla.');
    if (grupoElegido.archived && grupoElegido.id !== accionActual?.group_id) return mal(`El grupo «${grupoElegido.name}» está archivado: elegí otro o reactivalo.`);
  }
  const ids = [...new Set(personasIds ?? [])];
  for (const id of ids) {
    const persona = (personas ?? []).find((x) => x.id === id);
    if (!persona) return mal('Una de las personas elegidas ya no existe. Actualizá la pantalla.');
    if (persona.archived && !(personasActuales ?? []).includes(id)) return mal(`«${persona.name}» está archivada: sacala de la selección o reactivala.`);
  }
  const nombreFoto = accionActual && accionActual.type_id === tipo.id ? accionActual.type_name : tipo.name;
  return { error: null, datos: { type_id: tipo.id, type_name: nombreFoto, happened_at: instante, with_text: con || null, duration_min: minutos, note: textoNota || null, group_id: grupoElegido ? grupoElegido.id : null, person_ids: ids } };
}

// Valores iniciales del formulario para corregir una acción (todo como texto, vacío si no hay dato). personas: las filas de social_action_people de la acción.
export const formularioDeAccion = (a, personas = []) => ({
  tipoId: a.type_id, cuando: instanteALocal(a.happened_at) ?? '', conQuien: a.with_text ?? '', duracion: comoTexto(a.duration_min), nota: a.note ?? '',
  grupoId: a.group_id ?? '', personasIds: personas.map((p) => p.person_id)
});

// ---------- resumen por día y por semana ----------
// Las acciones del día (hora de Argentina), en orden. minutos = suma de las que tienen duración (null si ninguna la tiene).
export function resumenDia(acciones, fecha) {
  const delDia = (acciones ?? []).filter((a) => fechaDeInstante(a.happened_at) === fecha)
    .sort((a, b) => String(a.happened_at).localeCompare(String(b.happened_at)) || String(a.id).localeCompare(String(b.id)));
  const conDuracion = delDia.filter((a) => a.duration_min !== null && a.duration_min !== undefined);
  return {
    fecha, acciones: delDia, cantidad: delDia.length,
    minutos: conDuracion.length ? conDuracion.reduce((s, a) => s + a.duration_min, 0) : null,
    con_duracion: conDuracion.length, sin_duracion: delDia.length - conDuracion.length
  };
}

// La semana (lunes a domingo) que contiene a «fecha»: los 7 días y los totales (los minutos, solo sobre las acciones con duración).
export function resumenSemana(acciones, fecha) {
  const desde = lunesDe(fecha);
  const dias = Array.from({ length: 7 }, (_, i) => resumenDia(acciones, sumarDias(desde, i)));
  const conDuracion = dias.reduce((s, d) => s + d.con_duracion, 0);
  return {
    desde, hasta: sumarDias(desde, 6), dias,
    cantidad: dias.reduce((s, d) => s + d.cantidad, 0),
    minutos: conDuracion ? dias.reduce((s, d) => s + (d.minutos ?? 0), 0) : null,
    con_duracion: conDuracion, sin_duracion: dias.reduce((s, d) => s + d.sin_duracion, 0),
    dias_con_acciones: dias.filter((d) => d.cantidad > 0).length
  };
}

// Instantes para leer de la base la semana que contiene a «fecha» (desde inclusive, hasta exclusivo).
export const limitesSemana = (fecha) => ({ desde: limitesDelDia(lunesDe(fecha)).desde, hasta: limitesDelDia(sumarDias(lunesDe(fecha), 7)).desde });

// ---------- textos ----------
// Una acción en la lista: «14:30 · Conversación · grupo Amigos · con Ana, Beto · 30 min» y, si tiene nota, una segunda línea con la nota.
// personas: las filas de social_action_people de la acción (con la foto de su nombre). El texto libre del 4-2c se muestra como antes («con …»;
// «texto: …» si además hay personas).
export function lineasAccion(a, personas = []) {
  const p = [horaTexto(a.happened_at) ?? '—', a.type_name];
  if (a.group_name) p.push(`grupo ${a.group_name}`);
  const nombres = personas.map((x) => x.person_name).sort((x, y) => String(x).localeCompare(String(y), 'es'));
  if (nombres.length) p.push(`con ${nombres.join(', ')}`);
  if (a.with_text) p.push(nombres.length ? `texto: ${a.with_text}` : `con ${a.with_text}`);
  if (a.duration_min !== null && a.duration_min !== undefined) p.push(formatoDuracion(a.duration_min));
  return a.note ? [p.join(' · '), a.note] : [p.join(' · ')];
}

// El resumen de un día o de una semana: «3 acciones · 1 h 15 min (2 de 3 con duración)». Sin acciones: «—» (sin dato).
export function textoResumen(r) {
  if (!r || !r.cantidad) return '—';
  const base = `${r.cantidad} ${r.cantidad === 1 ? 'acción' : 'acciones'}`;
  if (r.minutos === null) return `${base} · sin duración cargada`;
  return r.sin_duracion > 0 ? `${base} · ${formatoDuracion(r.minutos)} (${r.con_duracion} de ${r.cantidad} con duración)` : `${base} · ${formatoDuracion(r.minutos)}`;
}

// Mensaje al guardar con el botón rápido.
export const mensajeRapida = (a) => `Guardé «${a.type_name}» a las ${horaTexto(a.happened_at)}.`;
