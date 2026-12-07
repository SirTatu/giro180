// Módulo Vida: pestañas. Hoy «Sueño» (hito 4-1a), «Historial» (4-2b), «Sociales» (acciones sociales, hito 4-2c), «Personas» (personas y grupos, hito 4-2d) y «Avisos» (prueba de
// notificaciones, hito 4-1b); se suman más en los próximos hitos. «Abrir» un día del Historial lleva a Sueño en esa fecha (con un botón para volver). Una dirección como #/vida/avisos abre esa pestaña directo (la usan los avisos al tocarlos).
import { h } from '../../core/dom.js';
import { renderSueno } from './sueno.js';
import { renderHistorial } from './historial.js';
import { renderSociales } from './sociales.js';
import { renderPersonas } from './personas.js';
import { renderAvisos } from './avisos.js';

const TABS = [
  { id: 'sueno', nombre: 'Sueño', render: renderSueno },
  { id: 'historial', nombre: 'Historial', render: renderHistorial },
  { id: 'sociales', nombre: 'Sociales', render: renderSociales },
  { id: 'personas', nombre: 'Personas', render: renderPersonas },
  { id: 'avisos', nombre: 'Avisos', render: renderAvisos }
];

export function renderVida(el, ctx) {
  const pedida = location.hash.replace(/^#\//, '').split('/')[1];
  let actual = TABS.some((x) => x.id === pedida) ? pedida : 'sueno';
  const nav = h('div', { class: 'tabs', role: 'tablist' });
  const cuerpo = h('div');

  function ir(id, extra = {}) {
    actual = id;
    nav.replaceChildren(...TABS.map((x) => h('button', {
      class: 'tab' + (x.id === actual ? ' active' : ''), type: 'button', role: 'tab',
      'aria-selected': String(x.id === actual), onClick: () => ir(x.id)
    }, x.nombre)));
    const nuevo = h('div');                              // cada pestaña dibuja en su propio contenedor
    cuerpo.replaceChildren(nuevo);
    const tab = TABS.find((x) => x.id === id);
    const abrirDia = (fecha) => ir('sueno', { fecha, volver: () => ir('historial') });
    Promise.resolve(tab.render(nuevo, ctx, { ...extra, abrirDia }))
      .catch((e) => { nuevo.textContent = String(e?.message ?? e); });
  }

  el.replaceChildren(h('h1', {}, 'Vida'), nav, cuerpo);
  ir(actual);
}
