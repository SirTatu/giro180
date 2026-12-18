// Estudio: acceso a las tablas study_sessions y study_segments y a sus funciones (migración 023). Las funciones lanzan error si algo falla.
// Todo lo que cambia varias filas a la vez (empezar, cambiar de tramo, terminar, cargar a mano, corregir) lo hace una función SQL atómica:
// si algo falla no queda nada a medias.
import { supabase } from '../../supabase.js';

const ok = ({ data, error }) => { if (error) throw error; return data; };
const LIMITE = 1000;                                     // Supabase corta en 1000 filas: preferimos fallar a mostrar datos cortados
const DOCE_HORAS = 12 * 3600000;

// La sesión en curso (sin hora de fin), o null. La base garantiza que hay una sola como máximo.
export const sesionEnCurso = () =>
  supabase.from('study_sessions').select('*').is('ended_at', null).limit(1).then(ok).then((filas) => filas[0] ?? null);

// Sesiones CERRADAS que terminaron entre dos instantes (desde inclusive, hasta exclusivo).
export async function sesionesQueTerminaronEntre(desde, hasta) {
  const filas = await supabase.from('study_sessions').select('*').gte('ended_at', desde).lt('ended_at', hasta)
    .order('started_at', { ascending: true }).limit(LIMITE).then(ok);
  if (filas.length >= LIMITE) throw new Error('Hay demasiadas sesiones de estudio en ese período para leerlas de una vez. Elegí un período más corto.');
  return filas;
}

// Los tramos de varias sesiones (ordenados por hora y por seq).
export async function tramosDe(ids) {
  if (!ids.length) return [];
  const filas = await supabase.from('study_segments').select('*').in('session_id', ids).order('started_at', { ascending: true }).limit(LIMITE).then(ok);
  if (filas.length >= LIMITE) throw new Error('Hay demasiados tramos de estudio para leerlos de una vez.');
  return filas;
}

// Para validar superposiciones al cargar o corregir: las sesiones que empezaron hasta 12 horas antes del rango o durante él, y la que está en curso.
export async function sesionesCercanas(desdeISO, hastaISO) {
  const antes = new Date(Date.parse(desdeISO) - DOCE_HORAS).toISOString();
  const [cerca, abierta] = await Promise.all([
    supabase.from('study_sessions').select('*').gte('started_at', antes).lt('started_at', hastaISO).limit(LIMITE).then(ok),
    sesionEnCurso()
  ]);
  return abierta && !cerca.some((s) => s.id === abierta.id) ? [...cerca, abierta] : cerca;
}

export const iniciar = ({ subject_id, topic_id, subtopic_id, at }) =>
  supabase.rpc('iniciar_estudio', { p_subject_id: subject_id, p_topic_id: topic_id, p_subtopic_id: subtopic_id, p_at: at }).then(ok);

export const cambiarTramo = (sesionId, { kind, topic_id, subtopic_id, at }) =>
  supabase.rpc('cambiar_tramo_estudio', { p_session_id: sesionId, p_kind: kind, p_topic_id: topic_id, p_subtopic_id: subtopic_id, p_at: at }).then(ok);

export const terminar = (sesionId, at) => supabase.rpc('terminar_estudio', { p_session_id: sesionId, p_at: at }).then(ok);

export const guardarManual = (d) => supabase.rpc('guardar_sesion_estudio', {
  p_subject_id: d.subject_id, p_topic_id: d.topic_id, p_subtopic_id: d.subtopic_id,
  p_started_at: d.started_at, p_ended_at: d.ended_at, p_pause_min: d.pause_min, p_break_min: d.break_min
}).then(ok);

export const corregir = (id, d) => supabase.rpc('corregir_sesion_estudio', { p_session_id: id, p_started_at: d.started_at, p_ended_at: d.ended_at }).then(ok);

export const borrarSesion = (id) => supabase.from('study_sessions').delete().eq('id', id).then(ok);

// ---------- pomodoro (migración 025) ----------
// La configuración (una fila por usuario) o null si todavía no la guardaste (la app usa 25 / 5 / 15 / 4, automático y terminar).
export const leerConfigPomodoro = () =>
  supabase.from('study_pomodoro_settings').select('*').limit(1).then(ok).then((filas) => filas[0] ?? null);

export const guardarConfigPomodoro = (c) => supabase.rpc('guardar_config_pomodoro', {
  p_focus_min: c.focus_min, p_short_min: c.short_min, p_long_min: c.long_min, p_cycles: c.cycles, p_phase_mode: c.phase_mode, p_end_mode: c.end_mode
}).then(ok);

// Empieza una sesión de pomodoro: igual que iniciar, y el plan queda guardado en la sesión (una foto de la configuración de ese momento).
export const iniciarPomodoro = ({ subject_id, topic_id, subtopic_id, at }, plan) =>
  supabase.rpc('iniciar_pomodoro', { p_subject_id: subject_id, p_topic_id: topic_id, p_subtopic_id: subtopic_id, p_at: at, p_plan: plan }).then(ok);

// Reemplaza los avisos push pendientes del pomodoro de una sesión por los que se pasan ([{ at, title, body }]); con una lista vacía solo los cancela.
export const reprogramarAvisosPomodoro = (sesionId, avisos) =>
  supabase.rpc('reprogramar_avisos_pomodoro', { p_session_id: sesionId, p_avisos: avisos.map((a) => ({ at: a.at, title: a.title, body: a.body })) }).then(ok);
