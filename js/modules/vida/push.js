// Vida → Avisos: acceso a los avisos push (hito 4-6b-1). Registra este dispositivo en el servicio de avisos del sistema (Apple, Google...) y guarda
// la suscripción en la tabla push_subscriptions para que el servidor pueda mandarle avisos. Las funciones lanzan error si algo falla.
import { supabase } from '../../supabase.js';
import { VAPID_PUBLIC_KEY } from '../../push_config.js';
import { bytesDeBase64Url, etiquetaDispositivo, suscripcionDe } from '../../core/push.js';

const ok = ({ data, error }) => { if (error) throw error; return data; };
export const clavePublica = () => VAPID_PUBLIC_KEY;

async function registro() {
  const sw = globalThis.navigator?.serviceWorker;
  const reg = sw ? await sw.getRegistration().catch(() => null) : null;
  return reg ?? null;
}

// ¿Este dispositivo tiene suscripción? ¿El servidor la tiene guardada?
export async function leerEstadoPush() {
  const reg = await registro();
  const sub = reg?.pushManager ? await reg.pushManager.getSubscription().catch(() => null) : null;
  if (!sub) return { local: false, guardada: false };
  const filas = await supabase.from('push_subscriptions').select('id').eq('endpoint', sub.endpoint).limit(1).then(ok);
  return { local: true, guardada: filas.length > 0 };
}

// Pide el permiso (si hace falta), suscribe este dispositivo y guarda la suscripción. Hay que llamarla desde un toque del usuario.
export async function activarPush() {
  const reg = await registro();
  if (!reg?.active) throw new Error('El Service Worker todavía no está activo: cerrá la app del todo y volvé a abrirla.');
  if (!('Notification' in globalThis)) throw new Error('Este navegador no ofrece notificaciones.');
  if (globalThis.Notification.permission === 'default') await globalThis.Notification.requestPermission();
  if (globalThis.Notification.permission !== 'granted') throw new Error('Para activar los avisos hace falta permitir las notificaciones.');
  const clave = bytesDeBase64Url(VAPID_PUBLIC_KEY);
  if (!clave) throw new Error('Falta cargar la clave pública en js/push_config.js.');
  const previa = await reg.pushManager.getSubscription().catch(() => null);
  if (previa) {                                          // se renueva: la anterior pudo hacerse con otra clave
    await previa.unsubscribe().catch(() => {});
    await supabase.from('push_subscriptions').delete().eq('endpoint', previa.endpoint).then(ok);
  }
  let sub;
  try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clave }); }
  catch (e) { throw new Error('No se pudo registrar este dispositivo en el servicio de avisos del sistema (Apple o Google). Revisá la conexión y que la clave pública sea la correcta.'); }
  const datos = suscripcionDe(sub.toJSON());
  if (!datos) throw new Error('El sistema devolvió una suscripción incompleta. Probá de nuevo.');
  await supabase.rpc('guardar_suscripcion_push', { p_endpoint: datos.endpoint, p_p256dh: datos.p256dh, p_auth: datos.auth, p_label: etiquetaDispositivo(globalThis.navigator?.userAgent) }).then(ok);
}

// Quita la suscripción de este dispositivo (en el sistema y en el servidor).
export async function desactivarPush() {
  const reg = await registro();
  const sub = reg?.pushManager ? await reg.pushManager.getSubscription().catch(() => null) : null;
  if (!sub) return;
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint).then(ok);
  await sub.unsubscribe().catch(() => {});
}

// Pide al servidor un aviso de prueba para dentro de «seg» segundos (hora del servidor).
export const programarPrueba = (seg) => supabase.rpc('programar_push_prueba', { p_segundos: seg }).then(ok);
