// Vida: acceso a las tablas social_types y social_actions (migración 015). Las funciones lanzan error si algo falla.
import { supabase } from '../../supabase.js';

const ok = ({ data, error }) => { if (error) throw error; return data; };
const LIMITE = 1000;                                     // Supabase corta en 1000 filas: preferimos fallar a mostrar datos cortados

// Todos los tipos (activos y archivados).
export async function listarTipos() {
  const filas = await supabase.from('social_types').select('*').order('name', { ascending: true }).limit(LIMITE).then(ok);
  if (filas.length >= LIMITE) throw new Error('Hay demasiados tipos para leerlos de una vez.');
  return filas;
}

// Una escritura que tiene que afectar a una fila: si ya no existe (la borraron desde otro dispositivo), avisa en lugar de fallar con un error raro.
async function unaFila(consulta, queEs) {
  const filas = await consulta.select().then(ok);
  if (!filas.length) throw new Error(`${queEs} ya no existe. Actualizá la pantalla.`);
  return filas[0];
}

export const crearTipo = (nombre) => supabase.from('social_types').insert({ name: nombre }).select().single().then(ok);
export const crearTipos = (nombres) => supabase.from('social_types').insert(nombres.map((name) => ({ name }))).select().then(ok);
export const renombrarTipo = (id, nombre) => unaFila(supabase.from('social_types').update({ name: nombre }).eq('id', id), 'Ese tipo');
export const archivarTipo = (id, archivado) => unaFila(supabase.from('social_types').update({ archived: archivado }).eq('id', id), 'Ese tipo');

// Acciones entre dos instantes (desde inclusive, hasta exclusivo), en orden.
export async function accionesEntre(desde, hasta) {
  const filas = await supabase.from('social_actions').select('*').gte('happened_at', desde).lt('happened_at', hasta)
    .order('happened_at', { ascending: true }).limit(LIMITE).then(ok);
  if (filas.length >= LIMITE) throw new Error('Hay demasiadas acciones en ese período para leerlas de una vez.');
  return filas;
}

export const crearAccion = (campos) => supabase.from('social_actions').insert(campos).select().single().then(ok);
export const actualizarAccion = (id, campos) => unaFila(supabase.from('social_actions').update(campos).eq('id', id), 'Esa acción');
export const borrarAccion = (id) => supabase.from('social_actions').delete().eq('id', id).then(ok);

// ---------- Personas y grupos (migración 017, hito 4-2d) ----------
const leerTodo = async (tabla, orden, queEs) => {
  const filas = await supabase.from(tabla).select('*').order(orden, { ascending: true }).limit(LIMITE).then(ok);
  if (filas.length >= LIMITE) throw new Error(`Hay demasiados ${queEs} para leerlos de una vez.`);
  return filas;
};
export const listarPersonas = () => leerTodo('social_people', 'name', 'registros de personas');
export const listarGrupos = () => leerTodo('social_groups', 'name', 'grupos');
export const listarIntegrantes = () => leerTodo('social_group_members', 'created_at', 'integrantes de grupos');

export const crearPersona = (nombre) => supabase.from('social_people').insert({ name: nombre }).select().single().then(ok);
export const renombrarPersona = (id, nombre) => unaFila(supabase.from('social_people').update({ name: nombre }).eq('id', id), 'Esa persona');
export const archivarPersona = (id, archivada) => unaFila(supabase.from('social_people').update({ archived: archivada }).eq('id', id), 'Esa persona');
export const crearGrupo = (nombre) => supabase.from('social_groups').insert({ name: nombre }).select().single().then(ok);
export const renombrarGrupo = (id, nombre) => unaFila(supabase.from('social_groups').update({ name: nombre }).eq('id', id), 'Ese grupo');
export const archivarGrupo = (id, archivado) => unaFila(supabase.from('social_groups').update({ archived: archivado }).eq('id', id), 'Ese grupo');
export const sumarIntegrante = (grupoId, personaId) => supabase.from('social_group_members').insert({ group_id: grupoId, person_id: personaId }).select().single().then(ok);
export const sacarIntegrante = (grupoId, personaId) => supabase.from('social_group_members').delete().eq('group_id', grupoId).eq('person_id', personaId).then(ok);

// Las personas de varias acciones (una fila por persona y acción), leídas por tandas para no pasar el límite de la consulta.
export async function personasDeAcciones(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const filas = await supabase.from('social_action_people').select('*').in('action_id', ids.slice(i, i + 50)).limit(LIMITE).then(ok);
    if (filas.length >= LIMITE) throw new Error('Hay demasiadas personas en esas acciones para leerlas de una vez.');
    out.push(...filas);
  }
  return out;
}

// Guarda una acción CON sus personas y su grupo en un solo paso (función SQL atómica: si algo falla no queda nada a medias).
// id = null crea; id de una acción la corrige. datos: lo que devuelve validarAccion (incluye group_id y person_ids). Devuelve el id de la acción.
export const guardarAccion = (id, datos) => supabase.rpc('guardar_accion_social', {
  p_id: id ?? null, p_type_id: datos.type_id, p_type_name: datos.type_name, p_happened_at: datos.happened_at, p_with_text: datos.with_text,
  p_duration_min: datos.duration_min, p_note: datos.note, p_group_id: datos.group_id ?? null, p_people: datos.person_ids ?? []
}).then(ok).catch((e) => {
  // La acción desapareció (otro dispositivo): el mismo aviso que al corregir sin personas (unaFila).
  if (/No se encontró esa acción/.test(String(e?.message ?? ''))) throw new Error('Esa acción ya no existe. Actualizá la pantalla.');
  throw e;
});
