// Módulo Estudio: pestañas. «Cronómetro» (hito 4-5: sesiones con pausa, descanso y cambio de tema) y «Materias» (hito 4-4: materias, temas y subtemas);
// el pomodoro y los reportes llegan en los hitos 4-6 y 4-7. Una dirección como #/estudio/materias abre esa pestaña directo.
import { h } from '../../core/dom.js';
import { renderCronometro, detenerCronometro } from './cronometro.js';
import { renderMaterias } from './materias.js';

const TABS = [
  { id: 'cronometro', nombre: 'Cronómetro', render: renderCronometro, detener: detenerCronometro },
  { id: 'materias', nombre: 'Materias', render: renderMaterias }
];

export function renderEstudio(el, ctx) {
  const pedida = location.hash.replace(/^#\//, '').split('/')[1];
  let actual = TABS.some((x) => x.id === pedida) ? pedida : 'cronometro';
  const nav = h('div', { class: 'tabs', role: 'tablist' });
  const cuerpo = h('div');

  function ir(id) {
    TABS.find((x) => x.id === actual)?.detener?.();         // la pestaña que se deja suelta su reloj y sus oyentes
    actual = id;
    nav.replaceChildren(...TABS.map((x) => h('button', {
      class: 'tab' + (x.id === actual ? ' active' : ''), type: 'button', role: 'tab',
      'aria-selected': String(x.id === actual), onClick: () => ir(x.id)
    }, x.nombre)));
    const nuevo = h('div');                              // cada pestaña dibuja en su propio contenedor
    cuerpo.replaceChildren(nuevo);
    const tab = TABS.find((x) => x.id === id);
    Promise.resolve(tab.render(nuevo, ctx, {}))
      .catch((e) => { nuevo.textContent = String(e?.message ?? e); });
  }

  el.replaceChildren(h('h1', {}, 'Estudio'), nav, cuerpo);
  ir(actual);
}
