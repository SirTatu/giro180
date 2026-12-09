// Vida en los informes (hito 4-3): sueño y acciones sociales por período, comparación con el período anterior, línea del registro diario y
// fragmentos para el INFORME GENERAL. Lógica pura; `areas.js` la enchufa a las áreas de Gym y Nutri. Reglas:
// - Los promedios del sueño salen de `resumenPeriodo` (solo sobre los días con dato, «N de M noches»; las noches con horas efectivas ESTIMADAS
//   entran y se cuentan aparte). Las noches justificadas entran en los promedios (son datos reales) y se cuentan aparte.
// - Sin dato en un período es «sin dato» / «sin base de comparación», nunca 0. Un dato que no se pudo leer es null y se avisa.
// - La alerta se evalúa a la fecha en que termina el período (hoy, en la semana en curso).
import { rango } from './fechas.js';
import { resumenDia, resumenPeriodo, formatoDuracion, formatoPromedio, lineasDia as lineasDiaSueno, fechaDeInstante } from './sueno.js';
import { clasificarNoche, evaluarAlerta, lineaAlerta, fmtHoras, parametrosAlerta } from './alerta_sueno.js';

const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const enRango = (f, p) => f >= p.desde && f <= p.hasta;

// ---------- cálculo ----------
function suenoPeriodo(sesiones, excepciones, p, minMin) {
  const dias = rango(p.desde, p.hasta).length;
  const r = resumenPeriodo(sesiones, p.hasta, dias);
  const cuentas = { baja: 0, ok: 0, no_concluyente: 0, justificada: 0 };
  for (const f of rango(p.desde, p.hasta)) {
    const c = clasificarNoche(sesiones, f, excepciones, minMin);
    if (c.estado in cuentas) cuentas[c.estado] += 1;
  }
  return {
    dias, efectivos: r.promedios.efectivos, en_cama: r.promedios.en_cama, acostarse: r.promedios.acostarse,
    despertares: r.promedios.despertares, conciliacion: r.promedios.conciliacion,
    bajas: cuentas.baja, ok: cuentas.ok, no_concluyentes: cuentas.no_concluyente, justificadas: cuentas.justificada
  };
}

function socialesPeriodo(acciones, p) {
  const delPeriodo = (acciones ?? []).filter((a) => enRango(fechaDeInstante(a.happened_at), p));
  const conDuracion = delPeriodo.filter((a) => a.duration_min != null);
  return { cantidad: delPeriodo.length, con_duracion: conDuracion.length, minutos: conDuracion.length ? conDuracion.reduce((t, a) => t + a.duration_min, 0) : null };
}

// sueno: { sesiones, excepciones, ajustes } · sociales: { acciones } — cada uno null si no se pudo leer. Devuelve null si no hay nada que calcular.
export function vidaArea({ sueno = null, sociales = null }, periodo, anterior) {
  const { minHoras, dias } = parametrosAlerta(sueno?.ajustes);
  const minMin = minHoras ? Math.round(minHoras * 60) : null;
  return {
    sueno: sueno ? {
      minHoras,
      actual: suenoPeriodo(sueno.sesiones, sueno.excepciones, periodo, minMin),
      anterior: suenoPeriodo(sueno.sesiones, sueno.excepciones, anterior, minMin),
      alerta: evaluarAlerta({ sesiones: sueno.sesiones, excepciones: sueno.excepciones, hoy: periodo.hasta, minHoras, dias })
    } : null,
    sociales: sociales ? { actual: socialesPeriodo(sociales.acciones, periodo), anterior: socialesPeriodo(sociales.acciones, anterior) } : null,
    faltantes: [...(sueno ? [] : ['sueño de Vida']), ...(sociales ? [] : ['acciones sociales de Vida'])]
  };
}

// ---------- textos ----------
const efectivas = (e) => (e.valor == null ? null : `${e.estimadas ? '≈ ' : ''}${formatoDuracion(e.valor)}`);

export function hayDatosVida(v) {
  if (!v) return false;
  const s = v.sueno, so = v.sociales;
  const suenoHay = !!s && [s.actual, s.anterior].some((x) => x.efectivos.n || x.justificadas);
  return suenoHay || (!!so && (so.actual.cantidad > 0 || so.anterior.cantidad > 0));
}

// Líneas «- …» para «Indicadores por área» y la nota del especialista de Vida.
export function lineasVida(v) {
  if (!v) return [];
  const L = [];
  const s = v.sueno;
  if (s) {
    const a = s.actual, b = s.anterior;
    if (a.efectivos.n) {
      L.push(`- Sueño, horas efectivas (promedio): ${efectivas(a.efectivos)} (${a.efectivos.n} de ${pl(a.dias, 'noche', 'noches')} con dato${a.efectivos.estimadas ? `; ≈ ${pl(a.efectivos.estimadas, 'estimada', 'estimadas')}` : ''}) · período anterior: ${b.efectivos.n ? efectivas(b.efectivos) : 'sin base de comparación'}`);
      const extras = [];
      if (a.acostarse.n) extras.push(`hora de acostarte (promedio) ${a.acostarse.texto}`);
      if (a.despertares.n) extras.push(`despertares ${formatoPromedio(a.despertares.valor)} por noche`);
      if (a.conciliacion.n) extras.push(`conciliación ${formatoDuracion(a.conciliacion.valor)}`);
      if (extras.length) L.push(`- Sueño, detalle: ${extras.join(' · ')}`);
    } else {
      L.push('- Sueño: sin noches registradas en el período (dato faltante, no incumplimiento).');
    }
    const juzgadas = a.bajas + a.ok + a.no_concluyentes;
    if (s.minHoras && (juzgadas || a.justificadas)) {
      const partes = [`${a.bajas} de ${pl(juzgadas, 'noche', 'noches')} con dato por debajo del mínimo (${fmtHoras(s.minHoras)})`];
      if (a.no_concluyentes) partes.push(`${pl(a.no_concluyentes, 'no concluyente', 'no concluyentes')} (horas estimadas sin poder asegurar)`);
      if (a.justificadas) partes.push(`${pl(a.justificadas, 'noche justificada', 'noches justificadas')} (no cuentan para la alerta)`);
      L.push(`- Sueño, noches bajas: ${partes.join(' · ')}`);
    }
    const al = lineaAlerta(s.alerta);
    if (al) L.push(`- **ALERTA DE SUEÑO:** ${al}`);
  }
  const so = v.sociales;
  if (so && (so.actual.cantidad || so.anterior.cantidad)) {
    const a = so.actual;
    const ant = so.anterior.cantidad ? pl(so.anterior.cantidad, 'acción', 'acciones') : 'sin acciones registradas';
    L.push(a.cantidad
      ? `- Acciones sociales: ${pl(a.cantidad, 'acción', 'acciones')}${a.minutos != null ? ` · ${formatoDuracion(a.minutos)} (${a.con_duracion} de ${a.cantidad} con duración)` : ''} · período anterior: ${ant}`
      : `- Acciones sociales: sin acciones registradas en el período · período anterior: ${ant}`);
  }
  if (v.faltantes.length) L.push(`- _No se pudieron leer: ${v.faltantes.join(', ')}. No significa que no existan._`);
  return L;
}

// Fragmentos cortos para la línea de Vida del INFORME GENERAL (solo texto agregado a la misma línea).
export function fragmentosVida(v) {
  if (!v) return [];
  const f = [];
  const s = v.sueno;
  if (s && s.actual.efectivos.n) f.push(`sueño ${efectivas(s.actual.efectivos)} efectivas (ant. ${s.anterior.efectivos.n ? efectivas(s.anterior.efectivos) : 'sin datos'})`);
  if (s && s.alerta.estado === 'alerta') f.push(`ALERTA de sueño: ${pl(s.alerta.racha, 'noche', 'noches')} seguidas bajo ${fmtHoras(s.minHoras)}`);
  if (v.sociales?.actual.cantidad) f.push(pl(v.sociales.actual.cantidad, 'acción social', 'acciones sociales'));
  return f;
}

// Líneas de la comparación semanal (solo si hay dato en alguno de los dos períodos).
export function comparacionVida(v) {
  if (!v) return [];
  const L = [];
  const s = v.sueno;
  if (s && (s.actual.efectivos.n || s.anterior.efectivos.n)) {
    L.push(`- Sueño, horas efectivas (promedio): ${s.actual.efectivos.n ? efectivas(s.actual.efectivos) : 'sin datos'} vs ${s.anterior.efectivos.n ? efectivas(s.anterior.efectivos) : 'sin datos'}`);
  }
  const so = v.sociales;
  if (so && (so.actual.cantidad || so.anterior.cantidad)) L.push(`- Acciones sociales: ${so.actual.cantidad} vs ${so.anterior.cantidad}`);
  return L;
}

// Registro diario: lo cargado ESE día. Sin dato ese día, no se dice nada.
export function lineasDiaVida({ fecha, sueno = null, sociales = null }) {
  const L = [];
  if (sueno) {
    const d = resumenDia(sueno.sesiones, fecha);
    const exc = (sueno.excepciones ?? []).find((e) => e.night_date === fecha);
    const justa = exc ? ` · noche justificada${exc.reason ? `: ${exc.reason}` : ''}` : '';
    if (d.cantidad) L.push(`- Sueño: ${lineasDiaSueno({ ...d, acostarse_texto: null })[0] || 'registrado'}${justa}`);
    else if (exc) L.push(`- Sueño: noche justificada${exc.reason ? `: ${exc.reason}` : ''} (sin registro)`);
  }
  if (sociales) {
    const del = (sociales.acciones ?? []).filter((a) => fechaDeInstante(a.happened_at) === fecha);
    if (del.length) {
      const conDur = del.filter((a) => a.duration_min != null);
      L.push(`- Sociales: ${pl(del.length, 'acción', 'acciones')}${conDur.length ? ` · ${formatoDuracion(conDur.reduce((t, a) => t + a.duration_min, 0))} (${conDur.length} de ${del.length} con duración)` : ''}`);
    }
  }
  return L;
}
