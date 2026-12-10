// Estudio → pestaña «Materias» (hito 4-4): tus materias y, al abrir una, sus temas y subtemas. Se crean, se renombran y se ARCHIVAN (no se borran);
// cada tema tiene un estado manual (pendiente / en estudio / terminado). Se puede cargar un temario pegando texto, con vista previa.
// Las reglas viven en js/core/estudio.js; acá solo se dibuja y se guarda. Sin oyentes ni relojes: nada depende del paso del tiempo.
import { h } from '../../core/dom.js';
import { traducirError } from '../../core/gym.js';
import {
  ESTADOS_TEMA, MAX_NOMBRE_ESTUDIO, compararTemario, etiquetaEstado, filtrarArchivados, ordenarNatural,
  parsearTemario, resumenMateria, textoResultadoTemario, textoResumenMateria, validarNombreEstudio
} from '../../core/estudio.js';
import * as D from './datos.js';
import { cajaError } from '../gym/ui.js';

export function renderMaterias(cont) {
  const msg = h('p', { class: 'error', role: 'alert' });
  const ok = h('p', { class: 'ok-msg', role: 'status' });
  const raiz = h('div');
  let token = 0;
  let datos = null;                                       // { materias, temas, subtemas } (todo, también archivado)
  let ocupado = false;                                    // evita guardados duplicados por doble toque
  let materiaId = null;                                   // null = lista de materias; si no, la materia abierta
  let verArchivados = false;
  let renombrando = null;                                 // { cosa: 'materia' | 'tema' | 'subtema', id }
  const abiertos = new Set();                             // temas con los subtemas desplegados
  let previa = null;                                      // { texto, parsed } de la última vista previa del temario
  const borrador = { materia: '', tema: '', renombre: '', temario: '', subtema: {} };    // lo que estás escribiendo (sobrevive a un redibujado)

  async function cargar(mensajeOk = '') {
    const t = ++token;
    try {
      const [materias, temas, subtemas] = await Promise.all([D.listarMaterias(), D.listarTemas(), D.listarSubtemas()]);
      if (t !== token) return;
      datos = { materias, temas, subtemas }; msg.textContent = ''; ok.textContent = mensajeOk;
      if (materiaId && !materias.some((m) => m.id === materiaId)) materiaId = null;      // la borraron desde otro dispositivo
      pintar();
    } catch (err) {
      if (t !== token) return;
      raiz.replaceChildren(cajaError(err, () => cargar()));
    }
  }

  async function cambiar(operacion, textoOk) {
    if (ocupado) return false;
    ocupado = true; msg.textContent = ''; ok.textContent = '';
    try { const r = await operacion(); await cargar(typeof textoOk === 'function' ? textoOk(r) : textoOk); return true; }
    catch (e) {
      const texto = traducirError(e);
      if (/ya no existe/.test(texto)) await cargar();            // otro dispositivo cambió algo: se vuelve a leer para mostrar lo real
      msg.textContent = texto; return false;
    } finally { ocupado = false; }
  }

  const avisar = (texto) => { msg.textContent = texto; ok.textContent = ''; };
  const botonLink = (texto, fn) => h('button', { class: 'link', type: 'button', onClick: fn }, texto);

  // Fila con nombre, renombrar y archivar (sirve para materias, temas y subtemas). hermanos: los de su mismo nivel y padre.
  function filaNombre(cosa, x, hermanos, extra = [], acciones = []) {
    if (renombrando && renombrando.cosa === cosa && renombrando.id === x.id) {
      const entrada = h('input', { type: 'text', value: borrador.renombre, maxlength: MAX_NOMBRE_ESTUDIO, 'aria-label': `Nuevo nombre ${cosa === 'materia' ? 'de la materia' : cosa === 'tema' ? 'del tema' : 'del subtema'}`, onInput: () => { borrador.renombre = entrada.value; } });
      const guardar = () => {
        const v = validarNombreEstudio(entrada.value, hermanos, x.id, cosa);
        if (v.error) return avisar(v.error);
        const f = { materia: D.renombrarMateria, tema: D.renombrarTema, subtema: D.renombrarSubtema }[cosa];
        return cambiar(async () => { await f(x.id, v.nombre); renombrando = null; }, `${cosa === 'materia' ? 'Materia renombrada' : cosa === 'tema' ? 'Tema renombrado' : 'Subtema renombrado'}.`);
      };
      return h('div', { class: 'fila' }, h('label', {}, 'Nuevo nombre', entrada),
        h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sm', type: 'button', onClick: guardar }, 'Guardar nombre'),
          h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => { renombrando = null; msg.textContent = ''; pintar(); } }, 'Cancelar')));
    }
    const arch = { materia: D.archivarMateria, tema: D.archivarTema, subtema: D.archivarSubtema }[cosa];
    const art = cosa === 'materia' ? ['Materia', 'a'] : [cosa === 'tema' ? 'Tema' : 'Subtema', 'o'];
    return h('div', { class: 'fila' },
      h('div', { class: 'fila-top' }, h('div', { class: 'fila-nombre' }, x.name), ...(x.archived ? [h('span', { class: 'badge' }, 'Archivado')] : [])),
      ...extra,
      h('div', { class: 'acciones' },
        ...acciones,
        botonLink('Renombrar', () => { renombrando = { cosa, id: x.id }; borrador.renombre = x.name; msg.textContent = ''; pintar(); }),
        botonLink(x.archived ? 'Reactivar' : 'Archivar', () => cambiar(() => arch(x.id, !x.archived), x.archived ? `${art[0]} reactivad${art[1]}.` : `${art[0]} archivad${art[1]}. Lo de adentro queda guardado.`))));
  }

  function campoNuevo(aria, etiqueta, clave, boton, onAgregar, claveSub = null) {
    const valorInicial = claveSub ? (borrador.subtema[claveSub] ?? '') : borrador[clave];
    const entrada = h('input', { type: 'text', value: valorInicial, maxlength: MAX_NOMBRE_ESTUDIO, placeholder: etiqueta, 'aria-label': aria,
      onInput: () => { if (claveSub) borrador.subtema[claveSub] = entrada.value; else borrador[clave] = entrada.value; } });
    return [h('label', {}, etiqueta, entrada), h('div', { class: 'acciones' }, h('button', { class: 'btn', type: 'button', onClick: () => onAgregar(entrada.value) }, boton))];
  }

  // ---------- lista de materias ----------
  function vistaLista(v) {
    const todas = datos.materias;
    const interruptor = h('input', { type: 'checkbox', 'aria-label': 'Ver archivados', checked: verArchivados, onChange: () => { verArchivados = interruptor.checked; pintar(); } });
    const filas = ordenarNatural(v.materias).map((m) => filaNombre('materia', m, todas,
      [h('div', { class: 'fila-meta' }, textoResumenMateria(resumenMateria(m.id, v.temas, v.subtemas)))],
      [botonLink('Abrir', () => { materiaId = m.id; renombrando = null; previa = null; msg.textContent = ''; ok.textContent = ''; pintar(); })]));
    const agregar = (valor) => {
      const r = validarNombreEstudio(valor, todas, null, 'materia');
      if (r.error) return avisar(r.error);
      return cambiar(async () => { await D.crearMateria(r.nombre); borrador.materia = ''; }, 'Materia agregada.');
    };
    return [h('div', { class: 'card form' }, h('strong', {}, 'Materias'),
      h('p', { class: 'fila-meta' }, 'Las materias no se borran: se archivan, y lo que tienen adentro queda guardado.'),
      h('label', {}, interruptor, ' Ver archivados'),
      ...(filas.length ? filas : [h('p', { class: 'fila-meta' }, todas.length ? 'No hay materias activas. Activá «Ver archivados» para verlas todas.' : 'Todavía no cargaste materias.')]),
      ...campoNuevo('Nombre de la materia nueva', 'Materia nueva', 'materia', 'Agregar materia', agregar))];
  }

  // ---------- detalle de una materia ----------
  function filaTema(t, temasDeMateria) {
    const subsTodos = datos.subtemas.filter((s) => s.topic_id === t.id);
    const subsVisibles = subsTodos.filter((s) => verArchivados || !s.archived);
    const abierto = abiertos.has(t.id);
    const selector = h('select', { 'aria-label': `Estado de «${t.name}»`, value: t.status, onChange: () => cambiar(() => D.cambiarEstadoTema(t.id, selector.value), 'Estado actualizado.') },
      ...ESTADOS_TEMA.map((e) => h('option', { value: e }, etiquetaEstado(e))));
    const fila = filaNombre('tema', t, temasDeMateria,
      [h('div', { class: 'fila-meta' }, `${etiquetaEstado(t.status)} · ${subsVisibles.length} ${subsVisibles.length === 1 ? 'subtema' : 'subtemas'}`), h('label', {}, 'Estado', selector)],
      [botonLink(abierto ? 'Cerrar subtemas' : `Subtemas (${subsVisibles.length})`, () => { if (abierto) abiertos.delete(t.id); else abiertos.add(t.id); msg.textContent = ''; pintar(); })]);
    if (!abierto) return [fila];
    const agregar = (valor) => {
      const r = validarNombreEstudio(valor, subsTodos, null, 'subtema');
      if (r.error) return avisar(r.error);
      return cambiar(async () => { await D.crearSubtema(t.id, r.nombre); borrador.subtema[t.id] = ''; }, 'Subtema agregado.');
    };
    return [fila, h('div', { class: 'card form' }, h('strong', {}, `Subtemas de «${t.name}»`),
      ...(subsVisibles.length ? ordenarNatural(subsVisibles).map((s) => filaNombre('subtema', s, subsTodos)) : [h('p', { class: 'fila-meta' }, 'Este tema todavía no tiene subtemas.')]),
      ...(t.archived ? [] : campoNuevo(`Nombre del subtema nuevo de «${t.name}»`, 'Subtema nuevo', null, 'Agregar subtema', agregar, t.id)))];
  }

  function tarjetaTemario(materia, temasDeMateria) {
    const area = h('textarea', { rows: 8, placeholder: 'Un tema por línea.\n- Subtema debajo, con guion', 'aria-label': 'Temario para cargar', value: borrador.temario, onInput: () => { borrador.temario = area.value; } });
    const hacerPrevia = () => {
      const parsed = parsearTemario(area.value);
      previa = { texto: area.value, parsed }; msg.textContent = ''; ok.textContent = ''; pintar();
    };
    const cargarTemario = () => {
      if (!previa || previa.texto !== area.value) return avisar('El texto cambió desde la vista previa: tocá «Vista previa» de nuevo.');
      if (previa.parsed.errores.length) return avisar('Corregí los errores de la vista previa antes de cargar.');
      return cambiar(async () => {
        const r = await D.guardarTemario(materia.id, previa.parsed.temas);
        borrador.temario = ''; previa = null;
        return r;
      }, textoResultadoTemario).then(() => {});
    };
    return h('div', { class: 'card form' }, h('strong', {}, 'Cargar temario pegando texto'),
      h('p', { class: 'fila-meta' }, 'Un tema por línea; los subtemas van debajo con un guion. Lo que ya existe no se duplica ni se cambia.'),
      h('label', {}, 'Temario', area),
      h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sec', type: 'button', onClick: hacerPrevia }, 'Vista previa'),
        ...(previa && !previa.parsed.errores.length ? [h('button', { class: 'btn', type: 'button', onClick: cargarTemario }, 'Cargar temario')] : [])),
      ...vistaPrevia(temasDeMateria));
  }

  function vistaPrevia(temasDeMateria) {
    if (!previa) return [];
    const { parsed } = previa;
    const partes = [];
    if (parsed.errores.length) partes.push(h('div', { class: 'aviso' }, h('strong', {}, 'Hay que corregir el texto:'), ...parsed.errores.map((e) => h('div', {}, e))));
    if (parsed.avisos.length) partes.push(h('div', { class: 'nota' }, ...parsed.avisos.map((a) => h('div', {}, a))));
    if (!parsed.errores.length) {
      const subsDeLaMateria = datos.subtemas.filter((s) => temasDeMateria.some((t) => t.id === s.topic_id));
      const c = compararTemario(parsed.temas, temasDeMateria, subsDeLaMateria);
      const t = c.totales;
      partes.push(h('p', { class: 'fila-meta' }, `Se cargarían ${t.temasNuevos} ${t.temasNuevos === 1 ? 'tema nuevo' : 'temas nuevos'} y ${t.subtemasNuevos} ${t.subtemasNuevos === 1 ? 'subtema nuevo' : 'subtemas nuevos'}. `
        + `Ya existen: ${t.temasExistentes} ${t.temasExistentes === 1 ? 'tema' : 'temas'} (se reutilizan), ${t.temasArchivados} archivados (se omiten) y ${t.subtemasOmitidos} ${t.subtemasOmitidos === 1 ? 'subtema omitido' : 'subtemas omitidos'}.`));
      const marca = { nuevo: 'nuevo', existe: 'ya existe', archivado: 'archivado: se omite', omitido: 'se omite' };
      for (const tema of c.temas) {
        partes.push(h('div', { class: 'fila' }, h('div', { class: 'fila-top' }, h('div', { class: 'fila-nombre' }, tema.nombre), h('span', { class: 'badge' }, marca[tema.estado])),
          ...tema.subtemas.map((s) => h('div', { class: 'fila-meta' }, `– ${s.nombre} (${s.estado === 'nuevo' ? 'nuevo' : s.estado === 'existe' ? 'ya existe' : marca.omitido})`))));
      }
    }
    return partes;
  }

  function vistaMateria() {
    const m = datos.materias.find((x) => x.id === materiaId);
    const temasTodos = datos.temas.filter((t) => t.subject_id === m.id);
    const visibles = temasTodos.filter((t) => verArchivados || !t.archived);
    const agregar = (valor) => {
      const r = validarNombreEstudio(valor, temasTodos, null, 'tema');
      if (r.error) return avisar(r.error);
      return cambiar(async () => { await D.crearTema(m.id, r.nombre); borrador.tema = ''; }, 'Tema agregado.');
    };
    const filas = ordenarNatural(visibles).flatMap((t) => filaTema(t, temasTodos));
    const interruptor = h('input', { type: 'checkbox', 'aria-label': 'Ver archivados', checked: verArchivados, onChange: () => { verArchivados = interruptor.checked; pintar(); } });
    return [
      h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => { materiaId = null; renombrando = null; previa = null; msg.textContent = ''; ok.textContent = ''; pintar(); } }, '‹ Volver a materias')),
      h('div', { class: 'card form' }, h('div', { class: 'fila-top' }, h('strong', {}, m.name), ...(m.archived ? [h('span', { class: 'badge' }, 'Archivado')] : [])),
        h('div', { class: 'fila-meta' }, textoResumenMateria(resumenMateria(m.id, datos.temas, datos.subtemas))),
        h('label', {}, interruptor, ' Ver archivados'),
        ...(filas.length ? filas : [h('p', { class: 'fila-meta' }, temasTodos.length ? 'No hay temas activos. Activá «Ver archivados» para verlos todos.' : 'Esta materia todavía no tiene temas.')]),
        ...(m.archived ? [h('p', { class: 'fila-meta' }, 'La materia está archivada: reactivala desde la lista para sumarle temas.')] : campoNuevo('Nombre del tema nuevo', 'Tema nuevo', 'tema', 'Agregar tema', agregar))),
      ...(m.archived ? [] : [tarjetaTemario(m, temasTodos)])
    ];
  }

  function pintar() {
    const v = filtrarArchivados(datos, verArchivados);
    raiz.replaceChildren(msg, ok, ...(materiaId ? vistaMateria() : vistaLista(v)));
  }

  cont.append(raiz);
  return cargar();
}
