// Estudio: acceso a las tablas study_subjects, study_topics y study_subtopics (migración 021). Las funciones lanzan error si algo falla.
import { supabase } from '../../supabase.js';

const ok = ({ data, error }) => { if (error) throw error; return data; };
const LIMITE = 1000;                                     // Supabase corta en 1000 filas: preferimos fallar a mostrar datos cortados

const leerTodo = async (tabla, queEs) => {
  const filas = await supabase.from(tabla).select('*').order('name', { ascending: true }).limit(LIMITE).then(ok);
  if (filas.length >= LIMITE) throw new Error(`Hay demasiados ${queEs} para leerlos de una vez.`);
  return filas;
};
export const listarMaterias = () => leerTodo('study_subjects', 'materias');
export const listarTemas = () => leerTodo('study_topics', 'temas');
export const listarSubtemas = () => leerTodo('study_subtopics', 'subtemas');

// Una escritura que tiene que afectar a una fila: si ya no existe (otro dispositivo), avisa en lugar de fallar con un error raro.
async function unaFila(consulta, queEs) {
  const filas = await consulta.select().then(ok);
  if (!filas.length) throw new Error(`${queEs} ya no existe. Actualizá la pantalla.`);
  return filas[0];
}

export const crearMateria = (nombre) => supabase.from('study_subjects').insert({ name: nombre }).select().single().then(ok);
export const renombrarMateria = (id, nombre) => unaFila(supabase.from('study_subjects').update({ name: nombre }).eq('id', id), 'Esa materia');
export const archivarMateria = (id, archivada) => unaFila(supabase.from('study_subjects').update({ archived: archivada }).eq('id', id), 'Esa materia');

export const crearTema = (materiaId, nombre) => supabase.from('study_topics').insert({ subject_id: materiaId, name: nombre }).select().single().then(ok);
export const renombrarTema = (id, nombre) => unaFila(supabase.from('study_topics').update({ name: nombre }).eq('id', id), 'Ese tema');
export const archivarTema = (id, archivado) => unaFila(supabase.from('study_topics').update({ archived: archivado }).eq('id', id), 'Ese tema');
export const cambiarEstadoTema = (id, estado) => unaFila(supabase.from('study_topics').update({ status: estado }).eq('id', id), 'Ese tema');

export const crearSubtema = (temaId, nombre) => supabase.from('study_subtopics').insert({ topic_id: temaId, name: nombre }).select().single().then(ok);
export const renombrarSubtema = (id, nombre) => unaFila(supabase.from('study_subtopics').update({ name: nombre }).eq('id', id), 'Ese subtema');
export const archivarSubtema = (id, archivado) => unaFila(supabase.from('study_subtopics').update({ archived: archivado }).eq('id', id), 'Ese subtema');

// Carga un temario ya validado (lo que devuelve parsearTemario: [{ nombre, subtemas }]) en un solo paso atómico. Devuelve los conteos.
export const guardarTemario = (materiaId, temas) => supabase.rpc('guardar_temario', {
  p_subject_id: materiaId,
  p_temario: temas.map((t) => ({ name: t.nombre, subtopics: t.subtemas }))
}).then(ok).catch((e) => {
  if (/La materia no existe o está archivada/.test(String(e?.message ?? ''))) throw new Error('Esa materia ya no existe o está archivada. Actualizá la pantalla.');
  throw e;
});
