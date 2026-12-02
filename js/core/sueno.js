// Lógica pura del SUEÑO (hito 4-1a): registros de noche y siesta con hora de inicio y de fin. Sin pantalla ni base de datos.
// Pruebas en tests/sueno.test.mjs. Cada registro es una fila de sleep_sessions: tipo (night / nap), started_at, ended_at
// (null = en curso) y nota. Puede haber VARIOS por día (noche + siestas), pero solo uno en curso a la vez.
// Reglas que respeta:
// - Todas las horas se muestran y se escriben en hora de Argentina (UTC-3 todo el año, sin horario de verano desde 2009);
//   en la base se guardan como instantes (timestamptz). Las cuentas son aritmética pura: se ven igual en cualquier navegador.
// - Un registro cuenta para el día en que TERMINÓ (la noche de ayer a hoy cuenta para hoy). Un registro en curso todavía no
//   cuenta para ningún día.
// - Un día sin registros es «sin dato» (null), nunca 0 horas.
// - Cada noche puede tener, además, la hora en que te DESPERTASTE (distinta de la de levantarte), la conciliación, cuántos despertares
//   tuviste y cuántos minutos estuviste despierto de noche (4-2a). Todo opcional: vacío = sin dato, nunca 0.
//   HORAS EFECTIVAS = (hora de despertar − hora de acostarte) − minutos despierto. El rato que pasás en la cama después de
//   despertarte NO cuenta. La conciliación se registra pero NO se resta (decisión del usuario). Si falta la hora de despertar se usa
//   la de levantarte y el resultado queda marcado como estimado, con el motivo.
// - Historial (4-2b): promedios de los últimos 7, 14 o 30 días solo sobre los días con dato, con las noches estimadas contadas y marcadas.
// - Las funciones reciben «ahora» como texto ISO (por ejemplo new Date().toISOString()) para poder probarlas con horas fijas.
import { sumarDias } from './fechas.js';

const TIPOS = ['night', 'nap'];
export const ETIQUETA_TIPO = { night: 'Noche', nap: 'Siesta' };
export const ACCION_INICIO = { night: 'Me acuesto', nap: 'Empiezo una siesta' };
export const ACCION_FIN = { night: 'Me levanté', nap: 'Terminé la siesta' };
export const MAX_HORAS = 24;                             // coincide con el check de la tabla (011_sueno.sql)
export const MAX_NOTA = 500;
export const MAX_CONCILIACION = 600, MAX_DESPERTARES = 50, MAX_DESPIERTO = 1440;     // coinciden con los checks de 013_sueno_detalle.sql

const OFFSET_MS = 3 * 3600000;                           // Argentina = UTC-3
const MINUTO = 60000;
const TOLERANCIA_FUTURO = MINUTO;                        // el reloj del celular y los minutos enteros del formulario no coinciden al segundo

const aMs = (iso) => {
  if (iso == null || iso === '') return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
};

// ---------- horas ----------
// Instante (ISO) -> «AAAA-MM-DDTHH:MM» en hora de Argentina (el formato de <input type="datetime-local">). null si no es válido.
export function instanteALocal(iso) {
  const ms = aMs(iso);
  return ms === null ? null : new Date(ms - OFFSET_MS).toISOString().slice(0, 16);
}

// «AAAA-MM-DDTHH:MM» en hora de Argentina -> instante ISO (UTC). null si está vacío, mal escrito o es un día que no existe (30/2).
export function localAInstante(texto) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/.exec(String(texto ?? '').trim());
  if (!m) return null;
  const ms = Date.parse(`${m[1]}T${m[2]}:00Z`);
  if (Number.isNaN(ms)) return null;
  const iso = new Date(ms + OFFSET_MS).toISOString();
  return instanteALocal(iso) === `${m[1]}T${m[2]}` ? iso : null;     // ida y vuelta: rechaza 2026-02-30 y horas 25:00
}

// «HH:MM:SS» en hora de Argentina (para mostrar con qué precisión se capturó una hora).
export function horaSegundos(iso) {
  const ms = aMs(iso);
  return ms === null ? null : new Date(ms - OFFSET_MS).toISOString().slice(11, 19);
}

export const fechaDeInstante = (iso) => instanteALocal(iso)?.slice(0, 10) ?? null;     // «AAAA-MM-DD»
export const horaTexto = (iso) => instanteALocal(iso)?.slice(11, 16) ?? null;          // «HH:MM»

// «18/11 23:40» (día y hora de Argentina), para mensajes.
export function etiquetaInstante(iso) {
  const l = instanteALocal(iso);
  return l ? `${Number(l.slice(8, 10))}/${Number(l.slice(5, 7))} ${l.slice(11, 16)}` : '';
}

// Instantes de inicio y fin (exclusivo) de un día de Argentina, para pedirle a la base «lo que terminó ese día».
export const limitesDelDia = (fecha) => ({ desde: localAInstante(`${fecha}T00:00`), hasta: localAInstante(`${sumarDias(fecha, 1)}T00:00`) });

// ---------- duraciones ----------
export function minutosEntre(inicio, fin) {
  const a = aMs(inicio), b = aMs(fin);
  return a === null || b === null ? null : Math.round((b - a) / MINUTO);
}

// 450 -> «7 h 30 min» · 480 -> «8 h» · 45 -> «45 min» · null -> «sin dato»
export function formatoDuracion(min) {
  if (min == null || Number.isNaN(min)) return 'sin dato';
  const h = Math.floor(min / 60), m = min % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

// Duración de un registro: cerrado = fin - inicio; en curso = hasta «ahora» (si se pasa); si no, null.
export const duracionMin = (s, ahora = null) => (s?.ended_at ? minutosEntre(s.started_at, s.ended_at) : ahora ? minutosEntre(s?.started_at, ahora) : null);

export const sesionAbierta = (sesiones) => (sesiones ?? []).find((s) => !s.ended_at) ?? null;

// ---------- validación ----------
// Datos del formulario manual -> campos listos para guardar. Reglas: tipo válido, inicio y fin válidos (el fin puede faltar solo
// al corregir un registro que sigue en curso), nada en el futuro, fin posterior al inicio, máximo 24 h, nota de hasta 500
// caracteres y sin superponerse con otro registro (otras = los demás registros; el que se edita se pasa en idActual).
// Solo las NOCHES llevan: despertar (hora en que te despertaste, entre acostarte y levantarte), conciliación, despertares y minutos
// despierto. Los números son enteros de 0 en adelante; vacío = sin dato.
function aEntero(texto, max, nombre) {
  const t = String(texto ?? '').trim();
  if (t === '') return { valor: null, error: null };
  if (!/^\d+$/.test(t)) return { valor: null, error: `«${nombre}» tiene que ser un número entero, 0 o más.` };
  const n = Number(t);
  return n > max ? { valor: null, error: `«${nombre}» no puede pasar de ${max}.` } : { valor: n, error: null };
}

export function validarSesion({ tipo, inicio, fin, nota, despertar = '', conciliacion = '', despertares = '', minDespierto = '' },
  { ahora, otras = [], permitirAbierta = false, idActual = null } = {}) {
  const mal = (error) => ({ error, datos: null });
  if (!TIPOS.includes(tipo)) return mal('Elegí si es noche o siesta.');
  const ini = localAInstante(inicio);
  if (!ini) return mal(String(inicio ?? '').trim() ? 'La hora de inicio no es válida.' : 'Completá la hora de inicio.');
  const hay = String(fin ?? '').trim() !== '';
  const fn = hay ? localAInstante(fin) : null;
  if (hay && !fn) return mal('La hora de fin no es válida.');
  if (!hay && !permitirAbierta) return mal('Completá la hora de fin.');
  if (aMs(ahora) === null) return mal('No pude leer la hora del dispositivo.');
  const tope = aMs(ahora) + TOLERANCIA_FUTURO;
  if (aMs(ini) > tope) return mal('La hora de inicio no puede estar en el futuro.');
  if (fn && aMs(fn) > tope) return mal('La hora de fin no puede estar en el futuro.');
  if (fn && aMs(fn) <= aMs(ini)) return mal('La hora de fin tiene que ser posterior a la de inicio.');
  if (fn && aMs(fn) - aMs(ini) > MAX_HORAS * 3600000) return mal(`Un registro no puede durar más de ${MAX_HORAS} horas.`);
  const textoNota = String(nota ?? '').trim();
  if (textoNota.length > MAX_NOTA) return mal(`La nota no puede pasar de ${MAX_NOTA} caracteres.`);

  const detalle = { woke_at: null, latency_min: null, awakenings: null, awake_min: null };
  const hayDetalle = [despertar, conciliacion, despertares, minDespierto].some((x) => String(x ?? '').trim() !== '');
  if (tipo === 'nap' && hayDetalle) return mal('Las siestas no llevan hora de despertar, conciliación ni despertares.');
  if (tipo === 'night') {
    if (String(despertar ?? '').trim() !== '') {
      const w = localAInstante(despertar);
      if (!w) return mal('La hora en que te despertaste no es válida.');
      if (aMs(w) <= aMs(ini)) return mal('La hora en que te despertaste tiene que ser posterior a la de acostarte.');
      if (fn && aMs(w) > aMs(fn)) return mal('La hora en que te despertaste no puede ser posterior a la de levantarte.');
      if (aMs(w) > tope) return mal('La hora en que te despertaste no puede estar en el futuro.');
      if (aMs(w) - aMs(ini) > MAX_HORAS * 3600000) return mal(`Un registro no puede durar más de ${MAX_HORAS} horas.`);
      detalle.woke_at = w;
    }
    for (const [campo, texto, max, nombre] of [['latency_min', conciliacion, MAX_CONCILIACION, 'Conciliación (minutos)'],
      ['awakenings', despertares, MAX_DESPERTARES, 'Despertares'], ['awake_min', minDespierto, MAX_DESPIERTO, 'Minutos despierto']]) {
      const r = aEntero(texto, max, nombre);
      if (r.error) return mal(r.error);
      detalle[campo] = r.valor;
    }
    if (detalle.awake_min > 0 && detalle.awakenings === 0) return mal('Si estuviste despierto de noche, tiene que haber al menos un despertar.');
    const hasta = detalle.woke_at ?? fn;
    if (detalle.awake_min !== null && hasta && detalle.awake_min > minutosEntre(ini, hasta)) {
      return mal(`Los minutos despierto no pueden superar el tiempo entre que te acostaste y te ${detalle.woke_at ? 'despertaste' : 'levantaste'}.`);
    }
  }

  const hastaEfectivo = fn ?? ahora;                                   // un registro en curso se considera hasta ahora
  for (const o of otras) {
    if (idActual && o.id === idActual) continue;
    const oFin = o.ended_at ?? ahora;
    if (aMs(ini) < aMs(oFin) && aMs(o.started_at) < aMs(hastaEfectivo)) {
      return mal(`Se superpone con otro registro de sueño (${ETIQUETA_TIPO[o.kind] ?? 'sueño'} de ${etiquetaInstante(o.started_at)}${o.ended_at ? ` a ${etiquetaInstante(o.ended_at)}` : ', en curso'}).`);
    }
  }
  return { error: null, datos: { kind: tipo, started_at: ini, ended_at: fn, note: textoNota || null, ...detalle } };
}

// Valores iniciales del formulario para corregir un registro (todo como texto, vacío si no hay dato).
const comoTexto = (n) => (n === null || n === undefined ? '' : String(n));
export const formularioDeSesion = (s) => ({
  tipo: s.kind, inicio: instanteALocal(s.started_at) ?? '', fin: s.ended_at ? (instanteALocal(s.ended_at) ?? '') : '', nota: s.note ?? '',
  despertar: s.woke_at ? (instanteALocal(s.woke_at) ?? '') : '', conciliacion: comoTexto(s.latency_min),
  despertares: comoTexto(s.awakenings), minDespierto: comoTexto(s.awake_min)
});

// ---------- tiempo dormido (horas efectivas) ----------
// Para una NOCHE cerrada: { en_cama_min (acostarte → levantarte), efectivos_min (acostarte → despertarte, menos los minutos despierto),
// estimado, avisos }. Si falta la hora de despertar se usa la de levantarte, y si faltan los minutos despierto no se descuenta nada:
// en los dos casos queda estimado = true y avisos dice por qué (nunca se presenta como dato exacto). Siestas y registros en curso: null.
export function tiempoDormido(s) {
  if (!s || s.kind !== 'night' || !s.ended_at) return null;
  const avisos = [];
  if (!s.woke_at) avisos.push('sin hora de despertar: se tomó la de levantarte');
  if (s.awake_min === null || s.awake_min === undefined) avisos.push('sin minutos despierto cargados');
  const hasta = s.woke_at ?? s.ended_at;
  return { en_cama_min: minutosEntre(s.started_at, s.ended_at),
    efectivos_min: Math.max(0, minutosEntre(s.started_at, hasta) - (s.awake_min ?? 0)), estimado: avisos.length > 0, avisos };
}

// Línea de detalle de una noche cerrada para las listas: «Despertaste 06:40 · Efectivas 6 h 30 min · Conciliación 15 min · 2 despertares ·
// 30 min despierto». Solo muestra lo que hay (un 0 cargado sí se muestra; lo que falta no). «≈» = horas efectivas estimadas.
export function detalleNoche(s) {
  if (!s || s.kind !== 'night') return '';
  const partes = [];
  if (s.woke_at) partes.push(`Despertaste ${horaTexto(s.woke_at)}`);
  const t = tiempoDormido(s);
  if (t) partes.push(`Efectivas ${t.estimado ? '≈ ' : ''}${formatoDuracion(t.efectivos_min)}`);
  if (s.latency_min != null) partes.push(`Conciliación ${formatoDuracion(s.latency_min)}`);
  if (s.awakenings != null) partes.push(`${s.awakenings} ${s.awakenings === 1 ? 'despertar' : 'despertares'}`);
  if (s.awake_min != null) partes.push(`${formatoDuracion(s.awake_min)} despierto`);
  return partes.join(' · ');
}

// Mensaje al cerrar un registro (con el botón o desde el aviso). Dice lo que se sabe sin presentar estimaciones como exactas.
export function mensajeCierre(sesion, finISO, desdeAviso = false) {
  const prefijo = desdeAviso ? 'Registrado desde el aviso' : 'Registrado';
  if (sesion.kind !== 'night') {
    const dur = formatoDuracion(minutosEntre(sesion.started_at, finISO));
    return desdeAviso ? `${prefijo}: terminaste la siesta a las ${horaTexto(finISO)} (la siesta duró ${dur}).` : `${prefijo}: la siesta duró ${dur}.`;
  }
  if (sesion.woke_at) {
    return `${prefijo}: te levantaste a las ${horaTexto(finISO)} (dormiste ${formatoDuracion(minutosEntre(sesion.started_at, sesion.woke_at))} hasta despertarte).`;
  }
  return `${prefijo}: te levantaste a las ${horaTexto(finISO)} (estuviste ${formatoDuracion(minutosEntre(sesion.started_at, finISO))} en la cama).`;
}

// ---------- botones «Me acuesto» / «Me desperté» / «Me levanté» ----------
// Empezar: toma la hora de «ahora». No deja empezar si ya hay uno en curso.
export function decidirInicio({ tipo, ahora, sesiones }) {
  if (!TIPOS.includes(tipo)) return { error: 'Elegí si es noche o siesta.', datos: null };
  if (aMs(ahora) === null) return { error: 'No pude leer la hora del dispositivo.', datos: null };
  const abierta = sesionAbierta(sesiones);
  if (abierta) return { error: `Ya hay un registro en curso desde ${etiquetaInstante(abierta.started_at)}. Terminalo antes de empezar otro.`, datos: null };
  return { error: null, datos: { kind: tipo, started_at: new Date(aMs(ahora)).toISOString() } };
}

// Comprobaciones comunes de «ahora» frente al registro en curso. Devuelve un mensaje de error o null.
function revisarAhora(sesion, ahora) {
  if (aMs(ahora) === null) return 'No pude leer la hora del dispositivo.';
  if (aMs(ahora) <= aMs(sesion.started_at)) return 'La hora actual es anterior al inicio del registro: corregí la hora de inicio.';
  if (aMs(ahora) - aMs(sesion.started_at) > MAX_HORAS * 3600000) {
    return `Pasaron más de ${MAX_HORAS} horas desde que empezó (${etiquetaInstante(sesion.started_at)}). Usá «Corregir» para poner la hora real.`;
  }
  return null;
}

// «Me desperté»: marca la hora de despertar de una noche en curso. Solo una vez por noche.
export function decidirDespertar({ sesion, ahora }) {
  const mal = (error) => ({ error, datos: null, mensaje: null });
  if (!sesion || sesion.ended_at) return mal('No hay un registro en curso.');
  if (sesion.kind !== 'night') return mal('Las siestas no llevan hora de despertar.');
  if (sesion.woke_at) return mal(`Ya marcaste que te despertaste a las ${horaTexto(sesion.woke_at)}.`);
  const reloj = revisarAhora(sesion, ahora);
  if (reloj) return mal(reloj);
  const w = new Date(aMs(ahora)).toISOString();
  return { error: null, datos: { woke_at: w },
    mensaje: `Registrado: te despertaste a las ${horaTexto(w)} (${formatoDuracion(minutosEntre(sesion.started_at, w))} desde que te acostaste). Cuando te levantes, tocá «Me levanté».` };
}

// «Me levanté»: toma la hora de «ahora». Falla si no hay nada en curso, si el reloj quedó antes del inicio o del despertar, o si pasaron
// más de 24 h (en ese caso se corrige a mano con la hora real: la base no acepta registros de más de 24 h).
export function decidirFin({ sesion, ahora }) {
  const mal = (error) => ({ error, datos: null, mensaje: null });
  if (!sesion || sesion.ended_at) return mal('No hay un registro en curso.');
  const reloj = revisarAhora(sesion, ahora);
  if (reloj) return mal(reloj);
  if (sesion.woke_at && aMs(ahora) < aMs(sesion.woke_at)) return mal('La hora actual es anterior a la de tu despertar: corregí a mano.');
  const fin = new Date(aMs(ahora)).toISOString();
  return { error: null, datos: { ended_at: fin }, mensaje: mensajeCierre(sesion, fin) };
}

// ---------- resumen por día ----------
// Registros CERRADOS que terminaron ese día. Sin registros todo es null (sin dato), nunca 0. Ordenados por hora de inicio.
//   noche_min = tiempo en la cama · efectivos_min = horas efectivas (estimado/avisos si faltan datos) · siesta_min · despertares,
//   despierto_min y conciliacion_min = suma de lo cargado (null si no se cargó nada).
export function resumenDia(sesiones, fecha) {
  const delDia = (sesiones ?? []).filter((s) => s.ended_at && fechaDeInstante(s.ended_at) === fecha)
    .sort((a, b) => aMs(a.started_at) - aMs(b.started_at));
  const noches = delDia.filter((s) => s.kind === 'night'), siestas = delDia.filter((s) => s.kind === 'nap');
  const sumar = (lista, f) => (lista.length ? lista.reduce((t, s) => t + f(s), 0) : null);
  const tiempos = noches.map(tiempoDormido);
  const cargado = (campo) => { const v = noches.map((s) => s[campo]).filter((x) => x !== null && x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
  return {
    fecha, cantidad: delDia.length,
    noche_min: sumar(noches, (s) => minutosEntre(s.started_at, s.ended_at)),
    efectivos_min: tiempos.length ? tiempos.reduce((t, x) => t + x.efectivos_min, 0) : null,
    estimado: tiempos.some((x) => x.estimado), avisos: [...new Set(tiempos.flatMap((x) => x.avisos))],
    siesta_min: sumar(siestas, (s) => minutosEntre(s.started_at, s.ended_at)),
    despertares: cargado('awakenings'), despierto_min: cargado('awake_min'), conciliacion_min: cargado('latency_min'),
    sesiones: delDia
  };
}

// ---------- historial por período (hito 4-2b) ----------
// Los últimos N días terminando en «hasta» (inclusive). Cada día sale de resumenDia (un registro cuenta para el día en que TERMINÓ).
// Los promedios se calculan SOLO sobre los días con dato (un día sin dato nunca cuenta como 0) y cada uno informa sobre cuántos días se
// calculó (n) de cuántos tiene el período (total). Las horas efectivas incluyen las noches estimadas (sin hora de despertar o sin minutos
// despierto) y dicen cuántas fueron: «estimadas». La hora de acostarte se promedia contando las horas anteriores a las 12:00 como del
// día siguiente (23:30 y 00:30 dan 00:00, no 12:00): se asume que una noche empieza después del mediodía.
export const PERIODOS = [7, 14, 30];
export const PERIODO_DEFECTO = 14;
const MEDIODIA = 12 * 60, DIA_MIN = 24 * 60;

const aMinutosDelDia = (iso) => {
  const t = horaTexto(iso);
  return t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null;
};

// Minutos desde medianoche -> «HH:MM» (da la vuelta pasadas las 24 h). Sin dato: null.
export function horaDeMinutos(min) {
  if (min == null || Number.isNaN(min)) return null;
  const m = ((Math.round(min) % DIA_MIN) + DIA_MIN) % DIA_MIN;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// Promedio de cantidades: 2 -> «2» · 1.5 -> «1,5» · sin dato -> «—».
export function formatoPromedio(n) {
  if (n == null || Number.isNaN(n)) return '—';
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : String(r).replace('.', ',');
}

const mediaDe = (valores) => {
  const v = valores.filter((x) => x !== null && x !== undefined);
  return { n: v.length, media: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null };
};

// sesiones: registros cerrados que terminaron en el período (los que no terminaron en él se ignoran solos). dias: cuántos días (entero ≥ 1).
// Devuelve { desde, hasta, total, dias (el más reciente primero), promedios, dias_con_siesta }. Cada día = resumenDia + acostarse_min / acostarse_texto
// (hora a la que te acostaste en la primera noche del día; null si no hubo noche).
export function resumenPeriodo(sesiones, hasta, dias) {
  if (!Number.isInteger(dias) || dias < 1) throw new RangeError('El período tiene que ser un número entero de días, 1 o más.');
  const lista = [];
  for (let i = 0; i < dias; i++) {
    const r = resumenDia(sesiones, sumarDias(hasta, -i));
    const primera = r.sesiones.find((s) => s.kind === 'night');
    const acostarse = primera ? aMinutosDelDia(primera.started_at) : null;
    lista.push({ ...r, acostarse_min: acostarse, acostarse_texto: horaDeMinutos(acostarse) });
  }
  const conEfectivas = lista.filter((d) => d.efectivos_min !== null);
  const efectivas = mediaDe(conEfectivas.map((d) => d.efectivos_min));
  const enCama = mediaDe(lista.map((d) => d.noche_min));
  const despertares = mediaDe(lista.map((d) => d.despertares));
  const conciliacion = mediaDe(lista.map((d) => d.conciliacion_min));
  const acostarse = mediaDe(lista.map((d) => (d.acostarse_min === null ? null : d.acostarse_min < MEDIODIA ? d.acostarse_min + DIA_MIN : d.acostarse_min)));
  const redondeado = (x) => (x.media === null ? null : Math.round(x.media));
  return {
    desde: sumarDias(hasta, -(dias - 1)), hasta, total: dias, dias: lista,
    promedios: {
      efectivos: { n: efectivas.n, valor: redondeado(efectivas), estimadas: conEfectivas.filter((d) => d.estimado).length },
      en_cama: { n: enCama.n, valor: redondeado(enCama) },
      despertares: { n: despertares.n, valor: despertares.media },
      conciliacion: { n: conciliacion.n, valor: redondeado(conciliacion) },
      acostarse: { n: acostarse.n, valor: acostarse.media === null ? null : Math.round(acostarse.media) % DIA_MIN, texto: horaDeMinutos(acostarse.media) }
    },
    dias_con_siesta: lista.filter((d) => d.siesta_min !== null).length
  };
}

// Líneas de texto de un día del historial (para la lista). Solo muestra lo que hay: lo que falta no se escribe y nunca aparece como 0.
// La segunda línea (si hay) explica por qué las horas efectivas son estimadas («≈»).
export function lineasDia(d) {
  if (!d?.cantidad) return ['Sin registros'];
  const p = [];
  if (d.acostarse_texto) p.push(`Te acostaste ${d.acostarse_texto}`);
  if (d.noche_min !== null) p.push(`En cama ${formatoDuracion(d.noche_min)}`);
  if (d.efectivos_min !== null) p.push(`Efectivas ${d.estimado ? '≈ ' : ''}${formatoDuracion(d.efectivos_min)}`);
  if (d.despertares !== null) p.push(`${d.despertares} ${d.despertares === 1 ? 'despertar' : 'despertares'}`);
  if (d.despierto_min !== null) p.push(`${formatoDuracion(d.despierto_min)} despierto`);
  if (d.conciliacion_min !== null) p.push(`Conciliación ${formatoDuracion(d.conciliacion_min)}`);
  if (d.siesta_min !== null) p.push(`Siestas ${formatoDuracion(d.siesta_min)}`);
  const lineas = [p.join(' · ')];
  if (d.efectivos_min !== null && d.estimado) lineas.push(`≈ Horas efectivas estimadas: ${d.avisos.join('; ')}.`);
  return lineas;
}

// ---------- toque sobre el aviso del sueño ----------
// El service worker guardó la hora EXACTA del toque (aunque la app estuviera cerrada). Acá se decide qué hacer con ella según el estado
// del registro en curso: en una noche que todavía no tiene hora de despertar, el toque es el DESPERTAR ('despertar'); en una noche
// ya despierta o en una siesta, es el fin ('cerrar'). 'ignorar' = no corresponde, se descarta; 'corregir' = la hora es válida pero el
// registro lleva más de 24 horas y la base no lo acepta: hay que corregirlo a mano. En todos los casos el toque se descarta de la
// cola (si guardar falla por la conexión, quien llama NO lo descarta y se reintenta).
export function decidirToqueSueno({ sesion, toque, ahora }) {
  const nada = { woke_at: null, ended_at: null };
  const ignorar = (mensaje) => ({ accion: 'ignorar', ...nada, mensaje });
  const ms = aMs(toque?.iso);
  if (ms === null) return ignorar('Un toque guardado tenía una hora inválida y se descartó.');
  const cuando = etiquetaInstante(toque.iso);
  if (!sesion || sesion.ended_at) return ignorar(`El toque del aviso (${cuando}) ya no corresponde a un registro en curso: se descartó.`);
  const idAviso = toque.datos?.sesionId;
  if (idAviso && idAviso !== sesion.id) return ignorar(`El toque del aviso (${cuando}) era de otro registro de sueño: se descartó.`);
  if (ms <= aMs(sesion.started_at)) return ignorar(`La hora del toque (${cuando}) es anterior al inicio del registro en curso: se descartó. Si hace falta, corregí a mano.`);
  // Un toque con la misma hora exacta que el despertar ya registrado es ESE mismo toque (por ejemplo, si se registró bien pero falló
  // limpiar la cola): se descarta; si no, se tomaría por el toque de levantarte y cerraría el registro sin que lo hayas tocado.
  if (sesion.woke_at && ms === aMs(sesion.woke_at)) return ignorar(`El toque del aviso (${cuando}) ya estaba registrado como tu despertar: se descartó.`);
  if (sesion.woke_at && ms < aMs(sesion.woke_at)) return ignorar(`La hora del toque (${cuando}) es anterior a tu despertar: se descartó. Si hace falta, corregí a mano.`);
  if (aMs(ahora) !== null && ms > aMs(ahora) + TOLERANCIA_FUTURO) return ignorar(`La hora del toque (${cuando}) está en el futuro según el reloj del dispositivo: se descartó.`);
  if (ms - aMs(sesion.started_at) > MAX_HORAS * 3600000) {
    return { accion: 'corregir', ...nada,
      mensaje: `Tocaste el aviso (${cuando}), pero pasaron más de ${MAX_HORAS} horas desde que empezó (${etiquetaInstante(sesion.started_at)}). Usá «Corregir» para poner la hora real.` };
  }
  const hora = new Date(ms).toISOString();
  if (sesion.kind === 'night' && !sesion.woke_at) {
    return { accion: 'despertar', woke_at: hora, ended_at: null,
      mensaje: `Registrado desde el aviso: te despertaste a las ${horaTexto(hora)} (${formatoDuracion(minutosEntre(sesion.started_at, hora))} desde que te acostaste). Cuando te levantes, tocá el aviso de nuevo.` };
  }
  return { accion: 'cerrar', woke_at: null, ended_at: hora, mensaje: mensajeCierre(sesion, hora, true) };
}
