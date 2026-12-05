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
