// Vida: personas y grupos de las acciones sociales (hito 4-2d). Lógica pura, sin pantalla ni base: validación de nombres, selección de «Con quién»
// (grupo + personas) y conteo mensual. Reglas (decisiones del usuario):
// - Personas y grupos son listas del usuario que se archivan, no se borran. Un grupo se arma con personas; una persona puede estar en varios grupos.
// - Elegir un grupo tilda a todos sus integrantes ACTIVOS (reemplaza lo tildado antes); después se puede destildar a quien no fue esa vez.
//   Tocar de nuevo el grupo elegido lo saca (las personas tildadas quedan como están). Elegir personas sueltas es tildarlas una por una.
// - Cada acción guarda la FOTO de quiénes fueron de verdad (con el nombre de ese momento) y con qué grupo; renombrar o archivar después no la toca.
// - Conteo mensual, por persona: cuántas veces me junté con ella, en total y separado en «a solas» (fue solo esa persona y no se eligió grupo) y
//   «con más gente» (todo lo demás, incluso si de un grupo fue una sola persona). Cada acción cuenta UNA vez por persona. Por grupo: cuántas veces me
//   junté con ese grupo aunque esa vez faltara alguien. Si falta una persona, la juntada cuenta para el grupo y NO para esa persona.
//   Las acciones con «con quién» en texto libre (4-2c) y sin personas ni grupo se cuentan aparte y no cuentan por persona.
//   Sin acciones en el mes = sin dato (nunca 0). El nombre que se muestra de una persona o un grupo es el de su acción más reciente del mes.
import { localAInstante, fechaDeInstante } from './sueno.js';
import { ordenarTipos } from './sociales.js';

export const MAX_NOMBRE_PERSONA = 60;                 // coincide con los checks de 017_personas_grupos.sql
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const clave = (nombre) => String(nombre ?? '').trim().toLowerCase();       // como el índice único de la base: sin mayúsculas ni espacios de los bordes

// ---------- nombres ----------
// Activos primero, después los archivados; cada grupo por nombre (sirve para personas, grupos y tipos).
export const ordenarNombres = ordenarTipos;

// Valida el nombre de una persona o un grupo nuevo o renombrado. lista: todos los existentes (también archivados). idActual: el que se renombra.
export function validarNombre(nombre, lista, idActual = null, cosa = 'persona') {
  const grupo = cosa === 'grupo';
  const t = String(nombre ?? '').trim();
  if (!t) return { error: grupo ? 'Escribí el nombre del grupo.' : 'Escribí el nombre de la persona.', nombre: null };
  if (t.length > MAX_NOMBRE_PERSONA) return { error: `El nombre no puede pasar de ${MAX_NOMBRE_PERSONA} caracteres.`, nombre: null };
  const repetido = (lista ?? []).find((x) => x.id !== idActual && clave(x.name) === clave(t));
  if (repetido) {
    const una = grupo ? 'un grupo' : 'una persona';
    return { error: repetido.archived ? `Ya existe ${una} con ese nombre, pero está archivad${grupo ? 'o' : 'a'}: ${grupo ? 'reactivalo' : 'reactivala'} en la lista.` : `Ya existe ${una} con ese nombre.`, nombre: null };
  }
  return { error: null, nombre: t };
}

// ---------- integrantes y selección de «Con quién» ----------
// Las personas activas (no archivadas) que integran un grupo, como lista de ids. miembros: filas { group_id, person_id }.
export function integrantesActivos(grupoId, miembros, personas) {
  const activas = new Set((personas ?? []).filter((p) => !p.archived).map((p) => p.id));
  return [...new Set((miembros ?? []).filter((m) => m.group_id === grupoId && activas.has(m.person_id)).map((m) => m.person_id))];
}

// Elegir (o sacar) un grupo en el formulario. sel: { grupoId, personasIds } (grupoId '' = sin grupo). No modifica sel.
export function elegirGrupo(sel, grupoId, { miembros, personas }) {
  if (!grupoId || sel.grupoId === grupoId) return { grupoId: '', personasIds: [...sel.personasIds] };
  return { grupoId, personasIds: integrantesActivos(grupoId, miembros, personas) };
}

// Tilda o destilda una persona. No modifica la lista original.
export const alternarPersona = (ids, id) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

// ---------- meses (hora de Argentina) ----------
export const mesDe = (fecha) => String(fecha).slice(0, 7);
export const mesValido = (mes) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(mes));
export function sumarMeses(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
}
export const etiquetaMes = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;       // armado a mano: Intl cambia entre navegadores
// Instantes para leer de la base el mes (desde inclusive, hasta exclusivo).
export const limitesMes = (mes) => ({ desde: localAInstante(`${mes}-01T00:00`), hasta: localAInstante(`${sumarMeses(mes, 1)}-01T00:00`) });

// ---------- conteo mensual ----------
// acciones: filas de social_actions; personas: filas de social_action_people { action_id, person_id, person_name } de esas acciones.
// Solo cuentan las acciones que ocurrieron en ese mes (hora de Argentina). cantidad = 0 significa sin dato.
export function conteoMensual(acciones, personas, mes) {
  const delMes = (acciones ?? []).filter((a) => String(fechaDeInstante(a.happened_at) ?? '').slice(0, 7) === mes)
    .sort((a, b) => String(a.happened_at).localeCompare(String(b.happened_at)) || String(a.id).localeCompare(String(b.id)));
  const porAccion = new Map();
  for (const p of personas ?? []) { if (!porAccion.has(p.action_id)) porAccion.set(p.action_id, []); porAccion.get(p.action_id).push(p); }
  const gente = new Map(), grupos = new Map();
  let textoLibre = 0, sinPersonas = 0;
  for (const a of delMes) {          // en orden: el nombre que queda es el de la acción más reciente
    const ps = porAccion.get(a.id) ?? [];
    const conGrupo = !!a.group_id;
    for (const p of ps) {
      const r = gente.get(p.person_id) ?? { person_id: p.person_id, nombre: '', total: 0, a_solas: 0, con_mas: 0 };
      r.nombre = p.person_name; r.total += 1;
      if (ps.length === 1 && !conGrupo) r.a_solas += 1; else r.con_mas += 1;
      gente.set(p.person_id, r);
    }
    if (conGrupo) {
      const g = grupos.get(a.group_id) ?? { group_id: a.group_id, nombre: '', total: 0 };
      g.nombre = a.group_name; g.total += 1; grupos.set(a.group_id, g);
    } else if (!ps.length) {
      if (a.with_text && String(a.with_text).trim()) textoLibre += 1; else sinPersonas += 1;
    }
  }
  const porTotal = (x, y) => y.total - x.total || String(x.nombre).localeCompare(String(y.nombre), 'es');
  return { mes, cantidad: delMes.length, personas: [...gente.values()].sort(porTotal), grupos: [...grupos.values()].sort(porTotal), texto_libre: textoLibre, sin_personas: sinPersonas };
}

// ---------- textos ----------
const veces = (n) => `${n} ${n === 1 ? 'vez' : 'veces'}`;
export const lineaPersona = (p) => `${p.nombre}: ${veces(p.total)} · ${p.a_solas} a solas · ${p.con_mas} con más gente`;
export const lineaGrupo = (g) => `${g.nombre}: ${veces(g.total)}`;
export const lineaTextoLibre = (n) => `${n} ${n === 1 ? 'acción con texto libre, no cuenta' : 'acciones con texto libre, no cuentan'} por persona`;
export const lineaSinPersonas = (n) => `${n} ${n === 1 ? 'acción sin' : 'acciones sin'} personas, grupo ni texto libre`;
