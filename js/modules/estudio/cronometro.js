// Estudio → pestaña «Cronómetro» (hito 4-5): empezás una sesión con una materia (y tema o subtema si querés) y queda corriendo un reloj con el
// tiempo NETO (solo estudio) y el BRUTO (todo, con pausas y descansos). Pausa, descanso, seguir estudiando, cambiar de tema y terminar son botones;
// tocar el aviso también TERMINA la sesión con la hora exacta del toque (sw.js la guarda, aunque la app esté cerrada o sin conexión).
// Se puede cargar una sesión pasada a mano, corregir su inicio y fin, y borrarla. Una sesión cuenta para el día en que terminó; un día sin sesiones
// es «sin dato». Las reglas viven en js/core/cronometro.js; acá solo se dibuja y se guarda. Todas las horas están en hora de Argentina.
import { h } from '../../core/dom.js';
import { hoy, sumarDias, etiquetaLarga } from '../../core/fechas.js';
import { traducirError } from '../../core/gym.js';
import { esToqueDeEstudio, textoAvisoEstudio } from '../../core/avisos.js';
import { fechaDeInstante, horaTexto, limitesDelDia, localAInstante } from '../../core/sueno.js';
import { ordenarNatural } from '../../core/estudio.js';
import {
  decidirCambio, decidirInicio, decidirTerminar, decidirToqueEstudio, formatoReloj, formularioCorreccion, lineasTramos, resumenDiaEstudio,
  sesionVencida, textoDuracionSeg, textoEstado, tiemposSesion, tramoActual, ultimoEstudio, validarCorreccion, validarSesionManual
} from '../../core/cronometro.js';
import * as E from './datos.js';
import * as D from './datos_sesiones.js';
import * as T from '../vida/toques.js';
import { cajaError } from '../gym/ui.js';
import { mostrarAvisoEstudio, cerrarAvisoEstudio } from './aviso_estudio.js';

const ahoraISO = () => new Date().toISOString();
let detener = null;                                       // quita los oyentes y el reloj de la pantalla anterior
export const detenerCronometro = () => detener?.();

export function renderCronometro(cont, ctx, extra = {}) {
  if (detener) detener();
  const msg = h('p', { class: 'error', role: 'alert' });
  const ok = h('p', { class: 'ok-msg', role: 'status' });
  const raiz = h('div');
  let token = 0;
  let fecha = extra?.fecha ?? hoy();
  let datos = null;                                       // { abierta, tramosAbierta, delDia, tramos, materias, temas, subtemas }
  let ocupado = false;                                    // evita registros duplicados por doble toque
  let formulario = null;                                  // null = cerrado · { modo: 'manual' | 'corregir', id, valores }
  let reloj = null;                                       // el intervalo que mueve el cronómetro (uno solo)
  const borrador = { materiaId: '', temaId: '', subtemaId: '', sesion: null, finVencida: '' };   // lo elegido sobrevive a un redibujado
  let refs = null;                                        // textos del cronómetro que se actualizan cada segundo

  const catalogo = () => ({ materias: datos.materias, temas: datos.temas, subtemas: datos.subtemas });
  const tramosDeSesion = (id) => datos.tramos.filter((t) => t.session_id === id);

  // ---------- lectura ----------
  async function leer(f) {
    const { desde, hasta } = limitesDelDia(f);
    const [materias, temas, subtemas, abierta, delDia] = await Promise.all([E.listarMaterias(), E.listarTemas(), E.listarSubtemas(), D.sesionEnCurso(), D.sesionesQueTerminaronEntre(desde, hasta)]);
    const tramos = await D.tramosDe([...(abierta ? [abierta.id] : []), ...delDia.map((s) => s.id)]);
    return { abierta, tramosAbierta: abierta ? tramos.filter((t) => t.session_id === abierta.id) : [], delDia, tramos, materias, temas, subtemas };
  }

  // Toques que sw.js guardó sobre el aviso de estudio: cada uno TERMINA la sesión en curso con la hora EXACTA del toque. Si guardar falla
  // (sin conexión) el toque NO se descarta y se reintenta la próxima vez. Devuelve null si no había nada que procesar.
  async function procesarToques(d) {
    let toques = [];
    try { toques = (await T.leerToques()).filter(esToqueDeEstudio).sort((a, b) => Date.parse(a.iso) - Date.parse(b.iso)); } catch (e) { return null; }
    if (!toques.length) return null;
    let sesion = d.abierta; const decisiones = [];
    for (const t of toques) {
      const dec = decidirToqueEstudio({ sesion, tramos: d.tramosAbierta, toque: t, ahora: ahoraISO() });
      if (dec.accion === 'cerrar') { await D.terminar(sesion.id, dec.ended_at); sesion = null; }
      decisiones.push(dec);
      try { await T.borrarToque(t.id); } catch (e) { /* queda en la cola; la próxima lectura lo ve como «ya no corresponde» y lo descarta */ }
    }
    const cerrado = decisiones.find((x) => x.accion === 'cerrar');
    return { mensaje: cerrado ? cerrado.mensaje : [...new Set(decisiones.map((x) => x.mensaje))].join(' '), destino: cerrado ? fechaDeInstante(cerrado.ended_at) : null };
  }

  async function cargarUno(f, mensajeOk) {
    const t = ++token;
    try {
      let d = await leer(f), destino = f, deToque = '', errorToque = '';
      try {
        const r = await procesarToques(d);
        if (r) { deToque = r.mensaje; if (r.destino) destino = r.destino; d = await leer(destino); }
      } catch (e) { errorToque = `El toque del aviso quedó pendiente porque no se pudo guardar (${traducirError(e)}). Se reintenta al volver a abrir esta pantalla.`; }
      if (t !== token) return;
      fecha = destino; datos = d; msg.textContent = errorToque; ok.textContent = [deToque, mensajeOk].filter(Boolean).join(' ');
      if (!d.abierta) cerrarAvisoEstudio();               // no dejar un aviso viejo si la sesión ya terminó (se cerró con el botón, por ejemplo)
      pintar();
    } catch (err) {
      if (t !== token) return;
      pararReloj();
      raiz.replaceChildren(cajaError(err, () => cargar(f)));
    }
  }

  // Las lecturas van de a una: así un toque nunca se procesa dos veces a la vez (al volver a la app llegan el aviso de visibilidad y el
  // mensaje del Service Worker casi juntos).
  let cola = Promise.resolve();
  const cargar = (f = fecha, mensajeOk = '') => (cola = cola.then(() => cargarUno(f, mensajeOk)));

  // Ejecuta una escritura de a una por vez; textoOk y fechaDestino pueden ser texto o funciones del resultado. Si algo «ya no existe» (otro
  // dispositivo lo cambió) se vuelve a leer para mostrar lo real.
  async function cambiar(operacion, textoOk, fechaDestino) {
    if (ocupado) return false;
    ocupado = true; msg.textContent = ''; ok.textContent = '';
    try {
      const r = await operacion();
      await cargar(typeof fechaDestino === 'function' ? fechaDestino(r) : (fechaDestino ?? fecha), typeof textoOk === 'function' ? textoOk(r) : textoOk);
      return true;
    } catch (e) {
      const texto = traducirError(e);
      if (/no existe|ya terminó|sigue en curso/.test(texto)) await cargar();
      msg.textContent = texto; return false;
    } finally { ocupado = false; }
  }
  const avisar = (texto) => { msg.textContent = texto; ok.textContent = ''; };

  // El aviso refleja el tramo actual. Nunca rompe nada: si no se puede mostrar, la sesión sigue igual.
  const actualizarAviso = async () => (datos?.abierta ? mostrarAvisoEstudio(datos.abierta, tramoActual(datos.tramosAbierta)) : null);

  // ---------- selectores de materia, tema y subtema ----------
  const temasDe = (materiaId) => ordenarNatural(datos.temas.filter((t) => t.subject_id === materiaId && !t.archived));
  const subtemasDe = (temaId) => ordenarNatural(datos.subtemas.filter((s) => s.topic_id === temaId && !s.archived));
  const opciones = (lista, vacio) => [h('option', { value: '' }, vacio), ...lista.map((x) => h('option', { value: x.id }, x.name))];

  // Dos selectores enlazados (tema y subtema). estado = { temaId, subtemaId } (se modifica al elegir). aria = sufijo para distinguirlos.
  function selectoresTema(materiaId, estado, aria = '') {
    const sub = h('select', { 'aria-label': `Subtema${aria}`, value: estado.subtemaId ?? '', onChange: () => { estado.subtemaId = sub.value; } }, ...opciones(subtemasDe(estado.temaId), 'Sin subtema'));
    const tema = h('select', { 'aria-label': `Tema${aria}`, value: estado.temaId ?? '', onChange: () => {
      estado.temaId = tema.value; estado.subtemaId = '';
      sub.replaceChildren(...opciones(subtemasDe(tema.value), 'Sin subtema')); sub.value = '';
    } }, ...opciones(temasDe(materiaId), 'Sin tema'));
    return [h('label', {}, 'Tema', tema), h('label', {}, 'Subtema', sub)];
  }

  // ---------- tarjeta: empezar ----------
  function tarjetaEmpezar() {
    const activas = ordenarNatural(datos.materias.filter((m) => !m.archived));
    if (!activas.length) {
      return h('div', { class: 'card pad' }, h('strong', {}, 'Cronómetro de estudio'),
        h('p', { class: 'fila-meta' }, 'Todavía no hay materias. Cargalas en la pestaña Materias y volvé acá para empezar a estudiar.'));
    }
    if (borrador.materiaId && !activas.some((m) => m.id === borrador.materiaId)) { borrador.materiaId = ''; borrador.temaId = ''; borrador.subtemaId = ''; }
    const materia = h('select', { 'aria-label': 'Materia', value: borrador.materiaId, onChange: () => { borrador.materiaId = materia.value; borrador.temaId = ''; borrador.subtemaId = ''; pintar(); } },
      ...opciones(activas, 'Elegí una materia'));
    return h('div', { class: 'card form' }, h('strong', {}, 'Empezar a estudiar'),
      h('p', { class: 'fila-meta' }, 'Se guarda la hora de tu dispositivo. El tema y el subtema son opcionales.'),
      h('label', {}, 'Materia', materia),
      ...(borrador.materiaId ? selectoresTema(borrador.materiaId, borrador) : []),
      h('div', { class: 'acciones' }, h('button', { class: 'btn', type: 'button', onClick: empezar }, 'Empezar')));
  }

  async function empezar() {
    const dec = decidirInicio({ materiaId: borrador.materiaId, temaId: borrador.temaId, subtemaId: borrador.subtemaId, ahora: ahoraISO(), abierta: datos.abierta, ...catalogo() });
    if (dec.error) return avisar(dec.error);
    const hecho = await cambiar(async () => { await D.iniciar(dec.datos); borrador.sesion = null; }, dec.mensaje);
    if (hecho && datos?.abierta) ok.textContent += textoAvisoEstudio(await actualizarAviso());
  }

  // ---------- tarjeta: sesión en curso ----------
  function pararReloj() { if (reloj !== null) { globalThis.clearInterval(reloj); reloj = null; } refs = null; }
  function actualizarReloj() {
    if (raiz.isConnected === false) { detener?.(); return; }
    if (!refs || !datos?.abierta) return;
    const ahora = ahoraISO();
    const t = tiemposSesion(datos.abierta, datos.tramosAbierta, ahora);
    if (!t) return;
    refs.neto.textContent = formatoReloj(t.neto_seg);
    refs.bruto.textContent = formatoReloj(t.bruto_seg);
    const actual = tramoActual(datos.tramosAbierta);
    if (actual) refs.tramo.textContent = `${textoEstado(actual)} · hace ${formatoReloj((Date.parse(ahora) - Date.parse(actual.started_at)) / 1000)}`;
  }

  function tarjetaEnCurso() {
    const a = datos.abierta, tramos = datos.tramosAbierta, actual = tramoActual(tramos);
    if (sesionVencida(a, ahoraISO())) return tarjetaVencida(a);
    if (!borrador.sesion) { const u = ultimoEstudio(tramos); borrador.sesion = { temaId: u?.topic_id ?? '', subtemaId: u?.subtopic_id ?? '' }; }
    const neto = h('p', { class: 'reloj' }), bruto = h('span', {}), estado = h('p', { class: 'fila-meta' });
    refs = { neto, bruto, tramo: estado };
    const t = tiemposSesion(a, tramos, ahoraISO());
    neto.textContent = formatoReloj(t?.neto_seg ?? 0); bruto.textContent = formatoReloj(t?.bruto_seg ?? 0);
    estado.textContent = actual ? textoEstado(actual) : '';
    const estudiando = actual?.kind === 'study';
    const accion = (nombre) => () => cambiarTramo(nombre);
    return h('div', { class: 'card form' }, h('strong', {}, `${a.subject_name} · desde las ${horaTexto(a.started_at)}`),
      h('div', { class: 'fila-meta' }, 'Tiempo neto (solo estudio)'), neto,
      h('div', { class: 'fila-meta' }, 'Tiempo bruto (con pausas y descansos): ', bruto),
      estado,
      ...selectoresTema(a.subject_id, borrador.sesion, ' de la sesión'),
      h('div', { class: 'acciones' },
        ...(estudiando
          ? [h('button', { class: 'btn btn-sec', type: 'button', onClick: accion('pausa') }, 'Pausa'),
            h('button', { class: 'btn btn-sec', type: 'button', onClick: accion('descanso') }, 'Descanso'),
            h('button', { class: 'btn btn-sec', type: 'button', onClick: accion('cambiar') }, 'Cambiar de tema')]
          : [h('button', { class: 'btn', type: 'button', onClick: accion('seguir') }, 'Seguir estudiando'),
            h('button', { class: 'btn btn-sec', type: 'button', onClick: accion(actual?.kind === 'pause' ? 'descanso' : 'pausa') }, actual?.kind === 'pause' ? 'Pasar a descanso' : 'Pasar a pausa')]),
        h('button', { class: estudiando ? 'btn' : 'btn btn-sec', type: 'button', onClick: terminar }, 'Terminar sesión')),
      h('div', { class: 'acciones' }, h('button', { class: 'link', type: 'button', onClick: descartar }, 'Descartar esta sesión')));
  }

  async function cambiarTramo(accionNombre) {
    const sel = borrador.sesion ?? { temaId: '', subtemaId: '' };
    const dec = decidirCambio({ sesion: datos.abierta, tramos: datos.tramosAbierta, accion: accionNombre, temaId: sel.temaId, subtemaId: sel.subtemaId, ahora: ahoraISO(), temas: datos.temas, subtemas: datos.subtemas });
    if (dec.error) return avisar(dec.error);
    const hecho = await cambiar(async () => { await D.cambiarTramo(datos.abierta.id, dec.datos); borrador.sesion = null; }, dec.mensaje);
    if (hecho) actualizarAviso();
  }

  async function terminar() {
    const dec = decidirTerminar({ sesion: datos.abierta, tramos: datos.tramosAbierta, ahora: ahoraISO() });
    if (dec.error) return avisar(dec.error);
    await cambiar(() => D.terminar(datos.abierta.id, dec.datos.at), dec.mensaje, fechaDeInstante(dec.datos.at));      // el aviso se cierra solo al releer (cargarUno)
  }

  async function descartar() {
    if (!globalThis.confirm?.('¿Descartar la sesión en curso? Se borra con todos sus tramos.')) return;
    await cambiar(() => D.borrarSesion(datos.abierta.id), 'Sesión descartada.');
  }

  // Una sesión que lleva más de 12 horas abierta (te olvidaste de terminarla): hay que poner a mano la hora de fin real.
  function tarjetaVencida(a) {
    pararReloj();
    const entrada = h('input', { type: 'datetime-local', value: borrador.finVencida, 'aria-label': 'Hora de fin real', onInput: () => { borrador.finVencida = entrada.value; } });
    const fin = async () => {
      const iso = localAInstante(entrada.value);
      if (!iso) return avisar('Poné una hora de fin válida.');
      const dec = decidirTerminar({ sesion: datos.abierta, tramos: datos.tramosAbierta, ahora: ahoraISO(), fin: iso });
      if (dec.error) return avisar(dec.error);
      await cambiar(async () => { await D.terminar(datos.abierta.id, dec.datos.at); borrador.finVencida = ''; }, dec.mensaje, fechaDeInstante(dec.datos.at));
    };
    return h('div', { class: 'card form' }, h('strong', {}, `${a.subject_name} · sesión sin terminar`),
      h('p', {}, `Empezó a las ${horaTexto(a.started_at)} y lleva más de 12 horas abierta: una sesión no puede pasar de ese tiempo. Poné la hora a la que terminaste de verdad.`),
      h('label', {}, 'Hora de fin real', entrada),
      h('div', { class: 'acciones' }, h('button', { class: 'btn', type: 'button', onClick: fin }, 'Terminar con esta hora'),
        h('button', { class: 'link', type: 'button', onClick: descartar }, 'Descartar esta sesión')));
  }

  // ---------- cargar a mano y corregir ----------
  function abrirFormulario(sesion = null) {
    msg.textContent = ''; ok.textContent = '';
    if (sesion) formulario = { modo: 'corregir', id: sesion.id, valores: formularioCorreccion(sesion) };
    else formulario = { modo: 'manual', id: null, valores: { materiaId: '', temaId: '', subtemaId: '', inicio: '', fin: '', pausa: '', descanso: '' } };
    pintar();
  }

  const cerrarFormulario = () => { formulario = null; msg.textContent = ''; pintar(); };

  // Las demás sesiones cercanas a un rango, para no superponerse (menos la que se corrige).
  async function cercanas(inicioISO, finISO) {
    const desde = new Date(Math.min(Date.parse(inicioISO), Date.parse(finISO))).toISOString();
    const hasta = new Date(Math.max(Date.parse(inicioISO), Date.parse(finISO)) + 1000).toISOString();
    return D.sesionesCercanas(desde, hasta);
  }

  async function guardarFormulario() {
    if (ocupado) return;
    const f = formulario, v = f.valores;
    const ini = localAInstante(v.inicio), fin = localAInstante(v.fin);
    let otras = [];
    if (ini && fin) { try { otras = await cercanas(ini, fin); } catch (e) { return avisar(traducirError(e)); } }
    if (f.modo === 'manual') {
      const r = validarSesionManual(v, ahoraISO(), otras, catalogo());
      if (r.error) return avisar(r.error);
      await cambiar(async () => { await D.guardarManual(r.datos); formulario = null; }, 'Sesión guardada.', fechaDeInstante(r.datos.ended_at));
    } else {
      const sesion = datos.delDia.find((s) => s.id === f.id);
      const r = validarCorreccion(v, sesion, tramosDeSesion(f.id), ahoraISO(), otras);
      if (r.error) return avisar(r.error);
      await cambiar(async () => { await D.corregir(f.id, r.datos); formulario = null; }, 'Sesión corregida.', fechaDeInstante(r.datos.ended_at));
    }
  }

  function tarjetaFormulario() {
    const f = formulario, v = f.valores;
    const campoHora = (aria, clave) => { const e = h('input', { type: 'datetime-local', value: v[clave], 'aria-label': aria, onInput: () => { v[clave] = e.value; } }); return h('label', {}, aria, e); };
    const campoNum = (aria, clave) => { const e = h('input', { type: 'text', inputmode: 'numeric', value: v[clave], 'aria-label': aria, onInput: () => { v[clave] = e.value; } }); return h('label', {}, aria, e); };
    const botones = h('div', { class: 'acciones' }, h('button', { class: 'btn', type: 'button', onClick: guardarFormulario }, f.modo === 'manual' ? 'Guardar sesión' : 'Guardar corrección'),
      h('button', { class: 'btn btn-sec', type: 'button', onClick: cerrarFormulario }, 'Cancelar'));
    if (f.modo === 'corregir') {
      return h('div', { class: 'card form' }, h('strong', {}, 'Corregir inicio y fin'),
        h('p', { class: 'fila-meta' }, 'Se mueven el comienzo del primer tramo y el final del último; los tramos del medio no cambian.'),
        campoHora('Hora de inicio', 'inicio'), campoHora('Hora de fin', 'fin'), botones);
    }
    const activas = ordenarNatural(datos.materias.filter((m) => !m.archived));
    const materia = h('select', { 'aria-label': 'Materia', value: v.materiaId, onChange: () => { v.materiaId = materia.value; v.temaId = ''; v.subtemaId = ''; pintar(); } }, ...opciones(activas, 'Elegí una materia'));
    return h('div', { class: 'card form' }, h('strong', {}, 'Cargar una sesión a mano'),
      h('p', { class: 'fila-meta' }, 'Queda armada como estudio, luego la pausa y luego el descanso (el orden real no se conoce).'),
      h('label', {}, 'Materia', materia),
      ...(v.materiaId ? selectoresTema(v.materiaId, v) : []),
      campoHora('Hora de inicio', 'inicio'), campoHora('Hora de fin', 'fin'), campoNum('Pausa (min)', 'pausa'), campoNum('Descanso (min)', 'descanso'), botones);
  }

  async function borrar(s) {
    if (!globalThis.confirm?.('¿Borrar esta sesión de estudio con todos sus tramos?')) return;
    await cambiar(() => D.borrarSesion(s.id), 'Sesión borrada.');
  }

  // ---------- el día ----------
  const irA = (f) => { formulario = null; return cargar(f); };

  function tarjetaDia(r) {
    return h('div', { class: 'card pad' }, h('strong', {}, etiquetaLarga(fecha)),
      h('div', { class: 'acciones' },
        h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => irA(sumarDias(fecha, -1)) }, '‹ Día anterior'),
        ...(fecha !== hoy() ? [h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => irA(hoy()) }, 'Hoy')] : []),
        ...(fecha < hoy() ? [h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => irA(sumarDias(fecha, 1)) }, 'Día siguiente ›')] : [])),
      r.sesiones.length
        ? h('p', {}, `Estudio neto ${textoDuracionSeg(r.neto_seg)} · bruto ${textoDuracionSeg(r.bruto_seg)} · ${r.sesiones.length} ${r.sesiones.length === 1 ? 'sesión' : 'sesiones'}`)
        : h('p', { class: 'fila-meta' }, 'Sin sesiones este día.'));
  }

  function filaSesion({ sesion: s, tramos, tiempos }) {
    return h('div', { class: 'fila' },
      h('div', { class: 'fila-top' }, h('div', { class: 'fila-nombre' }, `${s.subject_name} · ${horaTexto(s.started_at)}–${horaTexto(s.ended_at)}`)),
      h('div', { class: 'fila-meta' }, `Neto ${textoDuracionSeg(tiempos.neto_seg)} · bruto ${textoDuracionSeg(tiempos.bruto_seg)}`
        + (tiempos.pausa_seg ? ` · pausas ${textoDuracionSeg(tiempos.pausa_seg)}` : '') + (tiempos.descanso_seg ? ` · descansos ${textoDuracionSeg(tiempos.descanso_seg)}` : '')),
      ...lineasTramos(tramos).map((l) => h('div', { class: 'fila-meta' }, l)),
      h('div', { class: 'acciones' },
        h('button', { class: 'link', type: 'button', onClick: () => abrirFormulario(s) }, 'Corregir'),
        h('button', { class: 'link', type: 'button', onClick: () => borrar(s) }, 'Borrar')));
  }

  // ---------- dibujo ----------
  function pintar() {
    pararReloj();
    const r = resumenDiaEstudio(datos.delDia, tramosDeSesion, fecha);
    const enCurso = datos.abierta ? tarjetaEnCurso() : tarjetaEmpezar();
    raiz.replaceChildren(enCurso, msg, ok,
      formulario ? tarjetaFormulario() : h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sec', type: 'button', onClick: () => abrirFormulario() }, 'Cargar a mano')),
      tarjetaDia(r),
      h('h2', { class: 'grupo-titulo' }, 'Sesiones del día'),
      ...(r.sesiones.length ? r.sesiones.map(filaSesion) : [h('p', { class: 'fila-meta' }, 'No hay sesiones que terminen este día.')]));
    if (refs && datos.abierta) reloj = globalThis.setInterval(actualizarReloj, 1000);
  }

  // Al volver a la app o cuando llega el toque de un aviso, se vuelve a leer (y se procesa el toque). Si hay un formulario abierto no se
  // recarga para no borrar lo que estás escribiendo: se procesa en la próxima lectura.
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
    pararReloj();
    globalThis.document?.removeEventListener?.('visibilitychange', alVolver);
    globalThis.navigator?.serviceWorker?.removeEventListener?.('message', alMensaje);
    detener = null;
  };

  cont.append(raiz);
  return cargar();
}
