// Vida → pestaña «Historial» (hito 4-2b): los últimos 7, 14 o 30 días de sueño con sus promedios. Las cuentas viven en js/core/sueno.js
// (resumenPeriodo y lineasDia); acá solo se lee y se dibuja. Los promedios usan solo los días con dato y dicen sobre cuántos se calcularon;
// las noches con horas efectivas estimadas entran al promedio y se cuentan aparte. Tocar «Abrir» en un día lleva a la pestaña Sueño en esa
// fecha, donde se pueden corregir o borrar sus registros (extra.abrirDia lo provee index.js). Solo lectura: esta pantalla no escribe.
// Desde el 4-3 también muestra la alerta de sueño (si está activa) y marca las noches justificadas (se justifican desde la pestaña Sueño); esa lectura es
// OPCIONAL: si falla, el historial se ve igual.
import { h } from '../../core/dom.js';
import { hoy, sumarDias, etiquetaLarga } from '../../core/fechas.js';
import { PERIODOS, PERIODO_DEFECTO, resumenPeriodo, lineasDia, formatoDuracion, formatoPromedio, limitesDelDia } from '../../core/sueno.js';
import { lineaAlerta } from '../../core/alerta_sueno.js';
import { leerAlerta } from '../compartido/alerta_sueno.js';
import * as D from './datos.js';
import { cajaError } from '../gym/ui.js';

let periodoElegido = PERIODO_DEFECTO;                    // se recuerda al ir a un día y volver

// valor null = sin dato («—», nunca 0). El pie dice sobre cuántos días se calculó.
const metrica = (etiqueta, valor, n, total, formato, prefijo = '') =>
  h('div', { class: 'metrica' }, h('b', {}, valor == null ? '—' : `${prefijo}${formato(valor)}`), h('span', {}, `${etiqueta} · ${n} de ${total} días`));

export function renderHistorial(cont, ctx, extra = {}) {
  const raiz = h('div');
  let token = 0;

  async function cargar() {
    const t = ++token;
    const dias = periodoElegido, hasta = hoy();
    raiz.replaceChildren(selector(), h('p', { class: 'fila-meta', role: 'status' }, 'Cargando…'));
    try {
      const sesiones = await D.sesionesQueTerminaronEntre(limitesDelDia(sumarDias(hasta, -(dias - 1))).desde, limitesDelDia(hasta).hasta);
      if (t !== token) return;
      const [rAlerta] = await Promise.allSettled([leerAlerta(hasta)]);
      if (t !== token) return;
      pintar(resumenPeriodo(sesiones, hasta, dias), rAlerta.status === 'fulfilled' ? rAlerta.value : null);
    } catch (err) {
      if (t !== token) return;
      raiz.replaceChildren(selector(), cajaError(err, cargar));
    }
  }

  function selector() {
    return h('div', { class: 'tabs', role: 'group', 'aria-label': 'Período' },
      ...PERIODOS.map((n) => h('button', {
        class: 'tab' + (n === periodoElegido ? ' active' : ''), type: 'button', 'aria-pressed': String(n === periodoElegido),
        onClick: () => { if (n !== periodoElegido) { periodoElegido = n; cargar(); } }
      }, `${n} días`)));
  }

  function filaDia(d, alerta) {
    const [principal, ...resto] = lineasDia(d);
    const justa = alerta?.excepciones.find((e) => e.night_date === d.fecha);
    return h('div', { class: 'fila' },
      h('div', { class: 'fila-top' },
        h('div', { class: 'fila-nombre' }, etiquetaLarga(d.fecha)),
        h('button', { class: 'link', type: 'button', 'aria-label': `Abrir ${etiquetaLarga(d.fecha)}`, onClick: () => extra.abrirDia?.(d.fecha) }, 'Abrir')),
      h('div', { class: 'fila-meta' }, principal),
      ...resto.map((t) => h('div', { class: 'fila-meta' }, t)),
      ...(justa ? [h('div', { class: 'fila-meta' }, `Noche justificada${justa.reason ? `: ${justa.reason}` : ''} (no cuenta para la alerta).`)] : []));
  }

  function pintar(r, alerta = null) {
    const p = r.promedios;
    const estimadas = p.efectivos.estimadas;
    const textoAlerta = alerta ? lineaAlerta(alerta.evaluacion) : null;
    raiz.replaceChildren(
      selector(),
      ...(textoAlerta ? [h('div', { class: 'card pad' }, h('div', { class: 'fila-top' }, h('strong', {}, 'Alerta de sueño'), h('span', { class: 'badge alerta' }, 'ALERTA')), h('p', { class: 'aviso' }, textoAlerta))] : []),
      h('div', { class: 'card pad' },
        h('strong', {}, `Promedios · ${etiquetaLarga(r.desde)} al ${etiquetaLarga(r.hasta)}`),
        h('div', { class: 'metricas compactas' },
          metrica('Efectivas', p.efectivos.valor, p.efectivos.n, r.total, formatoDuracion, estimadas > 0 ? '≈ ' : ''),
          metrica('En cama', p.en_cama.valor, p.en_cama.n, r.total, formatoDuracion),
          metrica('Me acuesto', p.acostarse.texto, p.acostarse.n, r.total, String),
          metrica('Despertares', p.despertares.valor, p.despertares.n, r.total, formatoPromedio),
          metrica('Conciliación', p.conciliacion.valor, p.conciliacion.n, r.total, formatoDuracion)),
        h('p', { class: 'fila-meta' }, 'Cada promedio se calcula solo sobre los días con dato: un día sin registros no cuenta como 0. Un registro cuenta para el día en que terminó.'),
        ...(estimadas > 0 ? [h('p', { class: 'fila-meta' }, `≈ ${estimadas} ${estimadas === 1 ? 'noche tiene' : 'noches tienen'} horas efectivas estimadas (falta la hora de despertar o los minutos despierto) y ${estimadas === 1 ? 'entra' : 'entran'} en el promedio.`)] : []),
        ...(r.dias_con_siesta > 0 ? [h('p', { class: 'fila-meta' }, `Hubo siestas en ${r.dias_con_siesta} ${r.dias_con_siesta === 1 ? 'día' : 'días'}; no entran en los promedios de la noche.`)] : [])),
      h('h2', { class: 'grupo-titulo' }, 'Día por día'),
      ...r.dias.map((d) => filaDia(d, alerta)));
  }

  cont.append(raiz);
  return cargar();
}
