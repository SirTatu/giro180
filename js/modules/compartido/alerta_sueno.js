// Alerta de sueño: lo que necesitan Vida (Sueño e Historial), el Panel de Central y los informes. Lee los ajustes, los registros de sueño de los
// últimos 90 días y las noches justificadas, y evalúa la alerta con js/core/alerta_sueno.js. Lanza error si una lectura falla (quien llama decide
// si es opcional: el Panel y el Historial la tratan como opcional).
import { sumarDias } from '../../core/fechas.js';
import { limitesDelDia } from '../../core/sueno.js';
import { evaluarAlerta, parametrosAlerta } from '../../core/alerta_sueno.js';
import { leerAjustes } from '../central/datos.js';
import { sesionesQueTerminaronEntre } from '../vida/datos.js';
import { listarExcepciones } from '../vida/datos_excepciones.js';

export const DIAS_ATRAS = 90;                            // alcanza para cualquier racha posible (máximo 30 noches más las justificadas)

export async function leerAlerta(hoyStr) {
  const desde = sumarDias(hoyStr, -DIAS_ATRAS);
  const [ajustes, sesiones, excepciones] = await Promise.all([
    leerAjustes(), sesionesQueTerminaronEntre(limitesDelDia(desde).desde, limitesDelDia(hoyStr).hasta), listarExcepciones(desde)
  ]);
  const { minHoras, dias } = parametrosAlerta(ajustes);
  return { ajustes, sesiones, excepciones, evaluacion: evaluarAlerta({ sesiones, excepciones, hoy: hoyStr, minHoras, dias }) };
}
