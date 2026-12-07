// Vida → pestaña «Sociales» (hito 4-2c): registrá una acción social con un toque (se guarda «ahora»), agregale con quién, duración y nota, y mirá el
// resumen por día y por semana (lunes a domingo). Los tipos son una lista tuya que se archiva, no se borra. Las reglas viven en js/core/sociales.js;
// acá solo se dibuja y se guarda. Todas las horas están en hora de Argentina. Una acción cuenta para el día en que ocurrió; un día sin acciones es
// «sin dato» (—) y los minutos suman solo las acciones con duración cargada. Sin oyentes ni relojes: no hay nada que dependa del paso del tiempo.
// Hito 4-2d: en el formulario hay una sección «Con quién» (grupo y personas tildables, de la pestaña Personas) y debajo de la semana una tarjeta con el
// conteo del mes. Personas y grupos son una lectura OPCIONAL (si fallan, la pantalla sigue funcionando como en el 4-2c y avisa).
import { h } from '../../core/dom.js';
import { hoy, sumarDias, lunesDe, etiquetaLarga } from '../../core/fechas.js';
import { traducirError } from '../../core/gym.js';
import { fechaDeInstante, instanteALocal, formatoDuracion } from '../../core/sueno.js';
import {
  ordenarNombres, elegirGrupo, alternarPersona, mesDe, sumarMeses, etiquetaMes, limitesMes, conteoMensual, lineaPersona, lineaGrupo, lineaTextoLibre, lineaSinPersonas
} from '../../core/personas.js';
import {
  DURACIONES_RAPIDAS, MAX_NOMBRE_TIPO, MAX_CON_QUIEN, MAX_NOTA_SOCIAL, MAX_DURACION_SOCIAL, ordenarTipos, validarTipo, tiposSugeridosFaltantes,
  decidirRapida, validarAccion, formularioDeAccion, resumenDia, resumenSemana, limitesSemana, lineasAccion, textoResumen, mensajeRapida
} from '../../core/sociales.js';
import * as D from './datos_sociales.js';
import { cajaError } from '../gym/ui.js';

const ahoraISO = () => new Date().toISOString();

export function renderSociales(cont) {
  const msg = h('p', { class: 'error', role: 'alert' });
  const ok = h('p', { class: 'ok-msg', role: 'status' });
  const raiz = h('div');
  let token = 0;
  let fecha = hoy();
  let datos = null;                                       // { tipos, acciones (las de la semana de «fecha»), pg: { ok, error, personas, grupos, miembros, deAcciones } }
  let mes = mesDe(hoy());                                 // el mes de la tarjeta del conteo mensual (se navega aparte del día)
  let tokenMes = 0;
  const contMes = h('div');
  let ocupado = false;                                    // evita guardados duplicados por doble toque
  let formulario = null;                                  // null = cerrado · { id, accion, valores } = cargando o corrigiendo a mano
  let ultimaId = null;                                    // la última acción guardada con el botón rápido (para «Agregar detalles»)
  let panelTipos = false;                                 // «Administrar tipos» abierto
  let renombrando = null;                                 // id del tipo que se está renombrando
  const borrador = { nuevoTipo: '', renombre: '' };       // lo que estás escribiendo en los campos de tipos (sobrevive a un redibujado)

  const leer = async (f) => {
    const { desde, hasta } = limitesSemana(f);
    const [tipos, acciones] = await Promise.all([D.listarTipos(), D.accionesEntre(desde, hasta)]);
    // Personas y grupos son opcionales: si no se pueden leer, el resto de la pantalla sigue andando.
    const [pe, gr, mi, da] = await Promise.allSettled([D.listarPersonas(), D.listarGrupos(), D.listarIntegrantes(), D.personasDeAcciones(acciones.map((a) => a.id))]);
    const falla = [pe, gr, mi, da].find((r) => r.status === 'rejected');
    const pg = falla ? { ok: false, error: traducirError(falla.reason), personas: [], grupos: [], miembros: [], deAcciones: [] }
      : { ok: true, error: null, personas: pe.value, grupos: gr.value, miembros: mi.value, deAcciones: da.value };
    return { tipos, acciones, pg };
  };
  const personasDe = (id) => (datos.pg.ok ? datos.pg.deAcciones.filter((p) => p.action_id === id) : []);

  async function cargar(f = fecha, mensajeOk = '') {
    const t = ++token;
    try {
      const d = await leer(f);
      if (t !== token) return;
      fecha = f; datos = d; msg.textContent = ''; ok.textContent = mensajeOk;
      pintar();
      return true;
    } catch (err) {
      if (t !== token) return false;
      raiz.replaceChildren(cajaError(err, () => cargar(f).then((bien) => (bien ? cargarMes() : undefined))));
      return false;
    }
  }

  // El conteo del mes (tarjeta aparte, con su propio error y su propio token contra respuestas viejas).
  async function cargarMes(m = mes) {
    const t = ++tokenMes;
    try {
      const { desde, hasta } = limitesMes(m);
      const acciones = await D.accionesEntre(desde, hasta);
      const personas = await D.personasDeAcciones(acciones.map((a) => a.id));
      if (t !== tokenMes) return;
      mes = m;
      contMes.replaceChildren(tarjetaMes(conteoMensual(acciones, personas, m)));
    } catch (err) {
      if (t !== tokenMes) return;
      contMes.replaceChildren(cajaError(err, () => cargarMes(m)));
    }
  }

  // Ejecuta una escritura de a una por vez; textoOk y fechaDestino pueden ser texto o funciones del resultado.
  async function cambiar(operacion, textoOk, fechaDestino) {
    if (ocupado) return false;
    ocupado = true; msg.textContent = ''; ok.textContent = ''; ultimaId = null;
    try {
      const r = await operacion();
      const bien = await cargar(typeof fechaDestino === 'function' ? fechaDestino(r) : (fechaDestino ?? fecha), typeof textoOk === 'function' ? textoOk(r) : textoOk);
      if (bien) await cargarMes();
      return true;
    } catch (e) { msg.textContent = traducirError(e); return false; } finally { ocupado = false; }
  }

  const avisar = (texto) => { msg.textContent = texto; ok.textContent = ''; };

  // ---------- acciones ----------
  function rapida(tipo) {
    if (ocupado) return undefined;
    const dec = decidirRapida({ tipo, ahora: ahoraISO() });
    if (dec.error) return avisar(dec.error);
    return cambiar(async () => { const creada = await D.crearAccion(dec.datos); ultimaId = creada.id; return creada; }, mensajeRapida, hoy());
  }

  function abrirFormulario(a = null) {
    if (!a && !datos.tipos.some((t) => !t.archived)) return avisar('Primero creá un tipo en «Administrar tipos» (o cargá los sugeridos).');
    formulario = a ? { id: a.id, accion: a, valores: formularioDeAccion(a, personasDe(a.id)) }
      : { id: null, accion: null, valores: { tipoId: '', cuando: instanteALocal(ahoraISO()) ?? '', conQuien: '', duracion: '', nota: '', grupoId: '', personasIds: [] } };
    msg.textContent = ''; ok.textContent = '';
    return pintar();
  }

  const cerrarFormulario = () => { formulario = null; msg.textContent = ''; pintar(); };

  async function borrar(a) {
    if (!confirm('¿Borrar esta acción?')) return;
    await cambiar(() => D.borrarAccion(a.id), 'Acción borrada.');
  }

  // ---------- tipos ----------
  function sugeridos() {
    const faltan = tiposSugeridosFaltantes(datos.tipos);
    if (!faltan.length) return avisar('Ya tenés todos los tipos sugeridos.');
    return cambiar(() => D.crearTipos(faltan), `Agregué ${faltan.length} ${faltan.length === 1 ? 'tipo' : 'tipos'}. Podés renombrarlos o archivarlos cuando quieras.`);
  }

  // ---------- piezas ----------
  function tarjetaRapida() {
    const activos = ordenarTipos(datos.tipos).filter((t) => !t.archived);
    const ultima = datos.acciones.find((a) => a.id === ultimaId);
    const botonSugeridos = h('button', { class: 'btn', type: 'button', onClick: sugeridos }, 'Cargar tipos sugeridos');
    return h('div', { class: 'card pad' }, h('strong', {}, 'Registrar ahora'),
      ...(activos.length
        ? [h('p', { class: 'fila-meta' }, 'Tocá un tipo: se guarda ahora, con la hora de tu dispositivo. Después podés agregar con quién, la duración y una nota.'),
          h('div', { class: 'acciones' }, ...activos.map((t) => h('button', { class: 'btn btn-sec', type: 'button', onClick: () => rapida(t) }, t.name)))]
        : [h('p', { class: 'fila-meta' }, datos.tipos.length
          ? 'Todos tus tipos están archivados. Reactivá alguno o creá uno nuevo en «Administrar tipos».'
          : 'Todavía no tenés tipos de acción. Cargá unos sugeridos (después los editás) o creá los tuyos en «Administrar tipos».'),
        ...(datos.tipos.length ? [] : [h('div', { class: 'acciones' }, botonSugeridos)])]),
      ...(ultima && !formulario
        ? [h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sm', type: 'button', onClick: () => abrirFormulario(ultima) }, 'Agregar detalles'))] : []));
  }

  // «Con quién»: grupo y personas tildables. Elegir un grupo tilda a sus integrantes activos (reemplaza lo tildado) y se puede destildar a quien no fue.
  // Se redibuja solo esta sección (el resto del formulario no se toca).
  function seccionConQuien(f, v) {
    const pg = datos.pg;
    const caja = h('div');
    if (!pg.ok) { caja.append(h('p', { class: 'fila-meta' }, `Personas y grupos no disponibles por ahora (${pg.error}). Podés guardar la acción igual, con «con quién» en texto libre.`)); return caja; }
    const dibujar = () => {
      const grupos = ordenarNombres(pg.grupos).filter((g) => !g.archived || g.id === v.grupoId);
      const personas = ordenarNombres(pg.personas).filter((p) => !p.archived || v.personasIds.includes(p.id));
      const boton = (texto, activo, alTocar) => h('button', { class: activo ? 'btn btn-sm' : 'btn btn-sec btn-sm', type: 'button', 'aria-pressed': String(activo), onClick: alTocar }, activo ? `✓ ${texto}` : texto);
      caja.replaceChildren(h('strong', {}, 'Con quién'),
        ...(!grupos.length && !personas.length ? [h('p', { class: 'fila-meta' }, 'Todavía no cargaste personas ni grupos: se arman en la pestaña «Personas».')] : []),
        ...(grupos.length ? [h('p', { class: 'fila-meta' }, 'Grupo (al elegirlo se tildan sus integrantes; después podés destildar a quien no fue):'),
          h('div', { class: 'acciones' }, ...grupos.map((g) => boton(g.archived ? `${g.name} (archivado)` : g.name, v.grupoId === g.id, () => {
            const nuevo = elegirGrupo({ grupoId: v.grupoId, personasIds: v.personasIds }, g.id, { miembros: pg.miembros, personas: pg.personas });
            v.grupoId = nuevo.grupoId; v.personasIds = nuevo.personasIds; dibujar();
          })))] : []),
        ...(personas.length ? [h('p', { class: 'fila-meta' }, 'Personas que fueron:'),
          h('div', { class: 'acciones' }, ...personas.map((p) => boton(p.archived ? `${p.name} (archivada)` : p.name, v.personasIds.includes(p.id), () => { v.personasIds = alternarPersona(v.personasIds, p.id); dibujar(); })))] : []));
    };
    dibujar();
    return caja;
  }

  function tarjetaFormulario() {
    const f = formulario, v = f.valores;
    const opciones = ordenarTipos(datos.tipos).filter((t) => !t.archived || t.id === f.accion?.type_id);
    const tipo = h('select', { 'aria-label': 'Tipo', value: v.tipoId, onChange: () => { v.tipoId = tipo.value; } },
      h('option', { value: '' }, 'Elegí un tipo'), ...opciones.map((t) => h('option', { value: t.id }, t.archived ? `${t.name} (archivado)` : t.name)));
    const campo = (clave, atributos) => { const el = h('input', { ...atributos, value: v[clave], onInput: () => { v[clave] = el.value; } }); return el; };
    const cuando = campo('cuando', { type: 'datetime-local', 'aria-label': 'Fecha y hora' });
    const con = campo('conQuien', { type: 'text', maxlength: MAX_CON_QUIEN, placeholder: 'Opcional', 'aria-label': 'Con quién' });
    const dur = campo('duracion', { type: 'number', min: '1', max: String(MAX_DURACION_SOCIAL), inputMode: 'numeric', placeholder: 'Opcional', 'aria-label': 'Duración (minutos)' });
    const nota = campo('nota', { type: 'text', maxlength: MAX_NOTA_SOCIAL, placeholder: 'Opcional', 'aria-label': 'Nota' });
    const rapidos = h('div', { class: 'acciones' },
      ...DURACIONES_RAPIDAS.map((m) => h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => { dur.value = String(m); v.duracion = String(m); } }, `${m} min`)));
    const pg = datos.pg;
    const guardar = h('button', { class: 'btn', type: 'button' }, f.id ? 'Guardar cambios' : 'Guardar acción');
    guardar.addEventListener('click', () => cambiar(async () => {
      const valores = { tipoId: tipo.value, cuando: cuando.value, conQuien: con.value, duracion: dur.value, nota: nota.value, grupoId: v.grupoId, personasIds: v.personasIds };
      const r = validarAccion(valores, { tipos: datos.tipos, ahora: ahoraISO(), accionActual: f.accion, grupos: pg.grupos, personas: pg.personas, personasActuales: f.accion ? personasDe(f.id).map((x) => x.person_id) : [] });
      if (r.error) throw new Error(r.error);
      if (pg.ok) await D.guardarAccion(f.id, r.datos);                   // la acción y sus personas, todo junto (atómico)
      else {                                                              // sin personas y grupos disponibles: como en el 4-2c
        const { group_id: _g, person_ids: _p, ...base } = r.datos;
        if (f.id) await D.actualizarAccion(f.id, base); else await D.crearAccion(base);
      }
      formulario = null;
      return r.datos;
    }, f.id ? 'Cambios guardados.' : 'Acción guardada.', (datosGuardados) => fechaDeInstante(datosGuardados.happened_at)));
    return h('div', { class: 'card form' }, h('strong', {}, f.id ? 'Corregir acción' : 'Cargar a mano'),
      h('label', {}, 'Tipo', tipo),
      h('label', {}, 'Cuándo (hora de Argentina)', cuando),
      seccionConQuien(f, v),
      h('label', {}, 'Con quién (texto libre)', con),
      h('label', {}, 'Duración en minutos (opcional)', dur),
      rapidos,
      h('label', {}, 'Nota', nota),
      h('div', { class: 'acciones' }, guardar, h('button', { class: 'btn btn-sec', type: 'button', onClick: cerrarFormulario }, 'Cancelar')));
  }

  function tarjetaDia() {
    const inputFecha = h('input', { type: 'date', value: fecha, 'aria-label': 'Fecha',
      onChange: () => { if (inputFecha.value) cargar(inputFecha.value); else inputFecha.value = fecha; } });
    return h('div', { class: 'card form' },
      h('div', { class: 'fecha-nav' },
        h('button', { class: 'btn btn-sec btn-sm', type: 'button', 'aria-label': 'Día anterior', onClick: () => cargar(sumarDias(fecha, -1)) }, '‹'),
        h('strong', {}, etiquetaLarga(fecha)),
        h('button', { class: 'btn btn-sec btn-sm', type: 'button', 'aria-label': 'Día siguiente', onClick: () => cargar(sumarDias(fecha, 1)) }, '›')),
      h('label', {}, 'Fecha', inputFecha),
      h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => cargar(hoy()) }, 'Hoy')),
      h('p', { class: 'fila-meta' }, `Este día: ${textoResumen(resumenDia(datos.acciones, fecha))}`));
  }

  function filaAccion(a) {
    const [principal, nota] = lineasAccion(a, personasDe(a.id));
    return h('div', { class: 'fila' },
      h('div', { class: 'fila-top' }, h('div', { class: 'fila-nombre' }, principal)),
      ...(nota ? [h('div', { class: 'fila-meta' }, nota)] : []),
      h('div', { class: 'acciones' },
        h('button', { class: 'link', type: 'button', onClick: () => abrirFormulario(a) }, 'Corregir'),
        h('button', { class: 'link', type: 'button', onClick: () => borrar(a) }, 'Borrar')));
  }

  // valor null = sin dato («—», nunca 0).
  const metrica = (etiqueta, valor, formato = String) => h('div', { class: 'metrica' }, h('b', {}, valor == null ? '—' : formato(valor)), h('span', {}, etiqueta));

  function tarjetaSemana() {
    const s = resumenSemana(datos.acciones, fecha);
    const hayAcciones = s.cantidad > 0;
    const siguienteEsFutura = sumarDias(lunesDe(fecha), 7) > hoy();
    return h('div', { class: 'card pad' },
      h('strong', {}, `Semana del ${etiquetaLarga(s.desde)} al ${etiquetaLarga(s.hasta)}`),
      h('div', { class: 'metricas compactas' },
        metrica('Acciones', hayAcciones ? s.cantidad : null), metrica('Minutos', s.minutos, formatoDuracion), metrica('Días con acciones', hayAcciones ? s.dias_con_acciones : null)),
      h('p', { class: 'fila-meta' }, !hayAcciones ? 'Sin acciones esta semana: «—» significa sin dato, no cero.'
        : s.sin_duracion > 0 ? `Los minutos suman solo las acciones con duración cargada (${s.con_duracion} de ${s.cantidad}); las demás no se cuentan ni se estiman.`
          : 'Los minutos suman todas las acciones de la semana.'),
      ...s.dias.map((d) => h('div', { class: 'fila' },
        h('div', { class: 'fila-top' },
          h('button', { class: 'link', type: 'button', 'aria-label': `Ver ${etiquetaLarga(d.fecha)}`, onClick: () => cargar(d.fecha) }, d.fecha === fecha ? `${etiquetaLarga(d.fecha)} (viendo)` : etiquetaLarga(d.fecha))),
        h('div', { class: 'fila-meta' }, textoResumen(d)))),
      h('div', { class: 'acciones' },
        h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => cargar(sumarDias(fecha, -7)) }, '‹ Semana anterior'),
        h('button', { class: 'btn btn-sec btn-sm', type: 'button', disabled: siguienteEsFutura, onClick: () => cargar(sumarDias(fecha, 7)) }, 'Semana siguiente ›')));
  }

  // Conteo del mes: por persona (total, a solas, con más gente), por grupo, y aparte las acciones con texto libre. Sin acciones: «—» (sin dato).
  function tarjetaMes(c) {
    const siguienteEsFuturo = sumarMeses(mes, 1) > mesDe(hoy());
    const nav = h('div', { class: 'acciones' },
      h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => cargarMes(sumarMeses(mes, -1)) }, '‹ Mes anterior'),
      h('button', { class: 'btn btn-sec btn-sm', type: 'button', disabled: siguienteEsFuturo, onClick: () => cargarMes(sumarMeses(mes, 1)) }, 'Mes siguiente ›'));
    if (!c.cantidad) {
      return h('div', { class: 'card pad' }, h('strong', {}, `Mes de ${etiquetaMes(mes)}`), h('p', { class: 'fila-meta' }, 'Acciones del mes: —'),
        h('p', { class: 'fila-meta' }, 'Sin acciones este mes: «—» significa sin dato, no cero.'), nav);
    }
    const hayAlgo = c.personas.length || c.grupos.length;
    return h('div', { class: 'card pad' }, h('strong', {}, `Mes de ${etiquetaMes(mes)}`),
      h('p', { class: 'fila-meta' }, `Acciones del mes: ${c.cantidad}`),
      ...(c.personas.length ? [h('h2', { class: 'grupo-titulo' }, 'Por persona'), ...c.personas.map((p) => h('div', { class: 'fila' }, h('div', { class: 'fila-meta' }, lineaPersona(p))))] : []),
      ...(c.grupos.length ? [h('h2', { class: 'grupo-titulo' }, 'Por grupo'), ...c.grupos.map((g) => h('div', { class: 'fila' }, h('div', { class: 'fila-meta' }, lineaGrupo(g))))] : []),
      ...(!hayAlgo ? [h('p', { class: 'fila-meta' }, 'Todavía no elegiste personas ni grupos en las acciones de este mes.')] : []),
      ...(c.texto_libre ? [h('p', { class: 'fila-meta' }, lineaTextoLibre(c.texto_libre))] : []),
      ...(c.sin_personas ? [h('p', { class: 'fila-meta' }, lineaSinPersonas(c.sin_personas))] : []),
      nav);
  }

  function tarjetaTipos() {
    if (!panelTipos) {
      return h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sec', type: 'button', onClick: () => { panelTipos = true; pintar(); } }, 'Administrar tipos'));
    }
    const nuevo = h('input', { type: 'text', value: borrador.nuevoTipo, maxlength: MAX_NOMBRE_TIPO, placeholder: 'Nombre del tipo nuevo', 'aria-label': 'Nombre del tipo nuevo',
      onInput: () => { borrador.nuevoTipo = nuevo.value; } });
    const agregar = () => {
      const v = validarTipo(nuevo.value, datos.tipos);
      if (v.error) return avisar(v.error);
      return cambiar(async () => { await D.crearTipo(v.nombre); borrador.nuevoTipo = ''; }, 'Tipo agregado.');
    };
    const filaTipo = (t) => {
      if (renombrando === t.id) {
        const entrada = h('input', { type: 'text', value: borrador.renombre, maxlength: MAX_NOMBRE_TIPO, 'aria-label': 'Nuevo nombre del tipo', onInput: () => { borrador.renombre = entrada.value; } });
        const guardar = () => {
          const v = validarTipo(entrada.value, datos.tipos, t.id);
          if (v.error) return avisar(v.error);
          return cambiar(async () => { await D.renombrarTipo(t.id, v.nombre); renombrando = null; }, 'Tipo renombrado. Las acciones ya guardadas conservan el nombre que tenían.');
        };
        return h('div', { class: 'fila' }, h('label', {}, 'Nuevo nombre', entrada),
          h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sm', type: 'button', onClick: guardar }, 'Guardar nombre'),
            h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => { renombrando = null; msg.textContent = ''; pintar(); } }, 'Cancelar')));
      }
      return h('div', { class: 'fila' },
        h('div', { class: 'fila-top' }, h('div', { class: 'fila-nombre' }, t.name), ...(t.archived ? [h('span', { class: 'badge' }, 'Archivado')] : [])),
        h('div', { class: 'acciones' },
          h('button', { class: 'link', type: 'button', onClick: () => { renombrando = t.id; borrador.renombre = t.name; msg.textContent = ''; pintar(); } }, 'Renombrar'),
          h('button', { class: 'link', type: 'button', onClick: () => cambiar(() => D.archivarTipo(t.id, !t.archived), t.archived ? 'Tipo reactivado.' : 'Tipo archivado.') }, t.archived ? 'Reactivar' : 'Archivar')));
    };
    return h('div', { class: 'card form' }, h('strong', {}, 'Tipos de acción'),
      h('p', { class: 'fila-meta' }, 'Los tipos no se borran: se archivan. Renombrar un tipo no cambia las acciones ya guardadas.'),
      ...(datos.tipos.length ? ordenarTipos(datos.tipos).map(filaTipo) : [h('p', { class: 'fila-meta' }, 'Todavía no hay tipos.')]),
      h('label', {}, 'Tipo nuevo', nuevo),
      h('div', { class: 'acciones' }, h('button', { class: 'btn', type: 'button', onClick: agregar }, 'Agregar tipo'),
        ...(tiposSugeridosFaltantes(datos.tipos).length ? [h('button', { class: 'btn btn-sec', type: 'button', onClick: sugeridos }, 'Cargar tipos sugeridos')] : []),
        h('button', { class: 'btn btn-sec', type: 'button', onClick: () => { panelTipos = false; renombrando = null; msg.textContent = ''; pintar(); } }, 'Cerrar')));
  }

  function pintar() {
    const lista = resumenDia(datos.acciones, fecha).acciones;
    raiz.replaceChildren(
      tarjetaRapida(), msg, ok,
      formulario ? tarjetaFormulario()
        : h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sec', type: 'button', onClick: () => abrirFormulario() }, 'Cargar a mano')),
      tarjetaDia(),
      h('h2', { class: 'grupo-titulo' }, 'Acciones del día'),
      ...(lista.length ? lista.map(filaAccion) : [h('p', { class: 'fila-meta' }, 'No hay acciones registradas este día (sin dato).')]),
      tarjetaSemana(),
      contMes,
      tarjetaTipos());
  }

  cont.append(raiz);
  return cargar().then((bien) => (bien ? cargarMes() : undefined));
}
