// Vida → pestaña «Personas» (hito 4-2d): tu lista de personas y los grupos que armás con ellas. Se crean, se renombran y se ARCHIVAN (no se borran);
// una persona puede estar en varios grupos y sumás o sacás integrantes cuando quieras. Nada de esto cambia lo ya registrado: cada acción social guarda
// quiénes fueron de verdad y con qué grupo, con los nombres de ese momento. Las reglas viven en js/core/personas.js; acá solo se dibuja y se guarda.
// Sin oyentes ni relojes: no hay nada que dependa del paso del tiempo.
import { h } from '../../core/dom.js';
import { traducirError } from '../../core/gym.js';
import { MAX_NOMBRE_PERSONA, ordenarNombres, validarNombre } from '../../core/personas.js';
import * as D from './datos_sociales.js';
import { cajaError } from '../gym/ui.js';

export function renderPersonas(cont) {
  const msg = h('p', { class: 'error', role: 'alert' });
  const ok = h('p', { class: 'ok-msg', role: 'status' });
  const raiz = h('div');
  let token = 0;
  let datos = null;                                       // { personas, grupos, miembros }
  let ocupado = false;                                    // evita guardados duplicados por doble toque
  let renombrando = null;                                 // { cosa: 'persona' | 'grupo', id }
  let integrantesDe = null;                               // id del grupo cuyos integrantes se están editando
  const borrador = { persona: '', grupo: '', renombre: '' };       // lo que estás escribiendo (sobrevive a un redibujado)

  async function cargar(mensajeOk = '') {
    const t = ++token;
    try {
      const [personas, grupos, miembros] = await Promise.all([D.listarPersonas(), D.listarGrupos(), D.listarIntegrantes()]);
      if (t !== token) return;
      datos = { personas, grupos, miembros }; msg.textContent = ''; ok.textContent = mensajeOk;
      pintar();
    } catch (err) {
      if (t !== token) return;
      raiz.replaceChildren(cajaError(err, () => cargar()));
    }
  }

  async function cambiar(operacion, textoOk) {
    if (ocupado) return false;
    ocupado = true; msg.textContent = ''; ok.textContent = '';
    try { await operacion(); await cargar(textoOk); return true; }
    catch (e) { msg.textContent = traducirError(e); return false; } finally { ocupado = false; }
  }

  const avisar = (texto) => { msg.textContent = texto; ok.textContent = ''; };
  const nombreDe = (id) => datos.personas.find((p) => p.id === id)?.name ?? '—';

  function filaNombre(cosa, x, extra = []) {
    const grupo = cosa === 'grupo';
    const lista = grupo ? datos.grupos : datos.personas;
    if (renombrando && renombrando.cosa === cosa && renombrando.id === x.id) {
      const entrada = h('input', { type: 'text', value: borrador.renombre, maxlength: MAX_NOMBRE_PERSONA, 'aria-label': grupo ? 'Nuevo nombre del grupo' : 'Nuevo nombre de la persona', onInput: () => { borrador.renombre = entrada.value; } });
      const guardar = () => {
        const v = validarNombre(entrada.value, lista, x.id, cosa);
        if (v.error) return avisar(v.error);
        return cambiar(async () => { await (grupo ? D.renombrarGrupo : D.renombrarPersona)(x.id, v.nombre); renombrando = null; },
          `${grupo ? 'Grupo renombrado' : 'Persona renombrada'}. Las acciones ya guardadas conservan el nombre que tenían.`);
      };
      return h('div', { class: 'fila' }, h('label', {}, 'Nuevo nombre', entrada),
        h('div', { class: 'acciones' }, h('button', { class: 'btn btn-sm', type: 'button', onClick: guardar }, 'Guardar nombre'),
          h('button', { class: 'btn btn-sec btn-sm', type: 'button', onClick: () => { renombrando = null; msg.textContent = ''; pintar(); } }, 'Cancelar')));
    }
    return h('div', { class: 'fila' },
      h('div', { class: 'fila-top' }, h('div', { class: 'fila-nombre' }, x.name), ...(x.archived ? [h('span', { class: 'badge' }, 'Archivado')] : [])),
      ...extra,
      h('div', { class: 'acciones' },
        h('button', { class: 'link', type: 'button', onClick: () => { renombrando = { cosa, id: x.id }; borrador.renombre = x.name; msg.textContent = ''; pintar(); } }, 'Renombrar'),
        h('button', { class: 'link', type: 'button', onClick: () => cambiar(() => (grupo ? D.archivarGrupo : D.archivarPersona)(x.id, !x.archived),
          x.archived ? (grupo ? 'Grupo reactivado.' : 'Persona reactivada.') : (grupo ? 'Grupo archivado.' : 'Persona archivada.')) }, x.archived ? 'Reactivar' : 'Archivar'),
        ...(grupo ? [h('button', { class: 'link', type: 'button', onClick: () => { integrantesDe = integrantesDe === x.id ? null : x.id; msg.textContent = ''; pintar(); } },
          integrantesDe === x.id ? 'Cerrar integrantes' : 'Integrantes')] : [])));
  }

  // Los integrantes de un grupo: cada persona con su botón para sumarla o sacarla (una escritura por toque).
  function editorIntegrantes(g) {
    const ids = new Set(datos.miembros.filter((m) => m.group_id === g.id).map((m) => m.person_id));
    const candidatas = ordenarNombres(datos.personas).filter((p) => !p.archived || ids.has(p.id));
    return h('div', { class: 'card form' }, h('strong', {}, `Integrantes de «${g.name}»`),
      h('p', { class: 'fila-meta' }, 'Sumar o sacar integrantes no cambia las acciones ya guardadas.'),
      ...(candidatas.length ? candidatas.map((p) => {
        const esta = ids.has(p.id);
        return h('div', { class: 'fila' },
          h('div', { class: 'fila-top' }, h('div', { class: 'fila-nombre' }, p.name), ...(p.archived ? [h('span', { class: 'badge' }, 'Archivado')] : []), ...(esta ? [h('span', { class: 'badge' }, 'Integrante')] : [])),
          h('div', { class: 'acciones' }, h('button', { class: esta ? 'btn btn-sec btn-sm' : 'btn btn-sm', type: 'button',
            onClick: () => cambiar(() => (esta ? D.sacarIntegrante(g.id, p.id) : D.sumarIntegrante(g.id, p.id)), esta ? `Saqué a ${p.name} del grupo.` : `Sumé a ${p.name} al grupo.`) }, esta ? 'Sacar del grupo' : 'Sumar al grupo')));
      }) : [h('p', { class: 'fila-meta' }, 'Primero creá personas en la lista de arriba.')]));
  }

  function tarjetaPersonas() {
    const nueva = h('input', { type: 'text', value: borrador.persona, maxlength: MAX_NOMBRE_PERSONA, placeholder: 'Nombre de la persona nueva', 'aria-label': 'Nombre de la persona nueva', onInput: () => { borrador.persona = nueva.value; } });
    const agregar = () => {
      const v = validarNombre(nueva.value, datos.personas, null, 'persona');
      if (v.error) return avisar(v.error);
      return cambiar(async () => { await D.crearPersona(v.nombre); borrador.persona = ''; }, 'Persona agregada.');
    };
    return h('div', { class: 'card form' }, h('strong', {}, 'Personas'),
      h('p', { class: 'fila-meta' }, 'Las personas no se borran: se archivan. Renombrar a una persona no cambia las acciones ya guardadas.'),
      ...(datos.personas.length ? ordenarNombres(datos.personas).map((p) => filaNombre('persona', p, [])) : [h('p', { class: 'fila-meta' }, 'Todavía no cargaste personas.')]),
      h('label', {}, 'Persona nueva', nueva), h('div', { class: 'acciones' }, h('button', { class: 'btn', type: 'button', onClick: agregar }, 'Agregar persona')));
  }

  function tarjetaGrupos() {
    const nuevo = h('input', { type: 'text', value: borrador.grupo, maxlength: MAX_NOMBRE_PERSONA, placeholder: 'Nombre del grupo nuevo', 'aria-label': 'Nombre del grupo nuevo', onInput: () => { borrador.grupo = nuevo.value; } });
    const agregar = () => {
      const v = validarNombre(nuevo.value, datos.grupos, null, 'grupo');
      if (v.error) return avisar(v.error);
      return cambiar(async () => { await D.crearGrupo(v.nombre); borrador.grupo = ''; }, 'Grupo agregado.');
    };
    const resumen = (g) => {
      const nombres = datos.miembros.filter((m) => m.group_id === g.id).map((m) => nombreDe(m.person_id)).sort((a, b) => a.localeCompare(b, 'es'));
      return [h('div', { class: 'fila-meta' }, nombres.length ? `${nombres.length} ${nombres.length === 1 ? 'integrante' : 'integrantes'}: ${nombres.join(', ')}` : 'Sin integrantes todavía.')];
    };
    const abierto = datos.grupos.find((g) => g.id === integrantesDe);
    return h('div', { class: 'card form' }, h('strong', {}, 'Grupos'),
      h('p', { class: 'fila-meta' }, 'Un grupo se arma con tus personas; una persona puede estar en varios. Los grupos tampoco se borran: se archivan.'),
      ...(datos.grupos.length ? ordenarNombres(datos.grupos).map((g) => filaNombre('grupo', g, resumen(g))) : [h('p', { class: 'fila-meta' }, 'Todavía no armaste grupos.')]),
      ...(abierto ? [editorIntegrantes(abierto)] : []),
      h('label', {}, 'Grupo nuevo', nuevo), h('div', { class: 'acciones' }, h('button', { class: 'btn', type: 'button', onClick: agregar }, 'Agregar grupo')));
  }

  function pintar() { raiz.replaceChildren(msg, ok, tarjetaPersonas(), tarjetaGrupos()); }

  cont.append(raiz);
  return cargar();
}
