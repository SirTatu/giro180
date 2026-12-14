// Estudio → Pomodoro (hito 4-6). Lógica pura, sin pantalla ni base. Reglas (decisiones del usuario):
// - El pomodoro es una forma de empezar una sesión del cronómetro: los focos son tramos de estudio y los descansos son tramos de descanso,
//   así el neto, el bruto, los temas y la lista del día funcionan igual (y el 4-7 los suma sin casos aparte).
// - Se configura: duración del foco, descanso corto, descanso largo y cuántos focos hay antes del descanso largo (25 / 5 / 15 / 4 por defecto).
// - Cambio de fase AUTOMÁTICO (pasa solo a la hora exacta del plan, aunque la app estuviera cerrada: al reabrirla se registra con esa hora) o MANUAL
//   (el foco sigue contando hasta que lo pasás vos). Al terminar el descanso largo la sesión TERMINA sola o SIGUE con otro ciclo.
// - Se puede pausar: la pausa congela el reloj del foco (el foco termina cuando se juntan los minutos de estudio configurados, sin contar la pausa).
// - Nada depende de un temporizador: la fase se calcula SIEMPRE con las horas guardadas. El reloj de la pantalla es solo para mostrar.
// - Con el celular bloqueado no suena nada (hito 4-6b, requiere servidor de notificaciones push).
import { horaTexto } from './sueno.js';
import { MAX_HORAS_SESION, ordenarTramos, ultimoEstudio } from './cronometro.js';

export const DEFECTO_POMODORO = { focus_min: 25, short_min: 5, long_min: 15, cycles: 4, phase_mode: 'auto', end_mode: 'stop' };
export const LIMITES_POMODORO = { focus_min: [1, 180], short_min: [1, 60], long_min: [1, 120], cycles: [1, 12] };   // coinciden con 025_estudio_pomodoro.sql
export const MODOS_FASE = { auto: 'Automático', manual: 'Manual' };
export const MODOS_FIN = { stop: 'Terminar la sesión', loop: 'Seguir con otro ciclo' };

const aMs = (iso) => { if (iso == null || iso === '') return null; const ms = Date.parse(iso); return Number.isNaN(ms) ? null : ms; };
const iso = (ms) => new Date(ms).toISOString();
const MAX_MS = MAX_HORAS_SESION * 3600000;

// ---------- el plan ----------
const esEntero = (x) => Number.isInteger(x);
// Un objeto guardado (configuración o plan de una sesión) -> plan completo, o null si no es válido.
export function planValido(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  for (const [k, [mn, mx]] of Object.entries(LIMITES_POMODORO)) if (!esEntero(obj[k]) || obj[k] < mn || obj[k] > mx) return null;
  if (!(obj.phase_mode in MODOS_FASE) || !(obj.end_mode in MODOS_FIN)) return null;
  return { focus_min: obj.focus_min, short_min: obj.short_min, long_min: obj.long_min, cycles: obj.cycles, phase_mode: obj.phase_mode, end_mode: obj.end_mode };
}
// Fila de study_pomodoro_settings (o null) -> plan. Sin fila o con datos raros se usan los valores por defecto.
export const planDeConfig = (fila) => planValido(fila) ?? { ...DEFECTO_POMODORO };
// Sesión -> su plan (la foto que quedó guardada al empezar), o null si es una sesión normal del cronómetro.
export const planDeSesion = (sesion) => planValido(sesion?.pomodoro);

const NOMBRES = { focus_min: 'El foco', short_min: 'El descanso corto', long_min: 'El descanso largo', cycles: 'Los focos antes del descanso largo' };
// form: { focus, short, long, cycles, phase, end } (textos). Mensajes iguales a los de la función SQL guardar_config_pomodoro.
export function validarConfigPomodoro(form) {
  const mal = (error) => ({ error, datos: null });
  const campos = [['focus', 'focus_min', 'minutos'], ['short', 'short_min', 'minutos'], ['long', 'long_min', 'minutos'], ['cycles', 'cycles', '']];
  const datos = {};
  for (const [campo, clave] of campos) {
    const t = String(form?.[campo] ?? '').trim();
    const [mn, mx] = LIMITES_POMODORO[clave];
    if (!/^\d+$/.test(t) || Number(t) < mn || Number(t) > mx) {
      return mal(clave === 'cycles' ? `${NOMBRES[clave]} tienen que ser de ${mn} a ${mx}.` : `${NOMBRES[clave]} tiene que ser de ${mn} a ${mx} minutos.`);
    }
    datos[clave] = Number(t);
  }
  if (!(form?.phase in MODOS_FASE)) return mal('Elegí si el cambio de fase es automático o manual.');
  if (!(form?.end in MODOS_FIN)) return mal('Elegí qué pasa al terminar el descanso largo.');
  return { error: null, datos: { ...datos, phase_mode: form.phase, end_mode: form.end } };
}

export const formularioConfig = (plan) => ({ focus: String(plan.focus_min), short: String(plan.short_min), long: String(plan.long_min), cycles: String(plan.cycles), phase: plan.phase_mode, end: plan.end_mode });

export function textoConfig(plan) {
  return `${plan.focus_min} min de foco · descanso corto ${plan.short_min} min · largo ${plan.long_min} min cada ${plan.cycles} ${plan.cycles === 1 ? 'foco' : 'focos'}`
    + ` · cambio ${plan.phase_mode === 'auto' ? 'automático' : 'manual'} · al final del descanso largo: ${plan.end_mode === 'stop' ? 'terminar la sesión' : 'seguir con otro ciclo'}`;
}

// ---------- en qué fase está la sesión ----------
// Se calcula SOLO con los tramos guardados y la hora «ahora». Los descansos del pomodoro son los tramos de descanso: el b-ésimo descanso viene
// después del foco b y es largo cuando b es múltiplo de «focos antes del largo». El foco acumula SOLO los tramos de estudio desde el último
// descanso (las pausas no cuentan; cambiar de tema dentro del foco no lo reinicia).
// Devuelve null si no hay un tramo en curso o «ahora» no es válida. Si no, un objeto con: fase ('foco' | 'corto' | 'largo'), numero (foco o
// descanso dentro del ciclo), ciclo, objetivoSeg, transcurridoSeg (lo estudiado en el foco, o lo que lleva el descanso), restanteSeg,
// restanteMs (negativo o 0 si ya se cumplió), vencida, enPausa.
export function estadoPomodoro(plan, tramos, ahora) {
  const ord = ordenarTramos(tramos), ahoraMs = aMs(ahora);
  const actual = ord.find((t) => !t.ended_at) ?? null;
  if (!actual || ahoraMs === null) return null;
  const idxDescansos = ord.map((t, i) => (t.kind === 'break' ? i : -1)).filter((i) => i >= 0);
  const b = idxDescansos.length;
  const armar = (fase, numero, objetivoSeg, transcurridoMs, enPausa) => {
    const restanteMs = objetivoSeg * 1000 - transcurridoMs;
    return { fase, numero, ciclo: Math.floor((fase === 'foco' ? b : b - 1) / plan.cycles) + 1, objetivoSeg, transcurridoSeg: Math.round(transcurridoMs / 1000),
      restanteSeg: Math.round(restanteMs / 1000), restanteMs, vencida: restanteMs <= 0, enPausa };
  };
  if (actual.kind === 'break') {
    const largo = b % plan.cycles === 0;
    return armar(largo ? 'largo' : 'corto', ((b - 1) % plan.cycles) + 1, (largo ? plan.long_min : plan.short_min) * 60, Math.max(0, ahoraMs - aMs(actual.started_at)), false);
  }
  const desde = b ? idxDescansos[b - 1] + 1 : 0;
  let ms = 0;
  for (const t of ord.slice(desde)) if (t.kind === 'study') ms += Math.max(0, (t.ended_at ? aMs(t.ended_at) : ahoraMs) - aMs(t.started_at));
  return armar('foco', (b % plan.cycles) + 1, plan.focus_min * 60, ms, actual.kind === 'pause');
}

// 125 -> «2:05» (minutos y segundos).
export function formatoMinSeg(seg) {
  const s = Math.max(0, Math.round(Number(seg) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function textoFase(est, plan) {
  if (!est) return '';
  const resto = est.vencida ? 'tiempo cumplido' : `faltan ${formatoMinSeg(est.restanteSeg)}`;
  if (est.fase === 'foco') return `Foco ${est.numero} de ${plan.cycles} · ${est.enPausa ? 'en pausa · ' : ''}${resto}`;
  return `Descanso ${est.fase === 'largo' ? 'largo' : 'corto'} · ${resto}`;
}

// Aviso para el modo MANUAL cuando la fase ya se cumplió (en el automático la sesión avanza sola). null si no hay nada que avisar.
export function avisoFaseManual(est, plan) {
  if (!est?.vencida || est.enPausa || plan.phase_mode !== 'manual') return null;
  if (est.fase === 'foco') return 'El foco terminó: pasá al descanso.';
  if (est.fase === 'largo' && plan.end_mode === 'stop') return 'El descanso largo terminó: ya podés terminar la sesión.';
  return 'El descanso terminó: seguí con el foco.';
}

// ---------- cambios de fase del modo automático ----------
// Qué cambios de fase tendrían que haber pasado ya, cada uno con su hora EXACTA de plan (no la de «ahora»): así, si la app estuvo cerrada, al
// reabrirla cada cambio queda registrado a la hora que le tocaba. Devuelve una lista de pasos en orden:
//   { accion: 'descanso', at, tipo: 'corto' | 'largo' } · { accion: 'foco', at, topic_id, subtopic_id } · { accion: 'terminar', at }
// El foco vuelve al último tema estudiado. Si la sesión es manual, o está en pausa, no hay pasos. Los pasos nunca pasan de las 12 horas de la sesión:
// si la app estuvo cerrada tanto tiempo, la sesión queda «sin terminar» y hay que poner la hora real (como en el cronómetro).
export function transicionesPendientes(plan, sesion, tramos, ahora) {
  if (plan.phase_mode !== 'auto' || aMs(ahora) === null || aMs(sesion?.started_at) === null) return [];
  const tr = ordenarTramos(tramos).map((t) => ({ ...t }));
  const ahoraMs = aMs(ahora), tope = aMs(sesion.started_at) + MAX_MS, pasos = [];
  let seq = tr.reduce((m, t) => Math.max(m, Number(t.seq ?? 0)), 0);
  for (let i = 0; i < 100; i++) {
    const est = estadoPomodoro(plan, tr, iso(ahoraMs));
    if (!est || !est.vencida || est.enPausa) break;
    const actual = tr.find((t) => !t.ended_at);
    if (est.fase === 'foco') {
      const T = Math.max(ahoraMs + est.restanteMs, aMs(actual.started_at));
      if (T > tope) break;
      actual.ended_at = iso(T); tr.push({ kind: 'break', started_at: iso(T), ended_at: null, topic_id: null, subtopic_id: null, seq: ++seq });
      pasos.push({ accion: 'descanso', at: iso(T), tipo: tr.filter((t) => t.kind === 'break').length % plan.cycles === 0 ? 'largo' : 'corto' });
    } else {
      const T = aMs(actual.started_at) + est.objetivoSeg * 1000;
      if (T > tope) break;
      if (est.fase === 'largo' && plan.end_mode === 'stop') { pasos.push({ accion: 'terminar', at: iso(T) }); break; }
      const u = ultimoEstudio(tr);
      actual.ended_at = iso(T);
      tr.push({ kind: 'study', started_at: iso(T), ended_at: null, topic_id: u?.topic_id ?? null, subtopic_id: u?.subtopic_id ?? null, topic_name: u?.topic_name ?? null, subtopic_name: u?.subtopic_name ?? null, seq: ++seq });
      pasos.push({ accion: 'foco', at: iso(T), topic_id: u?.topic_id ?? null, subtopic_id: u?.subtopic_id ?? null });
    }
  }
  return pasos;
}

export function mensajePaso(p) {
  if (p.accion === 'descanso') return `Terminó el foco: descanso ${p.tipo} desde las ${horaTexto(p.at)}.`;
  if (p.accion === 'foco') return `Terminó el descanso: foco desde las ${horaTexto(p.at)}.`;
  return `Terminó el descanso largo: sesión terminada a las ${horaTexto(p.at)}.`;
}

