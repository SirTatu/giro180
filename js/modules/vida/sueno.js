// Vida → pestaña «Sueño»: tocá «Me acuesto», «Me desperté» y «Me levanté» (se guarda la hora de tu dispositivo), con varios registros por
// día (noche + siestas), corrección a mano (también conciliación, despertares y minutos despierto) y resumen del día con las horas
// efectivas (desde que te acostás hasta que te despertás, menos los minutos despierto de noche). Las reglas viven en js/core/sueno.js; acá solo se dibuja y se guarda.
// Todas las horas están en hora de Argentina. Un registro cuenta para el día en que TERMINÓ; un día sin registros es «sin dato».
// Aviso del sueño (4-1c, 4-2a): al acostarte queda un aviso; al tocarlo, sw.js guarda la hora exacta del toque y esta pantalla la registra
// (el primer toque de una noche es el DESPERTAR y cambia el aviso a «Despierto desde …»; el segundo es el LEVANTARSE y cierra el registro),
// aunque la app haya estado cerrada o sin conexión: el toque espera en la cola hasta poder guardarse.
import { h } from '../../core/dom.js';
import { hoy, sumarDias, etiquetaLarga, formatoFechaHora } from '../../core/fechas.js';
import { traducirError } from '../../core/gym.js';
import {
  ETIQUETA_TIPO, ACCION_INICIO, ACCION_FIN, MAX_NOTA, MAX_CONCILIACION, MAX_DESPERTARES, MAX_DESPIERTO, decidirInicio, decidirDespertar,
  decidirFin, validarSesion, formularioDeSesion, localAInstante, fechaDeInstante, horaTexto, limitesDelDia, formatoDuracion,
  duracionMin, resumenDia, detalleNoche, decidirToqueSueno
} from '../../core/sueno.js';
import { esToqueDeSueno, textoAvisoSueno, textoAvisoLevantarse } from '../../core/avisos.js';
import * as D from './datos.js';
import * as T from './toques.js';
import { mostrarAvisoSueno, cerrarAvisoSueno, estadoPermiso } from './aviso_sueno.js';
import { cajaError } from '../gym/ui.js';
import { renderAlerta } from './alerta.js';

const ahoraISO = () => new Date().toISOString();
const masUnDia = (iso) => new Date(Date.parse(iso) + 86400000).toISOString();
let detener = null;                                        // quita los oyentes de la pantalla anterior

export function renderSueno(cont, ctx, extra = {}) {         // extra.fecha = día con el que abrir; extra.volver = vuelve al Historial
  if (detener) detener();
  const msg = h('p', { class: 'error', role: 'alert' });
  const ok = h('p', { class: 'ok-msg', role: 'status' });
  const raiz = h('div');
  let token = 0;
  let fecha = extra?.fecha ?? hoy();
  let datos = null;                                       // { abierta, delDia }
  let ocupado = false;                                    // evita registros duplicados por doble toque
  const contAlerta = h('div');                            // la alerta de sueño y las noches justificadas (hito 4-3), componente aparte
  const alerta = renderAlerta(contAlerta, ctx, { fecha: extra?.fecha });
  let formulario = null;                                  // null = cerrado · { id, abierta, valores } = cargando o corrigiendo a mano

  const leer = async (f) => {
    const { desde, hasta } = limitesDelDia(f);
    const [abierta, delDia] = await Promise.all([D.sesionEnCurso(), D.sesionesQueTerminaronEntre(desde, hasta)]);
    return { abierta, delDia };
  };

  // Toques que sw.js guardó sobre el aviso del sueño: en una noche sin hora de despertar el toque es el DESPERTAR; en una noche ya despierta
  // (o en una siesta) cierra el registro. Siempre con la hora EXACTA del toque. Si guardar falla (sin conexión), el toque NO se descarta y se
  // reintenta la próxima vez. Devuelve null si no había nada que procesar.
  async function procesarToques(abierta) {
    let toques = [];
    try { toques = (await T.leerToques()).filter(esToqueDeSueno).sort((a, b) => Date.parse(a.iso) - Date.parse(b.iso)); } catch (e) { return null; }
    if (!toques.length) return null;
    let sesion = abierta; const decisiones = [];
    for (const t of toques) {
      const dec = decidirToqueSueno({ sesion, toque: t, ahora: ahoraISO() });
      if (dec.accion === 'despertar') sesion = await D.despertarSesion(sesion.id, dec.woke_at);
      else if (dec.accion === 'cerrar') { await D.cerrarSesion(sesion.id, dec.ended_at); sesion = null; }
      decisiones.push(dec);
      // Si el registro ya se guardó bien, que falle limpiar la cola no debe tapar eso: el toque que quede se descarta solo la próxima vez.
      try { await T.borrarToque(t.id); } catch (e) { /* queda en la cola; la próxima lectura lo ve como «ya no corresponde» y lo descarta */ }
    }
    const cerrado = decisiones.find((d) => d.accion === 'cerrar');
    return { mensaje: cerrado ? cerrado.mensaje : [...new Set(decisiones.map((d) => d.mensaje))].join(' '),
      destino: cerrado ? fechaDeInstante(cerrado.ended_at) : null, despertoAhora: !cerrado && decisiones.some((d) => d.accion === 'despertar') };
  }

  async function cargarUno(f, mensajeOk) {
    const t = ++token;
    try {
      let d = await leer(f), destino = f, deToque = '', errorToque = '';
      try {
        const r = await procesarToques(d.abierta);
        if (r) {
          deToque = r.mensaje; if (r.destino) destino = r.destino; d = await leer(destino);
          if (r.despertoAhora && d.abierta) deToque += textoAvisoLevantarse(await mostrarAvisoSueno(d.abierta));   // el aviso pasa a «Despierto desde …»
        }
      } catch (e) { errorToque = `El toque del aviso quedó pendiente porque no se pudo guardar (${traducirError(e)}). Se reintenta al volver a abrir esta pantalla.`; }
      if (t !== token) return;
      fecha = destino; datos = d; msg.textContent = errorToque; ok.textContent = [deToque, mensajeOk].filter(Boolean).join(' ');
      if (!d.abierta) cerrarAvisoSueno();                 // no dejar un aviso viejo si el registro ya terminó (se cerró con el botón, por ejemplo)
      pintar();
      if (deToque) await alerta.refrescar();             // un toque del aviso pudo cerrar una noche: la alerta se vuelve a calcular
    } catch (err) {
      if (t !== token) return;
      raiz.replaceChildren(cajaError(err, () => cargar(f)));
    }
  }

  // Las lecturas van de a una: así un toque nunca se procesa dos veces a la vez (por ejemplo, al volver a la app llegan el aviso de
  // visibilidad y el mensaje del Service Worker casi juntos).
  let cola = Promise.resolve();
  const cargar = (f = fecha, mensajeOk = '') => (cola = cola.then(() => cargarUno(f, mensajeOk)));

  // Ejecuta una escritura de a una por vez; textoOk y fechaDestino pueden ser texto o funciones del resultado.
  async function cambiar(operacion, textoOk, fechaDestino) {
    if (ocupado) return false;
    ocupado = true; msg.textContent = ''; ok.textContent = '';
    try {
      const r = await operacion();
      await cargar(typeof fechaDestino === 'function' ? fechaDestino(r) : (fechaDestino ?? fecha), typeof textoOk === 'function' ? textoOk(r) : textoOk);
      await alerta.refrescar();                           // los registros cambiaron: la alerta de sueño se vuelve a calcular
      return true;
    } catch (e) { msg.textContent = traducirError(e); return false; } finally { ocupado = false; }
  }

  const avisar = (texto) => { msg.textContent = texto; ok.textContent = ''; };

  function empezar(tipo) {
    if (ocupado) return undefined;
    const dec = decidirInicio({ tipo, ahora: ahoraISO(), sesiones: datos.abierta ? [datos.abierta] : [] });
    if (dec.error) return avisar(dec.error);
    return cambiar(async () => { const creada = await D.crearSesion(dec.datos); return { aviso: await mostrarAvisoSueno(creada) }; },
      (r) => `Registrado: ${tipo === 'night' ? 'te acostaste' : 'empezaste la siesta'} a las ${horaTexto(dec.datos.started_at)}.${textoAvisoSueno(r.aviso, tipo)}`, hoy());
  }

  function despertar() {
    if (ocupado) return undefined;
    const dec = decidirDespertar({ sesion: datos.abierta, ahora: ahoraISO() });
    if (dec.error) return avisar(dec.error);
    return cambiar(async () => { const s = await D.despertarSesion(datos.abierta.id, dec.datos.woke_at); return { aviso: await mostrarAvisoSueno(s) }; },
      (r) => dec.mensaje + textoAvisoLevantarse(r.aviso));
  }

  function terminar() {
    if (ocupado) return undefined;
    const s = datos.abierta;
    const dec = decidirFin({ sesion: s, ahora: ahoraISO() });
    if (dec.error) return avisar(dec.error);
    return cambiar(() => D.cerrarSesion(s.id, dec.datos.ended_at), dec.mensaje, fechaDeInstante(dec.datos.ended_at));
  }

  function abrirFormulario(s = null) {
    formulario = s
      ? { id: s.id, abierta: !s.ended_at, valores: formularioDeSesion(s) }
      : { id: null, abierta: false, valores: { tipo: 'night', inicio: '', fin: '', nota: '', despertar: '', conciliacion: '', despertares: '', minDespierto: '' } };
    msg.textContent = ''; ok.textContent = '';
    pintar();
  }

  async function borrar(s, pregunta, textoOk) {
    if (!confirm(pregunta)) return;
    await cambiar(() => D.borrarSesion(s.id), textoOk);
  }

  // ---------- piezas ----------
  function tarjetaAhora() {
    const a = datos.abierta;
    if (!a) {
      return h('div', { class: 'card pad' }, h('strong', {}, 'Sueño'),
        h('p', { class: 'fila-meta' }, 'No hay ningún registro en curso. Tocá cuando te acuestes: se guarda la hora de tu dispositivo.'),
        ...(['default', 'denied'].includes(estadoPermiso())
          ? [h('p', { class: 'fila-meta' }, 'Tip: activá los avisos en la pestaña Avisos y, al acostarte, te dejo un aviso: tocándolo cuando te despiertes y cuando te levantes se registran esas horas.')] : []),
        h('div', { class: 'acciones' },
          h('button', { class: 'btn', type: 'button', onClick: () => empezar('night') }, ACCION_INICIO.night),
          h('button', { class: 'btn btn-sec', type: 'button', onClick: () => empezar('nap') }, ACCION_INICIO.nap)));
    }
    const min = duracionMin(a, ahoraISO());
    const despierto = a.kind === 'night' && !!a.woke_at;                                  // despierto en la cama: ya marcaste el despertar, falta levantarte
    const titulo = a.kind === 'nap' ? 'Siesta en curso' : despierto ? 'Despierto en la cama' : 'Durmiendo';
    const hace = despierto ? duracionMin({ started_at: a.woke_at, ended_at: null }, ahoraISO()) : min;
    const detalle = despierto
      ? `Te acostaste a las ${horaTexto(a.started_at)} y te despertaste a las ${horaTexto(a.woke_at)}${hace !== null && hace >= 0 ? ` (hace ${formatoDuracion(hace)})` : ''}.`
      : `Desde ${formatoFechaHora(a.started_at)}${min !== null && min >= 0 ? ` (hace ${formatoDuracion(min)})` : ''}.`;
    return h('div', { class: 'card pad' }, h('strong', {}, titulo),
      h('p', {}, detalle),
      h('div', { class: 'acciones' },
        ...(a.kind === 'night' && !despierto ? [h('button', { class: 'btn', type: 'button', onClick: despertar }, 'Me desperté')] : []),
        h('button', { class: despierto || a.kind === 'nap' ? 'btn' : 'btn btn-sec', type: 'button', onClick: terminar }, ACCION_FIN[a.kind]),
        h('button', { class: 'btn btn-sec', type: 'button', onClick: () => abrirFormulario(a) }, 'Corregir'),
        h('button', { class: 'btn btn-sec', type: 'button', onClick: () => borrar(a, '¿Descartar el registro en curso? Se borra y no queda nada guardado.', 'Registro descartado.') }, 'Descartar')));
  }

  function tarjetaFormulario() {
    const f = formulario;
    const tipo = h('select', { 'aria-label': 'Tipo', value: f.valores.tipo }, h('option', { value: 'night' }, ETIQUETA_TIPO.night), h('option', { value: 'nap' }, ETIQUETA_TIPO.nap));
    const inicio = h('input', { type: 'datetime-local', value: f.valores.inicio, 'aria-label': 'Hora de inicio' });
    const fin = h('input', { type: 'datetime-local', value: f.valores.fin, 'aria-label': 'Hora de fin' });
    const nota = h('input', { type: 'text', value: f.valores.nota, maxlength: MAX_NOTA, placeholder: 'Opcional', 'aria-label': 'Nota' });
    const despertarIn = h('input', { type: 'datetime-local', value: f.valores.despertar, 'aria-label': 'Hora de despertar' });
    const numero = (valor, max, aria) => h('input', { type: 'number', value: valor, min: '0', max: String(max), inputMode: 'numeric', placeholder: 'Opcional', 'aria-label': aria });
    const conciliacion = numero(f.valores.conciliacion, MAX_CONCILIACION, 'Conciliación (minutos)');
    const despertares = numero(f.valores.despertares, MAX_DESPERTARES, 'Despertares de noche (cantidad)');
    const minDespierto = numero(f.valores.minDespierto, MAX_DESPIERTO, 'Minutos despierto de noche');
    const detalleNocheEl = h('div', {},
      h('label', {}, 'Me desperté (opcional; las horas efectivas se cuentan hasta acá)', despertarIn),
      h('label', {}, 'Conciliación: minutos que tardaste en dormirte (opcional)', conciliacion),
      h('label', {}, 'Despertares durante la noche: cuántos (opcional)', despertares),
      h('label', {}, 'Minutos despierto durante la noche, en total (opcional)', minDespierto));
    detalleNocheEl.hidden = tipo.value === 'nap';                                           // las siestas no llevan estos datos
    tipo.addEventListener('change', () => { detalleNocheEl.hidden = tipo.value === 'nap'; });
    const guardar = h('button', { class: 'btn', type: 'button' }, f.id ? 'Guardar cambios' : 'Guardar registro');
    guardar.addEventListener('click', () => cambiar(async () => {
      const ahora = ahoraISO();
      const esSiesta = tipo.value === 'nap';
      const valores = { tipo: tipo.value, inicio: inicio.value, fin: fin.value, nota: nota.value,
        despertar: esSiesta ? '' : despertarIn.value, conciliacion: esSiesta ? '' : conciliacion.value,
        despertares: esSiesta ? '' : despertares.value, minDespierto: esSiesta ? '' : minDespierto.value };
      const ini = localAInstante(valores.inicio), fn = localAInstante(valores.fin);
      const otras = ini ? await D.sesionesCercanas(ini, masUnDia(fn ?? ahora)) : [];      // para avisar si se superpone con otro registro
      const v = validarSesion(valores, { ahora, otras, permitirAbierta: f.abierta, idActual: f.id });
      if (v.error) throw new Error(v.error);
      const guardado = f.id ? await D.actualizarSesion(f.id, v.datos) : await D.crearSesion(v.datos);
      formulario = null;
      return guardado;
    }, f.id ? 'Cambios guardados.' : 'Registro guardado.', (r) => (r.ended_at ? fechaDeInstante(r.ended_at) : fecha)));
    return h('div', { class: 'card form' }, h('strong', {}, f.id ? 'Corregir registro' : 'Cargar a mano'),
      h('label', {}, 'Tipo', tipo),
      h('label', {}, 'Me acosté (hora de Argentina)', inicio),
      h('label', {}, f.abierta ? 'Me levanté (dejalo vacío si sigue en curso)' : 'Me levanté', fin),
      detalleNocheEl,
      h('label', {}, 'Nota', nota),
      h('div', { class: 'acciones' }, guardar,
        h('button', { class: 'btn btn-sec', type: 'button', onClick: () => { formulario = null; msg.textContent = ''; pintar(); } }, 'Cancelar')));
  }

  // valor null = sin dato («—», nunca 0). formato: cómo se escribe el valor (minutos por defecto); prefijo «≈ » si es una estimación.
  const metrica = (etiqueta, valor, formato = formatoDuracion, prefijo = '') =>
    h('div', { class: 'metrica' }, h('b', {}, valor == null ? '—' : `${prefijo}${formato(valor)}`), h('span', {}, etiqueta));

  function tarjetaDia() {
    const r = resumenDia(datos.delDia, fecha);
    const inputFecha = h('input', { type: 'date', value: fecha, 'aria-label': 'Fecha',
      onChange: () => { if (inputFecha.value) cargar(inputFecha.value); else inputFecha.value = fecha; } });
    return h('div', { class: 'card form' },
      h('div', { class: 'fecha-nav' },
        h('button', { class: 'btn btn-sec btn-sm', type: 'button', 'aria-label': 'Día anterior', onClick: () => cargar(sumarDias(fecha, -1)) }, '‹'),
        h('strong', {}, etiquetaLarga(fecha)),
        h('button', { class: 'btn btn-sec btn-sm', type: 'button', 'aria-label': 'Día siguiente', onClick: () => cargar(sumarDias(fecha, 1)) }, '›')),
      h('label', {}, 'Fecha', inputFecha),
      h('div', { class: 'metricas compactas' },
        metrica('En cama', r.noche_min), metrica('Efectivas', r.efectivos_min, formatoDuracion, r.estimado ? '≈ ' : ''), metrica('Siestas', r.siesta_min),
        metrica('Despertares', r.despertares, String), metrica('Despierto', r.despierto_min), metrica('Conciliación', r.conciliacion_min)),
      h('p', { class: 'fila-meta' }, r.cantidad
        ? 'Cuenta lo que terminó este día (la noche de ayer a hoy cuenta para hoy). Efectivas = desde que te acostaste hasta que te despertaste, menos los minutos despierto de noche; el rato en la cama después de despertarte no cuenta.'
        : 'Sin sueño registrado este día. «—» significa sin dato, no cero horas.'),
      ...(r.estimado ? [h('p', { class: 'fila-meta' }, `≈ Horas efectivas estimadas: ${r.avisos.join('; ')}.`)] : []));
  }

  function filaSesion(s) {
    return h('div', { class: 'fila' },
      h('div', { class: 'fila-top' },
        h('div', { class: 'fila-nombre' }, `${formatoFechaHora(s.started_at)} → ${horaTexto(s.ended_at)}`),
        h('span', { class: 'badge' }, ETIQUETA_TIPO[s.kind] ?? s.kind)),
      h('div', { class: 'fila-meta' }, `${s.kind === 'night' ? 'En cama' : 'Duró'} ${formatoDuracion(duracionMin(s))}` + (s.note ? ` · ${s.note}` : '')),
      ...(detalleNoche(s) ? [h('div', { class: 'fila-meta' }, detalleNoche(s))] : []),
      h('div', { class: 'acciones' },
        h('button', { class: 'link', type: 'button', onClick: () => abrirFormulario(s) }, 'Corregir'),
        h('button', { class: 'link', type: 'button', onClick: () => borrar(s, '¿Borrar este registro de sueño?', 'Registro borrado.') }, 'Borrar')));
  }

  function pintar() {
    const lista = resumenDia(datos.delDia, fecha).sesiones;
    raiz.replaceChildren(
      ...(extra?.volver ? [h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: extra.volver }, '‹ Volver al historial'))] : []),
      tarjetaAhora(), msg, ok,
      formulario ? tarjetaFormulario()
        : h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sec', type: 'button', onClick: () => abrirFormulario() }, 'Cargar a mano')),
      tarjetaDia(),
      h('h2', { class: 'grupo-titulo' }, 'Registros del día'),
      ...(lista.length ? lista.map(filaSesion) : [h('p', { class: 'fila-meta' }, 'No hay registros que terminen este día.')]));
  }

  // Al volver a la app o cuando llega el toque de un aviso, se vuelve a leer (y se procesa el toque). Si hay un formulario abierto no
  // se recarga para no borrar lo que estás escribiendo: se procesa en la próxima lectura.
  const alVolver = () => {
    if (raiz.isConnected === false) { detener?.(); return; }
    if (!formulario && globalThis.document?.visibilityState !== 'hidden') cargar();
  };
  const alMensaje = (ev) => {
    if (raiz.isConnected === false) { detener?.(); return; }
    if (!formulario && ev?.data?.tipo === 'toque-aviso') cargar();
  };
  globalThis.document?.addEventListener?.('visibilitychange', alVolver);
  globalThis.navigator?.serviceWorker?.addEventListener?.('message', alMensaje);
  detener = () => {
    globalThis.document?.removeEventListener?.('visibilitychange', alVolver);
    globalThis.navigator?.serviceWorker?.removeEventListener?.('message', alMensaje);
    detener = null;
  };

  cont.append(contAlerta, raiz);
  return cargar().then(() => alerta.refrescar());
}
