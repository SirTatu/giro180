// Vida → Sueño: el aviso que queda mientras dormís. Se muestra al acostarte y se cierra cuando el registro termina.
// Nada de acá rompe la pantalla si algo falla (permiso, Service Worker, sistema): el sueño se puede registrar igual con los
// botones. El texto y los datos del aviso se arman en js/core/avisos.js; el toque lo captura sw.js.
import { armarAvisoSueno, TAG_SUENO } from '../../core/avisos.js';

// 'granted' | 'default' | 'denied' | 'no-disponible'
export const estadoPermiso = () => ('Notification' in globalThis ? globalThis.Notification.permission : 'no-disponible');

async function registroActivo() {
  const sw = globalThis.navigator?.serviceWorker;
  if (!sw) return null;
  const reg = await sw.getRegistration().catch(() => null);
  return reg?.active ? reg : null;
}

// Devuelve 'mostrado' | 'sin-permiso' | 'no-disponible' | 'error'. Nunca lanza.
export async function mostrarAvisoSueno(sesion) {
  const permiso = estadoPermiso();
  if (permiso === 'no-disponible') return 'no-disponible';
  if (permiso !== 'granted') return 'sin-permiso';
  try {
    const reg = await registroActivo();
    if (!reg) return 'no-disponible';
    const a = armarAvisoSueno(sesion);
    await reg.showNotification(a.titulo, a.opciones);
    return 'mostrado';
  } catch (e) { return 'error'; }
}

// Cierra el aviso del sueño si quedó puesto (por ejemplo, porque el registro se cerró con el botón). Nunca lanza.
export async function cerrarAvisoSueno() {
  try {
    const reg = await registroActivo();
    if (!reg?.getNotifications) return;
    for (const n of await reg.getNotifications({ tag: TAG_SUENO })) n.close();
  } catch (e) { /* si no se puede, el aviso se cierra solo al tocarlo o desde el sistema */ }
}
