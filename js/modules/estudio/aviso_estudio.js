// Estudio → Cronómetro: el aviso que queda mientras estudiás. Se muestra al empezar, se actualiza con cada pausa, descanso o vuelta a estudiar,
// y se cierra cuando la sesión termina. Tocarlo TERMINA la sesión con la hora exacta del toque (la captura sw.js).
// Nada de acá rompe la pantalla si algo falla (permiso, Service Worker, sistema): la sesión se maneja igual con los botones.
// El texto y los datos del aviso se arman en js/core/avisos.js.
import { armarAvisoEstudio, TAG_ESTUDIO } from '../../core/avisos.js';
import { estadoPermiso } from '../vida/aviso_sueno.js';

async function registroActivo() {
  const sw = globalThis.navigator?.serviceWorker;
  if (!sw) return null;
  const reg = await sw.getRegistration().catch(() => null);
  return reg?.active ? reg : null;
}

// Devuelve 'mostrado' | 'sin-permiso' | 'no-disponible' | 'error'. Nunca lanza.
export async function mostrarAvisoEstudio(sesion, tramo) {
  const permiso = estadoPermiso();
  if (permiso === 'no-disponible') return 'no-disponible';
  if (permiso !== 'granted') return 'sin-permiso';
  try {
    const reg = await registroActivo();
    if (!reg) return 'no-disponible';
    const a = armarAvisoEstudio(sesion, tramo);
    await reg.showNotification(a.titulo, a.opciones);
    return 'mostrado';
  } catch (e) { return 'error'; }
}

// Cierra el aviso de estudio si quedó puesto (por ejemplo, porque la sesión se terminó con el botón). Nunca lanza.
export async function cerrarAvisoEstudio() {
  try {
    const reg = await registroActivo();
    if (!reg?.getNotifications) return;
    for (const n of await reg.getNotifications({ tag: TAG_ESTUDIO })) n.close();
  } catch (e) { /* si no se puede, el aviso se cierra solo al tocarlo o desde el sistema */ }
}
