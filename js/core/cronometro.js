// Estudio → Cronómetro (hito 4-5). Lógica pura, sin pantalla ni base. Reglas (decisiones del usuario):
// - Una SESIÓN es todo el rato desde que empezás a estudiar hasta que terminás; tiene una materia (obligatoria) y está formada por TRAMOS:
//   estudio (con tema y subtema opcionales), pausa y descanso. Solo puede haber una sesión en curso, con un solo tramo abierto.
// - Tiempo NETO = suma de los tramos de estudio. Tiempo BRUTO = de la hora de inicio a la de fin de la sesión (estudio + pausas + descansos).
// - «Cambiar de tema» cierra el tramo de estudio y abre otro con otro tema o subtema, sin cortar la sesión.
// - Tocar el aviso TERMINA la sesión con la hora exacta del toque (la captura sw.js). Máximo 12 horas por sesión: si se pasa, hay que
//   poner a mano la hora de fin real.
// - Cargar a mano (materia, tema y subtema opcionales, inicio, fin, minutos de pausa y de descanso), corregir inicio y fin y borrar.
// - Una sesión cuenta para el día en que TERMINÓ; un día sin sesiones es «sin dato», nunca 0. Estudiar no es un hábito: no se mide contra metas.
// Todas las horas están en hora de Argentina (las funciones de js/core/sueno.js).
import { etiquetaInstante, fechaDeInstante, formatoDuracion, horaTexto, localAInstante, instanteALocal } from './sueno.js';

export const MAX_HORAS_SESION = 12;                      // coincide con 023_estudio_sesiones.sql
export const MAX_MIN_PAUSA = 720;                        // tope de lo que se puede escribir a mano (12 h)
export const TIPOS_TRAMO = ['study', 'pause', 'break'];
export const ETIQUETA_TRAMO = { study: 'Estudio', pause: 'Pausa', break: 'Descanso' };

const MINUTO = 60000;
const TOLERANCIA_FUTURO = MINUTO;                        // el reloj del celular y los minutos enteros del formulario no coinciden al segundo
const MAX_MS = MAX_HORAS_SESION * 3600000;

const aMs = (iso) => {
  if (iso == null || iso === '') return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
};
const iso = (ms) => new Date(ms).toISOString();
const vacioANull = (x) => (x === '' || x === undefined ? null : x);

// ---------- tramos ----------
export const ordenarTramos = (tramos) => [...(tramos ?? [])].sort((a, b) => (aMs(a.started_at) ?? 0) - (aMs(b.started_at) ?? 0) || Number(a.seq ?? 0) - Number(b.seq ?? 0));
export const tramoActual = (tramos) => (tramos ?? []).find((t) => !t.ended_at) ?? null;
export const ultimoEstudio = (tramos) => ordenarTramos(tramos).filter((t) => t.kind === 'study').slice(-1)[0] ?? null;
export const sesionAbierta = (sesiones) => (sesiones ?? []).find((s) => !s.ended_at) ?? null;

// «Tema › Subtema» · «Tema» · «Sin tema» (solo para tramos de estudio).
export function etiquetaTema(t) {
  if (!t?.topic_name) return 'Sin tema';
  return t.subtopic_name ? `${t.topic_name} › ${t.subtopic_name}` : t.topic_name;
}
export const textoEstado = (t) => (!t ? '' : t.kind === 'pause' ? 'En pausa' : t.kind === 'break' ? 'En descanso' : `Estudiando: ${etiquetaTema(t)}`);

// ---------- tiempos ----------
// Segundos de neto (estudio), pausa, descanso y bruto. Una sesión en curso necesita «ahora» (si no, null: no se inventa un tiempo).
export function tiemposSesion(sesion, tramos, ahora = null) {
  const ini = aMs(sesion?.started_at);
  const fin = sesion?.ended_at ? aMs(sesion.ended_at) : aMs(ahora);
  if (ini === null || fin === null) return null;
  const suma = (kind) => (tramos ?? []).filter((t) => t.kind === kind).reduce((acc, t) => {
    const a = aMs(t.started_at), b = t.ended_at ? aMs(t.ended_at) : fin;
    return a === null || b === null ? acc : acc + Math.max(0, b - a);
  }, 0);
  const seg = (ms) => Math.round(ms / 1000);
  return { bruto_seg: seg(Math.max(0, fin - ini)), neto_seg: seg(suma('study')), pausa_seg: seg(suma('pause')), descanso_seg: seg(suma('break')) };
}

// 3725 -> «1:02:05». Nunca negativo.
export function formatoReloj(seg) {
  const s = Math.max(0, Math.floor(Number(seg) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}
export const minDeSeg = (seg) => Math.round((Number(seg) || 0) / 60);
export const textoDuracionSeg = (seg) => formatoDuracion(minDeSeg(seg));

// ---------- validaciones comunes ----------
// Materia, tema y subtema elegidos. Devuelve un mensaje de error o null.
function errorSeleccion({ materiaId, temaId, subtemaId }, temas, subtemas) {
  if (subtemaId && !temaId) return 'Un subtema necesita su tema.';
  if (temaId && !(temas ?? []).some((t) => t.id === temaId && t.subject_id === materiaId && !t.archived)) return 'Ese tema no es de la materia o está archivado.';
  if (subtemaId && !(subtemas ?? []).some((s) => s.id === subtemaId && s.topic_id === temaId && !s.archived)) return 'Ese subtema no es del tema o está archivado.';
  return null;
}
const limpiarSeleccion = (x) => ({ materiaId: vacioANull(x.materiaId), temaId: vacioANull(x.temaId), subtemaId: vacioANull(x.subtemaId) });

// ¿La sesión en curso ya pasó el máximo de horas?
export const sesionVencida = (sesion, ahora) => !!sesion && !sesion.ended_at && aMs(ahora) !== null && aMs(ahora) - aMs(sesion.started_at) > MAX_MS;

// ---------- botón «Empezar» ----------
export function decidirInicio({ materiaId, temaId, subtemaId, ahora, abierta, materias, temas, subtemas }) {
  const mal = (error) => ({ error, datos: null, mensaje: null });
  if (aMs(ahora) === null) return mal('No pude leer la hora del dispositivo.');
  if (abierta) return mal(`Ya hay una sesión en curso desde ${etiquetaInstante(abierta.started_at)}. Terminala antes de empezar otra.`);
  const sel = limpiarSeleccion({ materiaId, temaId, subtemaId });
  if (!sel.materiaId) return mal('Elegí una materia.');
  if (!(materias ?? []).some((m) => m.id === sel.materiaId && !m.archived)) return mal('Esa materia no existe o está archivada.');
  const e = errorSeleccion(sel, temas, subtemas);
  if (e) return mal(e);
  const at = iso(aMs(ahora));
  return { error: null, datos: { subject_id: sel.materiaId, topic_id: sel.temaId, subtopic_id: sel.subtemaId, at }, mensaje: `Empezaste a las ${horaTexto(at)}.` };
}

// ---------- pausa, descanso, seguir y cambiar de tema ----------
const KIND_DE = { pausa: 'pause', descanso: 'break', seguir: 'study', cambiar: 'study' };
export function decidirCambio({ sesion, tramos, accion, temaId, subtemaId, ahora, temas, subtemas }) {
  const mal = (error) => ({ error, datos: null, mensaje: null });
  if (!sesion || sesion.ended_at) return mal('No hay una sesión en curso.');
  if (!KIND_DE[accion]) return mal('Esa acción no existe.');
  const actual = tramoActual(tramos);
  if (!actual) return mal('La sesión no tiene un tramo en curso. Actualizá la pantalla.');
  if (aMs(ahora) === null) return mal('No pude leer la hora del dispositivo.');
  if (aMs(ahora) < aMs(actual.started_at)) return mal('La hora actual es anterior al inicio del tramo actual: revisá la hora del dispositivo.');
  if (aMs(ahora) - aMs(sesion.started_at) > MAX_MS) return mal(`Pasaron más de ${MAX_HORAS_SESION} horas desde que empezó la sesión (${etiquetaInstante(sesion.started_at)}). Terminala poniendo la hora real.`);
  const kind = KIND_DE[accion];
  if (accion === 'pausa' && actual.kind === 'pause') return mal('Ya estás en pausa.');
  if (accion === 'descanso' && actual.kind === 'break') return mal('Ya estás en descanso.');
  if (accion === 'seguir' && actual.kind === 'study') return mal('Ya estás estudiando.');
  if (accion === 'cambiar' && actual.kind !== 'study') return mal('Para cambiar de tema primero tocá «Seguir estudiando».');
  const at = iso(aMs(ahora));
  if (kind !== 'study') return { error: null, datos: { kind, topic_id: null, subtopic_id: null, at }, mensaje: `${kind === 'pause' ? 'Pausa' : 'Descanso'} desde las ${horaTexto(at)}.` };
  const sel = limpiarSeleccion({ materiaId: sesion.subject_id, temaId, subtemaId });
  const e = errorSeleccion(sel, temas, subtemas);
  if (e) return mal(e);
  if (accion === 'cambiar' && (actual.topic_id ?? null) === sel.temaId && (actual.subtopic_id ?? null) === sel.subtemaId) return mal('Elegiste el mismo tema que ya estás estudiando.');
  return { error: null, datos: { kind, topic_id: sel.temaId, subtopic_id: sel.subtemaId, at },
    mensaje: accion === 'cambiar' ? `Cambiaste de tema a las ${horaTexto(at)}.` : `Seguís estudiando desde las ${horaTexto(at)}.` };
}

// ---------- terminar ----------
export function mensajeCierre(sesion, tramos, finISO, desdeAviso = false) {
  const cerrada = { ...sesion, ended_at: finISO };
  const cerrados = (tramos ?? []).map((t) => (t.ended_at ? t : { ...t, ended_at: finISO }));
  const t = tiemposSesion(cerrada, cerrados);
  const prefijo = desdeAviso ? 'Registrado desde el aviso' : 'Sesión terminada';
  return `${prefijo}: de ${horaTexto(sesion.started_at)} a ${horaTexto(finISO)} · bruto ${textoDuracionSeg(t.bruto_seg)}, neto ${textoDuracionSeg(t.neto_seg)}.`;
}

// fin: la hora de fin (por defecto «ahora»). Para el botón «Terminar» es ahora; para el aviso vencido, la que se escribe a mano.
export function decidirTerminar({ sesion, tramos, ahora, fin = null }) {
  const mal = (error) => ({ error, datos: null, mensaje: null });
  if (!sesion || sesion.ended_at) return mal('No hay una sesión en curso.');
  if (aMs(ahora) === null) return mal('No pude leer la hora del dispositivo.');
  const f = aMs(fin ?? ahora);
  if (f === null) return mal('La hora de fin no es válida.');
  if (f > aMs(ahora) + TOLERANCIA_FUTURO) return mal('La hora de fin está en el futuro.');
  if (f <= aMs(sesion.started_at)) return mal('La hora de fin tiene que ser posterior al inicio.');
  if (f - aMs(sesion.started_at) > MAX_MS) return mal(`Una sesión no puede durar más de ${MAX_HORAS_SESION} horas: poné la hora de fin real.`);
  const actual = tramoActual(tramos);
  if (actual && f < aMs(actual.started_at)) return mal(`La hora de fin es anterior al inicio del tramo actual (${horaTexto(actual.started_at)}).`);
  const at = iso(f);
  return { error: null, datos: { at }, mensaje: mensajeCierre(sesion, tramos, at) };
}

// ---------- toque sobre el aviso ----------
// El service worker guardó la hora EXACTA del toque. En una sesión en curso, el toque TERMINA la sesión ('cerrar'). 'ignorar' = no corresponde,
// se descarta; 'corregir' = la hora es válida pero la sesión lleva más de 12 horas: hay que poner a mano la hora real. Siempre se
// descarta de la cola (si guardar falla por la conexión, quien llama NO lo descarta y se reintenta).
export function decidirToqueEstudio({ sesion, tramos, toque, ahora }) {
  const ignorar = (mensaje) => ({ accion: 'ignorar', ended_at: null, mensaje });
  const ms = aMs(toque?.iso);
  if (ms === null) return ignorar('Un toque guardado tenía una hora inválida y se descartó.');
  const cuando = etiquetaInstante(toque.iso);
  if (!sesion || sesion.ended_at) return ignorar(`El toque del aviso (${cuando}) ya no corresponde a una sesión en curso: se descartó.`);
  const idAviso = toque.datos?.sesionId;
  if (idAviso && idAviso !== sesion.id) return ignorar(`El toque del aviso (${cuando}) era de otra sesión de estudio: se descartó.`);
  if (ms <= aMs(sesion.started_at)) return ignorar(`La hora del toque (${cuando}) es anterior al inicio de la sesión en curso: se descartó. Si hace falta, corregí a mano.`);
  const actual = tramoActual(tramos);
  if (actual && ms < aMs(actual.started_at)) return ignorar(`La hora del toque (${cuando}) es anterior al inicio del tramo actual: se descartó. Si hace falta, corregí a mano.`);
  if (aMs(ahora) !== null && ms > aMs(ahora) + TOLERANCIA_FUTURO) return ignorar(`La hora del toque (${cuando}) está en el futuro según el reloj del dispositivo: se descartó.`);
  if (ms - aMs(sesion.started_at) > MAX_MS) {
    return { accion: 'corregir', ended_at: null,
      mensaje: `Tocaste el aviso (${cuando}), pero pasaron más de ${MAX_HORAS_SESION} horas desde que empezó la sesión (${etiquetaInstante(sesion.started_at)}). Poné la hora de fin real.` };
  }
  const fin = iso(ms);
  return { accion: 'cerrar', ended_at: fin, mensaje: mensajeCierre(sesion, tramos, fin, true) };
}

// ---------- cargar a mano y corregir ----------
const superpone = (ini, fin, otras, idActual, ahora) => (otras ?? []).find((o) => {
  if (o.id === idActual) return false;
  const a = aMs(o.started_at), b = o.ended_at ? aMs(o.ended_at) : (aMs(ahora) ?? Infinity);
  return a !== null && b !== null && a < fin && b > ini;
}) ?? null;

function aEnteroMin(texto, nombre) {
  const t = String(texto ?? '').trim();
  if (t === '') return { valor: 0, error: null };
  if (!/^\d+$/.test(t)) return { valor: null, error: `«${nombre}» tiene que ser un número entero de minutos, 0 o más.` };
  const n = Number(t);
  if (n > MAX_MIN_PAUSA) return { valor: null, error: `«${nombre}» no puede pasar de ${MAX_MIN_PAUSA} minutos.` };
  return { valor: n, error: null };
}

// form: { materiaId, temaId, subtemaId, inicio, fin, pausa, descanso } (inicio y fin como «AAAA-MM-DDTHH:MM»). otras: las demás sesiones cercanas.
export function validarSesionManual(form, ahora, otras, { materias, temas, subtemas }) {
  const mal = (error) => ({ error, datos: null });
  if (aMs(ahora) === null) return mal('No pude leer la hora del dispositivo.');
  const sel = limpiarSeleccion(form);
  if (!sel.materiaId) return mal('Elegí una materia.');
  if (!(materias ?? []).some((m) => m.id === sel.materiaId && !m.archived)) return mal('Esa materia no existe o está archivada.');
  const e = errorSeleccion(sel, temas, subtemas);
  if (e) return mal(e);
  const ini = localAInstante(form.inicio), fin = localAInstante(form.fin);
  if (!ini) return mal('Poné una hora de inicio válida.');
  if (!fin) return mal('Poné una hora de fin válida.');
  const a = aMs(ini), b = aMs(fin);
  if (b > aMs(ahora) + TOLERANCIA_FUTURO) return mal('La hora de fin está en el futuro.');
  if (b <= a) return mal('La hora de fin tiene que ser posterior al inicio.');
  if (b - a > MAX_MS) return mal(`Una sesión no puede durar más de ${MAX_HORAS_SESION} horas.`);
  const p = aEnteroMin(form.pausa, 'Pausa (min)'); if (p.error) return mal(p.error);
  const d = aEnteroMin(form.descanso, 'Descanso (min)'); if (d.error) return mal(d.error);
  if ((b - a) / 1000 - 60 * (p.valor + d.valor) < 60) return mal('El estudio neto (sin pausas ni descansos) tiene que ser de al menos 1 minuto.');
  const otra = superpone(a, b, otras, null, ahora);
  if (otra) return mal(`Se superpone con otra sesión (${etiquetaInstante(otra.started_at)}${otra.ended_at ? ` a ${horaTexto(otra.ended_at)}` : ', en curso'}).`);
  return { error: null, datos: { subject_id: sel.materiaId, topic_id: sel.temaId, subtopic_id: sel.subtemaId, started_at: ini, ended_at: fin, pause_min: p.valor, break_min: d.valor } };
}

export const formularioCorreccion = (sesion) => ({ inicio: instanteALocal(sesion?.started_at) ?? '', fin: instanteALocal(sesion?.ended_at) ?? '' });

// Corrige inicio y fin de una sesión YA TERMINADA: se mueven el comienzo del primer tramo y el final del último (los del medio no se tocan).
export function validarCorreccion(form, sesion, tramos, ahora, otras) {
  const mal = (error) => ({ error, datos: null });
  if (!sesion?.ended_at) return mal('Solo se puede corregir una sesión terminada.');
  if (aMs(ahora) === null) return mal('No pude leer la hora del dispositivo.');
  const ini = localAInstante(form.inicio), fin = localAInstante(form.fin);
  if (!ini) return mal('Poné una hora de inicio válida.');
  if (!fin) return mal('Poné una hora de fin válida.');
  const a = aMs(ini), b = aMs(fin);
  if (b > aMs(ahora) + TOLERANCIA_FUTURO) return mal('La hora de fin está en el futuro.');
  if (b <= a) return mal('La hora de fin tiene que ser posterior al inicio.');
  if (b - a > MAX_MS) return mal(`Una sesión no puede durar más de ${MAX_HORAS_SESION} horas.`);
  const ord = ordenarTramos(tramos);
  const primero = ord[0], ultimo = ord[ord.length - 1];
  if (primero && a > aMs(primero.ended_at)) return mal(`El inicio no puede ser posterior al final del primer tramo (${horaTexto(primero.ended_at)}).`);
  if (ultimo && b < aMs(ultimo.started_at)) return mal(`El fin no puede ser anterior al comienzo del último tramo (${horaTexto(ultimo.started_at)}).`);
  const otra = superpone(a, b, otras, sesion.id, ahora);
  if (otra) return mal(`Se superpone con otra sesión (${etiquetaInstante(otra.started_at)}${otra.ended_at ? ` a ${horaTexto(otra.ended_at)}` : ', en curso'}).`);
  return { error: null, datos: { started_at: ini, ended_at: fin } };
}

// ---------- resumen del día ----------
// Sesiones CERRADAS que terminaron ese día, por hora de inicio. tramosDe(id) devuelve los tramos de una sesión. Sin sesiones todo es null.
export function resumenDiaEstudio(sesiones, tramosDe, fecha) {
  const delDia = (sesiones ?? []).filter((s) => s.ended_at && fechaDeInstante(s.ended_at) === fecha)
    .sort((a, b) => (aMs(a.started_at) ?? 0) - (aMs(b.started_at) ?? 0));
  if (!delDia.length) return { sesiones: [], bruto_seg: null, neto_seg: null };
  const filas = delDia.map((s) => { const tramos = ordenarTramos(tramosDe(s.id) ?? []); return { sesion: s, tramos, tiempos: tiemposSesion(s, tramos) }; });
  return { sesiones: filas, bruto_seg: filas.reduce((x, f) => x + f.tiempos.bruto_seg, 0), neto_seg: filas.reduce((x, f) => x + f.tiempos.neto_seg, 0) };
}

// Una línea por tramo: «10:00–10:20 · Estudio: Tema 1 (20 min)».
export function lineasTramos(tramos) {
  return ordenarTramos(tramos).filter((t) => t.ended_at).map((t) => {
    const min = Math.round((aMs(t.ended_at) - aMs(t.started_at)) / MINUTO);
    const que = t.kind === 'study' ? `Estudio: ${etiquetaTema(t)}` : ETIQUETA_TRAMO[t.kind] ?? t.kind;
    return `${horaTexto(t.started_at)}–${horaTexto(t.ended_at)} · ${que} (${formatoDuracion(min)})`;
  });
}
