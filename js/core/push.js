// Avisos push (hito 4-6b-1). Lógica pura, sin pantalla ni red. Un servidor (Edge Function de Supabase + tarea programada) manda el aviso al celular
// aunque esté bloqueado; la app solo registra el dispositivo (suscripción) y pide un aviso de prueba. Todo lo privado (clave VAPID privada,
// clave de servicio) vive en los secretos de Supabase, nunca acá.

export const ESPERA_PUSH_PRUEBA_SEG = 10;

// «abc-_» (base64 para direcciones web) -> bytes. null si no es base64 válido.
export function bytesDeBase64Url(texto) {
  const t = String(texto ?? '').trim();
  if (!t || !/^[A-Za-z0-9_-]+$/.test(t)) return null;
  const b64 = t.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (t.length % 4)) % 4);
  try { const bin = atob(b64); return Uint8Array.from(bin, (c) => c.charCodeAt(0)); } catch (e) { return null; }
}

// Una clave pública VAPID es un punto de curva P-256 sin comprimir: 65 bytes que empiezan con 4.
export function claveValida(clave) {
  const b = bytesDeBase64Url(clave);
  return !!b && b.length === 65 && b[0] === 4;
}

// PushSubscription.toJSON() -> { endpoint, p256dh, auth }, o null si falta algo.
export function suscripcionDe(json) {
  const endpoint = json?.endpoint, p256dh = json?.keys?.p256dh, auth = json?.keys?.auth;
  if (typeof endpoint !== 'string' || !endpoint.startsWith('https://') || endpoint.length > 2048) return null;
  if (typeof p256dh !== 'string' || !p256dh || p256dh.length > 256 || typeof auth !== 'string' || !auth || auth.length > 256) return null;
  return { endpoint, p256dh, auth };
}

// Nombre corto del dispositivo para reconocerlo en la lista.
export function etiquetaDispositivo(ua) {
  const t = String(ua ?? '');
  if (/iPhone|iPod/.test(t)) return 'iPhone';
  if (/iPad/.test(t)) return 'iPad';
  if (/Android/.test(t)) return 'Android';
  return 'Computadora';
}

// e: { clave, tienePush, tieneNotification, permiso, esIOS, instalada, local (¿este dispositivo tiene suscripción?), guardada (¿el servidor la tiene?) }
// Devuelve { estado, texto, puedeActivar, puedeProbar, puedeDesactivar }.
export function estadoPush(e) {
  const r = (estado, texto, extra = {}) => ({ estado, texto, puedeActivar: false, puedeProbar: false, puedeDesactivar: !!e.local, ...extra });
  if (!claveValida(e.clave)) return r('sin-clave', 'Falta cargar la clave pública en js/push_config.js (los pasos están en supabase/GUIA_PUSH.md).');
  if (!e.tienePush || !e.tieneNotification) {
    return r('no-disponible', e.esIOS && !e.instalada ? 'En el iPhone los avisos push solo funcionan con la app instalada en la pantalla de inicio.' : 'Este navegador no ofrece avisos push.');
  }
  if (e.permiso === 'denied') return r('denegado', 'El permiso de avisos está bloqueado. Se cambia en los ajustes del dispositivo.');
  if (e.local && e.guardada) return r('activo', 'Activos en este dispositivo: el servidor puede avisarte aunque el celular esté bloqueado.', { puedeProbar: true });
  if (e.local) return r('desincronizado', 'Este dispositivo está suscripto pero el servidor no lo tiene guardado: tocá «Activar» para repararlo.', { puedeActivar: true });
  return r('inactivo', 'Todavía no están activados en este dispositivo. Al activarlos te va a pedir permiso para mostrar avisos.', { puedeActivar: true });
}

export const textoPruebaProgramada = (seg) =>
  `Pedí un aviso push para dentro de ${seg} segundos. Ahora bloqueá el celular y esperá hasta 2 minutos: el servidor revisa los avisos cada minuto, así que puede tardar un poco más.`;
