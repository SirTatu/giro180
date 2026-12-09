// Vida → arriba de la pestaña «Sueño» (hito 4-3): la alerta de sueño insuficiente sostenido y las noches justificadas. Las reglas viven en
// js/core/alerta_sueno.js; acá solo se lee, se dibuja y se guarda. Es un componente aparte con su propia carga, su propio error (con Reintentar) y
// su propio token contra respuestas viejas, para no tocar la pantalla de Sueño. La pantalla de Sueño llama a `refrescar()` cuando cambian los registros.
// Una noche justificada se carga con el día en que TERMINA la noche (como todo el sueño). Sin oyentes ni relojes.
import { h } from '../../core/dom.js';
import { hoy, sumarDias } from '../../core/fechas.js';
import { traducirError } from '../../core/gym.js';
import { MAX_MOTIVO, MOTIVOS_RAPIDOS, validarExcepcion, etiquetaNoche, lineasEstadoAlerta } from '../../core/alerta_sueno.js';
import { leerAlerta } from '../compartido/alerta_sueno.js';
import * as D from './datos_excepciones.js';
import { cajaError } from '../gym/ui.js';

const DIAS_LISTA = 14;                                   // la lista muestra las justificadas de los últimos 14 días y las futuras

export function renderAlerta(cont, ctx, { fecha = null } = {}) {
  const zona = h('div');                                  // avisos de esta tarjeta: solo hay un párrafo mientras hay algo que decir
  const decir = ({ error = '', ok = '' } = {}) => zona.replaceChildren(...[error ? h('p', { class: 'error', role: 'alert' }, error) : null, ok ? h('p', { class: 'ok-msg', role: 'status' }, ok) : null].filter(Boolean));
  const raiz = h('div');
  let token = 0;
  let datos = null;                                       // { excepciones, evaluacion }
  let ocupado = false;                                    // un solo guardado a la vez
  const borrador = { fecha: fecha ?? hoy(), motivo: '' }; // lo que estás escribiendo (sobrevive a un redibujado)

  async function cargar(mensajeOk = '') {
    const t = ++token;
    try {
      const d = await leerAlerta(hoy());
      if (t !== token) return;
      datos = d; decir({ ok: mensajeOk });
      pintar();
    } catch (err) {
      if (t !== token) return;
      raiz.replaceChildren(cajaError(err, () => cargar()));
    }
  }

  async function cambiar(operacion, textoOk) {
    if (ocupado) return false;
    ocupado = true; decir();
    try { await operacion(); await cargar(textoOk); return true; }
    catch (e) { decir({ error: traducirError(e) }); return false; } finally { ocupado = false; }
  }

  function tarjetaAlerta() {
    const lineas = lineasEstadoAlerta(datos.evaluacion);
    const activa = datos.evaluacion.estado === 'alerta';
    return h('div', { class: 'card pad' },
      h('div', { class: 'fila-top' }, h('strong', {}, 'Alerta de sueño'), ...(activa ? [h('span', { class: 'badge alerta' }, 'ALERTA')] : [])),
      ...lineas.map((l) => h('p', { class: activa ? 'aviso' : 'fila-meta' }, l)));
  }

  function tarjetaJustificadas() {
    const t = hoy();
    const lista = datos.excepciones.filter((e) => e.night_date >= sumarDias(t, -DIAS_LISTA));
    const fechaIn = h('input', { type: 'date', value: borrador.fecha, 'aria-label': 'Día en que termina la noche', onInput: () => { borrador.fecha = fechaIn.value; }, onChange: () => { borrador.fecha = fechaIn.value; } });
    const motivoIn = h('input', { type: 'text', value: borrador.motivo, maxlength: MAX_MOTIVO, placeholder: 'Motivo (opcional)', 'aria-label': 'Motivo de la noche justificada', onInput: () => { borrador.motivo = motivoIn.value; } });
    const justificar = () => {
      const v = validarExcepcion({ fecha: fechaIn.value, motivo: motivoIn.value }, { hoy: t, existentes: datos.excepciones });
      if (v.error) { decir({ error: v.error }); return undefined; }
      return cambiar(async () => { await D.crearExcepcion(v.datos); borrador.motivo = ''; }, `${etiquetaNoche(v.datos.night_date)}: justificada. No cuenta para la alerta.`);
    };
    return h('div', { class: 'card pad form' }, h('strong', {}, 'Noches justificadas'),
      h('p', { class: 'fila-meta' }, 'Si ya sabés que una noche va a ser corta (una fiesta, una juntada, un viaje), justificala: no corta la racha de la alerta ni suma a ella. También sirve para justificar una que ya pasó.'),
      ...(lista.length ? lista.map((e) => h('div', { class: 'fila' },
        h('div', { class: 'fila-top' }, h('div', { class: 'fila-nombre' }, etiquetaNoche(e.night_date)),
          h('button', { class: 'link', type: 'button', 'aria-label': `Quitar ${etiquetaNoche(e.night_date)}`, onClick: () => { if (globalThis.confirm?.('¿Quitar la justificación de esa noche? Vuelve a contar para la alerta.')) cambiar(() => D.quitarExcepcion(e.id), 'Quité la justificación de esa noche.'); } }, 'Quitar')),
        ...(e.reason ? [h('div', { class: 'fila-meta' }, e.reason)] : []))) : [h('p', { class: 'fila-meta' }, 'No hay noches justificadas recientes ni futuras.')]),
      h('label', {}, 'Día en que termina la noche (la noche del sábado al domingo termina el domingo)', fechaIn),
      h('div', { class: 'acciones' }, ...MOTIVOS_RAPIDOS.map((m) => h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => { borrador.motivo = m; motivoIn.value = m; } }, m))),
      h('label', {}, 'Motivo', motivoIn),
      h('div', { class: 'acciones' }, h('button', { class: 'btn', type: 'button', onClick: justificar }, 'Justificar noche')));
  }

  function pintar() { raiz.replaceChildren(tarjetaAlerta(), zona, tarjetaJustificadas()); }

  cont.append(raiz);
  return { refrescar: () => cargar() };                  // quien la usa decide cuándo leer (por ejemplo, después de su propia carga)
}
