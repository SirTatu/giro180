// Lógica pura de los AVISOS (notificaciones) de Vida y Estudio (hito 4-1b: prueba de viabilidad en el celular). Sin pantalla.
// Pruebas en tests/avisos.test.mjs. Qué resuelve:
// - diagnosticar: con los datos que lee la pantalla (¿app instalada?, ¿permiso?, ¿service worker?) arma la lista de chequeos y
//   un veredicto claro de si ya se puede mostrar un aviso.
// - armarAvisoPrueba: título y opciones del aviso de prueba.
// - resumenToques: texto de los toques que el service worker guardó (la hora se captura en el instante del toque).
// DB_AVISOS es el nombre de la base local (IndexedDB) donde sw.js guarda los toques; sw.js repite estos valores y una prueba
// verifica que coincidan.
import { formatoDuracion, horaSegundos, horaTexto } from './sueno.js';

export const DB_AVISOS = { nombre: 'giro180-avisos', version: 1, almacen: 'toques' };
export const TAG_PRUEBA = 'giro180-prueba';
export const URL_AVISOS = './#/vida/avisos';
export const TAG_SUENO = 'giro180-sueno';
export const URL_SUENO = './#/vida/sueno';
export const TAG_ESTUDIO = 'giro180-estudio';
export const URL_ESTUDIO = './#/estudio/cronometro';
export const ESPERA_PRUEBA_SEG = 20;

// ---------- diagnóstico ----------
// e: { esIOS, instalada, tieneSW, swActivo, tieneNotification, permiso ('default'|'granted'|'denied'|null), tienePush }
export function diagnosticar(e) {
  const filas = [];
  const fila = (id, titulo, estado, detalle) => filas.push({ id, titulo, estado, detalle });   // estado: ok | mal | aviso

  if (e.instalada) fila('instalada', 'App instalada', 'ok', 'Estás usando la app desde la pantalla de inicio.');
  else if (e.esIOS) fila('instalada', 'App instalada', 'mal', 'Estás en Safari. En iPhone las notificaciones solo funcionan con la app instalada: abrila desde su ícono en la pantalla de inicio (si no está, Compartir → Añadir a pantalla de inicio).');
  else fila('instalada', 'App instalada', 'aviso', 'Estás en un navegador. En el celular conviene instalarla, pero acá se puede probar igual.');

  if (!e.tieneSW) fila('sw', 'Service Worker', 'mal', 'Este navegador no lo ofrece.');
  else if (!e.swActivo) fila('sw', 'Service Worker', 'aviso', 'Todavía no está activo. Cerrá la app del todo y volvé a abrirla.');
  else fila('sw', 'Service Worker', 'ok', 'Activo: puede recibir el toque sobre un aviso.');

  if (!e.tieneNotification) fila('notif', 'Notificaciones', 'mal', 'Este navegador no ofrece notificaciones.');
  else fila('notif', 'Notificaciones', 'ok', 'Disponibles.');

  if (!e.tieneNotification) fila('permiso', 'Permiso', 'mal', 'Sin notificaciones no hay permiso para pedir.');
  else if (e.permiso === 'granted') fila('permiso', 'Permiso', 'ok', 'Concedido.');
  else if (e.permiso === 'denied') fila('permiso', 'Permiso', 'mal', 'Bloqueado. Se cambia en Ajustes del iPhone → Notificaciones → Giro 180 (o en los ajustes del navegador).');
  else fila('permiso', 'Permiso', 'aviso', 'Todavía no lo diste: tocá «Permitir avisos».');

  fila('push', 'Avisos con la app cerrada (push)', e.tienePush ? 'ok' : 'aviso',
    e.tienePush ? 'Disponible en este dispositivo. Hace falta un servidor propio para usarlo (hito 4-6b).' : 'No disponible. Los avisos con el celular bloqueado no van a ser posibles.');

  return { filas, veredicto: veredicto(e) };
}

function veredicto(e) {
  if (!e.tieneNotification) return { listo: false, codigo: 'sin-notificaciones', texto: 'Este navegador no ofrece notificaciones.' };
  if (e.esIOS && !e.instalada) return { listo: false, codigo: 'sin-instalar', texto: 'Falta abrir la app desde el ícono de la pantalla de inicio.' };
  if (!e.tieneSW || !e.swActivo) return { listo: false, codigo: 'sin-sw', texto: 'Falta que el Service Worker esté activo: cerrá la app del todo y volvé a abrirla.' };
  if (e.permiso === 'denied') return { listo: false, codigo: 'bloqueado', texto: 'El permiso está bloqueado: cambialo en los ajustes del dispositivo.' };
  if (e.permiso !== 'granted') return { listo: false, codigo: 'falta-permiso', texto: 'Falta dar permiso: tocá «Permitir avisos».' };
  return { listo: true, codigo: 'listo', texto: 'Todo listo: ya podés mostrar un aviso de prueba.' };
}

// Solo se puede pedir el permiso si todavía no se eligió, hay notificaciones y (en iPhone) la app está instalada.
export const puedePedirPermiso = (e) => !!e.tieneNotification && e.permiso === 'default' && (!!e.instalada || !e.esIOS);

// ---------- aviso de prueba ----------
const msDe = (iso) => { const n = Date.parse(iso); return Number.isNaN(n) ? null : n; };

// programada = cuándo se pidió el aviso; mostrada = cuándo se mostró de verdad. Si el celular suspendió la app, mostrada llega tarde.
export function textoRetraso(programadaISO, mostradaISO) {
  const a = msDe(programadaISO), b = msDe(mostradaISO);
  if (a === null || b === null) return '';
  const seg = Math.round((b - a) / 1000);
  if (seg < 5) return '';
  return seg < 60 ? `${seg} s` : formatoDuracion(Math.round(seg / 60));
}

export function armarAvisoPrueba({ programadaISO, mostradaISO }) {
  const tarde = textoRetraso(programadaISO, mostradaISO);
  const pedido = horaSegundos(programadaISO), mostrado = horaSegundos(mostradaISO);
  const cuerpo = tarde
    ? `Pedido a las ${pedido}, mostrado a las ${mostrado} (llegó ${tarde} tarde). Tocalo para probar el toque.`
    : `Pedido y mostrado a las ${mostrado}. Tocalo para probar el toque.`;
  return {
    titulo: 'Aviso de prueba',
    opciones: { body: cuerpo, tag: TAG_PRUEBA, icon: 'assets/icons/icon-192.png', requireInteraction: true,
      data: { tipo: 'prueba', url: URL_AVISOS, programada: programadaISO, mostrada: mostradaISO } }
  };
}

// ---------- toques guardados por el service worker ----------
export function formatoHace(ahoraISO, iso) {
  const a = msDe(ahoraISO), b = msDe(iso);
  if (a === null || b === null || a < b) return '';
  const seg = Math.round((a - b) / 1000);
  return seg < 60 ? `hace ${seg} s` : `hace ${formatoDuracion(Math.round(seg / 60))}`;
}

const etiquetaTag = (tag) => (tag === TAG_PRUEBA ? 'aviso de prueba' : tag === TAG_SUENO ? 'aviso del sueño (pendiente de registrar)' : tag === TAG_ESTUDIO ? 'aviso de estudio (pendiente de registrar)' : tag || 'sin etiqueta');

// Los más recientes primero, hasta max líneas: «07:12:03 · aviso de prueba · hace 2 min».
export function resumenToques(toques, ahoraISO, max = 5) {
  return [...(toques ?? [])]
    .filter((t) => msDe(t?.iso) !== null)
    .sort((x, y) => msDe(y.iso) - msDe(x.iso))
    .slice(0, max)
    .map((t) => [horaSegundos(t.iso), etiquetaTag(t.tag), formatoHace(ahoraISO, t.iso)].filter(Boolean).join(' · '));
}

// ---------- aviso del sueño (hito 4-1c) ----------
// Se muestra al tocar «Me acuesto» (o «Empiezo una siesta») y queda hasta que lo toques: en una noche, el primer toque es el DESPERTAR
// (la pantalla de Sueño lo registra y cambia el aviso a «Despierto desde …») y el segundo es el LEVANTARSE, que cierra el registro; en una
// siesta, el toque la termina. sw.js guarda la hora exacta del toque. El id del registro viaja en el aviso para no cerrar otro por error.
export function armarAvisoSueno(sesion) {
  const noche = sesion.kind === 'night';
  const despierto = noche && !!sesion.woke_at;
  const titulo = !noche ? `Siesta en curso desde ${horaTexto(sesion.started_at)}`
    : despierto ? `Despierto desde ${horaTexto(sesion.woke_at)}` : `Durmiendo desde ${horaTexto(sesion.started_at)}`;
  const cuando = despierto ? 'te levantes' : noche ? 'te despiertes' : 'termines';
  return {
    titulo,
    opciones: { body: `Cuando ${cuando}, tocá este aviso para registrar la hora.`, tag: TAG_SUENO,
      icon: 'assets/icons/icon-192.png', requireInteraction: true,
      data: { tipo: 'sueno-fin', url: URL_SUENO, sesionId: sesion.id, desde: sesion.started_at, fase: despierto ? 'levantarse' : noche ? 'despertar' : 'terminar' } }
  };
}

export const esToqueDeSueno = (t) => t?.tag === TAG_SUENO;

// Texto que se suma al mensaje de «Me acuesto» según lo que pasó con el aviso: mostrado | sin-permiso | no-disponible | error.
export function textoAvisoSueno(resultado, tipo) {
  if (resultado === 'mostrado') return ` Dejé un aviso: tocalo cuando ${tipo === 'night' ? 'te despiertes' : 'termines'} para registrar la hora.`;
  if (resultado === 'sin-permiso') return ' Para registrar la hora desde un aviso, activá los avisos en la pestaña Avisos.';
  return '';
}

// Texto que se suma al mensaje de «Me desperté» (con el botón o desde el aviso) según lo que pasó con el aviso nuevo.
export const textoAvisoLevantarse = (resultado) => (resultado === 'mostrado' ? ' Actualicé el aviso: tocalo cuando te levantes.' : '');

// ---------- aviso de estudio (hito 4-5) ----------
// Se muestra al empezar una sesión y queda hasta que lo toques: el toque TERMINA la sesión con la hora exacta del toque (la guarda sw.js).
// El aviso se actualiza cuando cambia el tramo (pausa, descanso, seguir). El id de la sesión viaja en el aviso para no cerrar otra por error.
// tramo: el tramo actual de la sesión ({ kind, started_at, ... }) o null.
export function armarAvisoEstudio(sesion, tramo = null) {
  const titulo = tramo?.kind === 'pause' ? `En pausa desde ${horaTexto(tramo.started_at)} · ${sesion.subject_name}`
    : tramo?.kind === 'break' ? `En descanso desde ${horaTexto(tramo.started_at)} · ${sesion.subject_name}`
      : `Estudiando ${sesion.subject_name} desde ${horaTexto(sesion.started_at)}`;
  return {
    titulo,
    opciones: { body: 'Cuando termines, tocá este aviso para registrar la hora de fin.', tag: TAG_ESTUDIO,
      icon: 'assets/icons/icon-192.png', requireInteraction: true,
      data: { tipo: 'estudio-fin', url: URL_ESTUDIO, sesionId: sesion.id, desde: sesion.started_at } }
  };
}

export const esToqueDeEstudio = (t) => t?.tag === TAG_ESTUDIO;

// Texto que se suma al mensaje de «Empezar» según lo que pasó con el aviso: mostrado | sin-permiso | no-disponible | error.
export function textoAvisoEstudio(resultado) {
  if (resultado === 'mostrado') return ' Dejé un aviso: tocalo cuando termines para registrar la hora de fin.';
  if (resultado === 'sin-permiso') return ' Para terminar desde un aviso, activá los avisos en Vida → Avisos.';
  return '';
}
