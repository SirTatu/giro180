// Módulo Estudio: pestañas. Hoy «Materias» (hito 4-4: materias, temas y subtemas); el cronómetro, el pomodoro y los reportes llegan en los hitos 4-5 a 4-7.
// Una dirección como #/estudio/materias abre esa pestaña directo.
import { h } from '../../core/dom.js';
import { renderMaterias } from './materias.js';

const TABS = [
  { id: 'materias', nombre: 'Materias', render: renderMaterias }
];

export function renderEstudio(el, ctx) {
  const pedida = location.hash.replace(/^#\//, '').split('/')[1];
  let actual = TABS.some((x) => x.id === pedida) ? pedida : 'materias';
  const nav = h('div', { class: 'tabs', role: 'tablist' });
  const cuerpo = h('div');

  function ir(id) {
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
