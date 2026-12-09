// Vida: acceso a la tabla sleep_exceptions (migración 019): noches justificadas para la alerta de sueño. Las funciones lanzan error si algo falla.
import { supabase } from '../../supabase.js';

const ok = ({ data, error }) => { if (error) throw error; return data; };
const LIMITE = 1000;                                     // Supabase corta en 1000 filas: preferimos fallar a mostrar datos cortados

// Las noches justificadas desde un día (night_date inclusive) en adelante, incluidas las futuras (las que se cargaron antes). Más vieja primero.
export async function listarExcepciones(desde) {
  const filas = await supabase.from('sleep_exceptions').select('*').gte('night_date', desde).order('night_date', { ascending: true }).limit(LIMITE).then(ok);
  if (filas.length >= LIMITE) throw new Error('Hay demasiadas noches justificadas para leerlas de una vez.');
  return filas;
}

export const crearExcepcion = ({ night_date, reason }) => supabase.from('sleep_exceptions').insert({ night_date, reason }).select().single().then(ok);
export const quitarExcepcion = (id) => supabase.from('sleep_exceptions').delete().eq('id', id).then(ok);
