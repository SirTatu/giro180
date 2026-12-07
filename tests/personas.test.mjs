// Pruebas de js/core/personas.js (hito 4-2d): nombres, selección de «Con quién», meses y conteo mensual. Ejemplos inventados, calculados a mano.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_NOMBRE_PERSONA, ordenarNombres, validarNombre, integrantesActivos, elegirGrupo, alternarPersona, mesDe, mesValido, sumarMeses, etiquetaMes, limitesMes,
  conteoMensual, lineaPersona, lineaGrupo, lineaTextoLibre, lineaSinPersonas
} from '../js/core/personas.js';

test('validarNombre: vacío, largo, repetido (sin mayúsculas ni espacios de los bordes) y archivado; el mismo elemento al renombrarse', () => {
  const lista = [{ id: 'p1', name: 'Ana' }, { id: 'p2', name: 'Beto', archived: true }];
  assert.equal(MAX_NOMBRE_PERSONA, 60);
  assert.deepEqual(validarNombre('  Carla ', lista), { error: null, nombre: 'Carla' });
  assert.equal(validarNombre('   ', lista).error, 'Escribí el nombre de la persona.');
  assert.equal(validarNombre('', lista, null, 'grupo').error, 'Escribí el nombre del grupo.');
  assert.equal(validarNombre(undefined, lista).error, 'Escribí el nombre de la persona.');
  assert.equal(validarNombre('x'.repeat(60), lista).error, null);
  assert.equal(validarNombre('x'.repeat(61), lista).error, 'El nombre no puede pasar de 60 caracteres.');
  assert.equal(validarNombre(' ANA ', lista).error, 'Ya existe una persona con ese nombre.');
  assert.equal(validarNombre('ana', lista, null, 'grupo').error, 'Ya existe un grupo con ese nombre.');
  assert.equal(validarNombre('beto', lista).error, 'Ya existe una persona con ese nombre, pero está archivada: reactivala en la lista.');
  assert.equal(validarNombre('beto', lista, null, 'grupo').error, 'Ya existe un grupo con ese nombre, pero está archivado: reactivalo en la lista.');
  assert.equal(validarNombre('ANA', lista, 'p1').error, null);              // renombrar a sí mismo (solo cambia mayúsculas) se acepta
  assert.equal(validarNombre('Ana', lista, 'p2').error, 'Ya existe una persona con ese nombre.');
  assert.equal(validarNombre('Nuevo', undefined).error, null);
});

test('ordenarNombres: activos primero, por nombre; no modifica la lista', () => {
  const l = [{ id: 'a', name: 'Zoe' }, { id: 'b', name: 'Ana', archived: true }, { id: 'c', name: 'Beto' }];
  assert.deepEqual(ordenarNombres(l).map((x) => x.id), ['c', 'a', 'b']);
  assert.deepEqual(l.map((x) => x.id), ['a', 'b', 'c']);
});

const personas = [{ id: 'ana', name: 'Ana' }, { id: 'beto', name: 'Beto' }, { id: 'carla', name: 'Carla', archived: true }, { id: 'dani', name: 'Dani' }];
const miembros = [
  { group_id: 'g1', person_id: 'ana' }, { group_id: 'g1', person_id: 'beto' }, { group_id: 'g1', person_id: 'carla' }, { group_id: 'g1', person_id: 'ana' },
  { group_id: 'g2', person_id: 'ana' }, { group_id: 'g2', person_id: 'fantasma' }
];

test('integrantesActivos: solo personas activas y existentes, sin repetidos, solo de ese grupo', () => {
  assert.deepEqual(integrantesActivos('g1', miembros, personas), ['ana', 'beto']);       // carla está archivada; ana figura dos veces
  assert.deepEqual(integrantesActivos('g2', miembros, personas), ['ana']);               // «fantasma» no existe
  assert.deepEqual(integrantesActivos('g3', miembros, personas), []);
  assert.deepEqual(integrantesActivos('g1', undefined, undefined), []);
});

test('elegirGrupo: tilda a los integrantes activos (reemplaza lo tildado), tocarlo de nuevo saca el grupo y deja a las personas; no modifica sel', () => {
  const ctx = { miembros, personas };
  const sel = { grupoId: '', personasIds: ['dani'] };
  const a = elegirGrupo(sel, 'g1', ctx);
  assert.deepEqual(a, { grupoId: 'g1', personasIds: ['ana', 'beto'] });                 // dani (suelto) se reemplaza por el grupo
  assert.deepEqual(sel, { grupoId: '', personasIds: ['dani'] });
  const sinBeto = { grupoId: 'g1', personasIds: alternarPersona(a.personasIds, 'beto') };      // destildar a quien no fue esa vez
  assert.deepEqual(sinBeto, { grupoId: 'g1', personasIds: ['ana'] });
  assert.deepEqual(elegirGrupo(sinBeto, 'g1', ctx), { grupoId: '', personasIds: ['ana'] });      // tocar el grupo elegido lo saca; ana sigue tildada
  assert.deepEqual(elegirGrupo(sinBeto, 'g2', ctx), { grupoId: 'g2', personasIds: ['ana'] });    // otro grupo: vuelve a tildar todos sus integrantes
  assert.deepEqual(elegirGrupo(sel, '', ctx), { grupoId: '', personasIds: ['dani'] });
});

test('alternarPersona: tilda y destilda sin modificar la lista original', () => {
  const l = ['ana'];
  assert.deepEqual(alternarPersona(l, 'beto'), ['ana', 'beto']);
  assert.deepEqual(alternarPersona(['ana', 'beto'], 'ana'), ['beto']);
  assert.deepEqual(l, ['ana']);
});

test('meses: mesDe, mesValido, sumarMeses (cruza años), etiqueta y límites en hora de Argentina', () => {
  assert.equal(mesDe('2026-03-11'), '2026-03');
  assert.ok(mesValido('2026-12') && !mesValido('2026-13') && !mesValido('2026-00') && !mesValido('2026-3') && !mesValido(undefined));
  assert.equal(sumarMeses('2026-12', 1), '2027-01');
  assert.equal(sumarMeses('2026-01', -1), '2025-12');
  assert.equal(sumarMeses('2026-03', -14), '2025-01');
  assert.equal(sumarMeses('2026-03', 0), '2026-03');
  assert.equal(etiquetaMes('2026-03'), 'marzo de 2026');
  assert.equal(etiquetaMes('2027-01'), 'enero de 2027');
  assert.deepEqual(limitesMes('2026-03'), { desde: '2026-03-01T03:00:00.000Z', hasta: '2026-04-01T03:00:00.000Z' });
  assert.deepEqual(limitesMes('2026-12'), { desde: '2026-12-01T03:00:00.000Z', hasta: '2027-01-01T03:00:00.000Z' });
});

// Marzo de 2026 (hora de Argentina, UTC-3). Acciones:
//  a1 lun 2/3: grupo «Amigos» (Carla faltó), fueron Ana y Beto            a2 jue 5/3: Ana sola, sin grupo
//  a3 mar 10/3: grupo «Los amigos» (renombrado), fue solo Ana             a4 jue 12/3: sin grupo, Ana (ya «Anita») y Carla
//  a5 dom 15/3: texto libre «Dani», sin personas ni grupo                  a6 lun 16/3: nada elegido
//  a7 mar 31/3 23:30 (02:30Z del 1/4): Beto solo, sin grupo                a10 vie 20/3: grupo «Trabajo», sin ninguna persona tildada
//  a8 sáb 28/2 23:30 (02:30Z del 1/3) y a9 mié 1/4 00:00 (03:00Z): fuera del mes
const acc = (id, iso, extra = {}) => ({ id, happened_at: iso, type_name: 'Conversación', group_id: null, group_name: null, with_text: null, ...extra });
const acciones = [
  acc('a1', '2026-03-02T15:00:00Z', { group_id: 'g1', group_name: 'Amigos' }), acc('a2', '2026-03-05T15:00:00Z'),
  acc('a3', '2026-03-10T15:00:00Z', { group_id: 'g1', group_name: 'Los amigos' }), acc('a4', '2026-03-12T15:00:00Z'),
  acc('a5', '2026-03-15T15:00:00Z', { with_text: 'Dani' }), acc('a6', '2026-03-16T15:00:00Z'), acc('a7', '2026-04-01T02:30:00Z'),
  acc('a8', '2026-03-01T02:30:00Z'), acc('a9', '2026-04-01T03:00:00Z'), acc('a10', '2026-03-20T15:00:00Z', { group_id: 'g2', group_name: 'Trabajo' })
];
const ap = (action_id, person_id, person_name) => ({ action_id, person_id, person_name });
const gente = [ap('a1', 'ana', 'Ana'), ap('a1', 'beto', 'Beto'), ap('a2', 'ana', 'Ana'), ap('a3', 'ana', 'Ana'), ap('a4', 'ana', 'Anita'), ap('a4', 'carla', 'Carla'),
  ap('a7', 'beto', 'Beto'), ap('a8', 'ana', 'Ana'), ap('a9', 'dani', 'Dani')];

test('conteoMensual: por persona (a solas / con más gente), por grupo, texto libre aparte; solo las acciones del mes en hora de Argentina', () => {
  const c = conteoMensual(acciones, gente, '2026-03');
  assert.equal(c.cantidad, 8);                                  // a1 a2 a3 a4 a5 a6 a7 a10 (a8 es del 28/2 y a9 del 1/4 en Argentina)
  assert.deepEqual(c.personas, [
    { person_id: 'ana', nombre: 'Anita', total: 4, a_solas: 1, con_mas: 3 },       // a2 sola; a1 y a3 con grupo (en a3 fue solo ella pero era del grupo); a4 con Carla. Nombre del más reciente
    { person_id: 'beto', nombre: 'Beto', total: 2, a_solas: 1, con_mas: 1 },       // a7 solo; a1 con grupo
    { person_id: 'carla', nombre: 'Carla', total: 1, a_solas: 0, con_mas: 1 }
  ]);
  assert.deepEqual(c.grupos, [{ group_id: 'g1', nombre: 'Los amigos', total: 2 }, { group_id: 'g2', nombre: 'Trabajo', total: 1 }]);   // «Trabajo» cuenta aunque nadie se haya tildado
  assert.equal(c.texto_libre, 1);                               // a5
  assert.equal(c.sin_personas, 1);                              // a6 (a10 tiene grupo, así que no es «sin nada»)
  // cada acción cuenta UNA vez por persona
  assert.ok(c.personas.every((p) => p.total === p.a_solas + p.con_mas));
});

test('conteoMensual: otro mes, mes sin acciones (cantidad 0 = sin dato, nunca 0 por persona) y entradas vacías', () => {
  const abril = conteoMensual(acciones, gente, '2026-04');
  assert.equal(abril.cantidad, 1);                              // solo a9 (1/4 00:00 de Argentina)
  assert.deepEqual(abril.personas, [{ person_id: 'dani', nombre: 'Dani', total: 1, a_solas: 1, con_mas: 0 }]);
  const feb = conteoMensual(acciones, gente, '2026-02');
  assert.equal(feb.cantidad, 1);
  assert.equal(feb.personas[0].nombre, 'Ana');
  const vacio = conteoMensual(acciones, gente, '2026-05');
  assert.deepEqual(vacio, { mes: '2026-05', cantidad: 0, personas: [], grupos: [], texto_libre: 0, sin_personas: 0 });
  assert.deepEqual(conteoMensual(undefined, undefined, '2026-03').cantidad, 0);
});

test('conteoMensual: una persona con grupo y una sola persona de ese grupo cuenta «con más gente»; texto libre con personas cuenta por persona', () => {
  const a = [acc('x1', '2026-03-03T15:00:00Z', { group_id: 'g1', group_name: 'Amigos' }), acc('x2', '2026-03-04T15:00:00Z', { with_text: 'y otros' })];
  const c = conteoMensual(a, [ap('x1', 'ana', 'Ana'), ap('x2', 'ana', 'Ana')], '2026-03');
  assert.deepEqual(c.personas, [{ person_id: 'ana', nombre: 'Ana', total: 2, a_solas: 1, con_mas: 1 }]);
  assert.equal(c.texto_libre, 0);                               // x2 tiene una persona: ya no es solo texto libre
  assert.equal(c.sin_personas, 0);
});

test('textos del conteo', () => {
  assert.equal(lineaPersona({ nombre: 'Ana', total: 4, a_solas: 1, con_mas: 3 }), 'Ana: 4 veces · 1 a solas · 3 con más gente');
  assert.equal(lineaPersona({ nombre: 'Beto', total: 1, a_solas: 0, con_mas: 1 }), 'Beto: 1 vez · 0 a solas · 1 con más gente');
  assert.equal(lineaGrupo({ nombre: 'Amigos', total: 2 }), 'Amigos: 2 veces');
  assert.equal(lineaGrupo({ nombre: 'Amigos', total: 1 }), 'Amigos: 1 vez');
  assert.equal(lineaTextoLibre(3), '3 acciones con texto libre, no cuentan por persona');
  assert.equal(lineaTextoLibre(1), '1 acción con texto libre, no cuenta por persona');
  assert.equal(lineaSinPersonas(2), '2 acciones sin personas, grupo ni texto libre');
  assert.equal(lineaSinPersonas(1), '1 acción sin personas, grupo ni texto libre');
});
