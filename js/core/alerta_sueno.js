// Vida: alerta de sueño insuficiente sostenido y noches justificadas (hito 4-3). Lógica pura, sin pantalla ni base.
// Reglas (decisiones del usuario):
// - Se calcula sobre las HORAS EFECTIVAS (`resumenDia` → `tiempoDormido`), contra `sleep_min_hours` (mínimo) y `sleep_alert_days` (cuántas noches
//   seguidas). Una noche cuenta para el día en que TERMINÓ; las siestas no entran; un día sin noche registrada es «sin dato».
// - Noche «baja» = horas efectivas por debajo del mínimo. Si las horas son ESTIMADAS (falta la hora de despertar o los minutos despierto) y ya
//   están por debajo del mínimo, cuenta como baja (lo real es igual o menor: la cuenta nunca resta de más). Si son estimadas y están en el mínimo
//   o por encima, es «no concluyente»: ni buena ni mala, y corta la racha (un dato dudoso no puede completar una alerta, pero tampoco la tapa).
// - Sostenido = N noches seguidas, todas «bajas», terminando hoy o ayer. Un día sin dato corta la racha (la falta de dato nunca es un
//   incumplimiento ni completa una alerta); «hoy» sin registrar todavía NO corta nada (el día no terminó), «ayer» sin registrar sí.
// - Noche justificada (fiesta, juntada, viaje…, cargada antes o después): ni corta ni suma a la racha, tenga o no dato y duerma bien o mal.
//   Las noches de alrededor se encadenan.
// - Sin el mínimo o sin los días en Ajustes no hay alerta (y se avisa que falta configurarla).
import { sumarDias, etiquetaLarga } from './fechas.js';
import { resumenDia, formatoDuracion, formatoPromedio } from './sueno.js';

export const MAX_MOTIVO = 120;                            // coincide con el check de 019_sueno_excepciones.sql
export const MAX_DIAS_ADELANTE = 60;                      // regla de la app: no se justifica más allá de 60 días
export const MOTIVOS_RAPIDOS = ['Fiesta', 'Juntada', 'Viaje', 'Otro'];       // atajos para escribir el motivo (no se guardan solos)
const MAX_REVISION = 120;                                 // tope de días hacia atrás que se recorren para armar la racha

const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const fechaOk = (f) => typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) && sumarDias(f, 0) === f;
export const fmtHoras = (horas) => `${formatoPromedio(horas)} h`;

// Los dos parámetros de Ajustes (`user_settings.settings`): mínimo de horas efectivas por noche y cuántas noches seguidas. null = sin configurar.
export const parametrosAlerta = (ajustes) => ({
  minHoras: typeof ajustes?.sleep_min_hours === 'number' && ajustes.sleep_min_hours > 0 ? ajustes.sleep_min_hours : null,
  dias: Number.isInteger(ajustes?.sleep_alert_days) && ajustes.sleep_alert_days >= 1 ? ajustes.sleep_alert_days : null
});

// ---------- noches justificadas ----------
// fecha = el día en que la noche TERMINA. existentes: filas de sleep_exceptions (night_date). Devuelve { error, datos: { night_date, reason } }.
export function validarExcepcion({ fecha, motivo }, { hoy, existentes = [] }) {
  if (!fechaOk(fecha)) return { error: 'Elegí el día en que termina la noche.', datos: null };
  if (fecha > sumarDias(hoy, MAX_DIAS_ADELANTE)) return { error: `Solo se puede justificar una noche hasta ${MAX_DIAS_ADELANTE} días hacia adelante.`, datos: null };
  if ((existentes ?? []).some((e) => e.night_date === fecha)) return { error: 'Esa noche ya está justificada.', datos: null };
  const texto = String(motivo ?? '').trim();
  if (texto.length > MAX_MOTIVO) return { error: `El motivo no puede pasar de ${MAX_MOTIVO} caracteres.`, datos: null };
  return { error: null, datos: { night_date: fecha, reason: texto || null } };
}

// «Noche del sábado 14/3 al domingo 15/3» (la noche que termina el 15).
export const etiquetaNoche = (fecha) => `Noche del ${etiquetaLarga(sumarDias(fecha, -1))} al ${etiquetaLarga(fecha)}`;

// ---------- una noche ----------
// Estados: 'justificada' (manda sobre todo lo demás) · 'sin_dato' (no hay noche que terminara ese día) · 'baja' · 'ok' · 'no_concluyente'.
// minMin = mínimo en minutos; si es null no se juzga (con noche: 'con_dato').
export function clasificarNoche(sesiones, fecha, excepciones, minMin) {
  const exc = (excepciones ?? []).find((e) => e.night_date === fecha) ?? null;
  const r = resumenDia(sesiones, fecha);
  const hayNoche = r.efectivos_min !== null;
  let estado;
  if (exc) estado = 'justificada';
  else if (!hayNoche) estado = 'sin_dato';
  else if (minMin == null) estado = 'con_dato';
  else if (r.efectivos_min < minMin) estado = 'baja';
  else estado = r.estimado ? 'no_concluyente' : 'ok';
  return { fecha, estado, efectivos_min: r.efectivos_min, estimado: hayNoche && r.estimado, motivo: exc ? exc.reason ?? null : null };
}

// ---------- la alerta ----------
// Devuelve { estado: 'sin_config' | 'sin_alerta' | 'alerta', racha, dias, minHoras, justificadas (las que se saltaron dentro de la racha),
// noches (las bajas de la racha, la más reciente primero), ultima (la más reciente o null), hoyPendiente }.
export function evaluarAlerta({ sesiones, excepciones, hoy, minHoras, dias }) {
  if (!(typeof minHoras === 'number' && minHoras > 0) || !Number.isInteger(dias) || dias < 1) {
    return { estado: 'sin_config', racha: 0, dias: null, minHoras: null, justificadas: 0, noches: [], ultima: null, hoyPendiente: false };
  }
  const minMin = Math.round(minHoras * 60);
  const clasificar = (f) => clasificarNoche(sesiones, f, excepciones, minMin);
  const hoyPendiente = clasificar(hoy).estado === 'sin_dato';
  let dia = hoyPendiente ? sumarDias(hoy, -1) : hoy;
  const noches = [];
  let justificadas = 0, pendientes = 0;
  for (let i = 0; i < MAX_REVISION; i++, dia = sumarDias(dia, -1)) {
    const c = clasificar(dia);
    if (c.estado === 'baja') { noches.push(c); justificadas += pendientes; pendientes = 0; }
    else if (c.estado === 'justificada') pendientes += 1;       // se salta; solo cuenta si después hay otra noche baja más atrás
    else break;
  }
  return { estado: noches.length >= dias ? 'alerta' : 'sin_alerta', racha: noches.length, dias, minHoras, justificadas, noches, ultima: noches[0] ?? null, hoyPendiente };
}

const textoNocheBaja = (n) => `${formatoDuracion(n.efectivos_min)}${n.estimado ? ' ≈' : ''}`;

// Línea de la alerta ACTIVA (o null si no hay alerta): para Sueño, Historial, Panel e informes.
export function lineaAlerta(ev) {
  if (!ev || ev.estado !== 'alerta') return null;
  const just = ev.justificadas ? ` No cuento ${pl(ev.justificadas, 'noche justificada', 'noches justificadas')}.` : '';
  return `Llevás ${ev.racha} noches seguidas por debajo de ${fmtHoras(ev.minHoras)} de horas efectivas (la última, ${etiquetaLarga(ev.ultima.fecha)}: ${textoNocheBaja(ev.ultima)}).${just}`;
}

// Líneas para la tarjeta de Vida → Sueño: la alerta, o cómo viene la racha, o que falta configurarla.
export function lineasEstadoAlerta(ev) {
  if (!ev) return [];
  if (ev.estado === 'sin_config') return ['Alerta de sueño sin configurar: cargá las horas efectivas mínimas y los días en Ajustes.'];
  if (ev.estado === 'alerta') return [lineaAlerta(ev)];
  if (ev.racha > 0) return [`Van ${pl(ev.racha, 'noche seguida', 'noches seguidas')} por debajo de ${fmtHoras(ev.minHoras)} de horas efectivas; la alerta salta a las ${ev.dias}.`];
  return [`Sin alerta: ninguna racha de noches por debajo de ${fmtHoras(ev.minHoras)} de horas efectivas.`];
}

// Panel de Central: { alerta: string | null, notas: string[] }. La nota de anoche solo aparece si hay una noche que terminó hoy.
export function notasPanelSueno({ sesiones, excepciones, hoy, evaluacion }) {
  const alerta = lineaAlerta(evaluacion);
  const notas = [];
  const c = clasificarNoche(sesiones, hoy, excepciones, evaluacion?.minHoras ? Math.round(evaluacion.minHoras * 60) : null);
  if (c.efectivos_min !== null) {
    notas.push(`Sueño de anoche: ${formatoDuracion(c.efectivos_min)}${c.estimado ? ' ≈' : ''} de horas efectivas${evaluacion?.minHoras ? ` (mínimo ${fmtHoras(evaluacion.minHoras)})` : ''}${c.estado === 'justificada' ? ' · noche justificada' + (c.motivo ? `: ${c.motivo}` : '') : ''}.`);
  } else if (c.estado === 'justificada') {
    notas.push(`Anoche justificada${c.motivo ? `: ${c.motivo}` : ''} (no cuenta para la alerta).`);
  }
  return { alerta, notas };
}
